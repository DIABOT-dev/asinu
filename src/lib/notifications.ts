import { runNativePermission } from "./native-permissions";
import { checkinPresentation } from "./checkin-presentation";
import {
  isDoctorCareEnabled,
  isDoctorFeaturesEnabled,
  isDoctorIvrCallEnabled,
  isExpertConsultationEnabled,
} from "./appEnv";
// Push notification service for care circle invitations
// Note: This requires expo-notifications to be installed
// Run: npx expo install expo-notifications

import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { configureAndroidCheckinCalls } from "./android-checkin-call";
import i18n from "../i18n";
import { useNotificationStore } from "../stores/notification.store";
import {
  notificationSoundConfig,
  notificationSoundManifest,
  type NotificationSoundGroup,
} from "./notification-sounds";

/**
 * Initialize the notification handler. Must be called explicitly (e.g. inside
 * a useEffect or app bootstrap) — NOT at module level — so that the native
 * module is only accessed after the runtime is ready. On runtimes that don't
 * support expo-notifications (e.g. Expo Go without the native module) the call
 * is silently skipped to prevent an Invariant Violation crash.
 */
export function setupNotificationHandler(): void {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = (notification?.request?.content?.data || {}) as any;
        const hiddenCarePlan = data.type === "doctor_care" && !isDoctorCareEnabled;
        const checkoutConfirmation = data.type === "doctor_consultation_payment_confirmed";
        // Local re-emit (đã alert ở lần đầu) → KHÔNG show banner/sound nữa,
        // chỉ giữ trong notification list. Tránh double-banner trong foreground.
        const isLocalReemit =
          !!data?._isLocalReemit || checkinPresentation.isBlocked();
        return {
          shouldShowAlert: !isLocalReemit && !hiddenCarePlan && !checkoutConfirmation,
          shouldPlaySound: !isLocalReemit && !hiddenCarePlan && !checkoutConfirmation,
          // false để badge KHÔNG tự +1 mỗi push (badge clear bằng
          // setBadgeCount() khi app focus).
          shouldSetBadge: false,
          shouldShowBanner: !isLocalReemit && !hiddenCarePlan && !checkoutConfirmation,
          shouldShowList: !hiddenCarePlan,
        };
      },
    });
    // Đăng ký action buttons sớm nhất có thể (trước khi nhận notification)
    registerNotificationCategories();
  } catch (e) {}
}

/**
 * Đăng ký notification categories với action buttons.
 * - health_alert: nút "Đã xem" hiện ngay trên notification để xác nhận cảnh báo
 * Phải gọi sau khi đã được cấp quyền notification.
 */
export async function registerNotificationCategories(): Promise<void> {
  try {
    await Notifications.setNotificationCategoryAsync("MEDICATION_DOSE", [
      {
        identifier: "MED_TAKEN",
        buttonTitle: i18n.t("TAKEN", { ns: "v21" }),
        options: { opensAppToForeground: true, isAuthenticationRequired: true },
      },
      {
        identifier: "MED_SKIP",
        buttonTitle: i18n.t("SKIPPED", { ns: "v21" }),
        options: { opensAppToForeground: true, isAuthenticationRequired: true },
      },
      {
        identifier: "MED_OUT",
        buttonTitle: i18n.t("OUT_OF_MEDS", { ns: "v21" }),
        options: { opensAppToForeground: true, isAuthenticationRequired: true },
      },
    ]);
    await Notifications.setNotificationCategoryAsync("health_alert", [
      {
        identifier: "ACKNOWLEDGE",
        buttonTitle: i18n.t("notificationActionSeen", { ns: "common" }),
        options: {
          isDestructive: false,
          isAuthenticationRequired: false,
          opensAppToForeground: false,
        },
      },
      {
        identifier: "ON_MY_WAY",
        buttonTitle: i18n.t("notificationActionOnMyWay", { ns: "common" }),
        options: {
          isDestructive: false,
          isAuthenticationRequired: false,
          opensAppToForeground: false,
        },
      },
      {
        identifier: "CALL",
        buttonTitle: i18n.t("notificationActionCall", { ns: "common" }),
        options: {
          isDestructive: false,
          isAuthenticationRequired: false,
          opensAppToForeground: true,
        },
      },
    ]);

    if (!isExpertConsultationEnabled) {
      await Notifications.deleteNotificationCategoryAsync("doctor_message");
      return;
    }
    await Notifications.setNotificationCategoryAsync("doctor_message", [
      {
        identifier: "REPLY_DOCTOR_MESSAGE",
        buttonTitle: i18n.t("notificationReply", { ns: "common" }),
        textInput: {
          submitButtonTitle: i18n.t("send", { ns: "common" }),
          placeholder: i18n.t("notificationReplyPlaceholder", {
            ns: "common",
          }),
        },
        options: {
          isDestructive: false,
          isAuthenticationRequired: false,
          // Keep the quick reply in the notification surface. The app still
          // receives the response and sends it through the authenticated API.
          opensAppToForeground: false,
        },
      },
    ]);
  } catch (e) {
    // Silently ignore on platforms that don't support categories
  }
}

