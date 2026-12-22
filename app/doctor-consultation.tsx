import { FeatureLoadingScreen, useFeatureLoading } from "@/components/state/FeatureLoadingScreen";
import { LinearGradient } from "expo-linear-gradient";
import { DoctorConsultationIntake } from "../src/features/doctor-consultation/DoctorConsultationIntake";
import { ConsultationPaymentPanel, type ConsultationPayment } from "../src/features/doctor-consultation/ConsultationPaymentPanel";
import { isActiveConsultation, listConsultationTasks, type ConsultationTask } from "../src/features/doctor-consultation/consultation-tasks";
import { useConsultationPaymentStatus } from "../src/features/doctor-consultation/useConsultationPaymentStatus";
import { useConsultationDraft } from "../src/features/doctor-consultation/useConsultationDraft";
import { useConsultationScreening } from "../src/features/doctor-consultation/useConsultationScreening";
import { runNativePermission } from "../src/lib/native-permissions";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import {
  BackHandler,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { File as CacheFile } from "expo-file-system";
import { ScaledText as Text } from "../src/components/ScaledText";
import { AppAlertModal } from "../src/components/AppAlertModal";
import { LabeledRefreshControl } from "../src/components/LabeledRefreshControl";
import { ScreenBackButton } from "../src/components/ScreenHeaderButton";
import { useAuthStore } from "../src/features/auth/auth.store";
import { apiClient, getApiErrorMessage } from "../src/lib/apiClient";
import { env } from "../src/lib/env";
import { healthStoreSession } from "../src/lib/healthStoreSession";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useThemeColors } from "../src/hooks/useThemeColors";
import { useGuardedRouter as useRouter } from "../src/hooks/useGuardedRouter";
import { showToast } from "../src/stores/toast.store";

type SharedCheckinPreview = {
  checkin_id: number;
  phase_id: string;
  completed_at: string;
  severity: "low" | "medium" | "high" | "emergency";
  location_detail: string | null;
  answers: { question: string; answer: string }[];
  baseline_answers: { question: string; answer: string }[];
};
type CheckinPreviewState = {
  key: string;
  data?: SharedCheckinPreview;
  error?: string;
  returnToCheckin?: boolean;
};
type DoctorTaskResponse = {
  ok: boolean;
  data?: {
    task_id?: string;
    tenant_id?: string;
    payment?: ConsultationPayment;
    reused_payment?: boolean;
    prepay_offer?: { amount: number };
  };
};
type PendingAttachment = {
  id: string;
  kind: "image" | "pdf";
  uri: string;
  name: string;
  mimeType: string;
  webFile?: File;
};

const MAX_CONSULTATION_IMAGES = 5;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const CHECKIN_BLOCK_CODES = new Set([
  "CHECKIN_UNAVAILABLE",
  "CHECKIN_NEEDS_IN_PERSON",
  "CHECKIN_WARNINGS_UNCLEAR",
  "REMOTE_CARE_EMERGENCY_BLOCKED",
]);
const shouldReturnToCheckin = (error: unknown) =>
  Boolean(error && typeof error === "object" && "code" in error &&
    typeof error.code === "string" && CHECKIN_BLOCK_CODES.has(error.code));

const IMAGE_MIME_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const removeCachedDocument = (uri: string | null) => {
  if (!uri?.startsWith("file://")) return;
  try {
    new CacheFile(uri).delete();
  } catch {
    // The cache may have been cleared by the OS already.
  }
};

const CONSULTATION_STEPS = [
  { step: 1, labelKey: "doctorConsultationStepCondition" },
  { step: 2, labelKey: "doctorConsultationStepScreening" },
  { step: 3, labelKey: "doctorConsultationStepReview" },
] as const;
type ConsultationStep = (typeof CONSULTATION_STEPS)[number]["step"];
const createSubmissionTaskId = () =>
  `doctor-task:${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 14)}`;
