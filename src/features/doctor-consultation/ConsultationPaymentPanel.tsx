import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AppModal as Modal } from "../../components/AppModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ModalToastHost } from "../../components/GlobalToastHost";
import { ScaledText as Text } from "../../components/ScaledText";
import { useThemeColors } from "../../hooks/useThemeColors";
import { showToast } from "../../stores/toast.store";
import { radius, spacing } from "../../styles";
import { useConsultationMediaDownload } from "./useConsultationMediaDownload";

export type ConsultationPayment = {
  order_code: string;
  qr_url: string;
  amount: number;
  waiting_for_doctor?: boolean;
};

function paymentQrSource(value: string) {
  try {
    const url = new URL(value);
    if (url.origin !== "https://qr.sepay.vn" || url.pathname !== "/img" || url.username || url.password) return null;
    // Keep the transaction parameters from checkout and request the scan-only layout.
    url.searchParams.set("template", "qronly");
    return url.href;
  } catch {
    return null;
  }
}

export function ConsultationPaymentPanel({ payment, waitingForDoctor, busy, check, close }: {
  payment: ConsultationPayment;
  waitingForDoctor: boolean;
  busy: boolean;
  check: () => void;
  close: () => void;
}) {
  const { t, i18n } = useTranslation("home");
  const { colors, isDark } = useThemeColors();
  const insets = useSafeAreaInsets();
  const qrUri = paymentQrSource(payment.qr_url);
  const checkColor = isDark ? colors.background : colors.surface;
  const amount = new Intl.NumberFormat(i18n.language.startsWith("en") ? "en-US" : "vi-VN", {
    style: "currency", currency: "VND",
  }).format(payment.amount);
  const dismiss = () => { if (!busy) close(); };
  const verify = () => { if (!busy) check(); };
  const copyReference = () => void Clipboard.setStringAsync(payment.order_code)
    .then(() => showToast(t("doctorPaymentCopied"), "success"))
    .catch(() => showToast(t("doctorPaymentCopyFailed"), "error"));

  return (
    <Modal visible transparent animationType="slide" onRequestClose={dismiss}>
      <View style={[styles.overlay, { backgroundColor: colors.overlay, paddingTop: insets.top + spacing.sm }]}>
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.surface }]}>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={styles.titleRow}>
              <Ionicons accessible={false} name={waitingForDoctor ? "checkmark-circle-outline" : "wallet-outline"} size={26} color={colors.primaryText} />
              <Text accessibilityRole="header" style={[styles.title, { color: colors.primaryText }]}>
                {t(waitingForDoctor ? "doctorPaymentWaitingDoctorTitle" : "doctorPaymentTitle")}
              </Text>
            </View>
            <Text style={[styles.amount, { color: colors.primaryText }]}>{amount}</Text>
            {waitingForDoctor ? (
              <Text accessibilityLiveRegion="polite" style={[styles.instructions, { color: colors.textSecondary }]}>
                {t("doctorPaymentWaitingDoctorMessage")}
              </Text>
            ) : (
              <>
                <PaymentQr key={qrUri} uri={qrUri} busy={busy} />
                <View style={[styles.reference, { borderColor: colors.border }]}>
                  <View style={styles.referenceText}>
                    <Text style={[styles.referenceLabel, { color: colors.textSecondary }]}>{t("doctorPaymentReference")}</Text>
                    <Text selectable style={[styles.referenceCode, { color: colors.textPrimary }]}>{payment.order_code}</Text>
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel={t("doctorPaymentCopy")}
                    onPress={copyReference} style={styles.copy}>
                    <Ionicons accessible={false} name="copy-outline" size={20} color={colors.primaryText} />
                  </Pressable>
                </View>
              </>
            )}
          </ScrollView>

          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
            {!waitingForDoctor && <Pressable accessibilityRole="button" accessibilityLabel={t("doctorPaymentCheck")}
              disabled={busy} accessibilityState={{ busy, disabled: busy }}
              onPress={verify} style={({ pressed }) => [styles.verify, { backgroundColor: colors.primaryText }, pressed && styles.pressed]}>
              {busy ? <LoadingIndicator color={checkColor} labelStyle={{ color: checkColor }} label={t("doctorPaymentChecking")} /> : (
                <>
                  <Ionicons accessible={false} name="refresh-outline" size={22} color={checkColor} />
                  <Text style={[styles.verifyLabel, { color: checkColor }]}>{t("doctorPaymentCheck")}</Text>
                </>
              )}
            </Pressable>}
            <Pressable accessibilityRole="button" accessibilityLabel={t("doctorPaymentClose")}
              disabled={busy} accessibilityState={{ disabled: busy }}
              onPress={dismiss} style={({ pressed }) => [styles.secondary, (busy || pressed) && styles.pressed]}>
              <Ionicons accessible={false} name="close" size={19} color={colors.textSecondary} />
              <Text style={[styles.actionLabel, { color: colors.textSecondary }]}>{t("doctorPaymentClose")}</Text>
            </Pressable>
          </View>
        </View>
        <ModalToastHost />
      </View>
    </Modal>
  );
}

