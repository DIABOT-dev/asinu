import { Ionicons } from "@expo/vector-icons";
import { useAudioPlayer } from "expo-audio";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import { AppState, Image, Linking, Modal, Pressable, StyleSheet, TurboModuleRegistry, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type WebView from "react-native-webview";
import type { WebViewMessageEvent } from "react-native-webview";
import { ScaledText as Text } from "../../components/ScaledText";
import { useThemeColors } from "../../hooks/useThemeColors";
import { showToast } from "../../stores/toast.store";
import {
  consultationBrowserUrl,
  consultationCallHtml,
  formatCallDuration,
  type ConsultationCall,
} from "./consultation-call";

import { useConsultationMedia } from "./useConsultationMedia";
import { CallCamera } from "./CallCamera";

type Props = {
  call: ConsultationCall | null;
  pendingMode?: "voice" | "video";
  doctorName?: string;
  doctorAvatar?: string | null;
  cancelling?: boolean;
  onClose: () => void;
  onBrowserHandoff?: () => void;
  onPeerConnected?: (requestId: string) => void;
};

function loadEmbeddedWebView(): typeof WebView | null {
  if (!TurboModuleRegistry.get("RNCWebViewModule")) return null;

  // Older development clients can load this screen from Metro before the native library is installed.
  return (require("react-native-webview") as typeof import("react-native-webview")).default;
}

function OutgoingRingback() {
  const player = useAudioPlayer(require("../../../assets/sounds/consultation-ringback.m4a"));
  useEffect(() => {
    player.loop = true;
    player.volume = 0.35;
    const sync = (state: string) => {
      if (state === "active") player.play();
      else player.pause();
    };
    sync(AppState.currentState);
    const subscription = AppState.addEventListener("change", sync);
    return () => subscription.remove();
  }, [player]);
  return null;
}

export function ConsultationCallScreen({ call, pendingMode, doctorName, doctorAvatar, cancelling, onClose, onBrowserHandoff, onPeerConnected }: Props) {
  const { t, i18n } = useTranslation("home");
  const { colors } = useThemeColors();
  const insets = useSafeAreaInsets();
  const [EmbeddedWebView] = useState(loadEmbeddedWebView);
  const webView = useRef<WebView>(null);
  const closingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finished = useRef(false);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState<boolean | null>(null);
  const [showProvider, setShowProvider] = useState(false);
  const [connectedAt, setConnectedAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const language = i18n.resolvedLanguage ?? i18n.language;
  const roomTitle = t("doctorConsultationRoomTitle");
  const direct = call?.directRoom;
  const source = useMemo(() => call && !direct ? ({
    html: consultationCallHtml(call, language, roomTitle),
    baseUrl: call.url.origin + "/",
  }) : null, [call, direct, language, roomTitle]);

  useEffect(() => {
    if (connectedAt === null) return;
    const timer = setInterval(() => setSeconds(Math.max(0, Math.floor((Date.now() - connectedAt) / 1000))), 1000);
    return () => clearInterval(timer);
  }, [connectedAt]);

  useEffect(() => {
    if (direct || !call || !EmbeddedWebView || status !== "loading") return;
    const timer = setTimeout(() => setStatus("failed"), 25000);
    return () => clearTimeout(timer);
  }, [call, direct, EmbeddedWebView, status, attempt]);

  useEffect(() => () => {
    if (closingTimer.current) clearTimeout(closingTimer.current);
  }, []);

  const finish = () => {
    if (finished.current) return;
    if (call) finished.current = true;
    if (closingTimer.current) clearTimeout(closingTimer.current);
    onClose();
  };
  const audio = useConsultationMedia(direct, attempt, () => {
    setConnectedAt((previous) => previous ?? Date.now());
    const id = call?.requestId ?? direct?.id;
    if (id) onPeerConnected?.(id);
  }, finish);
  const endCall = () => {
    if (cancelling || closingTimer.current || finished.current) return;
    if (direct || status !== "ready" || !webView.current) {
      finish();
      return;
    }
    webView.current.injectJavaScript("window.endConsultationCall?.(); true;");
    closingTimer.current = setTimeout(finish, 1500);
  };

  const onMessage = ({ nativeEvent }: WebViewMessageEvent) => {
    if (nativeEvent.data === "closed") finish();
    if (nativeEvent.data === "loaded") setStatus("ready");
    if (nativeEvent.data === "joined") {
      setJoined(true);
      setStatus("ready");
      setShowProvider(false);
    }
    if (nativeEvent.data === "connected") {
      setConnectedAt((previous) => previous ?? Date.now());
      if (call?.requestId) onPeerConnected?.(call.requestId);
    }
    if (nativeEvent.data === "peer-left") {
      setConnectedAt(null);
      setSeconds(0);
    }
    if (nativeEvent.data === "muted" || nativeEvent.data === "unmuted") setMuted(nativeEvent.data === "muted");
    if (nativeEvent.data === "provider-ui") setShowProvider(true);
    if (nativeEvent.data === "error") setStatus("failed");
  };

  const openInBrowser = async () => {
    if (!call || call.directRoom) return;
    try {
      await Linking.openURL(consultationBrowserUrl(call, roomTitle));
      (onBrowserHandoff ?? onClose)();
    } catch {
      showToast(t("doctorConsultationCallError"), "error");
    }
  };

  const voice = (call?.mode ?? pendingMode ?? "voice") === "voice";
  const videoStage = !!direct && !voice;
  const title = t(voice ? "doctorConsultationVoiceCall" : "doctorConsultationVideoCall");
  const endLabel = t(call ? "doctorConsultationEndCall" : "common:cancel");
  const showVoiceFace = !!direct || !call || (voice && EmbeddedWebView && status !== "failed" && !showProvider);
  const duration = formatCallDuration(seconds);
  const directFailed = direct && (audio.phase === "mic-denied" || audio.phase === "failed");
  const displayMuted = direct ? audio.muted : muted;
  const voiceStatus = directFailed
    ? t(audio.phase === "mic-denied" ? "doctorConsultationMicPermission" : "doctorConsultationCallError")
    : direct && audio.phase === "connecting" ? t("doctorConsultationVoiceConnecting")
    : direct && audio.phase === "waiting" ? t("doctorConsultationVoiceWaiting")
    : !call ? t(voice ? "doctorConsultationRingingVoice" : "doctorConsultationRingingVideo")
    : connectedAt === null ? t("doctorConsultationVoiceConnecting") : duration;

  return (
    <Modal animationType="slide" presentationStyle="fullScreen" onRequestClose={endCall}>
      <View style={[
        styles.screen,
        { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}>
        {!call && !cancelling ? <OutgoingRingback /> : null}
        {!showVoiceFace && <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Ionicons name={voice ? "call-outline" : "videocam-outline"} size={23} color={colors.primaryText} />
          <View style={styles.headerText}>
            <Text numberOfLines={1} style={[styles.title, { color: colors.textPrimary }]}>
              {doctorName || title}
            </Text>
            {doctorName || connectedAt !== null ? (
              <Text style={[styles.voiceStatus, { color: colors.textSecondary }]}>{connectedAt !== null ? duration : title}</Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={endLabel}
            onPress={endCall}
            style={({ pressed }) => [
              styles.endButton,
              { borderColor: colors.border, backgroundColor: pressed ? colors.surfaceMuted : colors.surface },
            ]}
          >
            <Ionicons name="call" size={21} color={colors.danger} style={styles.endIcon} />
          </Pressable>
        </View>}
        {!call || direct ? null : !EmbeddedWebView || status === "failed" ? (
          <View style={styles.center}>
            <Ionicons name="alert-circle-outline" size={30} color={colors.textSecondary} />
            <Text style={[styles.centerText, { color: colors.textPrimary }]}>
              {t(EmbeddedWebView ? "doctorConsultationCallError" : "doctorConsultationCallUpdateRequired")}
            </Text>
            {EmbeddedWebView ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setStatus("loading");
                  setJoined(false);
                  setMuted(null);
                  setConnectedAt(null);
                  setSeconds(0);
                  setShowProvider(false);
                  setAttempt((value) => value + 1);
                }}
                style={[styles.action, { backgroundColor: colors.surfaceMuted }]}
              >
                <Text style={[styles.actionText, { color: colors.primaryText }]}>{t("common:retry")}</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" onPress={() => void openInBrowser()} style={styles.action}>
              <Text style={{ color: colors.primaryText }}>{t("doctorConsultationCallOpenBrowser")}</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.room} accessibilityElementsHidden={!!showVoiceFace}
            importantForAccessibility={showVoiceFace ? "no-hide-descendants" : "auto"}>
            <EmbeddedWebView
              key={attempt}
              ref={webView}
              source={source!}
              style={{ backgroundColor: colors.background }}
              originWhitelist={["*"]}
              onShouldStartLoadWithRequest={({ url }) =>
                url === "about:blank" || url.startsWith(call.url.origin + "/")
              }
              onOpenWindow={() => {}}
              onMessage={onMessage}
              onError={() => setStatus("failed")}
              onContentProcessDidTerminate={() => setStatus("failed")}
              onRenderProcessGone={() => setStatus("failed")}
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
              mediaCapturePermissionGrantType="grantIfSameHostElseDeny"
              mixedContentMode="never"
              allowFileAccess={false}
            />
            {status === "loading" ? (
              <View pointerEvents="none" style={[styles.loading, { backgroundColor: colors.background }]}>
                <LoadingIndicator color={colors.primary} />
                <Text style={{ color: colors.textSecondary }}>{t("doctorConsultationCallConnecting")}</Text>
              </View>
            ) : null}
          </View>
        )}
        {showVoiceFace ? (
          <View style={[styles.voiceFace, { backgroundColor: colors.background, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 32 }]}>
            {videoStage && <View style={styles.videoHeader}>
              <Text numberOfLines={1} style={[styles.title, { color: colors.textPrimary }]}>{doctorName || t("doctorConsultationDoctor")}</Text>
              <Text style={[styles.voiceStatus, { color: colors.textSecondary }]}>{voiceStatus}</Text>
            </View>}
            <View style={[styles.identity, videoStage && styles.videoStage, videoStage && { backgroundColor: colors.surfaceMuted }]}>
              {videoStage && audio.remoteCamera && !directFailed ? <CallCamera camera={audio.remoteCamera} /> : <>
              <View style={[styles.avatar, { backgroundColor: colors.primaryLight }]}>
                <Ionicons name="person" size={52} color={colors.primaryText} />
                {doctorAvatar ? <Image source={{ uri: doctorAvatar }} style={styles.avatarImage} /> : null}
              </View>
              {!videoStage && <Text numberOfLines={2} style={[styles.name, { color: colors.textPrimary }]}>{doctorName || t("doctorConsultationDoctor")}</Text>}
              {!videoStage && <Text style={[styles.voiceStatus, { color: colors.textSecondary }]}>{voiceStatus}</Text>}
              </>}
              {videoStage && audio.localCamera && !directFailed && <View style={styles.selfVideo}>
                <CallCamera camera={audio.localCamera} local />
              </View>}
              {!direct && call && status === "ready" && !joined ? (
                <Pressable accessibilityRole="button" onPress={() => setShowProvider(true)} style={styles.action}>
                  <Text style={{ color: colors.primaryText }}>{t("doctorConsultationConnectionOptions")}</Text>
                </Pressable>
              ) : null}
            </View>
            {videoStage && audio.cameraError && !directFailed && <Text accessibilityLiveRegion="polite" style={[styles.cameraNotice, { color: colors.textSecondary }]}>
              {t("doctorConsultationCameraUnavailable")}
            </Text>}
            <View style={styles.controls}>
              {directFailed && <Pressable accessibilityRole="button" style={styles.action} onPress={() => setAttempt(value => value + 1)}>
                <Text style={{ color: colors.primaryText }}>{t("common:retry")}</Text>
              </Pressable>}
              {direct && audio.needsPlayback && <Pressable accessibilityRole="button" style={styles.action}
                onPress={() => void audio.resumePlayback().catch(() => showToast(t("doctorConsultationCallError"), "error"))}>
                <Text style={{ color: colors.primaryText }}>{t("doctorConsultationEnableSound")}</Text>
              </Pressable>}
              {(direct ? audio.phase === "waiting" || audio.phase === "connected" : joined) ? (
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: displayMuted === null }}
                  disabled={displayMuted === null} style={styles.control}
                  onPress={() => direct
                    ? void audio.toggleMicrophone().catch(() => showToast(t("doctorConsultationCallError"), "error"))
                    : webView.current?.injectJavaScript("window.toggleConsultationMicrophone?.(); true;")}>
                  <View style={[styles.controlCircle, { backgroundColor: displayMuted ? colors.primaryLight : colors.surfaceMuted }]}>
                    <Ionicons name={displayMuted ? "mic-off" : "mic"} size={26} color={colors.textPrimary} />
                  </View>
                  <Text style={{ color: colors.textPrimary }}>{t(displayMuted ? "doctorConsultationUnmute" : "doctorConsultationMute")}</Text>
                </Pressable>
              ) : null}
              {videoStage && (audio.phase === "waiting" || audio.phase === "connected") && (
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: audio.cameraBusy }}
                  disabled={audio.cameraBusy} style={styles.control} onPress={audio.toggleCamera}>
                  <View style={[styles.controlCircle, { backgroundColor: audio.localCamera ? colors.surfaceMuted : colors.primaryLight }]}>
                    <Ionicons name={audio.localCamera ? "videocam" : "videocam-off"} size={26} color={colors.textPrimary} />
                  </View>
                  <Text style={{ color: colors.textPrimary }}>{t(audio.localCamera ? "doctorConsultationCameraOff" : "doctorConsultationCameraOn")}</Text>
                </Pressable>
              )}
              <Pressable accessibilityRole="button" accessibilityLabel={endLabel} disabled={cancelling}
                accessibilityState={{ disabled: !!cancelling }} style={styles.control} onPress={endCall}>
                <View style={[styles.controlCircle, { backgroundColor: colors.danger }]}>
                  <Ionicons name="call" size={28} color={colors.background} style={styles.endIcon} />
                </View>
                <Text style={{ color: colors.textPrimary }}>{endLabel}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  headerText: { flex: 1, minWidth: 0 },
  title: { fontSize: 17, fontWeight: "700" },
  endButton: {
    alignItems: "center",
    borderRadius: 22,
    borderWidth: 1,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  endIcon: { transform: [{ rotate: "135deg" }] },
  room: { flex: 1 },
  voiceFace: { ...StyleSheet.absoluteFill, paddingHorizontal: 24 },
  identity: { flex: 1, justifyContent: "center", alignItems: "center", gap: 10 },
  videoHeader: { alignItems: "center", gap: 4, marginBottom: 12 },
  videoStage: { overflow: "hidden", borderRadius: 16, marginBottom: 18 },
  selfVideo: { position: "absolute", right: 10, bottom: 10, width: "26%", maxWidth: 130, aspectRatio: 0.75, overflow: "hidden", borderRadius: 10 },
  cameraNotice: { textAlign: "center", marginBottom: 10 },
  avatar: { width: 104, height: 104, borderRadius: 52, overflow: "hidden", alignItems: "center", justifyContent: "center", marginBottom: 12 },
  avatarImage: { ...StyleSheet.absoluteFill, width: "100%", height: "100%" },
  name: { fontSize: 28, fontWeight: "700", textAlign: "center" },
  voiceStatus: { fontSize: 17, fontVariant: ["tabular-nums"], textAlign: "center" },
  controls: { flexDirection: "row", flexWrap: "wrap", gap: 20, alignItems: "flex-start", justifyContent: "center" },
  control: { alignItems: "center", gap: 9 },
  controlCircle: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center" },
  center: { alignItems: "center", flex: 1, gap: 12, justifyContent: "center", padding: 24 },
  centerText: { textAlign: "center" },
  action: { borderRadius: 12, justifyContent: "center", minHeight: 44, paddingHorizontal: 18 },
  actionText: { fontWeight: "600" },
  loading: { ...StyleSheet.absoluteFill, alignItems: "center", gap: 10, justifyContent: "center" },
});
