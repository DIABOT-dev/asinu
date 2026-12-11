import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { AppState, Image, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { ScaledText as Text } from "../../components/ScaledText";
import { useGuardedRouter } from "../../hooks/useGuardedRouter";
import { useThemeColors } from "../../hooks/useThemeColors";
import { hasDoctorIvrReply, ivrApi, type IvrSessionSummary } from "./ivr.api";
import { IvrReplyVideoPlayer } from "./IvrReplyVideoPlayer";
import { canReviewIvrAnswers, ivrInvitationUnavailable } from "./ivr-state";
import { showToast } from "../../stores/toast.store";
import { radius, spacing } from "../../styles/theme";
import { isExpertConsultationEnabled } from "../../lib/appEnv";
export function DoctorIvrEntry({
  tenantId,
  taskId,
  linkedSessionIds,
  onAskDoctor,
}: {
  tenantId: string;
  taskId: string;
  linkedSessionIds: (string | null | undefined)[];
  onAskDoctor?: () => void;
}) {
  const { t } = useTranslation("home");
  const { colors } = useThemeColors();
  const [session, setSession] = useState<IvrSessionSummary | null>(null);
  const [videoSessionId, setVideoSessionId] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      let loading = false;
      setSession(null);
      setVideoSessionId(null);
      if (!isExpertConsultationEnabled) return;
      const load = async () => {
        if (!active || loading || (AppState.currentState && AppState.currentState !== "active")) return;
        loading = true;
        try {
          const value = await ivrApi.list(tenantId, taskId);
          if (active)
            setSession(
              value.sessions.find(
                (s) =>
                  s.has_reply ||
                  !["draft", "cancelled", "unreachable", "expired", "closed"].includes(s.status)
              ) || value.sessions.find((s) => canReviewIvrAnswers(s.status)) || null
            );
        } catch {
          // Keep the invitation already displayed if a refresh fails.
        } finally {
          loading = false;
        }
      };
      void load();
      const timer = setInterval(() => void load(), 10000);
      const appState = AppState.addEventListener("change", (state) => {
        if (state === "active") void load();
      });
      return () => {
        active = false;
        clearInterval(timer);
        appState.remove();
      };
    }, [tenantId, taskId])
  );
  if (
    !isExpertConsultationEnabled ||
    !session ||
    session.task_id !== taskId ||
    (linkedSessionIds.includes(session.id) && !session.has_reply)
  )
    return null;
  const { has_reply: hasReply } = session;
  return (
    <>
      {session.has_reply_video && (
        <Pressable
          accessibilityRole="button"
          onPress={() => setVideoSessionId(session.id)}
          style={({ pressed }) => [
            styles.chatAction,
            styles.videoAction,
            { backgroundColor: pressed ? colors.surfaceMuted : colors.primaryLight },
          ]}
        >
          <Ionicons accessible={false} name="play-circle" size={28} color={colors.primary} />
          <Text style={[styles.chatActionText, styles.videoActionText, { color: colors.textPrimary }]}>
            {t("ivr.watchReplyVideo")}
          </Text>
        </Pressable>
      )}
      <DoctorIvrInvitation sessionId={session.id} status={session.status} hasReply={hasReply} />
      {hasReply && onAskDoctor && (
        <Pressable
          accessibilityRole="button"
          accessibilityHint={t("ivr.askDoctor")}
          onPress={onAskDoctor}
          style={({ pressed }) => [
            styles.chatAction,
            { backgroundColor: pressed ? colors.surfaceMuted : colors.primaryLight },
          ]}
        >
          <Ionicons accessible={false} name="chatbubble-ellipses-outline" size={20} color={colors.primary} />
          <Text style={[styles.chatActionText, { color: colors.textPrimary }]}>
            {t("ivr.followUpQuestion")}
          </Text>
        </Pressable>
      )}
      {session.has_reply_video && videoSessionId === session.id && (
        <IvrReplyVideoPlayer sessionId={session.id} onClose={() => setVideoSessionId(null)} />
      )}
    </>
  );
}