export interface NotificationData {
  type:
    | "care_circle_invitation"
    | "care_circle_accepted"
    | "alert"
    | "message"
    | "engagement"
    | "health_feed"
    | "early_signal"
    | "checkin_call"
    | "doctor_message"
    | "doctor_consultation_accepted"
    | "doctor_consultation_completed"
    | "doctor_consultation_payment_confirmed"
    | "doctor_consultation_retry_ready"
    | "doctor_ivr_session"
    | "doctor_ivr_reply";
  invitationId?: string;
  senderId?: string;
  senderName?: string;
  message?: string;
  [key: string]: unknown;
}

async function configureNotificationChannels(): Promise<void> {
  if (Platform.OS !== "android") return;
  // Retain legacy IDs/assets while older backend versions are still sending
  // them. Never delete/recreate channels: Android restores immutable settings
  // and users' choices must survive language changes and app starts.
  await Notifications.setNotificationChannelAsync("reminder", {
    name: i18n.t("notificationChannelReminder", { ns: "common" }),
    importance: Notifications.AndroidImportance.DEFAULT,
    vibrationPattern: [0, 200],
    enableVibrate: true,
    lightColor: "#08b8a2",
    sound: "asinu_reminder.wav",
  });

  await Notifications.setNotificationChannelAsync("alert", {
    name: i18n.t("notificationChannelAlert", { ns: "common" }),
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 300, 150, 300],
    enableVibrate: true,
    lightColor: "#FF6B6B",
    sound: "asinu_alert.wav",
    bypassDnd: true,
  });

  await Notifications.setNotificationChannelAsync("care-circle", {
    name: i18n.t("notificationChannelCareCircle", { ns: "common" }),
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 100, 250],
    enableVibrate: true,
    lightColor: "#6B8FFF",
    sound: "asinu_care.wav",
  });

  await Notifications.setNotificationChannelAsync("doctor-consultation", {
    name: i18n.t("notificationChannelDoctor", { ns: "common" }),
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 100, 250],
    enableVibrate: true,
    lightColor: "#08b8a2",
    sound: "asinu_care.wav",
  });

  await Notifications.setNotificationChannelAsync("checkin", {
    name: i18n.t("notificationChannelCheckin", { ns: "common" }),
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 300, 100, 300],
    enableVibrate: true,
    lightColor: "#08b8a2",
    sound: "asinu_reminder.wav",
  });

  await Notifications.setNotificationChannelAsync("milestone", {
    name: i18n.t("notificationChannelMilestone", { ns: "common" }),
    importance: Notifications.AndroidImportance.DEFAULT,
    vibrationPattern: [0, 100, 50, 100, 50, 200],
    enableVibrate: true,
    lightColor: "#FFD700",
    sound: "asinu_milestone.wav",
  });

  // Versioned channels are required when migrating to a different sound.
  // Registering an existing channel again only refreshes its translated name.
  const settings: Record<
    NotificationSoundGroup,
    Omit<Notifications.NotificationChannelInput, "name">
  > = {
    reminder: {
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 200],
      lightColor: "#08b8a2",
    },
    alert: {
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 300, 150, 300],
      lightColor: "#FF6B6B",
      bypassDnd: true,
    },
    "care-circle": {
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 100, 250],
      lightColor: "#6B8FFF",
    },
    "doctor-consultation": {
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 100, 250],
      lightColor: "#08b8a2",
    },
    checkin: {
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 300, 100, 300],
      lightColor: "#08b8a2",
    },
    milestone: {
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 100, 50, 100, 50, 200],
      lightColor: "#FFD700",
    },
    incoming: {
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 700, 300, 700],
      lightColor: "#08b8a2",
    },
    missed: {
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200],
      lightColor: "#08b8a2",
    },
    billing: {
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200],
      lightColor: "#08b8a2",
    },
  };
  for (const [group, config] of Object.entries(
    notificationSoundManifest.groups
  )) {
    const sound =
      notificationSoundManifest.sounds[
        config.sound as keyof typeof notificationSoundManifest.sounds
      ];
    await Notifications.setNotificationChannelAsync(config.channelId, {
      ...settings[group as NotificationSoundGroup],
      name: i18n.t(config.label, { ns: "common" }),
      sound: sound.android,
      enableVibrate: true,
    });
  }
}

