import type { ComponentProps, ReactNode } from "react";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ScaledText as Text } from "../../components/ScaledText";
import { useThemeColors } from "../../hooks/useThemeColors";
import { env } from "../../lib/env";
import { MedicationPhotoPreview } from "./MedicationPhotoPreview";
import type { MedDose, MedItem } from "./v21.api";

type IconName = ComponentProps<typeof Ionicons>["name"];

export function MedicationCallLayout({
  title,
  time,
  status,
  doseState,
  children,
  footer,
  busy,
  onBack,
  audioPhase,
  audioEnabled,
  onReplay,
  onStop,
}: {
  title: string;
  time?: string;
  status?: string;
  doseState?: MedDose["state"];
  children: ReactNode;
  footer?: ReactNode;
  busy: boolean;
  onBack: () => void;
  audioPhase: string;
  audioEnabled: boolean;
  onReplay: () => void;
  onStop: () => void;
}) {
  const { colors, categoryColors } = useThemeColors(),
    insets = useSafeAreaInsets(),
    { t } = useTranslation("v21");
  const speaking = ["loading", "playing"].includes(audioPhase);
  const statusColor =
    doseState === "TAKEN" || doseState === "CALLING"
      ? colors.primaryText
      : colors.textSecondary;
  const statusIcon =
    doseState === "TAKEN"
      ? "checkmark-circle-outline"
      : doseState === "CALLING"
        ? "notifications-outline"
        : "time-outline";
  return (
    <View
      style={[
        s.root,
        { backgroundColor: colors.background, paddingTop: insets.top },
      ]}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <View style={s.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("back")}
          disabled={busy}
          accessibilityState={{ disabled: busy }}
          onPress={onBack}
          style={({ pressed }) => [
            s.iconButton,
            {
              backgroundColor: pressed ? colors.surfaceMuted : colors.surface,
              borderColor: colors.border,
              opacity: busy ? 0.45 : 1,
            },
          ]}
        >
          <Ionicons name="arrow-back" size={23} color={colors.textPrimary} />
        </Pressable>
        <Text
          accessibilityRole="header"
          style={[s.headerTitle, { color: colors.textPrimary }]}
        >
          {title}
        </Text>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          s.content,
          { paddingBottom: footer ? 24 : Math.max(insets.bottom, 24) },
        ]}
      >
        {status && (
          <View
            style={[s.hero, { backgroundColor: categoryColors.medicationBg }]}
          >
            <View style={s.heroTop}>
              <View style={s.copy}>
                {time && (
                  <>
                    <Text style={[s.caption, { color: colors.textSecondary }]}>
                      {t("medicationDoseTime")}
                    </Text>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={[s.time, { color: colors.textPrimary }]}
                    >
                      {time.slice(0, 5)}
                    </Text>
                  </>
                )}
              </View>
              <View style={[s.heroIcon, { backgroundColor: colors.surface }]}>
                <MaterialCommunityIcons
                  accessible={false}
                  name="pill"
                  size={30}
                  color={colors.primaryText}
                />
              </View>
            </View>
            <View style={[s.statusPill, { backgroundColor: colors.surface }]}>
              <Ionicons
                accessible={false}
                name={statusIcon}
                size={16}
                color={statusColor}
              />
              <Text
                accessibilityLiveRegion="polite"
                style={[s.status, { color: statusColor }]}
              >
                {status}
              </Text>
            </View>
          </View>
        )}
        {audioEnabled && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(
              speaking ? "medicationAudioStop" : "medicationAudioReplay",
            )}
            disabled={busy}
            accessibilityState={{ disabled: busy }}
            onPress={speaking ? onStop : onReplay}
            style={({ pressed }) => [
              s.audio,
              {
                backgroundColor: pressed ? colors.surfaceMuted : colors.surface,
                borderColor: colors.border,
                opacity: busy ? 0.45 : 1,
              },
            ]}
          >
            {audioPhase === "loading" ? (
              <LoadingIndicator style={s.copy} color={colors.primaryText}
                label={t("medicationAudioLoading")} labelStyle={s.caption} />
            ) : (
              <>
                <Ionicons name="volume-high-outline" size={23} color={colors.primaryText} />
                <Text style={[s.caption, s.copy, { color: colors.textSecondary }]}>
                  {t(
                    audioPhase === "error"
                      ? "medicationAudioUnavailable"
                      : speaking
                        ? "medicationAudioPlaying"
                        : "medicationAudioReplay",
                  )}
                </Text>
              </>
            )}
            <Ionicons
              name={speaking ? "stop-circle-outline" : "play-circle-outline"}
              size={27}
              color={colors.primaryText}
            />
          </Pressable>
        )}
        <View style={s.body}>{children}</View>
      </ScrollView>
      {footer && (
        <View
          style={[
            s.footer,
            {
              backgroundColor: colors.background,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          <View style={s.footerContent}>{footer}</View>
        </View>
      )}
    </View>
  );
}
export function Heading({ children }: { children: ReactNode }) {
  const { colors } = useThemeColors();
  return (
    <Text
      accessibilityRole="header"
      style={[s.heading, { color: colors.textPrimary }]}
    >
      {children}
    </Text>
  );
}
export function Note({ children }: { children: ReactNode }) {
  const { colors } = useThemeColors();
  return (
    <Text style={[s.note, { color: colors.textSecondary }]}>{children}</Text>
  );
}
export function Action({
  label,
  onPress,
  disabled = false,
  secondary = false,
  number,
  icon,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  number?: number;
  icon?: IconName;
}) {
  const { colors } = useThemeColors();
  const color = secondary ? colors.primaryText : colors.surface;
  const numbered = number !== undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.action,
        numbered && s.numberedAction,
        {
          backgroundColor: secondary ? colors.primaryLight : colors.primaryText,
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {numbered && (
        <View accessible={false} style={[s.number, { borderColor: color }]}>
          <Text style={[s.numberText, { color }]}>{number}</Text>
        </View>
      )}
      {icon && <Ionicons name={icon} size={20} color={color} />}
      <Text
        style={[s.actionLabel, numbered && s.numberedActionLabel, { color }]}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function MedicationItemsToggle({
  label,
  expanded,
  onPress,
  disabled,
  children,
}: {
  label: string;
  expanded: boolean;
  onPress: () => void;
  disabled: boolean;
  children?: ReactNode;
}) {
  const { colors } = useThemeColors();
  return (
    <View
      style={[
        s.items,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-expanded={expanded}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          s.itemsToggle,
          pressed && { backgroundColor: colors.surfaceMuted },
          disabled && s.disabled,
        ]}
      >
        <View style={[s.listIcon, { backgroundColor: colors.primaryLight }]}>
          <Ionicons name="list-outline" size={21} color={colors.primaryText} />
        </View>
        <Text style={[s.itemName, s.copy, { color: colors.textPrimary }]}>
          {label}
        </Text>
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={19}
          color={colors.textSecondary}
        />
      </Pressable>
      {expanded && (
        <View style={[s.itemsList, { borderColor: colors.border }]}>
          {children}
        </View>
      )}
    </View>
  );
}
export function MedicationDoseItem({ item }: { item: MedItem }) {
  const { colors } = useThemeColors(),
    { t } = useTranslation("v21");
  return (
    <View style={s.item}>
      {item.photoUrl && (
        <MedicationPhotoPreview
          compact
          uri={
            item.photoUrl.startsWith("/")
              ? env.apiBaseUrl + item.photoUrl
              : item.photoUrl
          }
          label={item.display_name}
        />
      )}
      <View style={s.copy}>
        <Text style={[s.itemName, { color: colors.textPrimary }]}>
          {item.display_name}
        </Text>
        <Text style={[s.caption, { color: colors.textSecondary }]}>
          {t(item.kind)}
        </Text>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 10,
    maxWidth: 600,
    width: "100%",
    alignSelf: "center",
  },
  headerTitle: { flex: 1, fontSize: 20, lineHeight: 28, fontWeight: "700" },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    maxWidth: 600,
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: 20,
    paddingTop: 14,
    gap: 16,
  },
  hero: {
    paddingHorizontal: 20,
    paddingVertical: 18,
    gap: 10,
    borderRadius: 24,
  },
  heroTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  heroIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, minWidth: 0 },
  time: {
    fontSize: 42,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  caption: { fontSize: 14, lineHeight: 21 },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  status: { flexShrink: 1, fontSize: 13, lineHeight: 19, fontWeight: "600" },
  audio: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    minHeight: 52,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  body: { gap: 10, paddingTop: 5 },
  heading: { fontSize: 22, lineHeight: 30, fontWeight: "700" },
  note: { fontSize: 15, lineHeight: 23 },
  footer: {
    borderTopWidth: 1,
    paddingTop: 12,
  },
  footerContent: {
    maxWidth: 600,
    width: "100%",
    alignSelf: "center",
    paddingHorizontal: 20,
  },
  action: {
    minHeight: 56,
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  numberedAction: { justifyContent: "flex-start" },
  actionLabel: {
    flexShrink: 1,
    textAlign: "center",
    fontSize: 16,
    lineHeight: 24,
    fontWeight: "700",
  },
  numberedActionLabel: { flex: 1, textAlign: "left" },
  number: {
    width: 32,
    minHeight: 32,
    flexShrink: 0,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  numberText: {
    fontSize: 15,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  items: {
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 18,
    overflow: "hidden",
  },
  itemsToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 62,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  listIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  itemsList: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  item: {
    flexDirection: "row",
    gap: 14,
    alignItems: "center",
    paddingVertical: 8,
  },
  itemName: { fontSize: 16, lineHeight: 24, fontWeight: "600" },
  disabled: { opacity: 0.45 },
});
