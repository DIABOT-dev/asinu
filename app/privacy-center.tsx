import { formatDisplayDateTime } from '@/lib/display-date';
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { Stack } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import {
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScaledText as Text } from "../src/components/ScaledText";
import { ScreenBackButton } from "../src/components/ScreenHeaderButton";
import { AppAlertModal } from "../src/components/AppAlertModal";
import { useGuardedRouter } from "../src/hooks/useGuardedRouter";
import { useThemeColors } from "../src/hooks/useThemeColors";
import { apiClient, getApiErrorMessage } from "../src/lib/apiClient";
import { env } from "../src/lib/env";
import { showToast } from "../src/stores/toast.store";
import { lightColors, radius, spacing } from "../src/styles";

type PrivacyAction =
  | "grant_consent"
  | "withdraw_consent"
  | "export"
  | "anonymize"
  | "delete";
type Receipt = {
  id: string;
  action: PrivacyAction;
  status: string;
  created_at: string;
};
type ThemeColors = ReturnType<typeof useThemeColors>["colors"];

const actionIcons = {
  export: "file-download-outline",
  delete: "trash-can-outline",
  grant_consent: "export-variant",
  withdraw_consent: "share-off-outline",
  anonymize: "shield-account-outline",
} as const satisfies Record<PrivacyAction, keyof typeof MaterialCommunityIcons.glyphMap>;

const createRequestId = () => {
  const cryptoObject = (
    globalThis as typeof globalThis & { crypto?: { randomUUID?: () => string } }
  ).crypto;
  if (cryptoObject?.randomUUID) return cryptoObject.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
    /[xy]/g,
    (character) => {
      const random = Math.floor(Math.random() * 16);
      const value = character === "x" ? random : (random & 0x3) | 0x8;
      return value.toString(16);
    }
  );
};