/** Refresh native notification labels after the app language changes. */
export async function refreshNotificationLocalization(): Promise<void> {
  try {
    await configureNotificationChannels();
    await registerNotificationCategories();
  } catch {
    // Native notification configuration is best-effort on unsupported runtimes.
  }
}

/**
 * Request notification permissions from the user
 */
export async function requestNotificationPermissions(): Promise<boolean> {
  try {
    const { status: existingStatus } =
      await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== "granted") {
      const { status } = await runNativePermission(
        () =>
          Notifications.requestPermissionsAsync({
            ios: {
              allowAlert: true,
              allowBadge: true,
              allowSound: true,
            },
            android: {},
          }),
        { key: "notifications" }
      );
      finalStatus = status;
    }

    if (finalStatus !== "granted") {
      return false;
    }

    await refreshNotificationLocalization();

    return true;
  } catch (error) {
    return false;
  }
}

/**
 * Get the push notification token (Expo push token)
 */
export async function getExpoPushToken(): Promise<string | null> {
  try {
    // Skip the Constants.isDevice check — it's unreliable in dev builds.
    // Instead just attempt to get the token; it will fail naturally on web/unsupported.
    if (Platform.OS === "web") {
      console.warn("[PushToken] Web platform — skipping");
      return null;
    }

    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) {
      console.warn("[PushToken] No projectId found in expoConfig.extra.eas");
      return null;
    }

    if (__DEV__)
      console.log("[PushToken] Requesting token with projectId:", projectId);
    const token = await Notifications.getExpoPushTokenAsync({
      projectId,
    });

    if (__DEV__) console.log("[PushToken] Got token:", token.data);
    return token.data;
  } catch (error) {
    console.error("[PushToken] Error getting push token:", error);
    return null;
  }
}

/** Native Android FCM token used only for direct incoming-call delivery. */
export async function getNativeFcmToken(): Promise<string | null> {
  if (Platform.OS !== "android") return null;
  try {
    await configureAndroidCheckinCalls();
    const token = await Notifications.getDevicePushTokenAsync();
    return typeof token.data === "string" && token.data.length > 0
      ? token.data
      : null;
  } catch (error) {
    console.error("[PushToken] Error getting native FCM token:", error);
    return null;
  }
}

