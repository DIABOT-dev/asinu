import React, { useEffect, useRef, useState } from 'react';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { AppState, Platform, Pressable } from 'react-native';
import { useIsFocused } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Audio } from '../../lib/audio';
import { chatApi } from '../chat/chat.api';
import { showToast } from '../../stores/toast.store';
import { guidanceAudio } from './guidance.audio';
import { guideColors as c } from './guidance.model';
import { ScaledText as Text } from '../../components/ScaledText';
import { runNativePermission } from '../../lib/native-permissions';
import { createLiveDictation, getLiveDictationModule, type LiveDictation } from './live-dictation.service';

type PermissionDecision = { granted: boolean };
type VoiceAnswerOptions = {
  onText: (text: string) => void; onInterimText?: (text: string) => void; onBeforeAi: () => Promise<boolean>; onProcessingChange?: (busy: boolean) => void; disabled?: boolean; practice?: boolean;
  practiceExample?: string;
  purpose?: 'checkin' | 'reminder' | 'assistant';
  sessionKey?: string | null;
  isSessionCurrent?: () => boolean;
  onNotice?: (message: string, tone: 'info' | 'error') => void;
  /** A modal owner can dismiss its presenter before opening an OS permission sheet. */
  withPermissionPrompt?: (operation: () => Promise<PermissionDecision>) => Promise<PermissionDecision>;
};

/** Keep this controller in the route owner when its button is rendered in a modal portal. */
export function useVoiceAnswer({ onText, onInterimText, onBeforeAi, onProcessingChange, disabled = false, practice = false, practiceExample, purpose = 'checkin', sessionKey, isSessionCurrent, onNotice, withPermissionPrompt }: VoiceAnswerOptions) {
  const { t, i18n } = useTranslation('onboarding');
  const focused = useIsFocused();
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const recorder = useRef<any>(null);
  const live = useRef<{ dictation: LiveDictation; stoppedByUser: boolean } | null>(null);
  const callbacks = useRef({ onText, onInterimText });
  callbacks.current = { onText, onInterimText };
  const alive = useRef(true);
  const locked = useRef(false);
  const revision = useRef(0);
  const permissionRequest = useRef<number | null>(null);
  const notify = onNotice ?? showToast;
  useEffect(() => { onProcessingChange?.(busy || recording); }, [busy, recording, onProcessingChange]);
  useEffect(() => {
    alive.current = focused;
    if (focused) { setRecording(false); setBusy(false); }
    const cancel = () => {
      ++revision.current;
      permissionRequest.current = null;
      const previous = recorder.current; recorder.current = null;
      const dictation = live.current; live.current = null;
      dictation?.dictation.cancel();
      callbacks.current.onInterimText?.('');
      void previous?.stopAndUnloadAsync().catch(() => {});
      locked.current = false;
      if (alive.current) { setRecording(false); setBusy(false); }
    };
    const sub = AppState.addEventListener('change', state => {
      // A system permission sheet can pause the host Activity on Android.
      // The permission presenter waits for the app to resume before continuing.
      const permissionSheet = permissionRequest.current !== null &&
        (state === 'inactive' || (Platform.OS === 'android' && state === 'background'));
      if (state !== 'active' && !permissionSheet) {
        cancel();
      }
    });
    return () => { alive.current = false; cancel(); sub.remove(); };
  }, [focused, sessionKey]);
  const press = async () => {
    if (locked.current || disabled || !alive.current || isSessionCurrent?.() === false) {return;}
    locked.current = true;
    const version = live.current || recorder.current ? revision.current : ++revision.current;
    const current = () => alive.current && version === revision.current && (isSessionCurrent?.() ?? true);
    let transcribing = false;
    let waitingForLiveResult = false;
    let recovering = false;

    const requestPermission = async (
      read: () => Promise<PermissionDecision>,
      request: () => Promise<PermissionDecision>,
    ) => {
      permissionRequest.current = version;
      try {
        if (!withPermissionPrompt) {
          return await request();
        }
        const existing = await read();
        return existing.granted ? existing : await withPermissionPrompt(request);
      } finally {
        if (permissionRequest.current === version) {
          permissionRequest.current = null;
        }
      }
    };

    const startFileRecording = async () => {
      const permission = await requestPermission(Audio.getPermissionsAsync, () => Audio.requestPermissionsAsync(current));
      if (!current()) {
        return false;
      }
      if (!permission.granted) {
        notify(t('guidance.microphoneDenied'), 'info');
        return false;
      }
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      if (!current()) {
        return false;
      }
      const result = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      if (!current()) {
        await result.recording.stopAndUnloadAsync();
        return false;
      }
      recorder.current = result.recording;
      setRecording(true);
      return true;
    };

    const unlock = () => {
      if (current()) {
        locked.current = false;
        setBusy(false);
      }
    };

    const reportFailure = async () => {
      if (!current()) {
        return;
      }
      const previous = recorder.current;
      recorder.current = null;
      await previous?.stopAndUnloadAsync().catch(() => {});
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true }).catch(() => {});
      if (current()) {
        setRecording(false);
        notify(t(transcribing ? 'guidance.voiceTranscriptionFailure' : 'guidance.voiceRecordingFailure'), 'error');
      }
    };

    setBusy(true);
    try {
      await guidanceAudio.stop();
      if (!current()) {return;}
      if (practice) {
        if (recording) {
          setRecording(false); onText(practiceExample || t('guidance.practiceVoiceExample'));
          notify(t('guidance.practiceVoiceNotice'), 'info');
        } else {setRecording(true);}
        return;
      }
      if (live.current) {
        waitingForLiveResult = true;
        setRecording(false);
        live.current.stoppedByUser = true;
        live.current.dictation.stop();
      } else if (recorder.current) {
        const previous = recorder.current; recorder.current = null;
        setRecording(false);
        await previous.stopAndUnloadAsync();
        await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true }).catch(() => {});
        if (!current()) {return;}
        const uri = previous.getURI();
        if (!uri) {throw new Error('RECORDING_FILE_UNAVAILABLE');}
        transcribing = true;
        const text = (await chatApi.transcribeAudio(uri, i18n.language.startsWith('en') ? 'en' : 'vi', purpose)).trim();
        if (current()) {
          if (text) {onText(text);}
          else {notify(t('guidance.voiceFailure'), 'info');}
        }
      } else {
        if (!(await onBeforeAi()) || !current()) {return;}
        const speech = getLiveDictationModule();
        if (speech) {
          const permission = await requestPermission(
            () => speech.getPermissionsAsync(),
            () => runNativePermission(() => speech.requestPermissionsAsync(), { key: 'microphone', canRun: current }),
          );
          if (!current()) {
            return;
          }
          if (!permission.granted) {
            if (purpose === 'checkin') {
              if (await startFileRecording() && current()) {
                notify(t('guidance.voiceFallbackRecording'), 'info');
              }
            } else {
              notify(t('guidance.speechRecognitionDenied'), 'info');
            }
            return;
          }
          const dictation = createLiveDictation(speech, {
            language: i18n.language,
            onInterim: text => { if (current()) {callbacks.current.onInterimText?.(text);} },
            onDone: result => {
              if (!current()) {return;}
              const stoppedByUser = live.current?.stoppedByUser;
              live.current = null;
              callbacks.current.onInterimText?.('');
              setRecording(false);
              if (purpose === 'checkin' && !stoppedByUser && !result.text && result.error &&
                !['aborted', 'no-speech', 'speech-timeout'].includes(result.error)) {
                recovering = true;
                locked.current = true;
                setBusy(true);
                startFileRecording().then(started => {
                  if (started && current()) {
                    notify(t('guidance.voiceFallbackRecording'), 'info');
                  }
                }).catch(reportFailure).finally(unlock);
                return;
              }
              unlock();
              if (result.text) {callbacks.current.onText(result.text);}
              else {notify(t(result.error ? 'guidance.voiceTranscriptionFailure' : 'guidance.voiceFailure'), result.error ? 'error' : 'info');}
            },
          });
          live.current = { dictation, stoppedByUser: false };
          setRecording(true);
          dictation.start();
          return;
        }
        await startFileRecording();
      }
    } catch {
      await reportFailure();
    } finally {
      if (!waitingForLiveResult && !recovering) {
        unlock();
      }
    }
  };
  const label = t(recording ? 'guidance.stopRecording' : 'guidance.speak');
  return { press, label, t, recording, busy, disabled, focused, purpose };
}

