import type { ReactNode } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { AppModal as Modal } from "../../components/AppModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScaledText as Text } from "../../components/ScaledText";
import { useThemeColors } from "../../hooks/useThemeColors";

type Props = {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  titleIcon?: ReactNode;
  tintedHeader?: boolean;
  headerContent?: ReactNode;
  footer?: ReactNode;
};

export function ProfilePreferenceModal({
  visible,
  title,
  onClose,
  children,
  titleIcon,
  tintedHeader = false,
  headerContent,
  footer,
}: Props) {
  const { t } = useTranslation("common");
  const { colors, isDark } = useThemeColors();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const headerTitleColor = isDark ? "#dcfff8" : "#183e39";
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.root,
          { paddingVertical: Math.max(insets.top, insets.bottom, 16) },
        ]}
      >
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]}
          accessibilityRole="button"
          accessibilityLabel={t("close")}
          onPress={onClose}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.dialog,
            {
              backgroundColor: isDark ? "#142e29" : "#f1faf7",
            },
            tintedHeader && styles.tintedDialog,
            tintedHeader && { backgroundColor: isDark ? colors.surface : "#fcfefd" },
          ]}
        >
          <View
            style={[
              styles.headerGroup,
              tintedHeader && styles.tintedHeader,
              tintedHeader && { backgroundColor: isDark ? colors.primaryLight : "#eaf7f4" },
            ]}
          >
            <View style={[styles.header, tintedHeader && styles.tintedTitleRow]}>
              {titleIcon}
              <Text
                accessibilityRole="header"
                style={[
                  styles.title,
                  { color: colors.textPrimary },
                  tintedHeader && [
                    styles.tintedTitle,
                    { color: headerTitleColor, fontSize: Math.round(23 * Math.min(fontScale, 2)) },
                  ],
                ]}
              >
                {title}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("close")}
                onPress={onClose}
                style={styles.close}
              >
                <Ionicons name="close" size={24} color={tintedHeader ? headerTitleColor : colors.textSecondary} />
              </Pressable>
            </View>
            {headerContent && (
              <View style={[styles.headerContent, tintedHeader && styles.tintedMeta]}>
                {headerContent}
              </View>
            )}
          </View>
          <ScrollView
            showsVerticalScrollIndicator
            bounces={false}
            style={styles.scroll}
            contentContainerStyle={tintedHeader ? styles.tintedBody : undefined}
          >
            {children}
          </ScrollView>
          {footer && (
            <View style={[styles.footer, tintedHeader && styles.tintedFooter]}>{footer}</View>
          )}
        </View>
      </View>
    </Modal>
  );
}

export const preferenceStyles = StyleSheet.create({
  option: {
    minHeight: 56,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  label: { fontSize: 18 },
  preview: { fontFamily: "Inter_400Regular" },
  flag: { fontSize: 30 },
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  dialog: {
    width: "100%",
    maxWidth: 560,
    maxHeight: "85%",
    alignSelf: "center",
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 16,
  },
  tintedDialog: { borderRadius: 18, paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0, overflow: "hidden" },
  headerGroup: { flexShrink: 0 },
  tintedHeader: { paddingTop: 12, paddingBottom: 16, paddingLeft: 18, paddingRight: 12 },
  header: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 8,
  },
  tintedTitleRow: { paddingBottom: 0 },
  title: { flex: 1, fontSize: 20, fontWeight: "700" },
  tintedTitle: { fontWeight: "800" },
  close: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  headerContent: { flexShrink: 0, paddingBottom: 12 },
  tintedMeta: { paddingTop: 4, paddingBottom: 0, paddingRight: 6 },
  tintedBody: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12 },
  footer: { flexShrink: 0, paddingTop: 12 },
  tintedFooter: { paddingHorizontal: 16, paddingBottom: 24 },
});