/**
 * Schedule a local notification (useful for testing or offline scenarios)
 */
export async function checkNotificationPermission(): Promise<boolean> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status === "granted";
  } catch {
    return false;
  }
}

export async function scheduleLocalNotification(
  title: string,
  body: string,
  data?: NotificationData
) {
  try {
    if (Platform.OS === "android") {
      await configureNotificationChannels();
    }
    const config = notificationSoundConfig(data, Platform.OS);
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data: data || {},
        sound: config.sound,
        priority: Notifications.AndroidNotificationPriority.HIGH,
      },
      trigger:
        Platform.OS === "android" ? { channelId: config.channelId } : null,
    });
  } catch (error) {}
}

/**
 * Re-schedule a caregiver alert as a local notification so that action buttons
 * (ACKNOWLEDGE / CALL) appear. Called when a remote push of type caregiver_alert
 * or emergency arrives while the app is in the foreground — Expo intercepts these
 * and we re-display them locally so the category buttons are rendered.
 */
export async function reNotifyAsLocal(
  title: string,
  body: string,
  data: Record<string, unknown>
): Promise<void> {
  try {
    if (Platform.OS === "android") {
      await configureNotificationChannels();
    }
    const config = notificationSoundConfig(
      { type: "health_alert" },
      Platform.OS
    );
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: config.sound,
        categoryIdentifier: "health_alert",
        priority: Notifications.AndroidNotificationPriority.MAX,
      },
      trigger:
        Platform.OS === "android" ? { channelId: config.channelId } : null,
    });
  } catch {}
}

/**
 * Add a listener for when notifications are received while app is in foreground
 */
export function addNotificationReceivedListener(
  callback: (notification: Notifications.Notification) => void
) {
  const subscription = Notifications.addNotificationReceivedListener(
    (notification) => {
      const { title, body, data } = notification.request.content;
      if (data?.type === "doctor_care" && !isDoctorCareEnabled) return;
      // Add to notification store
      const { addNotification } = useNotificationStore.getState();
      addNotification({
        title: title || i18n.t("notification"),
        body: body || "",
        data,
      });

      // Call custom callback
      callback(notification);
    }
  );

  return subscription;
}

/**
 * Add a listener for when user taps on a notification
 */
export function addNotificationResponseReceivedListener(
  callback: (response: Notifications.NotificationResponse) => void
) {
  return Notifications.addNotificationResponseReceivedListener(callback);
}

/**
 * Map notification payload (data) → app route. Used by:
 *  - Push notification tap handler (SessionProvider)
 *  - In-app notification card tap handler (NotificationBell list)
 *
 * Returns either a string path or { pathname, params } for router.push.
 * Returns null when the notification has no specific destination (caller
 * decides default).
 */
export type NotificationRoute =
  | string
  | { pathname: string; params?: Record<string, string> };