/** No recording lifecycle lives in the portal: hiding a modal cannot stop its owner. */
export function renderVoiceAnswerButton({ press, label, t, recording, busy, disabled, focused, purpose }: ReturnType<typeof useVoiceAnswer>, {
  iconOnly = false, color = c.primary, testID,
}: { iconOnly?: boolean; color?: string; testID?: string } = {}) {
  return <Pressable testID={testID ?? (purpose === 'reminder' ? 'reminder-voice-answer' : purpose === 'assistant' ? 'assistant-voice-answer' : 'checkin-voice-answer')} accessibilityRole="button" accessibilityLabel={label} disabled={busy || disabled || !focused}
    accessibilityHint={recording ? t('guidance.voiceStopHint') : undefined}
    accessibilityState={{ disabled: busy || disabled || !focused, busy }}
    onPress={() => void press()} style={({ pressed }) => ({ minHeight: 56, minWidth: 56, padding: 12, borderRadius: 14,
      alignItems: 'center', justifyContent: 'center', gap: 4,
      opacity: busy || disabled ? 0.5 : pressed ? 0.8 : 1 })}>
    {busy ? (
      <LoadingIndicator color={color} label={iconOnly ? undefined : t('guidance.voiceProcessing')} labelStyle={{ color }} />
    ) : (
      <>
        <Ionicons name={recording ? 'stop-circle-outline' : 'mic-outline'} size={28} color={color} />
        {!iconOnly && <Text allowFontScaling style={{ fontSize: 14, fontWeight: '600', color }}>{label}</Text>}
      </>
    )}
  </Pressable>;
}

/** Reuses the existing, consented transcription endpoint, never submits an answer. */
export function VoiceAnswerButton(props: VoiceAnswerOptions) {
  return renderVoiceAnswerButton(useVoiceAnswer(props));
}
