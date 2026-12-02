import { AudioSession, AndroidAudioTypePresets } from "@livekit/react-native";
import { requestRecordingPermissionsAsync } from "expo-audio";
import { ConnectionState, createLocalAudioTrack, DisconnectReason, Room, RoomEvent, Track, type LocalAudioTrack, type RemoteTrack } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { apiClient } from "../../lib/apiClient";
import { isExpertConsultationEnabled } from "../../lib/appEnv";

export type VoiceRoom = { id: string; taskId: string; tenantId: string };

type Phase = "connecting" | "waiting" | "connected" | "failed" | "mic-denied";
let audioQueue = Promise.resolve();
function queueNativeAudio(operation: () => Promise<void>) {
  const next = audioQueue.then(operation);
  audioQueue = next.catch(() => {});
  return next;
}

export function useConsultationVoice(
  voice: VoiceRoom | undefined,
  attempt: number,
  onConnected: () => void,
  onEnded: () => void,
) {
  const current = useRef<Room | null>(null);
  const callbacks = useRef({ onConnected, onEnded });
  callbacks.current = { onConnected, onEnded };
  const [phase, setPhase] = useState<Phase>("connecting");
  const [muted, setMuted] = useState<boolean | null>(null);
  const [needsPlayback, setNeedsPlayback] = useState(false);

  useEffect(() => {
    if (!isExpertConsultationEnabled) return;
    if (!voice) return;
    const room = new Room();
    current.current = room;
    const abort = new AbortController();
    const audioElements = new Map<RemoteTrack, ReturnType<RemoteTrack["attach"]>>();
    let disposed = false;
    let audioStarted = false;
    let microphone: LocalAudioTrack | undefined;
    let localReady = false;
    let failed = false;
    const disconnect = () => {
      microphone?.stop();
      for (const [track, element] of audioElements) {
        track.detach(element);
        element.remove();
      }
      audioElements.clear();
      void room.disconnect().catch(() => {});
      if (audioStarted) {
        audioStarted = false;
        void queueNativeAudio(() => AudioSession.stopAudioSession()).catch(() => {});
      }
    };
    const syncPeer = () => {
      if (disposed || failed || !localReady) return;
      if (room.remoteParticipants.has("doctor")) {
        setPhase("connected");
        callbacks.current.onConnected();
      } else setPhase("waiting");
    };
    room.on(RoomEvent.ParticipantConnected, syncPeer)
      .on(RoomEvent.ParticipantDisconnected, (participant) => {
        if (participant.identity !== "doctor") return;
        void Promise.resolve().then(() => {
          if (!disposed && room.state === ConnectionState.Connected && !room.remoteParticipants.size)
            callbacks.current.onEnded();
        });
      })
      .on(RoomEvent.Reconnecting, () => { if (!disposed) setPhase("connecting"); })
      .on(RoomEvent.SignalReconnecting, () => { if (!disposed) setPhase("connecting"); })
      .on(RoomEvent.Reconnected, syncPeer)
      .on(RoomEvent.Disconnected, (reason) => {
        if (disposed || failed) return;
        if (reason === DisconnectReason.ROOM_DELETED || reason === DisconnectReason.ROOM_CLOSED ||
          reason === DisconnectReason.PARTICIPANT_REMOVED) {
          callbacks.current.onEnded();
        } else {
          failed = true;
          disconnect();
          setPhase("failed");
        }
      })
      .on(RoomEvent.TrackSubscribed, (track) => {
        if (Platform.OS !== "web" || track.kind !== Track.Kind.Audio || disposed) return;
        const element = track.attach();
        element.ownerDocument.body.appendChild(element);
        audioElements.set(track, element);
        void element.play().catch(() => { if (!disposed) setNeedsPlayback(true); });
      })
      .on(RoomEvent.TrackUnsubscribed, (track) => {
        const element = audioElements.get(track);
        if (element) { track.detach(element); element.remove(); audioElements.delete(track); }
      })
      .on(RoomEvent.AudioPlaybackStatusChanged, () => {
        if (!disposed && Platform.OS === "web") setNeedsPlayback(!room.canPlaybackAudio);
      });

    setMuted(null);
    setNeedsPlayback(false);
    setPhase("connecting");
    async function join(call: VoiceRoom) {
      let micDenied = false;
      try {
        if (Platform.OS !== "web") {
          const permission = await requestRecordingPermissionsAsync();
          if (disposed) return;
          if (!permission.granted) { micDenied = true; throw new Error("MIC_DENIED"); }
        }
        const { data } = await apiClient<{ data: { url: string; token: string } }>(
          `/api/doctor/tasks/${encodeURIComponent(call.taskId)}/voice-access`,
          { method: "POST", body: { tenant_id: call.tenantId, room_id: call.id }, signal: abort.signal },
        );
        if (disposed) return;
        if (Platform.OS !== "web") {
          await queueNativeAudio(async () => {
            if (disposed) return;
            audioStarted = true;
            await AudioSession.configureAudio({
              ios: { defaultOutput: "earpiece" },
              android: { audioTypeOptions: AndroidAudioTypePresets.communication, preferredOutputList: ["bluetooth", "headset", "earpiece", "speaker"] },
            });
            await AudioSession.startAudioSession();
          });
        }
        if (disposed) return;
        await room.connect(data.url, data.token);
        if (disposed) return;
        microphone = await createLocalAudioTrack();
        if (disposed) { microphone.stop(); return; }
        await room.localParticipant.publishTrack(microphone, { source: Track.Source.Microphone });
        if (disposed) return;
        localReady = true;
        setMuted(false);
        syncPeer();
      } catch (error) {
        if (disposed) return;
        failed = true;
        disconnect();
        const denied = error instanceof Error && ["NotAllowedError", "PermissionDeniedError"].includes(error.name);
        setPhase(micDenied || denied ? "mic-denied" : "failed");
      }
    }
    void join(voice);
    return () => {
      disposed = true;
      current.current = null;
      abort.abort();
      room.removeAllListeners();
      disconnect();
    };
  }, [voice, attempt]);

  async function toggleMicrophone() {
    const room = current.current;
    if (!room || muted === null) return;
    setMuted(null);
    try { await room.localParticipant.setMicrophoneEnabled(muted); }
    finally { if (current.current === room) setMuted(!room.localParticipant.isMicrophoneEnabled); }
  }
  async function resumePlayback() {
    const room = current.current;
    if (!room) return;
    await room.startAudio();
    if (current.current === room) setNeedsPlayback(!room.canPlaybackAudio);
  }
  return { phase, muted, needsPlayback, toggleMicrophone, resumePlayback };
}
