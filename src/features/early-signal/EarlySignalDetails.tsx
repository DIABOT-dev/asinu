import { formatDisplayDateTime } from '@/lib/display-date';
import { LoadingIndicator } from "@/components/LoadingIndicator";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { ScaledText as Text } from "../../components/ScaledText";
import { useScaledFontSize } from "../../hooks/useScaledTypography";
import { useThemeColors } from "../../hooks/useThemeColors";
import type {
  EarlySignalAssessment,
  EarlySignalSeverity,
} from "./early-signal.api";

type Level = EarlySignalSeverity | "attention" | null;
type Props = {
  assessment: EarlySignalAssessment | null;
  level: Level;
  redFlag: boolean;
  summary?: string;
  signals: string[];
  loading: boolean;
  evaluating: boolean;
  loadFailed: boolean;
  onRetry: () => void;
  onEvaluate: () => void | Promise<void>;
};
const levels = {
  monitor: {
    labelKey: "earlyMonitor",
    icon: "leaf-outline",
    color: "#047857",
    tint: "#EAF7F1",
  },
  attention: {
    labelKey: "earlyAttention",
    icon: "alert-circle-outline",
    color: "#9A5B08",
    tint: "#FFF6E7",
  },
  see_doctor: {
    labelKey: "earlySeeDoctor",
    icon: "medical-outline",
    color: "#9A5B08",
    tint: "#FFF6E7",
  },
  urgent: {
    labelKey: "earlyUrgent",
    icon: "warning-outline",
    color: "#B42332",
    tint: "#FFF0F0",
  },
} as const;

function sentenceStart(value: string): string {
  return value.trim().replace(
    /^([\p{P}\s]*)(\p{L})/u,
    (_, prefix: string, letter: string) => prefix + letter.toLocaleUpperCase()
  );
}

