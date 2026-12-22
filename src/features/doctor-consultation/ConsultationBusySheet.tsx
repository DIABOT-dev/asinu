import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { QueuedModal } from "../../components/QueuedModal";
import { ScaledText as Text } from "../../components/ScaledText";
import { useThemeColors } from "../../hooks/useThemeColors";

const blurAvailable = Platform.OS === "web" ||
  (Platform.OS === "ios" && !!requireOptionalNativeModule("ExpoBlur"));

export function ConsultationBusySheet({
  onClose,
  onFindDoctor,
}: {
  onClose: () => void;
  onFindDoctor: () => void | Promise<void>;
}) {
  const { t } = useTranslation("home");
  const { bottom } = useSafeAreaInsets();
  const { colors, isDark } = useThemeColors();
  const accent = isDark ? colors.primaryText : "#007c79";
  const primaryText = isDark ? colors.background : "#ffffff";
  const titleColor = isDark ? colors.textPrimary : "#0d363b";
  const backdropColor = blurAvailable && !isDark ? "rgba(21, 36, 43, 0.43)" : colors.overlay;

  return (
    <QueuedModal transparent animationType="slide" statusBarTranslucent interruptible onRequestClose={onClose}>
      <View style={styles.root}>
        {blurAvailable && (
          <BlurView
            pointerEvents="none"
            intensity={35}
            tint={isDark ? "dark" : "light"}
            style={StyleSheet.absoluteFill}
          />
        )}
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: backdropColor }]}
          accessible={false}
          importantForAccessibility="no"
          onPress={onClose}
        />
        <View
          testID="consultation-busy-sheet"
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: Math.max(bottom, 16) }]}
        >
          <View style={[styles.handle, { backgroundColor: isDark ? colors.textSecondary : "#cdd1d2" }]} />
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            bounces={false}
          >
            <View style={styles.header}>
              <MaterialCommunityIcons
                name="clock-alert-outline"
                size={34}
                color={isDark ? colors.warning : "#c47c20"}
                accessible={false}
              />
              <Text accessibilityRole="header" style={[styles.title, { color: titleColor }]}>
                {t("doctorConsultationBusyTitle")}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("doctorConsultationBusyDismiss")}
                onPress={onClose}
                style={styles.close}
              >
                <Ionicons name="close" size={26} color={colors.textSecondary} accessible={false} />
              </Pressable>
            </View>
            <Text style={[styles.message, { color: isDark ? colors.textSecondary : "#46494c" }]}>
              {t("doctorConsultationBusyMessage")}
            </Text>
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("doctorConsultationContinueFindingDoctor")}
                style={({ pressed }) => [
                  styles.button,
                  { backgroundColor: accent },
                  pressed && styles.pressed,
                ]}
                onPress={() => {
                  onClose();
                  void onFindDoctor();
                }}
              >
                <MaterialCommunityIcons name="account-search-outline" size={28} color={primaryText} accessible={false} />
                <Text style={[styles.buttonText, { color: primaryText }]}>
                  {t("doctorConsultationContinueFindingDoctor")}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("doctorConsultationKeepWaiting")}
                style={({ pressed }) => [
                  styles.button,
                  styles.outline,
                  { borderColor: isDark ? colors.border : "#e3e6e8" },
                  pressed && styles.pressed,
                ]}
                onPress={onClose}
              >
                <Ionicons name="time-outline" size={28} color={accent} accessible={false} />
                <Text style={[styles.buttonText, { color: accent }]}>
                  {t("doctorConsultationKeepWaiting")}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </QueuedModal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    width: "100%",
    maxHeight: "86%",
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    overflow: "hidden",
    paddingTop: 12,
  },
  handle: { alignSelf: "center", width: 46, height: 6, borderRadius: 3, marginBottom: 20 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { width: "100%", maxWidth: 640, alignSelf: "center", paddingHorizontal: 16, paddingBottom: 18 },
  header: { flexDirection: "row", alignItems: "center", gap: 14, paddingLeft: 2 },
  title: { flex: 1, fontSize: 21, fontWeight: "700" },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  message: { fontSize: 18, marginTop: 12 },
  actions: { marginTop: 32, gap: 14 },
  button: {
    minHeight: 54,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  buttonText: { flexShrink: 1, textAlign: "center", fontSize: 18, fontWeight: "700" },
  outline: { borderWidth: 1 },
  pressed: { opacity: 0.76 },
});