function PaymentQr({ uri, busy }: { uri: string | null; busy: boolean }) {
  const { t } = useTranslation("home");
  const { colors } = useThemeColors();
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const { status: downloadStatus, download } = useConsultationMediaDownload("asinu-qr-thanh-toan");
  const downloading = downloadStatus === "downloading";
  const canDownload = Boolean(uri && status === "ready" && !busy && !downloading);

  useEffect(() => {
    if (downloadStatus === "idle" || downloadStatus === "downloading") return;
    const success = downloadStatus === "saved" || downloadStatus === "started";
    showToast(t(`consultationMediaDownload.${downloadStatus}`), success ? "success" : "error");
  }, [downloadStatus, t]);

  return (
    <View style={styles.qrSection}>
      <View style={styles.qrStage}>
        {uri && status !== "failed" && (
          <Image key={attempt} accessible={status === "ready"} accessibilityLabel={t("doctorPaymentQr")}
            source={{ uri }} style={[styles.qr, status === "loading" && styles.hidden]} resizeMode="contain" fadeDuration={0}
            onLoad={() => setStatus("ready")} onError={() => setStatus("failed")} />
        )}
        {!uri || status === "failed" ? (
          <View style={[StyleSheet.absoluteFill, styles.qrFeedback]}>
            <Text accessibilityRole="alert" style={[styles.instructions, { color: colors.textSecondary }]}>
              {t("doctorPaymentQrError")}
            </Text>
            {uri && (
              <Pressable accessibilityRole="button" onPress={() => {
                setStatus("loading");
                setAttempt(value => value + 1);
              }} style={styles.secondary}>
                <Text style={[styles.actionLabel, { color: colors.primaryText }]}>{t("common:retry")}</Text>
              </Pressable>
            )}
          </View>
        ) : status === "loading" && (
          <View style={[StyleSheet.absoluteFill, styles.qrFeedback]}><LoadingIndicator color={colors.primaryText} /></View>
        )}
      </View>
      <Text style={[styles.instructions, { color: colors.textSecondary }]}>{t("doctorPaymentInstructions")}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t("doctorPaymentDownloadQr")}
        disabled={!canDownload} accessibilityState={{ disabled: !canDownload, busy: downloading }}
        onPress={() => { if (uri && canDownload) void download("image/png", async () => uri); }}
        style={({ pressed }) => [styles.download, { borderColor: colors.border }, (!canDownload || pressed) && styles.pressed]}>
        {downloading ? <LoadingIndicator color={colors.primaryText} label={t("consultationMediaDownload.downloading")} /> : (
          <>
            <Ionicons accessible={false} name="download-outline" size={20} color={colors.primaryText} />
            <Text style={[styles.actionLabel, { color: colors.primaryText }]}>{t("doctorPaymentDownloadQr")}</Text>
          </>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  sheet: { width: "100%", maxWidth: 560, maxHeight: "94%", alignSelf: "center", borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { alignItems: "center", paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.sm },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm },
  title: { flexShrink: 1, fontSize: 19, fontWeight: "700", textAlign: "center" },
  amount: { fontSize: 32, fontWeight: "800", fontVariant: ["tabular-nums"], textAlign: "center", marginTop: spacing.md },
  qrSection: { alignItems: "center", alignSelf: "stretch", marginTop: spacing.sm },
  qrStage: { width: 194, height: 194, alignItems: "center", justifyContent: "center" },
  qr: { width: "100%", height: "100%", backgroundColor: "#FFFFFF" },
  qrFeedback: { justifyContent: "center", alignItems: "center", gap: spacing.sm },
  instructions: { fontSize: 15, textAlign: "center", marginTop: spacing.xs },
  secondary: { minHeight: 44, paddingHorizontal: spacing.sm, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs },
  download: { minHeight: 44, marginTop: spacing.sm, paddingHorizontal: spacing.lg, flexDirection: "row", alignItems: "center",
    justifyContent: "center", gap: spacing.sm, borderWidth: 1, borderRadius: radius.md },
  reference: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", marginTop: spacing.md,
    paddingLeft: spacing.md, paddingRight: spacing.xs, paddingVertical: spacing.xs, borderWidth: 1, borderRadius: radius.md },
  referenceText: { flex: 1, minWidth: 0, paddingVertical: spacing.xs },
  referenceLabel: { fontSize: 13 },
  referenceCode: { fontSize: 14, fontWeight: "600", marginTop: 2 },
  copy: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  footer: { paddingTop: spacing.xs, paddingHorizontal: spacing.lg, gap: spacing.xs },
  verify: { minHeight: 48, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm },
  verifyLabel: { flexShrink: 1, fontSize: 17, fontWeight: "700", textAlign: "center" },
  actionLabel: { flexShrink: 1, fontSize: 15, fontWeight: "600", textAlign: "center" },
  hidden: { opacity: 0 },
  pressed: { opacity: 0.65 },
});
