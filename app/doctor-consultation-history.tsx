import { formatDisplayDateTime } from '@/lib/display-date';
import { Ionicons } from "@expo/vector-icons";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FeatureLoadingScreen, useFeatureLoading } from "@/components/state/FeatureLoadingScreen";
import {
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppActionSheetModal, type AppActionSheetAction } from "../src/components/AppActionSheetModal";
import { LabeledRefreshControl } from "../src/components/LabeledRefreshControl";
import { ScaledText as Text } from "../src/components/ScaledText";
import { Screen } from "../src/components/Screen";
import { ScreenBackButton } from "../src/components/ScreenHeaderButton";
import {
  isFollowUpOpen,
  listConsultationTasks,
  type ConsultationHistoryFilters,
  type ConsultationTask,
} from "../src/features/doctor-consultation/consultation-tasks";
import { consultationStatusAppearance } from "../src/features/doctor-consultation/consultation-status-appearance";
import { useThemeColors } from "../src/hooks/useThemeColors";
import { useGuardedRouter as useRouter } from "../src/hooks/useGuardedRouter";
import { env } from "../src/lib/env";
import { radius, shadows, spacing, typography } from "../src/styles";

const asinuConsultation = require("../assets/images/doctor-consultation/asinu-consultation.webp");

const TERMINAL_STATUSES = new Set([
  "completed",
  "cancelled",
  "expired",
  "failed",
  "emergency_referred",
  "forwarded",
]);

const statusFilters = [
  { value: undefined, labelKey: "doctorConsultationHistoryAnyStatus" },
  { value: "active", labelKey: "doctorConsultationHistoryActive" },
  { value: "completed", labelKey: "doctorConsultationHistoryCompleted" },
  { value: "expired", labelKey: "doctorConsultationHistoryExpiredBadge" },
  { value: "cancelled", labelKey: "doctorConsultationHistoryCancelled" },
] as const;

const periodFilters = [
  { value: undefined, labelKey: "doctorConsultationHistoryAnyPeriod" },
  { value: 7, labelKey: "doctorConsultationHistoryLast7Days" },
  { value: 30, labelKey: "doctorConsultationHistoryLast30Days" },
  { value: 90, labelKey: "doctorConsultationHistoryLast90Days" },
] as const;

const statusKey = (status?: string | null) => {
  if (status === "accepted") return "doctorConsultationStatus_assigned";
  if (status === "started") return "doctorConsultationStatus_in_progress";
  return status
    ? `doctorConsultationStatus_${status}`
    : "doctorConsultationWaiting";
};

const previewText = (
  task: ConsultationTask,
  attachmentLabel: string,
  voiceLabel: string
) => {
  const summary = task.summary?.trim();
  if (summary) {
    // The request separates the patient's description from screening with a blank line.
    const [description, screening] = summary.split(/\r?\n[ \t]*\r?\n/, 2);
    return (screening ? description : description?.split(/\r?\n/, 1)[0])?.replace(/\s+/g, " ");
  }
  if (task.latest_sender_type !== "patient") return null;
  const message = task.latest_message?.trim();
  if (message?.startsWith("[ASINU_ATTACHMENT]")) return attachmentLabel;
  if (message?.startsWith("[ASINU_VOICE]")) return voiceLabel;
  return message;
};