const PENDING_SUBMISSION_KEY = "@asinu/doctor-consultation/pending-task-id";
const createClientMessageId = () => {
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

export default function DoctorConsultationScreen() {
  const [draftVersion, setDraftVersion] = useState(0);
  return (
    <DoctorConsultationForm
      key={draftVersion}
      onDiscarded={() => setDraftVersion((version) => version + 1)}
    />
  );
}

function DoctorConsultationForm({ onDiscarded }: { onDiscarded: () => void }) {
  const { t, i18n } = useTranslation("home");
  const router = useRouter();
  const { colors, isDark } = useThemeColors();
  const profile = useAuthStore((state) => state.profile);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    previousTaskId?: string;
    checkinId?: string;
    checkinPhase?: string;
    tenantId?: string;
  }>();
  const previousTaskId =
    typeof params.previousTaskId === "string"
      ? params.previousTaskId
      : undefined;
  const parentTenant =
    typeof params.tenantId === "string" ? params.tenantId : undefined;
  const [reconsultationReady, setReconsultationReady] = useState(
    !previousTaskId
  );
  const checkinId = Number(params.checkinId);
  const checkinPhase = typeof params.checkinPhase === "string" ? params.checkinPhase : "";
  const fromCheckin = !previousTaskId && (params.checkinId !== undefined || params.checkinPhase !== undefined);
  const draftScope = fromCheckin ? `checkin:${checkinId}:${checkinPhase}` : previousTaskId ?? "";
  const pendingSubmissionKey = `${PENDING_SUBMISSION_KEY}:${
    profile?.id ?? "anonymous"
  }:${draftScope || "new"}`;

  const [preview, setPreview] = useState<CheckinPreviewState | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const checkinPreview = preview?.key === pendingSubmissionKey ? preview : null;
  const attachedCheckin = checkinPreview?.data;
  useEffect(() => {
    if (!fromCheckin || !profile?.id) return;
    let active = true;
    const controller = new AbortController();
    setPreview(null);
    if (!Number.isSafeInteger(checkinId) || checkinId <= 0 || !checkinPhase) {
      setPreview({ key: pendingSubmissionKey, error: t("doctorCheckinUnavailable"), returnToCheckin: true });
    } else {
      apiClient<{ data: SharedCheckinPreview }>("/api/doctor/checkin-preview", {
        method: "POST", body: { checkin_id: checkinId, phase_id: checkinPhase }, signal: controller.signal,
      }).then(({ data }) => {
        if (active) setPreview({ key: pendingSubmissionKey, data });
      }).catch((error) => {
        if (active) setPreview({
          key: pendingSubmissionKey,
          error: getApiErrorMessage(error, t, "doctorCheckinUnavailable"),
          returnToCheckin: shouldReturnToCheckin(error),
        });
      });
    }
    return () => { active = false; controller.abort(); };
  }, [fromCheckin, profile?.id, checkinId, checkinPhase, pendingSubmissionKey, previewAttempt, t]);

  const [selectedStep, setCurrentStep] = useState<ConsultationStep | null>(null);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [emergencyConfirmed, setEmergencyConfirmed] = useState(false);

  // Form State
  const conditionDraft = useConsultationDraft(
    profile?.id ?? null,
    draftScope
  );
  const {
    summary,
    answers: savedAnswers,
    locale: savedLocale,
    screeningConfirmed,
  } = conditionDraft.values;
  const screeningLocale = i18n.language.startsWith("en") ? "en" : "vi";
  const answers = savedLocale === screeningLocale ? savedAnswers : [];
  const screening = useConsultationScreening({
    owner: profile?.id ?? null,
    ready: !fromCheckin && conditionDraft.ready,
    summary,
    answers,
    locale: screeningLocale,
    onAnswersChange: (value) => {
      conditionDraft.update("locale", screeningLocale);
      conditionDraft.update("answers", value);
      setConsentAccepted(false);
      setEmergencyConfirmed(false);
    },
    onReady: () => {
      if (currentStep === 2) showToast(t("doctorScreeningRecorded"), "success");
    },
  });
  const {
    symptom_onset: symptomOnset,
    progression,
    severity,
  } = screening.result?.intake ?? {};
  const screeningReady =
    screening.result?.status === "ready" &&
    screening.result.suitable_for_remote_care;
  const resumeAtReview = screeningConfirmed && savedLocale === screeningLocale && screeningReady;
  const restoredStep = resumeAtReview ? 3 : answers.length > 0 ? 2 : 1;
  const requestedStep = conditionDraft.ready && summary.trim()
    ? selectedStep ?? restoredStep
    : 1;
  const needsScreening = !fromCheckin && requestedStep > 2 && !screeningReady;
  const currentStep = fromCheckin ? 3 : needsScreening ? 2 : requestedStep;
  const visibleSteps = fromCheckin ? CONSULTATION_STEPS.slice(2) : CONSULTATION_STEPS;
  const canGoBack = fromCheckin || currentStep === 1;
  useFocusEffect(useCallback(() => {
    if (canGoBack || Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => subscription.remove();
  }, [canGoBack]));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const showLoading = useFeatureLoading(!isDiscarding && (
    (currentStep === 1 && !conditionDraft.ready)
    || (fromCheckin && !attachedCheckin && !checkinPreview?.error)
  ));
  const [discardVisible, setDiscardVisible] = useState(false);
  const formBusy = useRef(false);
  const liveDraftKey = useRef<string | null>(pendingSubmissionKey);
  useEffect(() => {
    liveDraftKey.current = pendingSubmissionKey;
    return () => {
      liveDraftKey.current = null;
    };
  }, [pendingSubmissionKey]);
  const [activeConsultation, setActiveConsultation] = useState<ConsultationTask | null>(null);
  const [activeWarningVisible, setActiveWarningVisible] = useState(false);
  const activeWarningTaskRef = useRef<string | null>(null);
  const defaultTenantId = previousTaskId && parentTenant ? parentTenant : env.doctorTenantId;
  const [refreshing, setRefreshing] = useState(false);
  const refreshInFlight = useRef(false);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [checkout, setCheckout] = useState<{
    key: string; taskId: string; tenantId: string; payment: ConsultationPayment;
  } | null>(null);
  const activeCheckout = checkout?.key === pendingSubmissionKey ? checkout : null;
  const [prepayOffer, setPrepayOffer] = useState<{ key: string; amount: number } | null>(null);
  const activePrepayOffer = prepayOffer?.key === pendingSubmissionKey ? prepayOffer : null;
  const [pickingAttachment, setPickingAttachment] = useState(false);
  const pickerInFlight = useRef(false);
  const cachedDocument = useRef<string | null>(null);
  const imageCount = pendingAttachments.filter(({ kind }) => kind === "image").length;
  const hasDocument = pendingAttachments.some(({ kind }) => kind === "pdf");

  useEffect(() => {
    setCurrentStep(null);
    setConsentAccepted(false);
    setEmergencyConfirmed(false);
    setDiscardVisible(false);
    setIsDiscarding(false);
  }, [pendingSubmissionKey]);

  useEffect(() => {
    if (needsScreening) {
      setCurrentStep(2);
      setConsentAccepted(false);
      setEmergencyConfirmed(false);
    }
  }, [needsScreening]);

  const submissionTaskIdRef = useRef<string | null>(null);
  const uploadedAttachmentIds = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    submissionTaskIdRef.current = null;
    uploadedAttachmentIds.current.clear();
    setPendingAttachments([]);
    setPickingAttachment(false);
    void AsyncStorage.getItem(pendingSubmissionKey).then((taskId) => {
      if (!active) return;
      if (taskId && !submissionTaskIdRef.current)
        submissionTaskIdRef.current = taskId;
    });
    return () => {
      active = false;
      removeCachedDocument(cachedDocument.current);
      cachedDocument.current = null;
    };
  }, [pendingSubmissionKey]);

  useEffect(() => {
    let active = true;
    setReconsultationReady(!previousTaskId);
    if (previousTaskId && parentTenant) {
      apiClient<{ data?: { tenant_id: string } }>(
        `/api/doctor/tasks/${encodeURIComponent(
          previousTaskId
        )}/reconsultation?tenant_id=${encodeURIComponent(parentTenant)}`
      )
        .then((result) => {
          if (active && result.data?.tenant_id === parentTenant) setReconsultationReady(true);
        })
        .catch((error) => {
          if (active)
            showToast(
              getApiErrorMessage(error, t, t("doctorCareError")),
              "error"
            );
        });
    }
    return () => {
      active = false;
    };
  }, [previousTaskId, parentTenant, t]);

  const loadTasks = async (signal?: AbortSignal) => {
    try {
      const nextTasks = await listConsultationTasks(signal);
      if (signal?.aborted) return;
      const current = nextTasks.find((task) => !task.status || isActiveConsultation(task)) ?? null;
      setActiveConsultation(current);
      if (current && activeWarningTaskRef.current !== current.task_id) {
        activeWarningTaskRef.current = current.task_id;
        setActiveWarningVisible(true);
      }
      if (!current) activeWarningTaskRef.current = null;
    } catch {
      if (!signal?.aborted) setActiveConsultation(null);
    }
  };

  useEffect(() => {
    const request = new AbortController();
    void loadTasks(request.signal);
    return () => request.abort();
  }, [profile?.id]);

  const handleRefresh = async () => {
    if (refreshInFlight.current || isSubmitting) return;
    refreshInFlight.current = true;
    setRefreshing(true);
    try {
      await loadTasks();
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  };

  const pickAttachment = async (kind: PendingAttachment["kind"]) => {
    const remainingImages = MAX_CONSULTATION_IMAGES - imageCount;
    if (pickerInFlight.current || formBusy.current || (kind === "image" ? remainingImages <= 0 : hasDocument)) return;

    const session = healthStoreSession.capture();
    const isCurrent = () =>
      liveDraftKey.current === pendingSubmissionKey && healthStoreSession.isCurrent(session);
    if (!isCurrent()) return;
    pickerInFlight.current = true;
    setPickingAttachment(true);
    try {
      if (kind === "pdf") {
        const { getDocumentAsync } = await import("expo-document-picker");
        const result = await runNativePermission(
          () => getDocumentAsync({ type: "application/pdf", multiple: false, copyToCacheDirectory: true, base64: false }),
          { key: "consultation-document-picker" }
        );
        const document = result.canceled ? undefined : result.assets[0];
        if (!document) return;
        const validType = /\.pdf$/i.test(document.name) &&
          (!document.mimeType || document.mimeType === "application/pdf" || document.mimeType === "application/octet-stream");
        const tooLarge = (document.size ?? 0) > MAX_ATTACHMENT_BYTES;
        if (!isCurrent() || !validType || tooLarge) {
          removeCachedDocument(document.uri);
          if (isCurrent()) showToast(t(tooLarge ? "doctorConsultationAttachmentTooLarge" : "doctorConsultationAttachmentFormat"), "error");
          return;
        }
        cachedDocument.current = document.uri;
        setPendingAttachments((attachments) => [...attachments, {
          id: createClientMessageId(),
          kind,
          uri: document.uri,
          name: document.name,
          mimeType: "application/pdf",
          webFile: document.file,
        }]);
        return;
      }

      const permission = await runNativePermission(
        () => ImagePicker.requestMediaLibraryPermissionsAsync(),
        { key: "photo-library", canRun: isCurrent }
      );
      if (!isCurrent()) return;
      if (!permission.granted) {
        showToast(t("doctorConsultationPhotoPermission"), "error");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: remainingImages,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        quality: 0.8,
      });
      if (result.canceled || !isCurrent()) return;

      const added: PendingAttachment[] = [];
      let tooLarge = false;
      let unsupported = false;
      for (const asset of result.assets.slice(0, remainingImages)) {
        const extension = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(asset.uri)?.[1]?.toLowerCase();
        const mimeType = (extension && IMAGE_MIME_TYPES[extension]) || asset.mimeType;
        const format = Object.keys(IMAGE_MIME_TYPES).find((key) => IMAGE_MIME_TYPES[key] === mimeType);
        if ((asset.fileSize ?? 0) > MAX_ATTACHMENT_BYTES) {
          tooLarge = true;
          continue;
        }
        if (!mimeType || !format) {
          unsupported = true;
          continue;
        }
        added.push({
          id: createClientMessageId(),
          kind,
          uri: asset.uri,
          name: (asset.fileName?.replace(/\.[^.]+$/, "") || "photo") + "." + format,
          mimeType,
          webFile: asset.file,
        });
      }
      setPendingAttachments((attachments) => [...attachments, ...added]);
      if (tooLarge || unsupported) {
        showToast(t(tooLarge ? "doctorConsultationAttachmentTooLarge" : "doctorConsultationAttachmentFormat"), "error");
      }
    } catch {
      if (isCurrent()) showToast(t("doctorConsultationAttachmentError"), "error");
    } finally {
      pickerInFlight.current = false;
      if (liveDraftKey.current === pendingSubmissionKey) setPickingAttachment(false);
    }
  };

  const removeAttachment = (attachment: PendingAttachment) => {
    if (attachment.kind === "pdf") {
      removeCachedDocument(attachment.uri);
      cachedDocument.current = null;
    }
    setPendingAttachments((attachments) => attachments.filter(({ id }) => id !== attachment.id));
  };

  const finishSubmission = async (
    taskId: string, tenantId: string, successKey: string, isCurrent: () => boolean
  ) => {
    for (const attachment of pendingAttachments) {
      if (!isCurrent()) return;
      if (uploadedAttachmentIds.current.has(attachment.id)) continue;
      const formData = new FormData();
      if (attachment.webFile) {
        formData.append("file", new File([attachment.webFile], attachment.name, { type: attachment.mimeType }));
      } else {
        formData.append("file", new CacheFile(attachment.uri));
      }
      await apiClient(
        `/api/doctor/tasks/${encodeURIComponent(taskId)}/attachments?tenant_id=${encodeURIComponent(tenantId)}`,
        {
          method: "POST",
          body: formData,
          timeoutMs: 45_000,
          headers: { "X-Client-Message-Id": attachment.id },
        }
      );
      if (isCurrent()) uploadedAttachmentIds.current.add(attachment.id);
    }
    if (!isCurrent()) return;
    await conditionDraft.clear();
    if (!isCurrent()) return;
    await AsyncStorage.removeItem(pendingSubmissionKey);
    if (!isCurrent()) return;
    submissionTaskIdRef.current = null;
    uploadedAttachmentIds.current.clear();
    removeCachedDocument(cachedDocument.current);
    cachedDocument.current = null;
    setPendingAttachments([]);
    setCheckout(null);
    router.replace({
      pathname: "/doctor-consultation/[taskId]",
      params: { taskId, tenantId },
    } as never);
    showToast(t(successKey), "success");
  };

  const paymentStatus = useConsultationPaymentStatus(activeCheckout, {
    async onConfirmed(isFocused, tenantId) {
      if (!activeCheckout || formBusy.current) return;
      const session = healthStoreSession.capture();
      const isCurrent = () => isFocused() && liveDraftKey.current === activeCheckout.key &&
        submissionTaskIdRef.current === activeCheckout.taskId && session.owner === profile?.id &&
        healthStoreSession.isCurrent(session);
      if (!isCurrent()) return;
      formBusy.current = true;
      setIsSubmitting(true);
      try {
        await finishSubmission(activeCheckout.taskId, tenantId, "doctorPaymentSuccess", isCurrent);
      } catch (error) {
        if (isCurrent()) showToast(getApiErrorMessage(error, t, "doctorConsultationAttachmentError"), "error");
      } finally {
        formBusy.current = false;
        if (liveDraftKey.current === activeCheckout.key) setIsSubmitting(false);
      }
    },
    onPending: () => showToast(t("doctorPaymentPending"), "info"),
    onError: (error) => showToast(getApiErrorMessage(error, t, "doctorConsultationError"), "error"),
  });

  const submit = async (allowPrepay = false) => {
    if (formBusy.current || pickerInFlight.current) return;
    const intakeReady = fromCheckin ? Boolean(attachedCheckin)
      : Boolean(summary.trim() && symptomOnset && progression && severity && screeningReady && emergencyConfirmed);
    if (
      !intakeReady ||
      !consentAccepted ||
      !reconsultationReady ||
      isSubmitting
    ) {
      showToast(t("doctorConsultationRequired"), "error");
      return;
    }
    formBusy.current = true;
    setIsSubmitting(true);
    const submissionTaskId =
      submissionTaskIdRef.current ?? createSubmissionTaskId();
    submissionTaskIdRef.current = submissionTaskId;
    const session = healthStoreSession.capture();
    const isCurrent = () => liveDraftKey.current === pendingSubmissionKey && healthStoreSession.isCurrent(session);
    let sendingAttachments = false;
    try {
      await AsyncStorage.setItem(pendingSubmissionKey, submissionTaskId);
      if (!isCurrent()) return;
      const response = await apiClient<DoctorTaskResponse>(
        "/api/doctor/tasks",
        {
          method: "POST",
          body: {
            tenant_id: defaultTenantId,
            specialty: "general",
            auto_assign: true,
            ...(allowPrepay ? { allow_prepay_without_doctor: true } : {}),
            service_flow: "clinical",
            priority: "normal",
            source_channel: "asinu-mobile",
            service_code: "doctor-consultation",
            ...(fromCheckin ? {
              checkin: { checkin_id: checkinId, phase_id: checkinPhase, share_health_record: consentAccepted },
            } : {
              summary: summary.trim(),
              clinical_intake: {
                symptom_onset: symptomOnset,
                progression,
                severity,
                emergency_confirmation: true,
                screening_answers: answers,
                screening_locale: screeningLocale,
              },
            }),
            consent_version: profile?.consentVersion || "v1.0.0",
            task_id: submissionTaskId,
            ...(previousTaskId ? { previous_task_id: previousTaskId } : {}),
          },
        }
      );
      if (!isCurrent()) return;
      const taskId = response.data?.task_id;
      const routingTenantId = response.data?.tenant_id ?? defaultTenantId;
      if (taskId) {
        sendingAttachments = pendingAttachments.length > 0;
        await finishSubmission(
          taskId,
          routingTenantId,
          response.data?.reused_payment ? "doctorConsultationPaymentReused" : "doctorConsultationSuccess",
          isCurrent,
        );
      } else if (response.data?.payment) {
        setCheckout({ key: pendingSubmissionKey, taskId: submissionTaskId, tenantId: routingTenantId, payment: response.data.payment });
      } else if (response.data?.prepay_offer) {
        setPrepayOffer({ key: pendingSubmissionKey, amount: response.data.prepay_offer.amount });
      } else {
        await loadTasks();
      }
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "DOCTOR_PAYMENT_UNAVAILABLE") {
        showToast(t("doctorPaymentUnavailable"), "error");
        return;
      }
      if (fromCheckin && shouldReturnToCheckin(error)) {
        setPreview({
          key: pendingSubmissionKey,
          error: getApiErrorMessage(error, t, "doctorCheckinUnavailable"),
          returnToCheckin: true,
        });
        setConsentAccepted(false);
        setCurrentStep(3);
        return;
      }
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        !fromCheckin && error.code === "CONSULTATION_SCREENING_REQUIRED"
      ) {
        setCurrentStep(2);
        setConsentAccepted(false);
        setEmergencyConfirmed(false);
        void screening.check();
      }
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "DOCTOR_TASK_CLOSED"
      ) {
        submissionTaskIdRef.current = null;
        uploadedAttachmentIds.current.clear();
        await AsyncStorage.removeItem(pendingSubmissionKey);
        showToast(t("doctorConsultationClosedRequest"), "error");
      } else {
        showToast(
          getApiErrorMessage(error, t, sendingAttachments ? "doctorConsultationAttachmentError" : "doctorConsultationError"),
          "error"
        );
      }
    } finally {
      formBusy.current = false;
      setIsSubmitting(false);
    }
  };

  const canDiscard =
    conditionDraft.ready &&
    (Boolean(summary) || selectedStep !== null || Boolean(attachedCheckin)) &&
    !isSubmitting &&
    !isDiscarding &&
    !pickingAttachment;
  const handleDiscard = async () => {
    if (formBusy.current || !canDiscard) return;
    const session = healthStoreSession.capture();
    const isCurrent = () =>
      liveDraftKey.current === pendingSubmissionKey &&
      session.owner === (profile?.id ?? null) &&
      (!session.owner || healthStoreSession.isCurrent(session));
    if (!isCurrent()) return;
    formBusy.current = true;
    setIsDiscarding(true);
    let removedTaskId: string | null = null;
    try {
      const savedTaskId = await AsyncStorage.getItem(pendingSubmissionKey);
      if (!isCurrent()) return;
      await AsyncStorage.removeItem(pendingSubmissionKey);
      removedTaskId = submissionTaskIdRef.current ?? savedTaskId;
      if (!isCurrent()) return;
      if (!(await conditionDraft.clear({ discard: true }))) return;
      if (!isCurrent()) return;
      showToast(t("doctorConsultationDiscarded"), "success");
      if (fromCheckin) router.back(); else onDiscarded();
    } catch {
      if (!isCurrent()) return;
      if (removedTaskId) {
        await AsyncStorage.setItem(pendingSubmissionKey, removedTaskId).catch(() => {});
      }
      if (isCurrent()) showToast(t("doctorConsultationDiscardError"), "error");
    } finally {
      formBusy.current = false;
      if (liveDraftKey.current === pendingSubmissionKey) setIsDiscarding(false);
    }
  };

  const handleStartScreening = () => {
    if (formBusy.current || currentStep !== 1 || !conditionDraft.ready || !summary.trim()) return;
    Keyboard.dismiss();
    setCurrentStep(2);
    return screening.check();
  };

  const handleReview = () => {
    if (formBusy.current || currentStep !== 2) return;
    if (!screeningReady || !symptomOnset || !progression || !severity) {
      showToast(t("doctorConsultationScreeningRequired"), "error");
      return;
    }
    if (!summary.trim()) {
      showToast(t("doctorConsultationSummaryRequired"), "error");
      return;
    }
    if (!conditionDraft.update("screeningConfirmed", true)) return;
    setCurrentStep(3);
  };

  const handleConfirm = () => {
    if (!fromCheckin && !emergencyConfirmed) {
      showToast(t("doctorConsultationEmergencyRequired"), "error");
      return;
    }
    if (!consentAccepted) {
      showToast(t("doctorConsultationConsentRequired"), "error");
      return;
    }
    void submit();
  };

  return (
    <>
      {activeCheckout && (
        <ConsultationPaymentPanel
          key={activeCheckout.payment.order_code}
          payment={activeCheckout.payment}
          waitingForDoctor={activeCheckout.payment.waiting_for_doctor === true || paymentStatus.waitingForDoctor}
          busy={isSubmitting || paymentStatus.checking}
          check={paymentStatus.check}
          close={() => setCheckout(null)}
        />
      )}
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={[
          styles.screen,
          { backgroundColor: currentStep >= 3 || isDark ? colors.background : "#F5FBFC" },
        ]}
      >
        {currentStep < 3 && (
          <LinearGradient
            pointerEvents="none"
            accessible={false}
            colors={
              isDark
                ? ["#12312F", "#151F28", "#0F1117"]
                : ["#E1F3EF", "#F0F8F7", "#F1F6FB"]
            }
            locations={[0, 0.4, 1]}
            style={StyleSheet.absoluteFill}
          />
        )}

        <Stack.Screen options={{ headerShown: false, gestureEnabled: canGoBack }} />

        {/* Top Header Bar with Standard Back Button */}
        <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
          {canGoBack ? (
            <ScreenBackButton onPress={() => router.back()} disabled={isDiscarding} />
          ) : (
            <View style={styles.topBarSpacer} />
          )}
          <Text
            numberOfLines={2}
            style={[styles.topBarTitle, { color: colors.textPrimary }]}
          >
            {t("doctorConsultationHeaderTitle")}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !canDiscard }}
            disabled={!canDiscard}
            onPress={() => {
              Keyboard.dismiss();
              setDiscardVisible(true);
            }}
            style={styles.discardAction}
          >
            <Text style={[styles.discardActionText, { color: canDiscard ? colors.danger : colors.textSecondary }]}>
              {t("doctorConsultationDiscardAction")}
            </Text>
          </Pressable>
        </View>

        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t(CONSULTATION_STEPS[currentStep - 1].labelKey)}
          accessibilityValue={{ min: 1, max: visibleSteps.length, now: fromCheckin ? currentStep - 2 : currentStep }}
          style={[styles.stepperContainer, { borderBottomColor: colors.border }]}
        >
          {visibleSteps.map(({ step, labelKey }, index) => {
            const active = step === currentStep;
            const complete = step < currentStep;
            const badgeInk = active
              ? isDark ? colors.background : colors.surface
              : complete ? colors.primaryText : colors.textSecondary;
            return (
              <View key={step} style={styles.stepTabItem}>
                <View style={styles.stepTabContent}>
                  <View style={[styles.stepBadge, {
                    backgroundColor: active
                      ? colors.primaryText
                      : complete ? colors.primaryLight : colors.surfaceMuted,
                  }]}>
                    {complete ? (
                      <Ionicons accessible={false} name="checkmark" size={13} color={badgeInk} />
                    ) : (
                      <Text style={[styles.stepNumber, { color: badgeInk }]}>{index + 1}</Text>
                    )}
                  </View>
                  <Text style={[
                    styles.stepTitle,
                    active && styles.stepTitleActive,
                    { color: active ? colors.primaryText : colors.textSecondary },
                  ]}>
                    {t(labelKey)}
                  </Text>
                </View>
                {active && <View style={[styles.stepActiveUnderline, { backgroundColor: colors.primaryText }]} />}
              </View>
            );
          })}
        </View>

        {/* Wizard Scrollable Content */}
        <ScrollView
          key={currentStep === 2 && screening.result?.isDone && !screening.busy ? "screening-result" : currentStep}
          contentContainerStyle={[
            styles.content,
            showLoading && { flexGrow: 1 },
            { paddingBottom: currentStep >= 3 ? 20 : insets.bottom + 24 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          alwaysBounceVertical
          refreshControl={
            <LabeledRefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              enabled={!isSubmitting && !isDiscarding}
              tintColor={colors.primaryText}
              colors={[colors.primaryText]}
            />
          }
        >
          {/* ========================================================================= */}
          {previousTaskId && (
            <Text
              style={{
                color: colors.textPrimary,
                marginBottom: 12,
                fontWeight: "600",
              }}
            >
              {t("doctorReconsult")}
            </Text>
          )}
          {/* Mô tả và sàng lọc */}
          {/* ========================================================================= */}
          {showLoading && <FeatureLoadingScreen />}
          {isDiscarding && (
            <LoadingIndicator
              accessibilityLabel={t("common:loading")}
              color={colors.primaryText}
            />
          )}
          {!showLoading && currentStep <= 2 && conditionDraft.ready && !isDiscarding && (
            <DoctorConsultationIntake
              key={pendingSubmissionKey}
              stage={currentStep === 1 ? "description" : "screening"}
              summary={summary}
              screening={screening}
              onSummaryChange={(value) => {
                if (formBusy.current || !conditionDraft.update("summary", value)) return;
                screening.reset();
                setConsentAccepted(false);
                setEmergencyConfirmed(false);
              }}
              onStartScreening={handleStartScreening}
              onContinue={handleReview}
            />
          )}

          {!showLoading && fromCheckin && !attachedCheckin && checkinPreview?.error && (
            <View style={styles.checkinNotice} accessibilityLiveRegion="polite">
                <Text accessibilityRole="alert" style={{ color: colors.textPrimary }}>{checkinPreview.error}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    if (!checkinPreview.returnToCheckin) {
                      setPreviewAttempt((value) => value + 1);
                    } else if (router.canGoBack()) {
                      router.back();
                    } else {
                      router.replace("/checkin");
                    }
                  }}
                  style={({ pressed }) => [
                    styles.checkinNoticeAction,
                    { backgroundColor: colors.primaryText },
                    pressed && styles.expertPressed,
                  ]}
                >
                  <Text style={[styles.expertContinueText, { color: isDark ? colors.background : colors.surface }]}>
                    {t(checkinPreview.returnToCheckin ? "doctorCheckinReturnAction" : "common:retry")}
                  </Text>
                </Pressable>
            </View>
          )}
          {!showLoading && currentStep === 3 && !isDiscarding && (!fromCheckin || attachedCheckin) && (
            <View style={styles.reviewStep}>
              <Text accessibilityRole="header" style={[styles.reviewHeading, { color: colors.textPrimary }]}>
                {t("doctorConsultationReviewTitle")}
              </Text>

              <View style={[styles.reviewSummary, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                {attachedCheckin && <View style={styles.reviewField}>
                  <Text style={[styles.reviewLabel, { color: colors.textSecondary }]}>{t("doctorCheckinAttachmentTitle")}</Text>
                  {attachedCheckin.location_detail && (
                    <Text style={[styles.reviewBody, { color: colors.textPrimary }]}>
                      {attachedCheckin.location_detail}
                    </Text>
                  )}
                  {[
                    { label: t("doctorCheckinCurrentAnswers"), entries: attachedCheckin.answers },
                    { label: t("doctorCheckinPreviousAnswers"), entries: attachedCheckin.baseline_answers },
                  ].map(({ label, entries }) => entries?.length > 0 && (
                    <View key={label} style={styles.reviewField}>
                      <Text style={[styles.reviewLabel, { color: colors.textSecondary }]}>{label}</Text>
                      {entries.map(({ question, answer }, index) => (
                        <View key={index} style={styles.reviewField}>
                          <Text style={[styles.reviewLabel, { color: colors.textPrimary }]}>{question}</Text>
                          <Text style={[styles.reviewBody, { color: colors.textPrimary }]}>{answer}</Text>
                        </View>
                      ))}
                    </View>
                  ))}
                </View>}
                <View style={[styles.reviewQueue, { backgroundColor: colors.primaryLight }]}>
                  <Ionicons accessible={false} name="time-outline" size={22} color={colors.primaryText} />
                  <Text style={[styles.reviewQueueText, { color: colors.primaryText }]}>
                    {t("doctorConsultationAutoAssignNotice")}
                  </Text>
                </View>
                {fromCheckin && (
                  <Text style={[styles.reviewLabel, { color: colors.textSecondary }]}>
                    {t("doctorCheckinPaymentPolicy")}
                  </Text>
                )}
              </View>

              <View style={styles.attachmentSection}>
                <Text accessibilityRole="header" style={[styles.expertOptionTitle, { color: colors.textPrimary }]}>
                  {t("doctorConsultationPreAttachmentTitle")}
                </Text>
                <View style={styles.attachmentActions}>
                  {([
                    { kind: "image", icon: "image-outline", disabled: imageCount >= MAX_CONSULTATION_IMAGES,
                      label: t("doctorConsultationAttachImages", { count: imageCount, limit: MAX_CONSULTATION_IMAGES }) },
                    { kind: "pdf", icon: "document-text-outline", disabled: hasDocument,
                      label: t("doctorConsultationAttachDocument", { count: hasDocument ? 1 : 0 }) },
                  ] as const).map(({ kind, icon, disabled, label }) => (
                    <Pressable
                      key={kind}
                      accessibilityRole="button"
                      accessibilityState={{ disabled: disabled || pickingAttachment }}
                      disabled={disabled || pickingAttachment}
                      onPress={() => void pickAttachment(kind)}
                      style={({ pressed }) => [
                        styles.attachOption,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                        (pressed || disabled) && styles.expertPressed,
                      ]}
                    >
                      <Ionicons accessible={false} name={icon} size={19} color={colors.primaryText} />
                      <Text style={[styles.expertActionLabel, { color: colors.textPrimary }]}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
                {pendingAttachments.map((attachment) => (
                  <View key={attachment.id} style={[styles.attachmentPreviewBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    {attachment.kind === "image" ? (
                      <Image source={{ uri: attachment.uri }} style={styles.attachmentThumbnail} />
                    ) : (
                      <View style={[styles.attachmentThumbnail, styles.documentThumbnail, { backgroundColor: colors.primaryLight }]}>
                        <Ionicons accessible={false} name="document-text-outline" size={20} color={colors.primaryText} />
                      </View>
                    )}
                    <Text numberOfLines={2} style={[styles.expertTextColumn, { color: colors.textPrimary }]}>
                      {attachment.name}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t("doctorConsultationRemoveAttachment", { name: attachment.name })}
                      disabled={pickingAttachment}
                      onPress={() => removeAttachment(attachment)}
                      style={styles.attachmentRemoveIcon}
                    >
                      <Ionicons accessible={false} name="close" size={20} color={colors.textSecondary} />
                    </Pressable>
                  </View>
                ))}
              </View>

              <View style={[
                styles.reviewWarning,
                { backgroundColor: isDark ? "#29191D" : "#FFF4F3", borderColor: isDark ? "#624045" : "#F0CDC8" },
              ]}>
                <Ionicons accessible={false} name="warning-outline" size={24} color={colors.danger} />
                <Text style={[styles.reviewBody, { color: colors.textPrimary }]}>
                  {t("doctorConsultationEmergencyNotice")}
                </Text>
              </View>

              <View style={styles.reviewConfirmations}>
                {([
                  ...(!fromCheckin ? [{ key: "doctorConsultationEmergencyConfirm", checked: emergencyConfirmed, setChecked: setEmergencyConfirmed }] : []),
                  { key: fromCheckin ? "doctorCheckinShareConsent" : "doctorConsultationConsent", checked: consentAccepted, setChecked: setConsentAccepted },
                ] as const).map(({ key, checked, setChecked }) => (
                  <Pressable
                    key={key}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    onPress={() => setChecked((value) => !value)}
                    style={({ pressed }) => [
                      styles.reviewCheckboxRow,
                      {
                        backgroundColor: checked ? colors.primaryLight : colors.surface,
                        borderColor: checked ? colors.primaryText : colors.border,
                      },
                      pressed && styles.expertPressed,
                    ]}
                  >
                    <View style={[
                      styles.reviewCheckbox,
                      {
                        backgroundColor: checked ? colors.primaryText : colors.surface,
                        borderColor: checked ? colors.primaryText : colors.textSecondary,
                      },
                    ]}>
                      {checked && (
                        <Ionicons accessible={false} name="checkmark" size={16} color={isDark ? colors.background : colors.surface} />
                      )}
                    </View>
                    <Text style={[styles.reviewBody, { color: colors.textPrimary }]}>{t(key)}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
        </ScrollView>
        {!showLoading && currentStep === 3 && !isDiscarding && (!fromCheckin || attachedCheckin) && (
          <View style={[
            styles.expertFooter,
            { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 12) },
          ]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: isSubmitting || pickingAttachment || !reconsultationReady, busy: isSubmitting }}
              disabled={isSubmitting || pickingAttachment || !reconsultationReady}
              onPress={handleConfirm}
              style={({ pressed }) => [
                styles.expertContinue,
                styles.reviewSubmit,
                { backgroundColor: colors.primaryText },
                pressed && styles.expertPressed,
              ]}
            >
              {isSubmitting ? (
                <LoadingIndicator
                  accessibilityLabel={t("doctorConsultationSubmitting")}
                  color={isDark ? colors.background : colors.surface}
                  labelStyle={{ color: isDark ? colors.background : colors.surface }}
                />
              ) : (
                <Text style={[styles.reviewSubmitText, { color: isDark ? colors.background : colors.surface }]}>
                  {t("doctorConsultationSubmit")}
                </Text>
              )}
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>

      <AppAlertModal
        queued
        visible={Boolean(activePrepayOffer)}
        title={t("doctorPrepayTitle")}
        message={t("doctorPrepayMessage")}
        onDismiss={() => setPrepayOffer(null)}
        stackButtons
        buttons={[
          {
            text: t("doctorPrepayAction", {
              amount: new Intl.NumberFormat(screeningLocale === "en" ? "en-US" : "vi-VN", {
                style: "currency", currency: "VND",
              }).format(activePrepayOffer?.amount ?? 0),
            }),
            onPress: () => void submit(true),
          },
          { text: t("doctorConsultationContinueLater"), style: "cancel" },
        ]}
      />
      <AppAlertModal
        visible={discardVisible}
        title={t("doctorConsultationDiscardTitle")}
        message={t("doctorConsultationDiscardMessage")}
        onDismiss={() => setDiscardVisible(false)}
        buttons={[
          { text: t("doctorConsultationKeepDraft"), style: "cancel" },
          { text: t("doctorConsultationDiscardAction"), style: "destructive", onPress: handleDiscard },
        ]}
      />
      <AppAlertModal
        buttons={[
          {
            text: t("doctorConsultationOpenActive"),
            onPress: () => {
              if (!activeConsultation) return;
              router.push({
                pathname: "/doctor-consultation/[taskId]",
                params: {
                  taskId: activeConsultation.task_id,
                  tenantId: activeConsultation.tenant_id || defaultTenantId,
                },
              } as never);
            },
          },
          {
            text: t("doctorConsultationContinueLater"),
            style: "cancel",
          },
        ]}
        icon={{ name: "chat-processing-outline", color: "#3A968B" }}
        message={t("doctorConsultationActiveMessage")}
        onDismiss={() => setActiveWarningVisible(false)}
        title={t("doctorConsultationActiveTitle")}
        visible={activeWarningVisible && Boolean(activeConsultation)}
      />

    </>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  topBar: {
    alignItems: "center",
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingTop: Platform.OS === "ios" ? 52 : 16,
    paddingBottom: 10,
  },
  topBarSpacer: {
    width: 44,
  },
  topBarTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: "800",
    marginHorizontal: 10,
    textAlign: "center",
  },
  discardAction: {
    justifyContent: "center",
    maxWidth: "30%",
    minHeight: 44,
    minWidth: 44,
  },
  discardActionText: {
    fontSize: 13,
    fontWeight: "700",
    textAlign: "right",
  },
  stepperContainer: {
    borderBottomColor: "#E2ECE9",
    borderBottomWidth: 1,
    flexDirection: "row",
    paddingHorizontal: 16,
  },
  stepTabItem: {
    alignItems: "center",
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
    position: "relative",
  },
  stepTabContent: {
    alignItems: "center",
    flexDirection: "column",
    minWidth: 0,
    width: "100%",
    gap: 3,
    paddingHorizontal: 2,
    paddingBottom: 9,
    paddingTop: 6,
  },
  stepBadge: {
    alignItems: "center",
    borderRadius: 16,
    height: 32,
    justifyContent: "center",
    width: 32,
  },
  stepNumber: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  stepTitle: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    fontWeight: "500",
  },
  stepTitleActive: {
    fontWeight: "700",
  },
  stepActiveUnderline: {
    backgroundColor: "#3A968B",
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    bottom: 0,
    height: 3,
    left: 8,
    position: "absolute",
    right: 8,
  },
  content: {
    gap: 16,
    padding: 20,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  expertPressed: {
    opacity: 0.72,
  },
  checkinNotice: {
    gap: 10,
  },
  checkinNoticeAction: {
    alignItems: "center",
    alignSelf: "flex-start",
    borderRadius: 12,
    justifyContent: "center",
    maxWidth: "100%",
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  expertFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  expertContinue: {
    alignItems: "center",
    alignSelf: "center",
    borderRadius: 14,
    justifyContent: "center",
    maxWidth: 680,
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 10,
    width: "100%",
  },
  expertContinueText: {
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  reviewSubmit: {
    minHeight: 56,
  },
  reviewSubmitText: {
    fontSize: 18,
    fontWeight: "700",
    textAlign: "center",
  },
  expertOptionTitle: {
    fontSize: 15,
    fontWeight: "700",
  },
  expertTextColumn: {
    flex: 1,
    gap: 4,
    minWidth: 0,
  },
  expertActionLabel: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: "700",
  },
  attachmentSection: {
    gap: 8,
  },
  attachmentActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  attachOption: {
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    minHeight: 44,
    maxWidth: "100%",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  attachmentPreviewBox: {
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1.5,
    flexDirection: "row",
    gap: 12,
    marginTop: 4,
    padding: 10,
  },
  attachmentThumbnail: {
    borderRadius: 8,
    height: 44,
    width: 44,
  },
  documentThumbnail: {
    alignItems: "center",
    justifyContent: "center",
  },
  attachmentRemoveIcon: {
    alignItems: "center",
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  reviewStep: {
    gap: 18,
  },
  reviewHeading: {
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  reviewSummary: {
    borderRadius: 18,
    borderWidth: 1,
    gap: 14,
    padding: 16,
  },
  reviewField: {
    gap: 2,
  },
  reviewLabel: {
    fontSize: 15,
    fontWeight: "600",
  },
  reviewQueue: {
    alignItems: "center",
    borderRadius: 12,
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  reviewQueueText: {
    flex: 1,
    fontSize: 16,
    fontWeight: "600",
    minWidth: 0,
  },
  reviewWarning: {
    alignItems: "flex-start",
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    padding: 14,
  },
  reviewBody: {
    flex: 1,
    fontSize: 17,
    lineHeight: 26,
    minWidth: 0,
  },
  reviewConfirmations: {
    gap: 10,
  },
  reviewCheckboxRow: {
    alignItems: "flex-start",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    minHeight: 54,
    padding: 14,
  },
  reviewCheckbox: {
    alignItems: "center",
    borderRadius: 6,
    borderWidth: 1.5,
    height: 24,
    justifyContent: "center",
    marginTop: 2,
    width: 24,
  },
});
