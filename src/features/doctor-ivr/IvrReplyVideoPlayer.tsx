import { Ionicons } from "@expo/vector-icons";
import { createElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TurboModuleRegistry,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type WebView from "react-native-webview";
import { ScaledText as Text } from "../../components/ScaledText";
import { useThemeColors } from "../../hooks/useThemeColors";
import { radius, spacing } from "../../styles/theme";
import { useConsultationMediaDownload } from "../doctor-consultation/useConsultationMediaDownload";
import { ivrApi } from "./ivr.api";
import { IVR_VIDEO_RETRY, ivrVideoPlayerHtml } from "./ivr-video-player";

type PlayerMessage = { data: unknown; source: unknown };
type PlayerMessageListener = (event: PlayerMessage) => void;

function loadEmbeddedWebView(): typeof WebView | null {
  if (Platform.OS === "web" || !TurboModuleRegistry.get("RNCWebViewModule")) return null;
  return (require("react-native-webview") as typeof import("react-native-webview")).default;
}

export function IvrReplyVideoPlayer({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const { t, i18n } = useTranslation("home");
  const { colors } = useThemeColors();
  const insets = useSafeAreaInsets();
  const { status: downloadStatus, download } = useConsultationMediaDownload();
  const downloading = downloadStatus === "downloading";
  const [EmbeddedWebView] = useState(loadEmbeddedWebView);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const frame = useRef<HTMLIFrameElement & { contentWindow: object | null }>(null);
  const canPlay = Platform.OS === "web" || Boolean(EmbeddedWebView);

  const retry = useCallback(() => {
    setUrl(null);
    setFailed(false);
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const browser = globalThis as typeof globalThis & {
      addEventListener: (type: "message", listener: PlayerMessageListener) => void;
      removeEventListener: (type: "message", listener: PlayerMessageListener) => void;
    };
    const onMessage: PlayerMessageListener = (event) => {
      const player = frame.current?.contentWindow;
      if (player && event.source === player && event.data === IVR_VIDEO_RETRY) retry();
    };
    browser.addEventListener("message", onMessage);
    return () => browser.removeEventListener("message", onMessage);
  }, [retry]);

  useEffect(() => {
    if (!canPlay) return;
    let active = true;
    ivrApi.replyVideoUrl(sessionId).then(
      (value) => { if (active) setUrl(value); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [attempt, canPlay, sessionId]);

  const source = useMemo(() => url ? {
    html: ivrVideoPlayerHtml(url, {
      language: i18n.language,
      play: t("ivr.videoPlay"),
      pause: t("ivr.videoPause"),
      unmute: t("ivr.videoUnmute"),
      seek: t("ivr.videoSeek"),
      speed: t("ivr.videoSpeed"),
      loading: t("ivr.openingReplyVideo"),
      unavailable: t("ivr.replyVideoUnavailable"),
      retry: t("common:retry"),
    }),
  } : null, [i18n.language, t, url]);

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={[styles.screen, {
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        backgroundColor: colors.surface,
      }]}>
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
            {t("ivr.watchReplyVideo")}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("consultationMediaDownload.action")}
            accessibilityState={{ busy: downloading, disabled: downloading }}
            disabled={downloading}
            onPress={() => void download("video/mp4", () => ivrApi.replyVideoUrl(sessionId))}
            style={({ pressed }) => [styles.control, downloading && styles.controlLoading,
              { backgroundColor: pressed ? colors.primaryLight : colors.surfaceMuted }]}
          >
            {downloading ? <LoadingIndicator stacked color={colors.primary} /> : (
              <Ionicons accessible={false} name="download-outline" size={22} color={colors.primaryText} />
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("ivr.close")}
            onPress={onClose}
            style={({ pressed }) => [styles.control, { backgroundColor: pressed ? colors.primaryLight : colors.surfaceMuted }]}
          >
            <Ionicons accessible={false} name="close" size={22} color={colors.textPrimary} />
          </Pressable>
        </View>
        {downloadStatus !== "idle" && (
          <Text accessibilityLiveRegion="polite" style={[styles.statusText, styles.downloadStatus, { color: colors.textSecondary }]}>
            {t(`consultationMediaDownload.${downloadStatus}`)}
          </Text>
        )}
        {!canPlay || failed ? (
          <View style={styles.status}>
            <Text accessibilityRole="alert" style={[styles.statusText, { color: colors.textPrimary }]}>
              {t(canPlay ? "ivr.replyVideoUnavailable" : "ivr.replyVideoUpdateRequired")}
            </Text>
            {canPlay && (
              <Pressable accessibilityRole="button" onPress={retry} style={[styles.retry, { backgroundColor: colors.primaryLight }]}>
                <Text style={{ color: colors.primaryText }}>{t("common:retry")}</Text>
              </Pressable>
            )}
          </View>
        ) : !source ? (
          <View style={styles.status} accessibilityRole="progressbar" accessibilityLabel={t("ivr.openingReplyVideo")}>
            <LoadingIndicator color={colors.primary} />
            <Text style={{ color: colors.textSecondary }}>{t("ivr.openingReplyVideo")}</Text>
          </View>
        ) : Platform.OS === "web" ? (
          <View style={styles.screen}>
            {createElement("iframe", {
              ref: frame,
              title: t("ivr.watchReplyVideo"),
              srcDoc: source.html,
              sandbox: "allow-scripts",
              allow: "autoplay *",
              style: { display: "block", width: "100%", height: "100%", border: 0 },
            })}
          </View>
        ) : EmbeddedWebView && (
          <EmbeddedWebView
            style={styles.screen}
            source={source}
            originWhitelist={["*"]}
            onShouldStartLoadWithRequest={({ url: target }) =>
              target === "about:blank" || target.startsWith("data:text/html")
            }
            onError={() => setFailed(true)}
            onMessage={({ nativeEvent }) => { if (nativeEvent.data === IVR_VIDEO_RETRY) retry(); }}
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            mixedContentMode="never"
            scrollEnabled={false}
          />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    minHeight: 60,
    paddingHorizontal: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { flex: 1, fontSize: 18, fontWeight: "700" },
  control: { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  controlLoading: { width: 68, height: "auto", minHeight: 44, paddingVertical: 3 },
  status: { flex: 1, padding: spacing.lg, alignItems: "center", justifyContent: "center", gap: spacing.md },
  statusText: { textAlign: "center" },
  downloadStatus: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  retry: { minHeight: 44, borderRadius: radius.md, paddingHorizontal: spacing.lg, justifyContent: "center" },
});