export function EarlySignalDetails({
  assessment,
  level,
  redFlag,
  summary,
  signals,
  loading,
  evaluating,
  loadFailed,
  onRetry,
  onEvaluate,
}: Props) {
  const { t, i18n } = useTranslation("tree");
  const { colors, isDark } = useThemeColors();
  const { width } = useWindowDimensions();
  const bodySize = useScaledFontSize(15);
  const hasData = !!assessment || level !== null;
  const urgent = redFlag;
  const status = level ? levels[level] : null;
  const warningColor = isDark ? colors.danger : levels.urgent.color;
  const statusColor = isDark
    ? level === "urgent"
      ? colors.danger
      : level === "monitor"
      ? colors.primaryText
      : colors.warning
    : status?.color;
  const precaution = assessment?.is_red_flag === false;
  const usePriorityColumns = precaution && width >= Math.max(360, bodySize * 22);
  const urgentSigns = [
    ...new Set((assessment?.urgent_signs ?? []).map(sentenceStart)),
  ].filter(Boolean);
  const recorded = [...new Set(signals.map(sentenceStart))].filter(
    (signal) => signal && !urgentSigns.includes(signal)
  );
  const updated = formatDisplayDateTime(
    assessment?.created_at,
    i18n?.language?.startsWith("vi") ? "vi-VN" : "en-GB",
    { hour12: false },
  );
  const primary = (
    label: string,
    onPress: () => void | Promise<void>,
    testID: string
  ) => (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={loading || evaluating}
      accessibilityState={{ disabled: loading || evaluating, busy: evaluating }}
      onPress={onPress}
      style={[
        styles.primary,
        {
          backgroundColor: colors.primaryText,
          opacity: loading || evaluating ? 0.55 : 1,
        },
      ]}
    >
      {evaluating ? (
        <LoadingIndicator color="#F4FFFC" labelStyle={{ color: "#F4FFFC" }} />
      ) : (
        <Text style={styles.primaryText}>{label}</Text>
      )}
    </Pressable>
  );
  const retry = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("earlyRetry")}
      onPress={onRetry}
      disabled={loading || evaluating}
      style={[styles.retry, { borderColor: colors.border }]}
      testID="early-signal-retry"
    >
      <Ionicons name="refresh-outline" size={20} color={colors.primaryText} />
      <Text style={[styles.buttonText, { color: colors.primaryText }]}>
        {t("earlyRetry")}
      </Text>
    </Pressable>
  );
  const list = (items: string[], priority = false) => {
    if (!items.length) return null;
    const columns = priority && usePriorityColumns;
    return (
      <View
        style={styles.section}
        testID={priority ? "early-signal-urgent-signs" : "early-signal-recorded-signs"}
      >
        <View style={styles.sectionHeading}>
          {priority ? (
            <Ionicons name="warning-outline" size={24} color={warningColor} accessible={false} />
          ) : (
            <MaterialCommunityIcons
              name="clipboard-list-outline"
              size={24}
              color={colors.primaryText}
              accessible={false}
            />
          )}
          <Text
            accessibilityRole="header"
            style={[
              styles.sectionTitle,
              styles.signalText,
              { color: priority ? warningColor : colors.textPrimary },
            ]}
          >
            {t(priority ? "earlyUrgentSignals" : "earlyRecordedSignals")}
            {priority && precaution && (
              <Text style={[styles.sectionNote, { color: colors.textSecondary }]}>
                {` ${t("earlyPrecautionNote")}`}
              </Text>
            )}
          </Text>
        </View>
        <View style={columns && styles.signalGrid}>
          {items.map((item) => (
            <View
              key={item}
              style={[
                styles.signal,
                priority && styles.prioritySignal,
                columns && styles.halfSignal,
              ]}
            >
              <View style={styles.signalIcon}>
                <Ionicons
                  name={priority ? "warning-outline" : "checkmark-circle-outline"}
                  size={priority ? 18 : 24}
                  color={priority ? warningColor : colors.primaryText}
                  accessible={false}
                />
              </View>
              <Text selectable style={[styles.body, styles.signalText, { color: colors.textPrimary }]}>
                {item}
              </Text>
            </View>
          ))}
        </View>
      </View>
    );
  };

  if (!hasData && loading)
    return (
      <View
        testID="early-signal-loading"
        style={styles.content}
        accessibilityRole="progressbar"
        accessibilityLabel={t("earlyLoading")}
      >
        <View
          style={[
            styles.skeleton,
            { height: 80, backgroundColor: colors.surfaceMuted },
          ]}
        />
        <View
          style={[
            styles.skeleton,
            { height: 24, width: "60%", backgroundColor: colors.surfaceMuted },
          ]}
        />
        <View
          style={[
            styles.skeleton,
            { height: 56, backgroundColor: colors.surfaceMuted },
          ]}
        />
        <Text style={[styles.caption, { color: colors.textSecondary }]}>
          {t("earlyLoading")}
        </Text>
      </View>
    );
  if (!hasData && loadFailed)
    return (
      <View testID="early-signal-load-error" style={styles.empty}>
        <Ionicons
          name="cloud-offline-outline"
          size={32}
          color={colors.textSecondary}
        />
        <Text
          accessibilityRole="header"
          style={[styles.sectionTitle, { color: colors.textPrimary }]}
        >
          {t("earlyErrorTitle")}
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          {t("earlyErrorBody")}
        </Text>
        {retry}
      </View>
    );
  if (!hasData)
    return (
      <View testID="early-signal-empty" style={styles.empty}>
        <Ionicons name="pulse-outline" size={32} color={colors.primaryText} />
        <Text
          accessibilityRole="header"
          style={[styles.sectionTitle, { color: colors.textPrimary }]}
        >
          {t("earlyNoAssessment")}
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          {t("earlyEmpty")}
        </Text>
        {primary(t("earlyEvaluate"), onEvaluate, "early-signal-evaluate")}
      </View>
    );

  return (
    <View testID="early-signal-details" style={styles.content}>
      {updated && (
        <View style={styles.noteRow}>
          <Ionicons name="time-outline" size={19} color={colors.textSecondary} accessible={false} />
          <Text style={[styles.caption, styles.signalText, { color: colors.textSecondary }]}>
            {t("earlyUpdatedAt", { time: updated })}
          </Text>
        </View>
      )}
      {status && (
        <View
          style={[
            styles.status,
            { backgroundColor: isDark ? colors.surfaceMuted : status.tint },
          ]}
          accessibilityRole={urgent ? "alert" : undefined}
        >
          <View style={styles.statusHeading}>
            <Ionicons name={status.icon} size={28} color={statusColor} accessible={false} />
            <View style={styles.statusCopy}>
              <Text style={[styles.caption, { color: colors.textSecondary }]}>
                {t("earlyLevelHeading")}
              </Text>
              <Text
                accessibilityRole="header"
                testID="early-signal-level"
                style={[styles.level, { color: statusColor }]}
              >
                {t(redFlag ? "earlyRedFlagTitle" : status.labelKey)}
              </Text>
            </View>
          </View>
          {!!summary && (
            <Text
              selectable
              style={[styles.body, { color: colors.textPrimary }]}
            >
              {sentenceStart(summary)}
            </Text>
          )}
        </View>
      )}
      {list(urgentSigns, true)}
      {list(recorded)}
      {!!assessment?.suggested_specialty && (
        <View style={styles.section} testID="early-signal-next-step">
          <Text
            accessibilityRole="header"
            style={[styles.sectionTitle, { color: colors.textPrimary }]}
          >
            {t("earlyNextStep")}
          </Text>
          <View style={styles.specialty}>
            <Ionicons
              name="medical-outline"
              size={22}
              color={colors.primaryText}
            />
            <Text
              selectable
              style={[
                styles.body,
                styles.signalText,
                { color: colors.textPrimary },
              ]}
            >
              {t("earlySpecialty", {
                specialty: assessment.suggested_specialty,
              })}
            </Text>
          </View>
        </View>
      )}
      {assessment?.is_red_flag && (
        <View style={styles.family} testID="early-signal-family-status">
          <Ionicons
            name={
              assessment.family_notified_at
                ? "checkmark-circle-outline"
                : "information-circle-outline"
            }
            size={22}
            color={
              assessment.family_notified_at
                ? colors.primaryText
                : colors.textSecondary
            }
          />
          <Text
            style={[
              styles.body,
              styles.signalText,
              { color: colors.textPrimary },
            ]}
          >
            {t(
              assessment.family_notified_at
                ? "earlyFamilySent"
                : "earlyFamilyUnavailable"
            )}
          </Text>
        </View>
      )}
      {loadFailed && (
        <View style={styles.section}>
          <Text
            accessibilityRole="alert"
            style={[styles.body, { color: colors.textSecondary }]}
          >
            {t("earlyRefreshError")}
          </Text>
          {retry}
        </View>
      )}
      {!assessment &&
        !loading &&
        !loadFailed &&
        primary(t("earlyEvaluate"), onEvaluate, "early-signal-evaluate")}
      {!!assessment?.disclaimer && (
        <View style={styles.noteRow}>
          <Ionicons name="information-circle-outline" size={19} color={colors.textSecondary} accessible={false} />
          <Text style={[styles.caption, styles.signalText, { color: colors.textSecondary }]}>
            {sentenceStart(assessment.disclaimer)}
          </Text>
        </View>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  content: { gap: 18 },
  status: { paddingHorizontal: 16, paddingVertical: 14, borderRadius: 15, gap: 8 },
  statusHeading: { flexDirection: "row", alignItems: "center", gap: 12 },
  statusCopy: { flex: 1, minWidth: 0, gap: 3 },
  level: { fontSize: 20, fontWeight: "700" },
  body: { fontSize: 15, lineHeight: 24 },
  caption: { fontSize: 13, lineHeight: 20 },
  noteRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  section: { gap: 6 },
  sectionHeading: { flexDirection: "row", alignItems: "center", gap: 9 },
  sectionTitle: {
    fontSize: 17,
    fontWeight: "700",
    lineHeight: 25,
  },
  sectionNote: { fontSize: 14, fontWeight: "400" },
  signalGrid: { flexDirection: "row", flexWrap: "wrap" },
  signal: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 7,
  },
  prioritySignal: { paddingVertical: 4, gap: 8 },
  halfSignal: { width: "50%", paddingRight: 8 },
  signalIcon: { width: 28, alignItems: "center" },
  signalText: { flex: 1, minWidth: 0 },
  specialty: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 8,
  },
  family: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  primary: {
    minHeight: 50,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryText: {
    color: "#F4FFFC",
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  retry: {
    alignSelf: "flex-start",
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  buttonText: { fontSize: 15, fontWeight: "600" },
  empty: { gap: 14, paddingVertical: 8 },
  skeleton: { borderRadius: 12 },
});