export function routeFromNotificationData(
  data: Record<string, unknown> | null | undefined,
  actionIdentifier?: string
): NotificationRoute | null {
  if (
    data?.callType === "medication" ||
    data?.type === "med_reminder" ||
    data?.type === "med_consent"
  ) {
    const consent =
      typeof data.medConsentId === "string"
        ? data.medConsentId
        : typeof data.scheduleId === "string"
        ? data.scheduleId
        : null;
    if (consent)
      return {
        pathname: "/medication/consent",
        params: {
          scheduleId: consent,
          attemptId: String(data.attemptId || ""),
        },
      };
    const dose =
      typeof data.medDoseId === "string"
        ? data.medDoseId
        : typeof data.episodeId === "string"
        ? data.episodeId
        : null;
    if (dose)
      return {
        pathname: "/medication/call/[doseId]",
        params: {
          doseId: dose,
          attemptId: String(data.attemptId || ""),
          ...(["MED_TAKEN", "MED_SKIP", "MED_OUT"].includes(
            actionIdentifier || ""
          )
            ? {
                quickButton: String(
                  ["MED_TAKEN", "MED_SKIP", "MED_OUT"].indexOf(
                    actionIdentifier!
                  ) + 1
                ),
              }
            : {}),
        },
      };
    return "/medication";
  }
  if (
    data?.type === "coin_card" &&
    typeof data.redemptionId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(
      data.redemptionId
    )
  )
    return {
      pathname: "/coins/card/[cardId]",
      params: { cardId: data.redemptionId },
    };
  if (typeof data?.type === "string" && data.type.startsWith("coin_"))
    return "/coins";
  if (typeof data?.type === "string" && data.type.startsWith("med_"))
    return "/medication";
  if (data?.callType === "doctor_ivr" || data?.type === "doctor_ivr_call") {
    if (!isDoctorIvrCallEnabled || typeof data?.episodeId !== "string")
      return "/(tabs)/home";
    return {
      pathname: "/doctor-call/[sessionId]",
      params: {
        sessionId: data.episodeId,
        attemptId: String(data.attemptId || ""),
      },
    };
  }
  if (data?.checkinCall === true && typeof data.episodeId === "string") {
    return {
      pathname: "/checkin-call/[episodeId]",
      params: {
        episodeId: data.episodeId,
        attemptId: String(data.attemptId || ""),
      },
    };
  }
  const type = data?.type as string | undefined;
  if (!type) return null;
  if (type === "checkin_inactivity_notice") return "/(tabs)/care-circle";
  if (type === "gift_opened") {
    const giftId = data?.giftId;
    return typeof giftId === "string" &&
      /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(giftId)
      ? { pathname: "/checkin-rewards/receipt", params: { gift: giftId } }
      : "/checkin-rewards/history";
  }
  if (type === "gift_draw_result") {
    const period = String(data?.drawPeriodId || "");
    return /^\d{1,18}$/.test(period)
      ? { pathname: "/checkin-rewards/results", params: { period } }
      : "/checkin-rewards/history";
  }

  if (type === "early_signal") {
    const userId = data?.userId as string;
    if (userId) {
      return {
        pathname: "/early-signal/[userId]",
        params: { userId },
      };
    }
    return "/(tabs)/tree";
  }

  // Check-in
  if (type === "morning_checkin") return "/checkin";
  if (type === "checkin_followup" || type === "checkin_followup_urgent") {
    const checkinId = data?.checkinId as string;
    if (checkinId)
      return {
        pathname: "/checkin",
        params: { checkin_id: checkinId, mode: "followup" },
      };
    return "/checkin";
  }
  if (type === "health_alert") {
    const needsDoctor =
      data?.needsDoctor === true || data?.needsDoctor === "true";
    if (needsDoctor && isDoctorFeaturesEnabled) return "/doctor-consultation";

    const alertType = (data?.alertType as string) || "";
    if (alertType.includes("glucose")) return "/logs/glucose";
    if (alertType.includes("blood_pressure")) return "/logs/blood-pressure";
    return "/checkin";
  }

  // Reminders → trang ghi log tương ứng
  if (type === "reminder_morning_summary" || type === "reminder_log_morning") {
    const firstMissing = data?.firstMissing as string;
    if (firstMissing === "glucose") return "/logs/glucose";
    if (firstMissing === "blood_pressure") return "/logs/blood-pressure";
    if (firstMissing === "medication") return "/logs/medication";
    return "/checkin";
  }
  if (type === "reminder_afternoon") {
    const target = data?.target as string;
    if (target === "glucose") return "/logs/glucose";
    if (target === "blood_pressure") return "/logs/blood-pressure";
    return "/(tabs)/home";
  }
  if (type === "reminder_evening_summary" || type === "reminder_log_evening") {
    if (data?.firstMissing === "medication") return "/logs/medication";
    return type === "reminder_evening_summary" ? "/(tabs)/operations" : "/(tabs)/home";
  }
  if (type === "reminder_glucose") return "/logs/glucose";
  if (type === "reminder_bp") return "/logs/blood-pressure";
  if (
    type === "reminder_medication" ||
    type === "reminder_medication_morning" ||
    type === "reminder_medication_evening"
  ) {
    return "/logs/medication";
  }

  // Care circle (invitation, accepted, rejected, removed, permission_changed)
  if (
    type === "care_circle_invitation" ||
    type === "care_circle_accepted" ||
    type === "care_circle_rejected" ||
    type === "care_circle_removed" ||
    type === "care_circle_permission_changed"
  ) {
    return "/care-circle";
  }

  // Subscription / An Tâm lifecycle
  if (
    type === "subscription_activated" ||
    type === "subscription_expiring_soon" ||
    type === "subscription_expired"
  ) {
    return "/subscription";
  }

  // Payment / Wallet
  if (
    type === "payment_failed" ||
    type === "wallet_topup_success" ||
    type === "wallet_low_balance"
  ) {
    return "/wallet";
  }

  // Engagement
  if (type === "weekly_wellness_summary") {
    return "/(tabs)/home";
  }
  if (type === "profile_incomplete") {
    return "/onboarding";
  }
  if (type === "health_feed") {
    const contentId =
      (data?.contentId as string) || (data?.content_id as string);
    if (contentId) return `/feed/${contentId}`;
    return "/feed";
  }
  if (type === "doctor_ivr_session" || type === "doctor_ivr_reply") {
    if (!isExpertConsultationEnabled) return "/(tabs)/home";
    const sessionId = String(data?.sessionId || "");
    if (
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(
        sessionId
      )
    )
      return {
        pathname: "/doctor-interview/[sessionId]",
        params: {
          sessionId,
          ...(type === "doctor_ivr_session" ? { start: "1" } : {}),
        },
      };
    return "/doctor-consultation";
  }
  if (type === "doctor_care") {
    if (!isDoctorCareEnabled) return "/(tabs)/home";
    return {
      pathname: "/doctor-care",
      params: { relationshipId: String(data?.relationship_id || "") },
    };
  }
  if (
    type === "doctor_message" ||
    type === "doctor_consultation_accepted" ||
    type === "doctor_consultation_completed" ||
    type === "doctor_consultation_retry_ready" ||
    type === "doctor_consultation_payment_confirmed"
  ) {
    if (!isExpertConsultationEnabled) return "/(tabs)/home";
    const taskId = data?.task_id as string;
    const tenantId = data?.tenant_id as string;
    if (taskId)
      return {
        pathname: "/doctor-consultation/[taskId]",
        params: {
          taskId,
          ...(tenantId ? { tenantId } : {}),
        },
      };
    return "/doctor-consultation";
  }

  // Emergency / Caregiver → vào home, modal sẽ tự fetch và hiện
  if (
    type === "caregiver_alert" ||
    type === "emergency" ||
    type === "caregiver_confirmed"
  ) {
    return "/(tabs)/home";
  }

  // Milestones / streaks
  if (
    type === "streak_7" ||
    type === "streak_14" ||
    type === "streak_30" ||
    type === "weekly_recap" ||
    type === "milestone" ||
    type === "streak_start" ||
    type === "streak_milestone"
  ) {
    return "/(tabs)/missions";
  }

  return null;
}

/**
 * Get the number of pending notifications
 */
export async function getBadgeCount(): Promise<number> {
  try {
    return await Notifications.getBadgeCountAsync();
  } catch (error) {
    return 0;
  }
}

/**
 * Set the app badge count
 */
export async function setBadgeCount(count: number): Promise<void> {
  try {
    await Notifications.setBadgeCountAsync(count);
  } catch (error) {}
}

/**
 * Clear all notifications
 */
export async function clearAllNotifications(): Promise<void> {
  try {
    await Notifications.dismissAllNotificationsAsync();
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch (error) {}
}