export default function DoctorConsultationHistoryScreen() {
  const router = useRouter();
  const { t: tHome, i18n } = useTranslation("home");
  const { t: tSettings } = useTranslation("settings");
  const { t: tCommon } = useTranslation("common");
  const { colors, isDark } = useThemeColors();
  const insets = useSafeAreaInsets();
  const [tasks, setTasks] = useState<ConsultationTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [filters, setFilters] = useState<ConsultationHistoryFilters>({});
  const [picker, setPicker] = useState<"status" | "days" | null>(null);
  const historyRequest = useRef<AbortController | null>(null);

  const styles = useMemo(() => createStyles(colors), [colors]);
  const orderedTasks = useMemo(() => {
    const ongoing = tasks.filter(
      (task) => !TERMINAL_STATUSES.has(task.status || "queued")
    );
    const closed = tasks.filter(
      (task) => TERMINAL_STATUSES.has(task.status || "queued")
    );
    return [...ongoing, ...closed];
  }, [tasks]);

  const showLoading = useFeatureLoading(loading && orderedTasks.length === 0);

  const loadHistory = useCallback(async () => {
    historyRequest.current?.abort();
    const request = new AbortController();
    historyRequest.current = request;
    setLoading(true);
    setError(false);
    try {
      const result = await listConsultationTasks(request.signal, filters);
      if (!request.signal.aborted) setTasks(result);
    } catch {
      if (!request.signal.aborted) {
        setTasks([]);
        setError(true);
      }
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [filters]);

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
      return () => historyRequest.current?.abort();
    }, [loadHistory])
  );

  const applyFilters = (next: ConsultationHistoryFilters) => {
    if (next.status === filters.status && next.days === filters.days) return;
    historyRequest.current?.abort();
    setTasks([]);
    setLoading(true);
    setError(false);
    setFilters(next);
  };
  const filterButtons = [
    {
      key: "status",
      selected: filters.status !== undefined,
      title: tSettings("doctorConsultationHistoryFilterStatus"),
      labelKey: statusFilters.find((option) => option.value === filters.status)?.labelKey,
    },
    {
      key: "days",
      selected: filters.days !== undefined,
      title: tSettings("doctorConsultationHistoryFilterPeriod"),
      labelKey: periodFilters.find((option) => option.value === filters.days)?.labelKey,
    },
  ] as const;
  const activePicker = filterButtons.find((button) => button.key === picker);
  const pickerOptions = {
    status: statusFilters.map(({ value, labelKey }) => ({
      labelKey,
      selected: value === filters.status,
      onPress: () => applyFilters({ ...filters, status: value }),
    })),
    days: periodFilters.map(({ value, labelKey }) => ({
      labelKey,
      selected: value === filters.days,
      onPress: () => applyFilters({ ...filters, days: value }),
    })),
  };
  const filterActions: AppActionSheetAction[] = picker
    ? pickerOptions[picker].map(({ labelKey, selected, onPress }) => ({
      key: labelKey,
      label: tSettings(labelKey),
      selected,
      icon: selected ? "checkmark-circle" : "ellipse-outline",
      onPress,
    }))
    : [];

  const renderTask = useCallback(
    ({ item }: { item: ConsultationTask }) => {
      const status = item.status || "queued";
      const followup = isFollowUpOpen(item)
        ? tSettings("doctorConsultationHistoryFollowup")
        : null;
      const active = !TERMINAL_STATUSES.has(status) || Boolean(followup);
      const urgent = status === "emergency_referred";
      const retryLabel = item.paid_retry
        ? tSettings("doctorConsultationHistoryReplacementBadge")
        : item.paid_retry_waiting ? tSettings("doctorConsultationHistoryReplacementWaitingBadge") : null;
      const appearance = consultationStatusAppearance(item.paid_retry ? "replaced" : status, isDark);
      const title = tSettings("doctorConsultationHistoryCardTitle");
      const statusLabel = retryLabel ?? tHome(statusKey(item.status), {
        defaultValue: tHome("doctorConsultationStatusUnknown"),
      });
      const badgeLabel = !retryLabel && status === "expired"
        ? tSettings("doctorConsultationHistoryExpiredBadge")
        : statusLabel;
      const locale = (i18n.resolvedLanguage ?? i18n.language).startsWith("en") ? "en-US" : "vi-VN";
      const date = formatDisplayDateTime(item.created_at, locale);
      const preview = previewText(
        item,
        tHome("doctorConsultationReplyAttachment"),
        tHome("doctorConsultationVoiceMessage")
      );
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[title, preview, statusLabel, date, followup]
            .filter(Boolean)
            .join(", ")}
          onPress={() =>
            router.push({
              pathname: "/doctor-consultation/[taskId]",
              params: {
                taskId: item.task_id,
                tenantId: item.tenant_id || env.doctorTenantId,
              },
            } as never)
          }
          style={({ pressed }) => [styles.taskCard, pressed && styles.pressed]}
        >
          <View style={styles.taskContent}>
            <Image
              source={asinuConsultation}
              style={styles.taskIcon}
              resizeMode="contain"
              accessible={false}
            />
            <View style={styles.taskBody}>
              <Text numberOfLines={2} style={styles.taskTitle}>
                {title}
              </Text>
              {preview ? (
                <Text numberOfLines={2} style={styles.taskPreview}>
                  {preview}
                </Text>
              ) : null}
            </View>
          </View>
          <View style={styles.taskMetaRow}>
            {date ? (
              <View style={styles.taskDateGroup}>
                <Ionicons
                  name="time-outline"
                  size={16}
                  color={colors.textSecondary}
                  accessible={false}
                />
                <Text style={styles.taskDate}>{date}</Text>
              </View>
            ) : null}
            <View
              style={[
                styles.status,
                active && styles.statusActive,
                urgent && styles.statusUrgent,
                appearance && [styles.statusEmphasized, appearance.surface],
              ]}
            >
              {appearance && (
                <Ionicons name={appearance.icon} size={15} color={appearance.color} accessible={false} />
              )}
              <Text
                style={[
                  styles.statusText,
                  active && styles.statusTextActive,
                  urgent && styles.statusTextUrgent,
                  appearance && { color: appearance.color, fontWeight: "700" },
                ]}
              >
                {badgeLabel}
              </Text>
            </View>
          </View>
          {followup ? <Text style={styles.followup}>{followup}</Text> : null}
        </Pressable>
      );
    },
    [
      colors,
      i18n.language,
      i18n.resolvedLanguage,
      isDark,
      router,
      styles,
      tHome,
      tSettings,
    ]
  );

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.page, { paddingTop: insets.top + 8 }]}>
        <View style={styles.header}>
          <ScreenBackButton
            onPress={() =>
              router.canGoBack()
                ? router.back()
                : router.replace("/(tabs)/profile")
            }
            accessibilityLabel={tCommon("back")}
            style={styles.backButton}
            iconColor={colors.primaryText}
          />
          <Text accessibilityRole="header" style={styles.headerTitle}>
            {tSettings("doctorConsultationHistory")}
          </Text>
          <View pointerEvents="none" style={styles.headerSpacer} />
        </View>

        <View style={styles.filters}>
          {filterButtons.map(({ key, selected, title, labelKey }) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={selected && labelKey ? [title, tSettings(labelKey)].join(", ") : title}
              onPress={() => setPicker(key)}
              style={({ pressed }) => [
                styles.filterButton,
                selected && styles.filterButtonSelected,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons
                name={key === "status" ? "options-outline" : "calendar-outline"}
                size={18}
                color={colors.primaryText}
                accessible={false}
              />
              <Text style={styles.filterText}>{selected && labelKey ? tSettings(labelKey) : title}</Text>
              <Ionicons name="chevron-down" size={16} color={colors.primaryText} accessible={false} />
            </Pressable>
          ))}
        </View>

        <FlatList
          data={showLoading ? [] : orderedTasks}
          keyExtractor={(item) => item.task_id}
          renderItem={renderTask}
          ItemSeparatorComponent={<View style={styles.taskSeparator} />}
          contentContainerStyle={[
            styles.listContent,
            showLoading && { flexGrow: 1 },
            { paddingBottom: insets.bottom + 24 },
          ]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <LabeledRefreshControl
              refreshing={loading && orderedTasks.length > 0}
              onRefresh={() => void loadHistory()}
            />
          }
          ListEmptyComponent={
            showLoading ? (
              <FeatureLoadingScreen />
            ) : error ? (
              <View style={styles.state}>
                <View style={styles.stateIcon}>
                  <Ionicons
                    name="cloud-offline-outline"
                    size={26}
                    color={colors.primaryText}
                    accessible={false}
                  />
                </View>
                <Text style={styles.stateText}>
                  {tHome("doctorConsultationThreadError")}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={tCommon("retry")}
                  style={styles.retry}
                  onPress={() => void loadHistory()}
                >
                  <Text style={styles.retryText}>{tCommon("retry")}</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.state}>
                <View style={styles.stateIcon}>
                  <Ionicons
                    name="chatbubbles-outline"
                    size={26}
                    color={colors.primaryText}
                    accessible={false}
                  />
                </View>
                <Text style={styles.stateTitle}>
                  {tSettings(filters.status || filters.days
                    ? "doctorConsultationHistoryNoMatches"
                    : "doctorConsultationHistoryEmpty")}
                </Text>
              </View>
            )
          }
        />
        {activePicker && (
          <AppActionSheetModal
            visible
            title={activePicker.title}
            cancelLabel={tCommon("cancel")}
            actions={filterActions}
            onDismiss={() => setPicker(null)}
          />
        )}
      </View>
    </Screen>
  );
}