export function DoctorIvrInvitation({
  sessionId,
  status,
  hasReply = false,
  showReviewHint = false,
}: {
  sessionId: string;
  status?: string | null;
  hasReply?: boolean;
  showReviewHint?: boolean;
}) {
  const { t } = useTranslation("home");
  const { colors } = useThemeColors();
  const router = useGuardedRouter();
  const mounted = useRef(false);
  const opening = useRef(false);
  const [checked, setChecked] = useState<{
    id: string;
    status?: string | null;
    reason: NonNullable<ReturnType<typeof ivrInvitationUnavailable>>;
  } | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  if (!isExpertConsultationEnabled) return null;
  const canReview = canReviewIvrAnswers(status);
  const unavailable = hasReply || canReview
    ? null
    : (checked?.id === sessionId && checked.status === status ? checked.reason : ivrInvitationUnavailable(status));
  const title = unavailable
    ? t(`ivr.invitationStatus.${unavailable}`)
    : t(hasReply ? "ivr.result" : canReview ? "ivr.invitationStatus.answered" : "ivr.invitation");
  const reviewHint = canReview && !hasReply && showReviewHint ? t("ivr.waitDoctor") : undefined;
  const open = async () => {
    if (unavailable || opening.current) return;
    opening.current = true;
    try {
      let shouldStart = !hasReply && !canReview;
      if (shouldStart) {
        const session = await ivrApi.get(sessionId);
        if (!mounted.current) return;
        shouldStart = !hasDoctorIvrReply(session) && !canReviewIvrAnswers(session.status);
        if (shouldStart) {
          const expired = session.expires_at && Date.parse(session.expires_at) <= Date.now();
          const reason = ivrInvitationUnavailable(session.status) || (expired ? "expired" : null);
          if (reason) {
            if (reason === "preparing") showToast(t("ivr.preparing"), "info");
            else setChecked({ id: sessionId, status, reason });
            return;
          }
        }
      }
      router.push({
        pathname: "/doctor-interview/[sessionId]",
        params: { sessionId, ...(shouldStart ? { start: "1" } : {}) },
      });
    } catch {
      if (mounted.current) showToast(t("ivr.error"), "error");
    } finally {
      opening.current = false;
    }
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={canReview && !hasReply ? t("ivr.reviewAnswers") : title}
      accessibilityHint={reviewHint}
      accessibilityState={{ disabled: !!unavailable }}
      disabled={!!unavailable}
      onPress={unavailable ? undefined : () => void open()}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: pressed ? colors.primaryLight : "transparent",
        },
      ]}
    >
      <Image
        source={require("../../../assets/icon.png")}
        style={styles.brandMark}
        accessibilityIgnoresInvertColors
      />
      <View style={styles.content}>
        <Text
          style={[
            styles.title,
            { color: unavailable ? colors.textSecondary : colors.textPrimary },
          ]}
        >
          {title}
        </Text>
        {!unavailable && (
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            {t(hasReply ? "ivr.openResult" : canReview ? "ivr.reviewAnswers" : "ivr.answerQuestions")}
          </Text>
        )}
        {reviewHint && (
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            {reviewHint}
          </Text>
        )}
      </View>
      {!unavailable && <Ionicons name="chevron-forward" size={24} color={colors.primary} />}
    </Pressable>
  );
}
const styles = StyleSheet.create({
  chatAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    minHeight: 44,
  },
  chatActionText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600" },
  videoAction: { minHeight: 64 },
  videoActionText: { fontSize: 17, lineHeight: 23, fontWeight: "700" },
  card: {
    marginHorizontal: spacing.lg,
    marginVertical: spacing.sm,
    paddingVertical: spacing.lg,
    minHeight: 80,
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
  },
  content: { flex: 1 },
  title: { fontSize: 16, lineHeight: 23, fontWeight: "700" },
  hint: { fontSize: 14, lineHeight: 20, marginTop: spacing.xs },
  brandMark: { width: 44, height: 44, borderRadius: radius.md },
});
