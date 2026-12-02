import type { DirectCallRoom } from "./useConsultationMedia";

export type ConsultationCallMode = "voice" | "video";

export function formatCallDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, "0");
  const remainder = String(seconds % 60).padStart(2, "0");
  return `${hours > 0 ? hours + ":" : ""}${minutes}:${remainder}`;
}

export function parseConsultationRoom(href: string) {
  try {
    const url = new URL(href);
    const roomName = url.pathname.match(/^\/([a-z\d_-]+)\/?$/i)?.[1];
    if (url.protocol !== "https:" || !roomName || url.username || url.password) {
      return null;
    }
    return { url, roomName };
  } catch {
    return null;
  }
}

type MeetingCall = NonNullable<ReturnType<typeof parseConsultationRoom>> & {
  mode: ConsultationCallMode;
  requestId?: string;
  directRoom?: undefined;
};

export type ConsultationCall = MeetingCall | {
  mode: ConsultationCallMode;
  requestId?: string;
  directRoom: DirectCallRoom;
};

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const isDirectCallRoomId = (value: unknown): value is string => typeof value === "string" && uuid.test(value);

export function parseDirectCallInvitation(href: string) {
  try {
    const url = new URL(href);
    const key = url.searchParams.has("video_call") ? "video_call" : "voice_call";
    const roomName = url.searchParams.get(key);
    const path = url.pathname.split("/");
    const local = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((!local && url.protocol !== "https:") || url.username || url.password || url.hash ||
      path.length !== 4 || !["vi", "en"].includes(path[1]) || path[2] !== "tasks" ||
      !uuid.test(path[3]) || !isDirectCallRoomId(roomName) || url.search !== `?${key}=${roomName}`) return null;
    return { url, roomName, mode: key === "video_call" ? "video" as const : "voice" as const };
  } catch {
    return null;
  }
}

export function consultationInvitationMode(href: string) {
  const direct = parseDirectCallInvitation(href);
  if (direct) return direct.mode;
  const room = parseConsultationRoom(href);
  if (!room || !/^asinu-doctor-[\da-f]{24}$/i.test(room.roomName)) return null;
  return new URLSearchParams(room.url.hash.slice(1)).get("config.startAudioOnly") === "true"
    ? "voice" : "video";
}

export function consultationBrowserUrl({ url, mode }: MeetingCall, roomTitle: string) {
  const options = new URLSearchParams(url.hash.slice(1));
  options.set("config.disableDeepLinking", "true");
  options.set("config.localSubject", JSON.stringify(roomTitle));
  if (mode === "voice") {
    options.set("config.startAudioOnly", "true");
    options.set("config.startWithVideoMuted", "true");
    options.set("config.prejoinConfig.enabled", "false");
  }
  // Jitsi reads JSON fragment values with decodeURIComponent, which keeps plus signs.
  return `${url.href.split("#", 1)[0]}#${options.toString().replace(/\+/g, "%20")}`;
}

export function consultationCallHtml({ url, roomName, mode }: MeetingCall, language: string, roomTitle: string) {
  const voiceOnly = mode === "voice";
  const options = JSON.stringify({
    roomName,
    jwt: url.searchParams.get("jwt") ?? undefined,
    lang: language,
    userInfo: { displayName: language.startsWith("vi") ? "Người bệnh" : "Patient" },
    width: "100%",
    height: "100%",
    configOverwrite: {
      localSubject: roomTitle,
      disableDeepLinking: true,
      prejoinConfig: { enabled: !voiceOnly },
      startAudioOnly: voiceOnly,
      startWithVideoMuted: voiceOnly,
    },
  }).replace(/</g, "\\u003c");

  return `<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-asinu-call' ${url.origin}; frame-src ${url.origin}; style-src 'unsafe-inline'; base-uri 'none';">
  <style>html, body, main { height: 100%; margin: 0; } iframe { display: block; border: 0; }</style>
</head>
<body>
  <main></main>
  <script src="${url.origin}/external_api.js"></script>
  <script nonce="asinu-call">
    const notify = (event) => window.ReactNativeWebView.postMessage(event);
    try {
      const api = new JitsiMeetExternalAPI(${JSON.stringify(url.host)}, {
        ...${options},
        parentNode: document.querySelector("main"),
        onload: () => notify("loaded")
      });
      let joined = false;
      let connected = false;
      const syncPeers = () => {
        if (joined && !connected && api.getNumberOfParticipants() > 1) {
          connected = true;
          notify("connected");
        }
      };
      api.addListener("videoConferenceJoined", () => {
        joined = true;
        notify("joined");
        if (${voiceOnly}) api.isAudioMuted().then(muted => notify(muted ? "muted" : "unmuted")).catch(() => {});
        syncPeers();
      });
      api.addListener("participantJoined", syncPeers);
      api.addListener("participantLeft", () => {
        if (!connected || api.getNumberOfParticipants() > 1) return;
        connected = false;
        if (${voiceOnly}) {
          api.executeCommand("hangup");
          notify("closed");
        } else {
          notify("peer-left");
        }
      });
      if (${voiceOnly}) {
        api.addListener("audioMuteStatusChanged", ({ muted }) => notify(muted ? "muted" : "unmuted"));
        api.addListener("passwordRequired", () => notify("provider-ui"));
        api.addListener("micError", () => notify("provider-ui"));
        api.addListener("errorOccurred", event => {
          const detail = event?.error ?? event;
          if (detail?.name === "conference.connectionError.membersOnly") notify("provider-ui");
          else if (detail?.isFatal) notify("error");
        });
        window.toggleConsultationMicrophone = () => api.executeCommand("toggleAudio");
      }
      api.addListener("readyToClose", () => {
        api.dispose();
        notify("closed");
      });
      window.endConsultationCall = () => api.executeCommand("hangup");
    } catch {
      notify("error");
    }
  </script>
</body>
</html>`;
}
