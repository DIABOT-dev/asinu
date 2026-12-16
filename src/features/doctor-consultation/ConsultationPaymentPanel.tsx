import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import { Image, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScaledText as Text } from "../../components/ScaledText";
import { useThemeColors } from "../../hooks/useThemeColors";
import { showToast } from "../../stores/toast.store";

export type ConsultationPayment = {
  order_code: string;
  qr_url: string;
  amount: number;
};

export function ConsultationPaymentPanel({ payment, busy, check, close }: {
  payment: ConsultationPayment;
  busy: boolean;
  check: () => void;
  close: () => void;
}) {
  const { t, i18n } = useTranslation("home");
  const { colors } = useThemeColors();
  const insets = useSafeAreaInsets();
  const [showQr, setShowQr] = useState(false);
  const amount = new Intl.NumberFormat(i18n.language.startsWith("en") ? "en-US" : "vi-VN", {
    style: "currency", currency: "VND",
  }).format(payment.amount);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={busy ? () => {} : close}>
      <View style={styles.overlay}>
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 16 }]}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{t("doctorPaymentTitle")}</Text>
            <Text style={[styles.amount, { color: colors.textPrimary }]}>{amount}</Text>
            {showQr ? (
              <>
                <Image source={{ uri: payment.qr_url }} style={styles.qr} resizeMode="contain" accessibilityLabel={t("doctorPaymentQr")} />
                <Text style={{ color: colors.textSecondary }}>{t("doctorPaymentInstructions")}</Text>
                <Text selectable style={{ color: colors.textPrimary }}>{payment.order_code}</Text>
                <Pressable
                  accessibilityRole="button"
                  style={styles.action}
                  onPress={() => void Clipboard.setStringAsync(payment.order_code)
                    .then(() => showToast(t("doctorPaymentCopied"), "success"))
                    .catch(() => showToast(t("doctorPaymentCopyFailed"), "error"))}
                >
                  <Text style={{ color: colors.primaryText }}>{t("doctorPaymentCopy")}</Text>
                </Pressable>
              </>
            ) : (
              <Pressable accessibilityRole="button" style={styles.action} onPress={() => setShowQr(true)}>
                <Text style={{ color: colors.primaryText }}>{t("doctorPaymentShowQr")}</Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ busy, disabled: busy }} style={styles.action} onPress={check}>
              {busy ? <LoadingIndicator color={colors.primaryText} /> : <Text style={{ color: colors.primaryText }}>{t("doctorPaymentCheck")}</Text>}
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} style={styles.action} onPress={close}>
              <Text style={{ color: colors.textSecondary }}>{t("doctorPaymentClose")}</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0, 0, 0, 0.4)" },
  sheet: { width: "100%", maxWidth: 560, maxHeight: "88%", alignSelf: "center", borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  content: { alignItems: "center", gap: 10, paddingHorizontal: 24, paddingTop: 24 },
  title: { fontSize: 20, fontWeight: "700", textAlign: "center" },
  amount: { fontSize: 26, fontWeight: "700" },
  qr: { width: 208, height: 208, maxWidth: "100%", backgroundColor: "#FFFFFF" },
  action: { minHeight: 44, alignItems: "center", justifyContent: "center", alignSelf: "stretch" },
});