export default function PrivacyCenterScreen() {
  const router = useGuardedRouter();
  const insets = useSafeAreaInsets();
  const { t, i18n } = useTranslation("settings");
  const { colors, isDark } = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [busy, setBusy] = useState<PrivacyAction | null>(null);
  const submitting = useRef(false);
  const [selectedAction, setSelectedAction] = useState<"delete" | null>(null);
  const [showHistory, setShowHistory] = useState(true);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [receiptsLoading, setReceiptsLoading] = useState(true);
  const [receiptsError, setReceiptsError] = useState(false);

  const loadReceipts = useCallback(async () => {
    setReceiptsLoading(true);
    setReceiptsError(false);
    try {
      const response = await apiClient<{
        ok: boolean;
        data?: {
          items: Receipt[];
        };
      }>(
        `/api/doctor/privacy?tenant_id=${encodeURIComponent(
          env.doctorTenantId
        )}`
      );
      if (!response.ok || !Array.isArray(response.data?.items)) {
        throw new Error("Doctor privacy status is unavailable");
      }
      setReceipts(response.data?.items ?? []);
    } catch {
      setReceiptsError(true);
    } finally {
      setReceiptsLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadReceipts();
  }, [loadReceipts]);

  const submit = async (action: "export" | "delete") => {
    if (submitting.current) return;
    // Opening an option never sends a request that changes the patient's data.
    if (action !== "export" && selectedAction !== action) return;
    submitting.current = true;
    setBusy(action);
    try {
      const response = await apiClient<{
        ok: boolean;
        data?: Record<string, unknown>;
      }>("/api/doctor/privacy", {
        method: "POST",
        body: {
          tenant_id: env.doctorTenantId,
          action,
          request_id: createRequestId(),
          confirmation: "CONFIRM_DOCTOR_DATA_REQUEST",
          reason: "Patient self-service request from ASINU mobile",
        },
      });
      if (!response.ok || response.data?.action !== action) {
        throw new Error(t("privacyRequestError"));
      }
      setSelectedAction(null);
      await loadReceipts();
      if (action === "export") {
        await Share.share({
          title: t("privacyExportTitle"),
          message: JSON.stringify(response.data ?? {}, null, 2),
        });
      }
      showToast(t(`privacySuccess_${action}`), "success");
    } catch (error) {
      showToast(getApiErrorMessage(error, t, "privacyRequestError"), "error");
    } finally {
      submitting.current = false;
      setBusy(null);
    }
  };

  const closeConfirmation = () => {
    if (submitting.current) return;
    setSelectedAction(null);
  };

  const closeScreen = () => {
    if (submitting.current) return;
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/profile");
  };
  const receiptLocale = (i18n.resolvedLanguage ?? i18n.language).startsWith("en") ? "en-US" : "vi-VN";
  const dialogAction = selectedAction;
  const openDeleteConfirmation = () => {
    if (busy !== null || submitting.current || dialogAction) return;
    setSelectedAction("delete");
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      {!isDark && (
        <View
          pointerEvents="none"
          accessible={false}
          style={[StyleSheet.absoluteFill, styles.screenTint]}
        />
      )}
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: Math.max(insets.top, spacing.lg),
            paddingBottom: Math.max(insets.bottom, spacing.xl) + spacing.xl,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headerBar}>
          <ScreenBackButton
            onPress={closeScreen}
            accessibilityLabel={t("privacyBack")}
            disabled={busy !== null}
            iconColor={colors.primaryText}
            style={styles.headerBack}
          />
          <Text allowFontScaling accessibilityRole="header" style={styles.title}>
            {t("privacyCenterTitle")}
          </Text>
          <View style={styles.headerSpacer} accessible={false} />
        </View>
        <View style={styles.actionList}>
          <View style={styles.actionRow}>
            <MaterialCommunityIcons
              name={actionIcons.export}
              size={28}
              color={colors.primaryText}
              style={styles.actionIcon}
              accessible={false}
            />
            <View style={styles.copy}>
              <Text allowFontScaling style={styles.actionTitle}>
                {t("privacyAction_export")}
              </Text>
              <Text allowFontScaling style={styles.actionDescription}>
                {t("privacyDescription_export")}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("privacyAction_export")}
              accessibilityState={{
                disabled: busy !== null,
                busy: busy === "export",
              }}
              disabled={busy !== null}
              onPress={() => void submit("export")}
              style={({ pressed }) => [
                styles.exportButton,
                pressed && styles.pressed,
                busy !== null && styles.disabled,
              ]}
            >
              {busy === "export" ? (
                <LoadingIndicator color={colors.primaryText} />
              ) : (
                <Ionicons
                  name="download-outline"
                  size={24}
                  color={colors.primaryText}
                  accessible={false}
                />
              )}
              <Text allowFontScaling style={styles.exportButtonText}>
                {t("privacyExportButton")}
              </Text>
            </Pressable>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("privacyAction_delete")}
            accessibilityHint={t("privacyDescription_delete")}
            accessibilityState={{ disabled: busy !== null, busy: busy === "delete" }}
            disabled={busy !== null}
            onPress={openDeleteConfirmation}
            style={({ pressed }) => [
              styles.actionRow,
              pressed && styles.pressed,
              busy !== null && styles.disabled,
            ]}
          >
            <MaterialCommunityIcons
              name={actionIcons.delete}
              size={28}
              color={colors.danger}
              style={styles.actionIcon}
              accessible={false}
            />
            <View style={styles.copy}>
              <Text allowFontScaling style={[styles.actionTitle, styles.dangerText]}>
                {t("privacyAction_delete")}
              </Text>
              <Text allowFontScaling style={styles.actionDescription}>
                {t("privacyDescription_delete")}
              </Text>
            </View>
            {busy === "delete" && (
              <LoadingIndicator
                accessibilityLabel={t("privacyAction_delete")}
                color={colors.danger}
              />
            )}
          </Pressable>
        </View>
        <View style={styles.historySection}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("privacyHistoryTitle")}
            accessibilityState={{ expanded: showHistory }}
            onPress={() => setShowHistory((value) => !value)}
            style={({ pressed }) => [
              styles.historyToggle,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name="time-outline"
              size={25}
              color={colors.primaryText}
              accessible={false}
            />
            <Text allowFontScaling style={styles.historyTitle}>{t("privacyHistoryTitle")}</Text>
            <Ionicons
              name={showHistory ? "chevron-up" : "chevron-down"}
              size={20}
              color={colors.primaryText}
              accessible={false}
            />
          </Pressable>
          {showHistory ? (
            <View style={styles.history}>
              {receiptsLoading ? (
                <LoadingIndicator
                  accessibilityLabel={t("privacyHistoryLoading")}
                  color={colors.primaryText}
                />
              ) : receiptsError ? (
                <>
                  <Text allowFontScaling style={styles.empty}>{t("privacyHistoryError")}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("privacyRetry")}
                    disabled={busy !== null}
                    onPress={() => void loadReceipts()}
                    style={({ pressed }) => [
                      styles.cancelButton,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text allowFontScaling style={styles.confirmButtonText}>
                      {t("privacyRetry")}
                    </Text>
                  </Pressable>
                </>
              ) : receipts.length ? (
                receipts.map((receipt) => {
                  const complete = receipt.status === "completed";
                  return (
                    <View key={receipt.id} style={styles.receipt}>
                      <MaterialCommunityIcons
                        name={actionIcons[receipt.action] ?? "file-outline"}
                        size={28}
                        color={colors.primaryText}
                        style={styles.receiptIcon}
                        accessible={false}
                      />
                      <View style={styles.receiptDetails}>
                        <View style={styles.receiptCopy}>
                          <Text allowFontScaling style={styles.receiptAction}>
                            {t(`privacyAction_${receipt.action}`)}
                          </Text>
                          <Text allowFontScaling style={styles.receiptMeta}>
                            {formatDisplayDateTime(receipt.created_at, receiptLocale)}
                          </Text>
                        </View>
                        <View style={styles.statusGroup}>
                          {complete && (
                            <Ionicons
                              name="checkmark-circle-outline"
                              size={20}
                              color={colors.primaryText}
                              accessible={false}
                            />
                          )}
                          <Text allowFontScaling style={[styles.receiptStatus, complete && styles.receiptComplete]}>
                            {t(`privacyStatus_${receipt.status}`, {
                              defaultValue: t("privacyStatus_unknown"),
                            })}
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                })
              ) : (
                <Text allowFontScaling style={styles.empty}>{t("privacyHistoryEmpty")}</Text>
              )}
            </View>
          ) : null}
        </View>
      </ScrollView>
      <AppAlertModal
        queued
        visible={!!dialogAction}
        title={dialogAction ? t(`privacyConfirmTitle_${dialogAction}`) : ""}
        message=""
        icon={{
          background: "none",
          name: "trash-can-outline",
          color: colors.danger,
        }}
        primaryButtonColors={{
          background: colors.primary,
          foreground: lightColors.textPrimary,
        }}
        stackButtons
        scrollable
        onDismiss={closeConfirmation}
        buttons={
          dialogAction
            ? [
                {
                  text: t(`privacyConfirmButton_${dialogAction}`),
                  variant: "destructive",
                  onPress: () => submit(dialogAction),
                },
                { text: t("privacyCancel"), style: "cancel" },
              ]
            : []
        }
      >
        {dialogAction ? (
          <View style={styles.confirmationDetails}>
            <View style={styles.cancellationWarning} accessibilityRole="alert">
              <Text style={styles.cancellationWarningTitle}>
                {t("privacyCancellationWarningTitle")}
              </Text>
              <Text style={styles.cancellationWarningBody}>
                {t("privacyCancellationWarningBody")}
              </Text>
            </View>
            <Text style={styles.confirmationBody}>
              {t(`privacyConfirmBody_${dialogAction}`)}
            </Text>
          </View>
        ) : null}
      </AppAlertModal>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    screenTint: { backgroundColor: colors.primaryLight, opacity: 0.42 },
    content: {
      width: "100%",
      maxWidth: 560,
      alignSelf: "center",
      paddingHorizontal: spacing.xl,
      gap: spacing.xxl,
    },
    headerBar: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: 48,
      gap: spacing.xs,
    },
    headerBack: { backgroundColor: "transparent", marginLeft: -spacing.xs },
    headerSpacer: { width: 44, marginRight: -spacing.xs },
    title: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: 24,
      fontWeight: "700",
      lineHeight: 32,
      textAlign: "center",
    },
    actionList: {
      gap: spacing.xl,
    },
    actionRow: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: spacing.md,
      paddingVertical: spacing.xs,
      minHeight: 60,
    },
    actionIcon: { marginTop: spacing.xs, width: 32, textAlign: "center" },
    confirmationDetails: { gap: spacing.md, marginTop: spacing.md },
    cancellationWarning: {
      gap: spacing.sm,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: colors.danger + "45",
      borderRadius: radius.md,
      backgroundColor: colors.danger + "12",
    },
    cancellationWarningTitle: {
      color: colors.textPrimary,
      fontSize: 17,
      fontWeight: "700",
      lineHeight: 25,
    },
    cancellationWarningBody: {
      color: colors.textPrimary,
      fontSize: 15,
      lineHeight: 23,
    },
    confirmationBody: {
      color: colors.textSecondary,
      fontSize: 15,
      lineHeight: 23,
    },
    exportButton: {
      minWidth: 48,
      minHeight: 48,
      maxWidth: "27%",
      alignSelf: "center",
      alignItems: "center",
      justifyContent: "center",
      gap: 2,
    },
    exportButtonText: {
      color: colors.primaryText,
      fontSize: 14,
      fontWeight: "700",
      textAlign: "center",
    },
    copy: { flex: 1, minWidth: 0, gap: 2 },
    actionTitle: {
      color: colors.textPrimary,
      fontSize: 18,
      fontWeight: "700",
      lineHeight: 24,
    },
    actionDescription: {
      color: colors.textSecondary,
      fontSize: 14,
      lineHeight: 21,
    },
    confirmButtonText: {
      color: colors.primaryText,
      fontSize: 16,
      fontWeight: "600",
      textAlign: "center",
    },
    dangerText: { color: colors.danger },
    cancelButton: {
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      padding: spacing.sm,
    },
    historySection: { gap: spacing.sm },
    historyToggle: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      minHeight: 48,
    },
    history: { gap: spacing.xs },
    historyTitle: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: 19,
      fontWeight: "700",
    },
    receipt: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      paddingVertical: spacing.sm,
      minHeight: 58,
    },
    receiptIcon: { width: 32, textAlign: "center" },
    receiptDetails: {
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      columnGap: spacing.md,
      rowGap: spacing.xs,
    },
    receiptCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 142, gap: 1 },
    receiptAction: {
      color: colors.textPrimary,
      fontSize: 16,
      fontWeight: "700",
    },
    statusGroup: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      maxWidth: "100%",
    },
    receiptStatus: {
      flexShrink: 1,
      color: colors.textSecondary,
      fontSize: 14,
      fontWeight: "700",
    },
    receiptComplete: {
      color: colors.primaryText,
    },
    receiptMeta: {
      color: colors.textSecondary,
      fontSize: 14,
    },
    empty: { color: colors.textSecondary, fontSize: 14 },
    pressed: { opacity: 0.75 },
    disabled: { opacity: 0.5 },
  });