function createStyles(colors: ReturnType<typeof useThemeColors>["colors"]) {
  const textSize = typography.size;
  return StyleSheet.create({
    page: { flex: 1 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      minHeight: 44,
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.md,
    },
    backButton: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
    },
    headerSpacer: { width: 44 },
    headerTitle: {
      color: colors.textPrimary,
      flex: 1,
      fontSize: textSize.lg,
      fontWeight: "700",
      textAlign: "center",
    },
    listContent: {
      paddingHorizontal: spacing.xl,
    },
    filters: {
      flexDirection: "row",
      gap: spacing.sm,
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.md,
    },
    filterButton: {
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      flex: 1,
      gap: spacing.xs,
      minHeight: 44,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.lg,
    },
    filterButtonSelected: { backgroundColor: colors.primaryLight, borderColor: colors.primary },
    filterText: {
      flexShrink: 1,
      color: colors.primaryText,
      fontSize: textSize.sm,
      fontWeight: "600",
    },
    taskSeparator: { height: spacing.md },
    taskCard: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.xl,
      gap: spacing.sm,
      padding: spacing.md,
      ...shadows.sm,
    },
    taskContent: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
    },
    taskIcon: {
      width: 36,
      height: 36,
      alignSelf: "flex-start",
    },
    followup: {
      color: colors.primaryText,
      fontSize: textSize.xs,
      fontWeight: "600",
    },
    taskBody: { flex: 1, minWidth: 0 },
    taskTitle: {
      color: colors.textPrimary,
      fontSize: textSize.md,
      fontWeight: "700",
    },
    taskPreview: {
      color: colors.textSecondary,
      fontSize: textSize.sm,
      marginTop: spacing.xs,
    },
    taskMetaRow: {
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.sm,
    },
    taskDateGroup: {
      flexDirection: "row",
      alignItems: "center",
      maxWidth: "100%",
      paddingVertical: spacing.xs,
      gap: spacing.xs,
    },
    taskDate: {
      color: colors.textSecondary,
      flexShrink: 1,
      fontSize: textSize.xs,
      fontVariant: ["tabular-nums"],
    },
    status: {
      alignItems: "center",
      flexDirection: "row",
      flexShrink: 1,
      minWidth: 0,
      marginStart: "auto",
      gap: spacing.xs,
      borderRadius: radius.full,
      backgroundColor: colors.surfaceMuted,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    statusActive: {
      backgroundColor: colors.primaryLight,
    },
    statusUrgent: {
      backgroundColor: colors.surface,
      borderColor: colors.danger,
      borderWidth: StyleSheet.hairlineWidth,
    },
    statusEmphasized: {
      borderWidth: 1,
    },
    statusText: {
      flexShrink: 1,
      color: colors.textSecondary,
      fontSize: textSize.xs,
      fontWeight: "600",
    },
    statusTextActive: {
      color: colors.primaryText,
    },
    statusTextUrgent: {
      color: colors.danger,
    },
    pressed: { backgroundColor: colors.surfaceMuted },
    state: {
      alignItems: "center",
      gap: spacing.md,
      marginTop: spacing.xl,
      padding: spacing.xxl,
      borderRadius: radius.xl,
      borderColor: colors.border,
      borderWidth: 1,
      backgroundColor: colors.surface,
    },
    stateIcon: {
      width: 56,
      height: 56,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.lg,
      backgroundColor: colors.primaryLight,
    },
    stateTitle: {
      color: colors.textPrimary,
      fontSize: textSize.md,
      fontWeight: "700",
      textAlign: "center",
    },
    stateText: {
      color: colors.textSecondary,
      fontSize: textSize.sm,
      textAlign: "center",
    },
    retry: {
      backgroundColor: colors.primaryLight,
      borderRadius: radius.md,
      minHeight: 44,
      justifyContent: "center",
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.sm,
    },
    retryText: {
      color: colors.primaryText,
      fontSize: textSize.sm,
      fontWeight: "700",
    },
  });
}
