import { formatDisplayDate, formatDisplayDateTime } from '@/lib/display-date';
import {
  DoctorIvrEntry,
  DoctorIvrInvitation,
} from "../../src/features/doctor-ivr/DoctorIvrEntry";
import { ConsultationCallScreen } from "../../src/features/doctor-consultation/ConsultationCallScreen";
import { ConsultationBusyModal } from "../../src/features/doctor-consultation/ConsultationBusyModal";
import { ConsultationPhotoViewer } from "../../src/features/doctor-consultation/ConsultationPhotoViewer";
import {
  ConsultationEncryptionPending,
  EncryptedConsultationChat,
} from "../../src/features/doctor-consultation/EncryptedConsultationChat";
import { consultationEncryptionSession } from "../../src/features/doctor-consultation/encrypted-consultation";
import { useConsultationScroll } from "../../src/features/doctor-consultation/use-consultation-scroll";
import {
  ProfessionalProfileModal,
  type DoctorProfessionalProfile,
} from "../../src/features/doctor-consultation/ProfessionalProfileModal";
import {
  consultationBrowserUrl,
  consultationInvitationMode,
  parseConsultationRoom,
  parseDirectCallInvitation,
  isDirectCallRoomId,
  type ConsultationCall,
  type ConsultationCallMode,
} from "../../src/features/doctor-consultation/consultation-call";
import type { PaidConsultationRetry } from "../../src/features/doctor-consultation/consultation-tasks";
import { runNativePermission } from "../../src/lib/native-permissions";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { File as NativeFile, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { Stack, useIsFocused, useLocalSearchParams } from "expo-router";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FeatureLoadingScreen, useFeatureLoading } from "@/components/state/FeatureLoadingScreen";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import { ChristmasBackdrop } from "@/components/Screen";
import {
  AppState,
  type AppStateStatus,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  type TextInput as NativeTextInput,
  View,
  Linking,
  Image,
} from "react-native";
import Svg, { Path, Circle } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScaledText as Text } from "../../src/components/ScaledText";
import { ScaledTextInput as TextInput } from "../../src/components/ScaledTextInput";
import { TypingDots } from "../../src/components/TypingIndicator";
import { AppAlertModal } from "../../src/components/AppAlertModal";
import { ModalToastHost } from "../../src/components/GlobalToastHost";
import { QueuedModal } from "../../src/components/QueuedModal";
import {
  AppActionSheetModal,
  type AppActionSheetAction,
} from "../../src/components/AppActionSheetModal";
import { ScreenBackButton } from "../../src/components/ScreenHeaderButton";
import { useThemeColors } from "../../src/hooks/useThemeColors";
import { useChristmasEnabled } from "../../src/features/christmas/christmas.store";
import { useGuardedRouter as useRouter } from "../../src/hooks/useGuardedRouter";
import { apiClient, getApiErrorMessage } from "../../src/lib/apiClient";
import { isPatientConsultationCallControlsEnabled } from "../../src/lib/appEnv";
import { env } from "../../src/lib/env";
import { tokenStore } from "../../src/lib/tokenStore";
import { showToast } from "../../src/stores/toast.store";
import { radius, spacing } from "../../src/styles";

const asinuConsultation = require("../../assets/images/doctor-consultation/asinu-consultation.webp");
const asinuConsultationLocked = require("../../assets/images/doctor-consultation/asinu-consultation-locked.webp");

const messageReactions = ["👍", "❤️", "😊", "😂", "😆", "😍", "😮", "😕", "😢", "😡", "🙏", "👏"] as const;
const statusRecheckMs = 5 * 60_000;
const ratingScores = [1, 2, 3, 4, 5];
const doctorStatusRecheckMs = 60_000;
const consultationSupportIntervalMs = 60_000;
const chatProgressKeys: Readonly<Record<string, string>> = {
  new: "received",
  queued: "received",
  assigned: "assigned",
  accepted: "accepted",
  started: "reviewing",
  in_progress: "reviewing",
  waiting_approval: "waitingApproval",
  waiting_doctor: "waitingDoctor",
};

function chatRetryDelay(attempt: number, maxMs: number) {
  const delay = Math.min(5_000 * 2 ** attempt, maxMs);
  return Math.round(delay * (0.8 + Math.random() * 0.4));
}

function awaitingDoctor(status?: string) {
  return !status || ["new", "queued", "assigned"].includes(status);
}

type ReactionEmoji = (typeof messageReactions)[number];
type MessageQuote = {
  id: string;
  sender_type: "patient" | "doctor" | "system";
  content: string | null;
  kind?: "text" | "attachment" | "voice";
};

type TaskMessage = {
  id: string;
  task_id?: string;
  sender_type: "patient" | "doctor" | "system";
  sender_ref?: string | null;
  ivr_session_id?: string | null;
  ivr_session_status?: string | null;
  message_type: "question" | "consultation" | "reply" | "follow_up" | "voice";
  content: string | null;
  created_at: string;
  delivered_at?: string;
  read_at?: string | null;
  edited_at?: string | null;
  deleted_at?: string | null;
  is_deleted?: boolean;
  is_deleted_for_me?: boolean;
  is_edited?: boolean;
  is_pinned?: boolean;
  pinned_at?: string | null;
  reactions?: Array<{ emoji: ReactionEmoji; count: number; reacted_by_me: boolean }>;
  reply_to_message_id?: string | null;
  reply_to?: MessageQuote | null;
  delivery_status?: "sent" | "seen";
};

type ConsultationDoctor = {
  id: string;
  name: string;
  avatar_url: string | null;
  on_duty_expires_at?: string | null;
  professional_profile?: DoctorProfessionalProfile | null;
};
type DoctorPresence = {
  doctor_ref: string;
  status: "online" | "offline";
  expires_at: string | null;
};
type InitialRequest = {
  description: string;
  answers: Array<{ step: string; question: string; answer: string; selected_options?: string[] }>;
  risk_label?: string;
};
const initialRequestAnchor = "consultation-initial-request";
const isSystemMessage = (message: TaskMessage) =>
  message.sender_type === "system" ||
  (message.sender_type === "doctor" &&
    ["doctor-sla-worker", "doctor-ivr-worker"].includes(message.sender_ref ?? ""));

const isUnsent = (message: TaskMessage) => Boolean(message.is_deleted || message.deleted_at);
const isPinned = (message: TaskMessage) => message.is_pinned ?? Boolean(message.pinned_at);
const pinTime = (message: TaskMessage) => Date.parse(message.pinned_at ?? message.created_at) || 0;

type Attachment = {
  name: string;
  mime_type: string;
  size_bytes: number;
  url: string;
};
const parseAttachment = (content: string): Attachment | null => {
  if (!content.startsWith("[ASINU_ATTACHMENT]")) return null;
  try {
    return JSON.parse(content.slice("[ASINU_ATTACHMENT]".length)) as Attachment;
  } catch {
    return null;
  }
};

type VoiceMessage = {
  name?: string;
  mime_type?: string;
  size_bytes?: number;
  duration_ms?: number;
  url: string;
};

const parseVoice = (content: string | null): VoiceMessage | null => {
  if (!content || !content.startsWith("[ASINU_VOICE]")) return null;
  try {
    return JSON.parse(content.slice("[ASINU_VOICE]".length)) as VoiceMessage;
  } catch {
    return null;
  }
};

import { Audio } from "@/lib/audio";

type VoiceSound = Awaited<ReturnType<typeof Audio.Sound.createAsync>>["sound"];
type ActiveVoice = {
  id: string;
  sound?: VoiceSound;
  timeout?: ReturnType<typeof setTimeout>;
  wantsPlayback: boolean;
};

const isPhoto = (attachment: Attachment) => attachment.mime_type?.startsWith("image/");
const formatVoiceTime = (millis: number) => {
  const seconds = Math.floor(Math.max(0, millis) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

type PatientCallRoom =
  | { provider: "livekit"; mode?: ConsultationCallMode; id: string; join_url?: string }
  | { provider: "jitsi"; join_url: string };

type ThreadResponse = {
  ok: boolean;
  data?: {
    task_id: string;
    task_revision?: string;
    summary: string | null;
    initial_request?: InitialRequest | null;
    paid_retry_waiting?: boolean;
    paid_retry?: PaidConsultationRetry;
    messages: TaskMessage[];
    doctor_presence?: DoctorPresence | null;
    typing?: {
      actor_type: string | null;
      expires_at: string | null;
      is_typing: boolean;
    };
    task_status?: {
      status: string;
      rateable: boolean;
      rating_score?: number | null;
      consultation_summary?: ConsultationSummary | null;
      follow_up_until?: string | null;
      follow_up_open?: boolean;
      reopen_open?: boolean;
      doctor?: ConsultationDoctor | null;
      call_available?: boolean;
      video_room?: PatientCallRoom | null;
    } | null;
  };
};

type TaskListResponse = {
  ok: boolean;
  data?: {
    tasks?: Array<{
      task_id: string;
      status?: string | null;
      follow_up_until?: string | null;
    }>;
  };
};

type ConsultationSummary = {
  problem_summary?: string;
  assessment?: string;
  next_steps?: string;
  warning_signs?: string;
  follow_up_recommendation?: string;
};

const consultationOutcomeFields = [
  ["problem_summary", "doctorConsultationOutcomeProblem"],
  ["assessment", "doctorConsultationOutcomeAssessment"],
  ["next_steps", "doctorConsultationOutcomeNextSteps"],
  ["warning_signs", "doctorConsultationOutcomeWarningSigns"],
  ["follow_up_recommendation", "doctorConsultationOutcomeFollowUp"],
] as const;

type TaskStatusResponse = NonNullable<
  NonNullable<ThreadResponse["data"]>["task_status"]
>;

type CallRequestResponse = {
  request_id: string;
  mode: ConsultationCallMode;
  status: "ringing" | "accepted" | "declined" | "cancelled" | "expired" | "unavailable";
  expires_at: string;
  video_room?: PatientCallRoom | null;
};

const requestConsultationCall = async (
  taskId: string,
  tenantId: string,
  requestId: string,
  action: { action: "request"; mode: ConsultationCallMode } | { action: "status" | "cancel" },
) => {
  const response = await apiClient<{ ok: boolean; data: CallRequestResponse }>(
    `/api/doctor/tasks/${encodeURIComponent(taskId)}/call-requests`,
    { method: "POST", body: { tenant_id: tenantId, request_id: requestId, ...action, ...(action.action === "request" && action.mode === "video" && { direct_video: true }) } },
  );
  return response.data;
};

const createClientMessageId = () => {
  const template = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx";
  return template.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    const value = character === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
};

const mediaUploadTimeoutMs = 45_000;

const formatMessageTime = (dateString?: string) => {
  if (!dateString) return "";
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return "";
    const hours = date.getHours().toString().padStart(2, "0");
    const minutes = date.getMinutes().toString().padStart(2, "0");
    return `${hours}:${minutes}`;
  } catch {
    return "";
  }
};

const formatHeaderDate = (
  dateString: string | undefined,
  todayLabel: string
) => {
  const date = dateString ? new Date(dateString) : new Date();
  const validDate = isNaN(date.getTime()) ? new Date() : date;
  const now = new Date();
  if (
    validDate.getFullYear() === now.getFullYear() &&
    validDate.getMonth() === now.getMonth() &&
    validDate.getDate() === now.getDate()
  ) {
    return todayLabel;
  }
  return formatDisplayDate(validDate);
};

export default function DoctorConsultationThreadScreen() {
  const { taskId: rawTaskId, tenantId: rawTenantId, askDoctor } = useLocalSearchParams<{
    taskId: string;
    tenantId?: string;
    askDoctor?: string;
  }>();
  const taskId = Array.isArray(rawTaskId) ? rawTaskId[0] : rawTaskId;
  const tenantId = Array.isArray(rawTenantId) ? rawTenantId[0] : rawTenantId;
  const activeTenantId = tenantId || env.doctorTenantId;
  if (!taskId) return null;
  return (
    <ConsultationConversation
      key={JSON.stringify([activeTenantId, taskId])}
      taskId={taskId}
      activeTenantId={activeTenantId}
      askDoctor={askDoctor}
    />
  );
}

function ConsultationConversation({ taskId, activeTenantId, askDoctor }: {
  taskId: string;
  activeTenantId: string;
  askDoctor?: string;
}) {
  const [session, setSession] = useState<Awaited<ReturnType<typeof consultationEncryptionSession>>>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    setError(false);
    void consultationEncryptionSession(taskId, activeTenantId).then((result) => {
      if (current) setSession(result);
    }).catch(() => {
      if (current) setError(true);
    });
    return () => { current = false; };
  }, [activeTenantId, attempt, taskId]);

  if (!session) return <ConsultationEncryptionPending error={error} retry={() => setAttempt((value) => value + 1)} />;
  if (session.mode === "encrypted") {
    return <EncryptedConsultationChat taskId={taskId} tenantId={activeTenantId} session={session} />;
  }
  return <DoctorConsultationThread taskId={taskId} activeTenantId={activeTenantId} askDoctor={askDoctor} />;
}

function DoctorConsultationThread({
  taskId,
  activeTenantId,
  askDoctor,
}: {
  taskId: string;
  activeTenantId: string;
  askDoctor?: string;
}) {
  const { t, i18n } = useTranslation("home");
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { colors, isDark } = useThemeColors();
  const christmas = useChristmasEnabled();
  const { scrollRef, followLatest, scrollToLatest, scrollHandlers } = useConsultationScroll();
  const messageOffsets = useRef(new Map<string, number>());
  const [summary, setSummary] = useState<string | null>(null);
  const [initialRequest, setInitialRequest] = useState<InitialRequest | null>(null);
  const [messages, setMessages] = useState<TaskMessage[]>([]);
  const [doctorTyping, setDoctorTyping] = useState(false);
  const [profileDoctorId, setProfileDoctorId] = useState<string | null>(null);
  const [doctorPresence, setDoctorPresence] = useState<DoctorPresence | null>(null);
  const presenceEventVersion = useRef(0);
  const [draft, setDraft] = useState("");
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const composerInputRef = useRef<NativeTextInput>(null);
  const replyTarget = messages.find((message) =>
    message.id === replyToId && !message.is_deleted && !message.deleted_at && !message.is_deleted_for_me
  );
  const patientTypingRef = useRef<{
    renew: () => void;
    stop: () => void;
  } | null>(null);
  const typingSendQueue = useRef<Promise<unknown>>(Promise.resolve());
  const [loading, setLoading] = useState(true);
  const showLoading = useFeatureLoading(loading);
  const [sending, setSending] = useState(false);
  const [retryingConsultation, setRetryingConsultation] = useState(false);
  const [retryWaiting, setRetryWaiting] = useState(false);
  const [paidRetry, setPaidRetry] = useState<PaidConsultationRetry | null>(null);
  const retryWaitingRef = useRef(retryWaiting);
  retryWaitingRef.current = retryWaiting;
  const retryUpdateVersion = useRef(0);
  const retryConsultationRequest = useRef<symbol | null>(null);
  useEffect(() => {
    if (!focused) setRetryingConsultation(false);
    return () => { retryConsultationRequest.current = null; };
  }, [focused]);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState("");
  const [messageActionBusy, setMessageActionBusy] = useState(false);
  const messageActionInFlight = useRef(false);
  const editedMessage = messages.find(
    (message) => message.id === editingMessageId
  );
  const hasMessageEditChanges =
    Boolean(editedMessage) &&
    Boolean(editingDraft.trim()) &&
    editingDraft.trim() !== (editedMessage?.content ?? "").trim();
  const editMessageSaveDisabled = messageActionBusy || !hasMessageEditChanges;
  const [recording, setRecording] = useState(false);
  const [voicePlayback, setVoicePlayback] = useState<{
    id: string;
    loading: boolean;
    playing: boolean;
    position: number;
    duration: number;
  } | null>(null);
  const activeVoice = useRef<ActiveVoice | null>(null);
  const [photo, setPhoto] = useState<{ attachment: Attachment; messageId: string; uri: string; attempt: number } | null>(null);
  const photoAttempt = useRef(0);
  const recordingRef = useRef<any>(null);
  const recordingStartedAtRef = useRef(0);
  const [rating, setRating] = useState(0);
  const [ratingComment, setRatingComment] = useState("");
  const [ratingModalVisible, setRatingModalVisible] = useState(false);
  const [ratingSubmitting, setRatingSubmitting] = useState(false);
  const [ratingSubmitted, setRatingSubmitted] = useState(false);
  const [rateable, setRateable] = useState(false);
  const ratingRequest = useRef<string | null>(null);
  const [taskStatus, setTaskStatus] = useState<TaskStatusResponse | null>(null);
  const taskStatusRef = useRef(taskStatus);
  taskStatusRef.current = taskStatus;
  const threadLoadRef = useRef({
    version: 0,
    pending: false,
    refreshRequested: false,
    taskRevision: undefined as string | undefined,
    lastStatusRequestAt: 0,
    refreshAfterConnect: false,
  });
  const messageSyncRef = useRef({
    started: 0,
    applied: 0,
    pending: false,
    refreshRequested: false,
    checkStatus: false,
    needsRecovery: false,
  });
  const [statusClock, setStatusClock] = useState(() => Date.now());
  const [closingFollowUp, setClosingFollowUp] = useState(false);
  const followUpCloseRef = useRef<symbol | "closed" | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [busyModalVisible, setBusyModalVisible] = useState(false);
  const [callingMode, setCallingMode] = useState<ConsultationCallMode | null>(null);
  const [consultationCall, setConsultationCall] = useState<ConsultationCall | null>(null);
  const [connectedCallId, setConnectedCallId] = useState<string | null>(null);
  const [pendingCall, setPendingCall] = useState<CallRequestResponse | null>(null);
  const [cancellingCall, setCancellingCall] = useState(false);
  const callRequestRef = useRef<symbol | null>(null);
  const [actionMessageId, setActionMessageId] = useState<string | null>(null);
  const busyModalShownRef = useRef(false);

  const messagesEndpoint = `/api/doctor/tasks/${encodeURIComponent(taskId)}/messages`;
  const tenantQuery = `tenant_id=${encodeURIComponent(activeTenantId)}`;
  const belongsToThread = (message: TaskMessage) =>
    message.task_id === undefined || message.task_id === taskId;

  const applyMessages = (data: ThreadResponse["data"], order: number) => {
    if (!data || order <= messageSyncRef.current.applied) return;
    const caseMessages = data.messages.filter(belongsToThread);
    messageSyncRef.current.applied = order;
    messageSyncRef.current.needsRecovery = false;
    setSummary(data.summary ?? null);
    setInitialRequest(data.initial_request ?? null);
    setMessages(caseMessages);
    setDoctorTyping(data.typing?.is_typing === true);
    const unread = caseMessages
      .filter((message) => message.sender_type !== "patient" &&
        !message.is_deleted_for_me && !isUnsent(message) && !message.read_at)
      .map((message) => message.id);
    if (unread.length) {
      void apiClient(`${messagesEndpoint}/action`, {
        method: "POST",
        body: { tenant_id: activeTenantId, action: "read", message_ids: unread },
      }).catch(() => undefined);
    }
  };

  const loadMessageUpdates = async (checkStatus = false) => {
    if (!taskId) return;
    const sync = messageSyncRef.current;
    if (sync.pending) {
      sync.refreshRequested = true;
      sync.checkStatus ||= checkStatus;
      return;
    }
    sync.pending = true;
    const order = ++sync.started;
    const token = tokenStore.getToken();
    const presenceVersionAtFetch = presenceEventVersion.current;
    const current = () => sync === messageSyncRef.current && token === tokenStore.getToken();
    try {
      const response = await apiClient<ThreadResponse>(`${messagesEndpoint}?${tenantQuery}&view=messages`, {
        retry: { attempts: 2 },
      });
      if (!current()) return;
      if (response.data?.task_id !== taskId) {
        sync.needsRecovery = true;
        return;
      }
      applyMessages(response.data, order);
      if (
        response.data.doctor_presence !== undefined &&
        presenceVersionAtFetch === presenceEventVersion.current
      ) {
        setDoctorPresence(response.data.doctor_presence);
      }
      setLoading(false);
      if (checkStatus && !threadLoadRef.current.pending) {
        const thread = threadLoadRef.current;
        const revision = response.data.task_revision;
        const status = taskStatusRef.current;
        const recheckMs =
          awaitingDoctor(status?.status) || status?.doctor?.on_duty_expires_at !== undefined
            ? doctorStatusRecheckMs
            : statusRecheckMs;
        if (
          revision === undefined ||
          revision !== thread.taskRevision ||
          Date.now() - thread.lastStatusRequestAt >= recheckMs
        ) {
          // An unavailable Doctor API should not be retried on every message poll.
          thread.taskRevision = revision;
          void loadThread();
        }
      }
    } catch {
      if (current()) sync.needsRecovery = true;
    } finally {
      sync.pending = false;
      if (current() && sync.refreshRequested) {
        sync.refreshRequested = false;
        const pendingStatusCheck = sync.checkStatus;
        sync.checkStatus = false;
        void loadMessageUpdates(pendingStatusCheck);
      }
    }
  };

  const recoverThread = async () => {
    if (threadLoadRef.current.pending) return;
    if (threadLoadRef.current.taskRevision === undefined) {
      await loadThread();
    } else {
      await loadMessageUpdates(true);
    }
  };

  const loadThread = async (showLoading = false, refreshIfBusy = false) => {
    if (!taskId) return;
    if (threadLoadRef.current.pending) {
      if (refreshIfBusy) threadLoadRef.current.refreshRequested = true;
      return;
    }
    const request = ++threadLoadRef.current.version;
    threadLoadRef.current.lastStatusRequestAt = Date.now();
    const messageOrder = ++messageSyncRef.current.started;
    const presenceVersionAtFetch = presenceEventVersion.current;
    const retryVersionAtFetch = retryUpdateVersion.current;
    threadLoadRef.current.pending = true;
    const token = tokenStore.getToken();
    const current = () => request === threadLoadRef.current.version;
    if (showLoading) setLoading(true);
    try {
      const response = await apiClient<ThreadResponse>(
        `${messagesEndpoint}?${tenantQuery}`,
        {
          // A tunnel/backend cold start should not surface as a false chat
          // loading error on the first render.
          retry: { attempts: 3, initialDelayMs: 500, backoffFactor: 2 },
        }
      );
      if (!current() || token !== tokenStore.getToken()) return;
      if (response.data?.task_id !== taskId) throw new Error("Consultation mismatch");
      if (response.data?.task_revision !== undefined) {
        threadLoadRef.current.taskRevision = response.data.task_revision;
      }
      applyMessages(response.data, messageOrder);
      if (presenceVersionAtFetch === presenceEventVersion.current) {
        setDoctorPresence(response.data?.doctor_presence ?? null);
      }
      // The Doctor integration can be temporarily unavailable while ASINU
      // still serves persisted messages. Recover the lifecycle from ASINU's
      // task list so an expired/completed case remains read-only instead of
      // looking like an unknown active conversation.
      let resolvedTaskStatus = response.data?.task_status ?? null;
      if (!resolvedTaskStatus) {
        try {
          const taskList = await apiClient<TaskListResponse>(
            `/api/doctor/tasks?tenant_id=${encodeURIComponent(activeTenantId)}`,
            {
              retry: { attempts: 2, initialDelayMs: 400, backoffFactor: 2 },
            }
          );
          const task = taskList.data?.tasks?.find(
            (candidate) => candidate.task_id === taskId
          );
          if (task?.status) {
            const followUpUntil = task.follow_up_until ?? null;
            resolvedTaskStatus = {
              status: task.status,
              rateable: false,
              follow_up_until: followUpUntil,
              follow_up_open: Boolean(
                task.status === "completed" &&
                  followUpUntil &&
                  new Date(followUpUntil).getTime() > Date.now()
              ),
            };
          }
        } catch {
          // Keep the fail-closed state when the fallback is unavailable.
        }
      }

      if (!current() || token !== tokenStore.getToken()) return;
      setRateable(resolvedTaskStatus?.rateable === true);
      if (typeof resolvedTaskStatus?.rating_score === "number") {
        setRating(resolvedTaskStatus.rating_score);
        setRatingSubmitted(true);
      }
      setTaskStatus((currentStatus) =>
        followUpCloseRef.current === "closed" &&
        (resolvedTaskStatus?.status !== "completed" || resolvedTaskStatus.follow_up_open !== false)
          ? currentStatus
          : resolvedTaskStatus
      );
      if (retryVersionAtFetch === retryUpdateVersion.current) {
        const nextRetry = response.data.paid_retry;
        const waiting = response.data.paid_retry_waiting === true;
        setPaidRetry(nextRetry ?? null);
        setRetryWaiting(waiting);
        if (nextRetry || waiting) {
          setBusyModalVisible(false);
        } else if (
          (resolvedTaskStatus?.status === "expired" ||
            (resolvedTaskStatus?.status === "cancelled" && resolvedTaskStatus.reopen_open === true)) &&
          !busyModalShownRef.current
        ) {
          busyModalShownRef.current = true;
          setBusyModalVisible(true);
        }
      }
    } catch (error) {
      if (current() && token === tokenStore.getToken() && showLoading) {
        showToast(
          getApiErrorMessage(error, t, "doctorConsultationThreadError"),
          "error"
        );
      }
    } finally {
      if (current()) {
        const thread = threadLoadRef.current;
        thread.pending = false;
        if (showLoading) setLoading(false);
        if (thread.refreshRequested) {
          thread.refreshRequested = false;
          void loadThread();
        } else if (thread.refreshAfterConnect) {
          thread.refreshAfterConnect = false;
          if (token === tokenStore.getToken()) void loadMessageUpdates(true);
          else void loadThread();
        }
      }
    }
  };

  useEffect(() => {
    followLatest.current = true;
    messageOffsets.current.clear();
    setReplyToId(null);
    setCallingMode(null);
    setConsultationCall(null);
    setPendingCall(null);
    setCancellingCall(false);
    followUpCloseRef.current = null;
    setClosingFollowUp(false);
  }, [taskId, activeTenantId]);

  useEffect(() => {
    if (!focused || !taskId) return;
    let disposed = false;
    let connected = false;
    let connecting = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectAttempt = 0;
    let fallbackAttempt = 0;
    let appState = AppState.currentState;
    setCallingMode(null);
    setCancellingCall(false);
    const scheduleFallback = () => {
      if (disposed || appState !== "active" || fallbackTimer) return;
      fallbackTimer = setTimeout(async () => {
        fallbackTimer = null;
        if (disposed || appState !== "active") return;
        const availabilityNeedsRefresh =
          connected &&
          taskStatusRef.current?.doctor?.on_duty_expires_at !== undefined &&
          Date.now() - threadLoadRef.current.lastStatusRequestAt >= doctorStatusRecheckMs;
        const retryNeedsRefresh = retryWaitingRef.current &&
          Date.now() - threadLoadRef.current.lastStatusRequestAt >= 15_000;
        if (availabilityNeedsRefresh || retryNeedsRefresh) {
          fallbackAttempt = 0;
          await loadThread();
        } else if (
          !connected ||
          messageSyncRef.current.needsRecovery ||
          awaitingDoctor(taskStatusRef.current?.status)
        ) {
          fallbackAttempt++;
          await recoverThread();
        } else {
          fallbackAttempt = 0;
        }
        scheduleFallback();
      }, chatRetryDelay(fallbackAttempt, 30_000));
    };

    const scheduleReconnect = () => {
      if (disposed || appState !== "active" || reconnectTimer) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        void connect();
      }, chatRetryDelay(reconnectAttempt++, 60_000));
    };

    const connect = async () => {
      if (disposed || appState !== "active" || !taskId || socket || connecting) return;
      connecting = true;
      try {
        const token = await tokenStore.loadToken();
        if (disposed || appState !== "active" || !token) return;
        if (token !== tokenStore.getToken()) {
          scheduleReconnect();
          return;
        }
        const baseUrl = env.apiBaseUrl
          .replace(/^http/i, "ws")
          .replace(/\/$/, "");
        const url = `${baseUrl}/api/doctor/chat/ws?tenant_id=${encodeURIComponent(
          activeTenantId
        )}&task_id=${encodeURIComponent(taskId)}`;
        const connection = new WebSocket(url, ["asinu-chat", token]);
        let openedAt: number | null = null;
        socket = connection;
        connection.onopen = () => {
          if (disposed || appState !== "active" || socket !== connection || token !== tokenStore.getToken()) {
            connection.close();
            return;
          }
          connected = true;
          openedAt = Date.now();
          setRealtimeConnected(true);
          if (threadLoadRef.current.pending) {
            threadLoadRef.current.refreshAfterConnect = true;
          } else {
            void recoverThread();
          }
        };
        connection.onmessage = (event) => {
          if (disposed || socket !== connection || token !== tokenStore.getToken()) return;
          try {
            const envelope = JSON.parse(String(event.data)) as {
              type?: string;
              data?: Partial<DoctorPresence> & {
                actor_type?: string | null;
                is_typing?: boolean;
              };
            };
            if (
              envelope.type === "chat.message.changed" ||
              envelope.type === "chat.ivr.invitation.changed"
            ) {
              void loadMessageUpdates();
            } else if (envelope.type === "chat.task.status.changed") {
              void loadThread(false, true);
            } else if (
              envelope.type === "chat.typing.changed" &&
              envelope.data?.actor_type === "doctor"
            ) {
              setDoctorTyping(envelope.data.is_typing === true);
            } else if (envelope.type === "chat.doctor.presence.changed") {
              const pulse = envelope.data;
              const doctorId = taskStatusRef.current?.doctor?.id;
              if (
                pulse?.doctor_ref &&
                (!doctorId || doctorId === pulse.doctor_ref) &&
                (pulse.status === "offline" ||
                  (pulse.status === "online" && typeof pulse.expires_at === "string"))
              ) {
                presenceEventVersion.current++;
                setDoctorPresence({
                  doctor_ref: pulse.doctor_ref,
                  status: pulse.status,
                  expires_at: pulse.status === "online" ? pulse.expires_at ?? null : null,
                });
              }
            }
          } catch {
            // The REST refresh below remains the safe source of truth.
          }
        };
        connection.onerror = () => {
          if (socket !== connection) return;
          connected = false;
          setRealtimeConnected(false);
          connection.close();
        };
        connection.onclose = () => {
          if (socket !== connection) return;
          socket = null;
          connected = false;
          setRealtimeConnected(false);
          if (openedAt !== null && Date.now() - openedAt >= 30_000) reconnectAttempt = 0;
          scheduleReconnect();
        };
      } catch {
        connected = false;
        setRealtimeConnected(false);
        scheduleReconnect();
      } finally {
        connecting = false;
      }
    };

    const resetConnection = () => {
      connected = false;
      setRealtimeConnected(false);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      fallbackTimer = null;
      reconnectAttempt = 0;
      fallbackAttempt = 0;
      threadLoadRef.current.refreshAfterConnect = false;
      const previous = socket;
      socket = null;
      previous?.close();
    };
    const unsubscribeSession = tokenStore.subscribeSession(() => {
      resetConnection();
      threadLoadRef.current.taskRevision = undefined;
      releaseVoice();
      setVoicePlayback(null);
      photoAttempt.current++;
      setPhoto(null);
      ratingRequest.current = null;
      followUpCloseRef.current = null;
      setClosingFollowUp(false);
      setRatingModalVisible(false);
      setRating(0);
      setRatingComment("");
      setRatingSubmitting(false);
      setRatingSubmitted(false);
      setRateable(false);
      callRequestRef.current = null;
      setCallingMode(null);
      setCancellingCall(false);
      setConsultationCall(null);
      setPendingCall(null);
      if (appState === "active" && tokenStore.getToken()) {
        void connect();
        scheduleFallback();
      }
    });
    const appStateSubscription = AppState.addEventListener("change", (nextState) => {
      const wasActive = appState === "active";
      appState = nextState;
      if (nextState !== "active") {
        resetConnection();
        return;
      }
      if (!wasActive) {
        void loadThread(false, true);
        void connect();
        scheduleFallback();
      }
    });

    setDoctorPresence(null);
    void loadThread(loading);
    void connect();
    scheduleFallback();
    return () => {
      disposed = true;
      callRequestRef.current = null;
      threadLoadRef.current.version++;
      threadLoadRef.current.pending = false;
      threadLoadRef.current.refreshRequested = false;
      threadLoadRef.current.taskRevision = undefined;
      threadLoadRef.current.lastStatusRequestAt = 0;
      messageSyncRef.current = {
        started: 0,
        applied: 0,
        pending: false,
        refreshRequested: false,
        checkStatus: false,
        needsRecovery: false,
      };
      unsubscribeSession();
      appStateSubscription.remove();
      resetConnection();
    };
  }, [taskId, activeTenantId, focused]);

  useEffect(() => {
    setRating(0);
    setRatingComment("");
    setRatingModalVisible(false);
    setRatingSubmitted(false);
    setRatingSubmitting(false);
    setRateable(false);
    return () => { ratingRequest.current = null; };
  }, [taskId, activeTenantId]);

  function releaseVoice() {
    const previous = activeVoice.current;
    activeVoice.current = null;
    clearTimeout(previous?.timeout);
    void previous?.sound?.unloadAsync().catch(() => {});
  }

  useEffect(() => {
    setVoicePlayback(null);
    setPhoto(null);
    return () => {
      releaseVoice();
      photoAttempt.current++;
    };
  }, [taskId, activeTenantId, focused]);

  useEffect(() => () => { void recordingRef.current?.stopAndUnloadAsync?.(); }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(scrollToLatest);
    return () => cancelAnimationFrame(frame);
  }, [messages.length, scrollToLatest]);

  const jumpToMessage = (messageId: string) => {
    const offset = messageOffsets.current.get(messageId);
    if (offset === undefined || !scrollRef.current) return;
    followLatest.current = false;
    scrollRef.current.scrollTo({ y: Math.max(offset - spacing.sm, 0), animated: true });
  };

  const send = async () => {
    const content = draft.trim();
    if (!taskId || !content || sending || !conversationOpen || followUpCloseRef.current) return;
    const repliedTo = replyTarget?.id;
    patientTypingRef.current?.stop();
    setSending(true);
    try {
      await apiClient(
        `/api/doctor/tasks/${encodeURIComponent(taskId)}/messages`,
        {
          method: "POST",
          body: {
            tenant_id: activeTenantId,
            content,
            message_type:
              taskStatus?.status === "completed" ? "follow_up" : "reply",
            client_message_id: createClientMessageId(),
            ...(repliedTo ? { reply_to_message_id: repliedTo } : {}),
          },
        }
      );
      setDraft("");
      setReplyToId((current) => current === repliedTo ? null : current);
      followLatest.current = true;
      await loadThread(false, true);
    } catch {
      showToast(t("doctorConsultationMessageError"), "error");
    } finally {
      setSending(false);
    }
  };

  const runMessageAction = async (
    messageId: string,
    action: "edit" | "unsend" | "delete_for_me" | "pin" | "unpin" | "react",
    content?: string,
    reaction?: ReactionEmoji | null
  ) => {
    if (!taskId || messageActionInFlight.current || (action === "react" && !conversationOpen)) {
      return;
    }
    if (
      action === "edit" &&
      (messageId !== editingMessageId ||
        !hasMessageEditChanges ||
        content?.trim() !== editingDraft.trim())
    ) {
      return;
    }
    messageActionInFlight.current = true;
    setMessageActionBusy(true);
    try {
      await apiClient(
        `/api/doctor/tasks/${encodeURIComponent(taskId)}/messages/action`,
        {
          method: "POST",
          body: {
            tenant_id: activeTenantId,
            action,
            message_id: messageId,
            ...(content ? { content } : {}),
            ...(action === "react" ? { reaction: reaction ?? null } : {}),
          },
        }
      );
      if (action !== "react") {
        setEditingMessageId(null);
        setEditingDraft("");
      }
      await loadThread(false, true);
    } catch {
      showToast(t("doctorConsultationMessageError"), "error");
    } finally {
      messageActionInFlight.current = false;
      setMessageActionBusy(false);
    }
  };

  const showMessageActions = (message: TaskMessage) => {
    if (message.is_deleted || message.deleted_at || message.is_deleted_for_me) return;
    setActionMessageId(message.id);
  };

  const copyMessage = async (content: string) => {
    try {
      const copied = await Clipboard.setStringAsync(content);
      if (copied) {
        showToast(t("common:contentCopied"), "success");
        return;
      }
    } catch {
      // Some platforms reject the write instead of returning false.
    }
    showToast(t("common:contentCopyFailed"), "error");
  };

  const startVoiceRecording = async () => {
    if (recording || sending || !conversationOpen || followUpCloseRef.current) return;
    try {
      const permission = await Audio.requestPermissionsAsync();
      if (!permission.granted) {
        showToast(t("doctorConsultationMicrophonePermission"), "error");
        return;
      }
      releaseVoice();
      setVoicePlayback(null);
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });
      const result = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );
      recordingRef.current = result.recording;
      recordingStartedAtRef.current = Date.now();
      setRecording(true);
    } catch {
      showToast(t("doctorConsultationVoiceError"), "error");
    }
  };

  const stopVoiceRecording = async () => {
    const activeRecording = recordingRef.current;
    if (!activeRecording || !taskId || !conversationOpen) return;
    const repliedTo = replyTarget?.id;
    const duration = Date.now() - recordingStartedAtRef.current;
    recordingRef.current = null;
    setRecording(false);
    setSending(true);
    try {
      try {
        await activeRecording.stopAndUnloadAsync();
      } finally {
        await Audio.setAudioModeAsync({ allowsRecordingIOS: false });
      }
      const uri = activeRecording.getURI();
      if (!uri) throw new Error("VOICE_FILE_MISSING");
      const formData = new FormData();
      if (Platform.OS === "web") {
        const response = await fetch(uri);
        if (!response.ok) throw new Error("VOICE_FILE_MISSING");
        const blob = await response.blob();
        const mime = blob.type.split(";")[0] || "audio/webm";
        const extension = mime === "audio/mp4" ? "m4a" : mime === "audio/ogg" ? "ogg" : "webm";
        formData.append("file", new File([blob], `voice-message.${extension}`, { type: mime }));
      } else {
        formData.append("file", new NativeFile(uri));
      }
      formData.append("tenant_id", activeTenantId);
      if (repliedTo) formData.append("reply_to_message_id", repliedTo);
      formData.append("duration_ms", String(duration));
      await apiClient(`/api/doctor/tasks/${encodeURIComponent(taskId)}/voice`, {
        method: "POST",
        body: formData,
        timeoutMs: mediaUploadTimeoutMs,
        headers: { "X-Client-Message-Id": createClientMessageId() },
      });
      setReplyToId((current) => current === repliedTo ? null : current);
      followLatest.current = true;
      await loadThread(false, true);
    } catch (error) {
      showToast(getApiErrorMessage(error, t, "doctorConsultationVoiceError"), "error");
    } finally {
      setSending(false);
    }
  };

  const resolveMediaUrl = async (
    messageId: string,
    url: string,
    kind: "voice" | "attachment",
    refresh = false,
  ) => {
    const expiry = Number(/[?&]expires_at=(\d+)(?:&|$)/.exec(url || "")?.[1]);
    if (!refresh && url && (!expiry || expiry > Date.now() / 1000 + 30)) return url;
    const token = tokenStore.getToken();
    const response = await apiClient<ThreadResponse>(`${messagesEndpoint}?${tenantQuery}&view=messages`);
    if (tokenStore.getToken() !== token) throw new Error("Session changed");
    if (response.data?.task_id !== taskId) throw new Error("File is unavailable");
    const message = response.data?.messages.find(
      (message) => message.id === messageId && belongsToThread(message) &&
        !message.is_deleted_for_me && !isUnsent(message)
    );
    const media =
      kind === "voice"
        ? parseVoice(message?.content || "")
        : parseAttachment(message?.content || "");
    if (!media?.url) throw new Error("File is unavailable");
    return media.url;
  };

  const openAttachment = async (messageId: string, url: string) => {
    const sync = messageSyncRef.current;
    const token = tokenStore.getToken();
    const current = () => sync === messageSyncRef.current && token === tokenStore.getToken();
    try {
      const uri = await resolveMediaUrl(messageId, url, "attachment");
      if (!current()) return;
      await Linking.openURL(uri);
    } catch {
      if (current()) showToast(t("doctorConsultationAttachmentError"), "error");
    }
  };

  const openPhoto = async (messageId: string, attachment: Attachment, refresh = false) => {
    const attempt = ++photoAttempt.current;
    const token = tokenStore.getToken();
    try {
      const uri = await resolveMediaUrl(messageId, attachment.url, "attachment", refresh);
      if (attempt === photoAttempt.current && token === tokenStore.getToken()) {
        setPhoto({ attachment, messageId, uri, attempt });
      }
    } catch {
      if (attempt === photoAttempt.current) showToast(t("doctorConsultationImageLoadError"), "error");
    }
  };

  const renderAttachmentPreview = (attachment: Attachment, messageId: string) => {
    const isImage = isPhoto(attachment);
    return (
      <Pressable
        accessibilityRole={isImage ? "imagebutton" : "button"}
        accessibilityLabel={isImage ? t("doctorConsultationOpenImage") : attachment.name}
        onPress={() => isImage ? void openPhoto(messageId, attachment) : void openAttachment(messageId, attachment.url)}
        style={isImage ? styles.messagePhoto : styles.messageDocument}
      >
        {isImage ? (
          <Image source={{ uri: attachment.url }} resizeMode="cover" style={styles.messageAttachment} />
        ) : (
          <>
            <Ionicons accessible={false} name="document-text-outline" size={20} color={colors.primaryText} />
            <Text style={[styles.messageDocumentLabel, { color: colors.primaryText }]}>
              {t("doctorConsultationOpenDocument")}
            </Text>
          </>
        )}
      </Pressable>
    );
  };

  const playVoice = async (messageId: string, voice: VoiceMessage) => {
    if (recordingRef.current) return;
    const token = tokenStore.getToken();
    const previous = activeVoice.current;
    if (previous?.id === messageId && !previous.sound) return;
    if (previous?.id === messageId && previous.sound && previous.wantsPlayback) {
      previous.wantsPlayback = false;
      clearTimeout(previous.timeout);
      try {
        await previous.sound.pauseAsync();
        if (activeVoice.current === previous) {
          setVoicePlayback((value) => value && { ...value, playing: false, loading: false });
        }
      } catch {
        if (activeVoice.current === previous) {
          releaseVoice();
          setVoicePlayback(null);
          showToast(t("doctorConsultationVoicePlaybackError"), "error");
        }
      }
      return;
    }

    const resume = previous?.id === messageId;
    if (!resume) releaseVoice();
    const playback: ActiveVoice = resume ? previous : { id: messageId, wantsPlayback: true };
    playback.wantsPlayback = true;
    activeVoice.current = playback;
    const current = () => activeVoice.current === playback && tokenStore.getToken() === token;
    const fail = () => {
      if (!current()) return;
      releaseVoice();
      setVoicePlayback(null);
      showToast(t("doctorConsultationVoicePlaybackError"), "error");
    };
    setVoicePlayback({ id: messageId, loading: true, playing: false,
      position: resume ? voicePlayback?.position ?? 0 : 0, duration: voice.duration_ms ?? 0 });
    playback.timeout = setTimeout(fail, 15000);
    try {
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
      if (!current()) return;
      if (!playback.sound) {
        const uri = await resolveMediaUrl(messageId, voice.url, "voice");
        if (!current()) return;
        const { sound } = await Audio.Sound.createAsync({ uri });
        if (!current()) {
          await sound.unloadAsync();
          return;
        }
        playback.sound = sound;
        sound.setOnPlaybackStatusUpdate((status) => {
          if (!current()) return;
          if (status.error) return fail();
          if (status.didJustFinish) {
            releaseVoice();
            setVoicePlayback(null);
            return;
          }
          if (status.playing) clearTimeout(playback.timeout);
          setVoicePlayback({ id: messageId, loading: playback.wantsPlayback && !status.isLoaded,
            playing: status.playing, position: status.positionMillis, duration: status.durationMillis || voice.duration_ms || 0 });
        });
      }
      if (playback.wantsPlayback) playback.sound.play();
    } catch {
      fail();
    }
  };

  const renderVoice = (messageId: string, voice: VoiceMessage) => {
    const playback = voicePlayback?.id === messageId ? voicePlayback : null;
    const position = playback?.position ?? 0;
    const duration = playback?.duration || voice.duration_ms || 0;
    const progress = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
    const control = playback?.playing ? "doctorConsultationPauseVoice" : "doctorConsultationPlayVoice";
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(control)}
        accessibilityState={{ busy: playback?.loading }}
        onPress={() => void playVoice(messageId, voice)}
        style={({ pressed }) => [styles.voiceMessageButton, { backgroundColor: pressed ? colors.primaryLight : colors.surfaceMuted }]}
      >
        <View style={[styles.voiceControl, playback?.loading && styles.loadingIconControl, { backgroundColor: colors.primaryLight }]}>
          {playback?.loading ? <LoadingIndicator stacked size="small" color={colors.primaryText} /> : (
            <Ionicons accessible={false} name={playback?.playing ? "pause" : "play"} size={18} color={colors.primaryText} />
          )}
        </View>
        <View importantForAccessibility="no-hide-descendants" style={[styles.voiceTrack, { backgroundColor: colors.border }]}>
          <View style={[styles.voiceProgress, { backgroundColor: colors.primary, width: `${progress}%` }]} />
        </View>
        <Text style={[styles.voiceMessageText, { color: colors.textSecondary }]}>{formatVoiceTime(playback ? position : duration)}</Text>
      </Pressable>
    );
  };

  const handlePickImage = async () => {
    if (!taskId || sending || recording || !conversationOpen || followUpCloseRef.current) return;
    const repliedTo = replyTarget?.id;
    let convertedPhoto: NativeFile | undefined;
    setSending(true);
    try {
      if (Platform.OS !== "web") {
        const permission = await runNativePermission(
          () => ImagePicker.requestMediaLibraryPermissionsAsync(),
          { key: "photo-library" }
        );
        if (!permission.granted) {
          showToast(t("doctorConsultationPhotoPermission"), "error");
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: 0.8,
        base64: Platform.OS !== "web",
      });
      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        const formData = new FormData();
        if (Platform.OS === "web") {
          if (!asset.file) throw new Error("PHOTO_FILE_MISSING");
          formData.append("file", asset.file);
        } else {
          const photo = new NativeFile(asset.uri);
          if (/\.(jpe?g|png|webp)$/i.test(photo.name)) {
            formData.append("file", photo);
          } else {
            // Expo ImagePicker exports JPEG bytes in base64 for HEIC and other
            // native images whose original format the upload endpoint cannot use.
            const encoded = asset.base64;
            if (!encoded?.startsWith("/9j/")) throw new Error("PHOTO_FILE_UNSUPPORTED");
            convertedPhoto = new NativeFile(Paths.cache, `photo-${createClientMessageId()}.jpg`);
            convertedPhoto.write(encoded, { encoding: "base64" });
            formData.append("file", convertedPhoto);
          }
        }
        if (repliedTo) formData.append("reply_to_message_id", repliedTo);
        await apiClient(
          `/api/doctor/tasks/${encodeURIComponent(
            taskId
          )}/attachments?tenant_id=${encodeURIComponent(activeTenantId)}`,
          {
            method: "POST",
            body: formData,
            timeoutMs: mediaUploadTimeoutMs,
            headers: { "X-Client-Message-Id": createClientMessageId() },
          }
        );
        setReplyToId((current) => current === repliedTo ? null : current);
        followLatest.current = true;
        await loadThread(false, true);
        showToast(t("doctorConsultationImageSent"), "success");
      }
    } catch (error) {
      showToast(
        getApiErrorMessage(error, t, "doctorConsultationAttachmentError"),
        "error"
      );
    } finally {
      try {
        if (convertedPhoto?.exists) convertedPhoto.delete();
      } catch {
        // The cache file is temporary. Cleanup must not mask the send result.
      }
      setSending(false);
    }
  };

  const submitRating = async () => {
    if (!taskId || !rateable || rating < 1 || ratingSubmitted || ratingRequest.current) return;
    const requestId = createClientMessageId();
    const token = tokenStore.getToken();
    if (!token) return;
    const current = () => ratingRequest.current === requestId && tokenStore.getToken() === token;
    ratingRequest.current = requestId;
    setRatingSubmitting(true);
    try {
      const response = await apiClient<{ data?: { score: number } }>(
        `/api/doctor/tasks/${encodeURIComponent(taskId)}/rating`,
        {
          method: "POST",
          body: {
            tenant_id: activeTenantId,
            score: rating,
            ...(ratingComment.trim() ? { comment: ratingComment.trim() } : {}),
            request_id: requestId,
          },
        }
      );
      if (!current()) return;
      setRating(response.data?.score ?? rating);
      setRatingSubmitted(true);
      setRateable(false);
      setRatingModalVisible(false);
      setRatingComment("");
      showToast(t("doctorConsultationRatingSuccess"), "success");
    } catch (error) {
      if (current()) showToast(getApiErrorMessage(error, t, "common:saveError"), "error");
    } finally {
      if (ratingRequest.current === requestId) {
        ratingRequest.current = null;
        setRatingSubmitting(false);
      }
    }
  };

  const renderRatingStars = (selected: number, onSelect?: (score: number) => void) => (
    <View
      style={styles.stars}
      accessible={!onSelect}
      accessibilityLabel={onSelect ? undefined : t("doctorConsultationRatingStars", { score: selected })}
    >
      {ratingScores.map((score) => {
        const icon = <Ionicons accessible={false} name={score <= selected ? "star" : "star-outline"} size={28} color={colors.premiumDark} />;
        return onSelect ? (
          <Pressable
            key={score}
            style={styles.ratingStar}
            accessibilityRole="button"
            accessibilityLabel={t("doctorConsultationRatingStars", { score })}
            accessibilityState={{ selected: score === selected, disabled: ratingSubmitting }}
            disabled={ratingSubmitting}
            onPress={() => onSelect(score)}
          >
            {icon}
          </Pressable>
        ) : <View key={score} style={styles.ratingStar}>{icon}</View>;
      })}
    </View>
  );

  const closeRating = () => {
    if (!ratingRequest.current) { setRatingModalVisible(false); }
  };

  const visibleMessages = messages.filter((message) => !message.is_deleted_for_me);
  const gallery = photo ? visibleMessages.flatMap((message) => {
    if (isUnsent(message) || isSystemMessage(message) || message.ivr_session_id) return [];
    const attachment = parseAttachment(message.content ?? "");
    return attachment?.url && isPhoto(attachment) ? [{ id: message.id, attachment }] : [];
  }) : [];
  const photoIndex = gallery.findIndex((item) => item.id === photo?.messageId);
  useEffect(() => {
    if (photo && photoIndex < 0) {
      photoAttempt.current++;
      setPhoto(null);
    }
  }, [photo, photoIndex]);
  const lastDoctorUpdate = visibleMessages.reduce<TaskMessage | null>((latest, message) => {
    if (isUnsent(message)) return latest;
    if (message.ivr_session_id || (message.sender_type === "doctor" && !isSystemMessage(message))) return message;
    return latest;
  }, null);
  const messagesById = new Map(visibleMessages.map((message) => [message.id, message]));
  const pinnedMessage = visibleMessages.reduce<TaskMessage | null>((latest, message) => {
    if (!isPinned(message) || isUnsent(message) || isSystemMessage(message)) return latest;
    return !latest || pinTime(message) >= pinTime(latest) ? message : latest;
  }, null);
  const dateLabel = (date?: string) => formatHeaderDate(
    date,
    t("doctorConsultationToday")
  );
  const terminalStatuses = [
    "cancelled",
    "expired",
    "failed",
    "emergency_referred",
    "forwarded",
  ];
  const followUpDeadline = Date.parse(taskStatus?.follow_up_until ?? "");
  const followUpOpen = Boolean(
    taskStatus?.status === "completed" &&
      taskStatus.follow_up_open === true &&
      (!taskStatus.follow_up_until || followUpDeadline > statusClock)
  );
  const followUpDeadlineLabel =
    followUpOpen && Number.isFinite(followUpDeadline)
      ? formatDisplayDateTime(followUpDeadline, i18n.language === "en" ? "en-US" : "vi-VN", { hour: "numeric" })
      : null;
  const currentStatus = taskStatus?.status;
  const canRetryConsultation = currentStatus === "expired" && !retryWaiting && !paidRetry;
  const openPaidRetry = (retry: PaidConsultationRetry) => router.push({
    pathname: "/doctor-consultation/[taskId]",
    params: { taskId: retry.task_id, tenantId: retry.tenant_id },
  });
  const continueDoctorSearch = async () => {
    const token = tokenStore.getToken();
    if (!focused || !canRetryConsultation || !token || retryConsultationRequest.current) return;
    const request = Symbol();
    retryConsultationRequest.current = request;
    setRetryingConsultation(true);
    const isCurrent = () => retryConsultationRequest.current === request && token === tokenStore.getToken();
    try {
      const response = await apiClient<{
        data?: { unpaid?: boolean; task_id?: string; tenant_id?: string; waiting_for_doctor?: boolean };
      }>(`/api/doctor/tasks/${encodeURIComponent(taskId)}/retry`, {
        method: "POST",
        body: { tenant_id: activeTenantId },
      });
      if (!isCurrent()) return;
      if (response.data?.unpaid) {
        router.push("/doctor-consultation");
      } else if (response.data?.waiting_for_doctor) {
        retryUpdateVersion.current++;
        setRetryWaiting(true);
        setBusyModalVisible(false);
        showToast(t("doctorConsultationPaidRetryWaiting"), "info");
      } else if (response.data?.task_id && response.data.tenant_id) {
        retryUpdateVersion.current++;
        setPaidRetry({ task_id: response.data.task_id, tenant_id: response.data.tenant_id });
        setBusyModalVisible(false);
        router.replace({
          pathname: "/doctor-consultation/[taskId]",
          params: { taskId: response.data.task_id, tenantId: response.data.tenant_id },
        });
        showToast(t("doctorConsultationPaidRetrySuccess"), "success");
      } else {
        showToast(t("doctorConsultationPaidRetryError"), "error");
      }
    } catch (error) {
      if (isCurrent()) showToast(getApiErrorMessage(error, t, "doctorConsultationPaidRetryError"), "error");
    } finally {
      if (retryConsultationRequest.current === request) {
        retryConsultationRequest.current = null;
        setRetryingConsultation(false);
      }
    }
  };
  const statusUnknown = !currentStatus;
  const reopenOpen = Boolean(
    !paidRetry && !retryWaiting && ["cancelled", "expired"].includes(currentStatus ?? "") &&
      taskStatus?.reopen_open === true &&
      (!taskStatus?.follow_up_until ||
        new Date(taskStatus.follow_up_until).getTime() > statusClock)
  );
  const hasClosedAction = Boolean(paidRetry) || canRetryConsultation;
  const conversationOpen = currentStatus
    ? (reopenOpen || !terminalStatuses.includes(currentStatus)) &&
      (currentStatus !== "completed" || followUpOpen)
    : false;
  const endFollowUp = async () => {
    if (!taskId || !followUpOpen || sending || recording || followUpCloseRef.current) return;
    const token = tokenStore.getToken();
    if (!token) return;
    const request = Symbol();
    followUpCloseRef.current = request;
    setClosingFollowUp(true);
    const isCurrent = () => followUpCloseRef.current === request && tokenStore.getToken() === token;
    try {
      const response = await apiClient<{ data: Pick<TaskStatusResponse, "status" | "follow_up_open" | "follow_up_until"> }>(
        `/api/doctor/tasks/${encodeURIComponent(taskId)}/follow-up/close`,
        { method: "POST", body: { tenant_id: activeTenantId } }
      );
      if (!isCurrent()) return;
      followUpCloseRef.current = "closed";
      setClosingFollowUp(false);
      setTaskStatus((current) => current ? { ...current, ...response.data, follow_up_open: false } : current);
      patientTypingRef.current?.stop();
      composerInputRef.current?.blur();
      setReplyToId(null);
      showToast(t("doctorConsultationFollowUpEnded"), "success");
    } catch {
      if (isCurrent()) showToast(t("doctorConsultationFollowUpEndError"), "error");
    } finally {
      if (isCurrent()) {
        followUpCloseRef.current = null;
        setClosingFollowUp(false);
      }
    }
  };
  useEffect(() => {
    if (!focused || loading || !conversationOpen || askDoctor !== "1") return;
    const frame = requestAnimationFrame(() => {
      composerInputRef.current?.focus();
      router.setParams({ askDoctor: undefined });
    });
    return () => cancelAnimationFrame(frame);
  }, [askDoctor, conversationOpen, focused, loading, router]);
  const statusIsTerminal = Boolean(
    currentStatus && ["completed", ...terminalStatuses].includes(currentStatus)
  );
  const [supportStep, setSupportStep] = useState(0);
  const lastChatTurn = visibleMessages.reduce<TaskMessage | null>(
    (latest, message) => isSystemMessage(message) || message.ivr_session_id || isUnsent(message)
      ? latest
      : message,
    null,
  );
  const pendingPatientMessage = lastChatTurn?.sender_type === "patient" ? lastChatTurn : null;
  const waitingForFollowUp = currentStatus === "completed" && pendingPatientMessage?.message_type === "follow_up";
  const chatProgressKey = conversationOpen && currentStatus && lastChatTurn?.sender_type !== "doctor"
    ? chatProgressKeys[currentStatus] ??
      (pendingPatientMessage && (currentStatus === "waiting_user" || waitingForFollowUp)
        ? "waitingDoctor"
        : undefined)
    : undefined;
  const pendingPatientMessageId = pendingPatientMessage?.id;
  const chatSupportKey = supportStep === 0 && pendingPatientMessageId
    ? "messageReceived"
    : `support${supportStep}`;
  useEffect(() => {
    setSupportStep(0);
    if (!taskId || !focused || !chatProgressKey) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      timer = setTimeout(() => {
        setSupportStep((step) => step === 1 ? 2 : 1);
        next();
      }, consultationSupportIntervalMs);
    };
    const onAppState = (state: AppStateStatus) => {
      clearTimeout(timer);
      if (state === "active") next();
    };
    onAppState(AppState.currentState);
    const subscription = AppState.addEventListener("change", onAppState);
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [activeTenantId, chatProgressKey, focused, pendingPatientMessageId, taskId]);
  useEffect(() => {
    if (statusIsTerminal) {
      setConsultationCall(null);
      setPendingCall(null);
    }
  }, [statusIsTerminal]);

  const waitingForAcceptance = awaitingDoctor(currentStatus);
  const assignedDoctor = waitingForAcceptance ? null : taskStatus?.doctor;
  const outcomeEntries = consultationOutcomeFields.flatMap(([field, label]) => {
    const text = taskStatus?.consultation_summary?.[field]?.trim();
    return text ? [{ field, label, text }] : [];
  });
  const progressDoctorName = assignedDoctor?.name?.trim();
  const progressCopyKey = progressDoctorName && (chatProgressKey === "accepted" || chatProgressKey === "reviewing")
    ? `${chatProgressKey}Named`
    : chatProgressKey;
  const showDoctorPresence = conversationOpen && (Boolean(assignedDoctor) || currentStatus === "waiting_user");
  const presenceForDoctor = doctorPresence?.doctor_ref === assignedDoctor?.id ? doctorPresence : null;
  const doctorPresenceExpiresAt = presenceForDoctor?.status === "online"
    ? Date.parse(presenceForDoctor.expires_at ?? "")
    : 0;
  const doctorDutyExpiresAt = Date.parse(assignedDoctor?.on_duty_expires_at ?? "");
  const presenceNow = Date.now();
  const doctorOnline = doctorPresenceExpiresAt > presenceNow;
  const doctorOnDuty = doctorDutyExpiresAt > presenceNow;
  const presenceKey = doctorOnline
    ? "doctorConsultationExpertOnline"
    : doctorOnDuty
      ? "doctorConsultationExpertOnDuty"
      : presenceForDoctor
        ? "doctorConsultationExpertOffline"
        : "doctorConsultationExpertStatusUnknown";

  const messageActions: AppActionSheetAction[] = [];
  const selectedMessage = actionMessageId ? messagesById.get(actionMessageId) : null;
  const actionMessage = selectedMessage && !isUnsent(selectedMessage) ? selectedMessage : null;
  if (actionMessage) {
    if (conversationOpen && !sending && !recording) {
      messageActions.push({
        key: "reply",
        label: t("doctorConsultationReplyToMessage"),
        icon: "arrow-undo-outline",
        onPress: () => {
          setReplyToId(actionMessage.id);
          requestAnimationFrame(() => composerInputRef.current?.focus());
        },
      });
    }
    const ownMessage = actionMessage.sender_type === "patient";
    const content = actionMessage.content ?? "";
    const isRichMessage = Boolean(
      parseAttachment(content) || parseVoice(content)
    );
    if (
      content.trim() && actionMessage.message_type !== "voice" &&
      !/^\s*\[ASINU_(?:ATTACHMENT|VOICE)\]/u.test(content) &&
      !content.match(/https?:\/\/[^\s<>"'`]+/gi)?.some((link) =>
        consultationInvitationMode(link.replace(/[.,!?:;]+$/, ""))
      )
    ) {
      messageActions.push({
        key: "copy",
        label: t("doctorConsultationCopyMessage"),
        icon: "copy-outline",
        onPress: () => void copyMessage(content),
      });
    }
    if (ownMessage && !isRichMessage) {
      messageActions.push({
        key: "edit",
        label: t("doctorConsultationEditMessage"),
        icon: "create-outline",
        onPress: () => {
          setEditingMessageId(actionMessage.id);
          setEditingDraft(actionMessage.content ?? "");
        },
      });
      messageActions.push({
        key: "unsend",
        label: t("doctorConsultationUnsendMessage"),
        icon: "arrow-undo-outline",
        destructive: true,
        onPress: () => void runMessageAction(actionMessage.id, "unsend"),
      });
    }
    messageActions.push({
      key: "delete_for_me",
      label: t("doctorConsultationDeleteForMe"),
      icon: "trash-outline",
      destructive: true,
      onPress: () => void runMessageAction(actionMessage.id, "delete_for_me"),
    });
    messageActions.push({
      key: "pin",
      label: isPinned(actionMessage)
        ? t("doctorConsultationUnpinMessage")
        : t("doctorConsultationPinMessage"),
      icon: "pin-outline",
      onPress: () =>
        void runMessageAction(
          actionMessage.id,
          isPinned(actionMessage) ? "unpin" : "pin"
        ),
    });
  }

  const authorOf = (message: Pick<TaskMessage, "sender_type" | "sender_ref">) =>
    message.sender_type === "patient"
      ? t("doctorConsultationYou")
      : message.sender_type === "system"
        ? t("doctorConsultationSystem")
        : (message.sender_ref === assignedDoctor?.id && assignedDoctor?.name) ||
          t("doctorConsultationDoctor");

  const replyPreview = (message: Pick<MessageQuote, "content" | "kind" | "sender_type">) => {
    if (message.kind === "voice" || message.content?.startsWith("[ASINU_VOICE]"))
      return t("doctorConsultationVoiceMessage");
    if (message.kind === "attachment" || message.content?.startsWith("[ASINU_ATTACHMENT]"))
      return t("doctorConsultationReplyAttachment");
    if (message.sender_type === "doctor" && message.content) {
      const link = message.content.match(/https?:\/\/[^\s<>"']+/)?.[0];
      const mode = link && consultationInvitationMode(link);
      if (mode) return message.content.replace(link, "").trim().replace(/:$/, "") ||
        t(mode === "voice" ? "doctorConsultationJoinVoice" : "doctorConsultationJoinVideo");
    }
    return message.content?.trim() || t("doctorConsultationReplyUnavailable");
  };

  const changeReaction = (message: TaskMessage, emoji: ReactionEmoji) => {
    const selected = message.reactions?.some((item) => item.emoji === emoji && item.reacted_by_me);
    void runMessageAction(message.id, "react", undefined, selected ? null : emoji);
  };

  const renderMessageQuote = (message: TaskMessage) => {
    if (!message.reply_to_message_id || isUnsent(message)) return null;
    const quote = message.reply_to;
    const original = quote ? messagesById.get(quote.id) : undefined;
    const canJump = !!original && !isUnsent(original);
    return (
      <Pressable
        accessibilityRole={canJump ? "button" : undefined}
        accessibilityHint={canJump ? t("doctorConsultationJumpToMessage") : undefined}
        disabled={!canJump}
        onPress={() => {
          if (canJump) jumpToMessage(original.id);
        }}
        style={[styles.messageQuote, { backgroundColor: colors.surfaceMuted }]}
      >
        <Text numberOfLines={1} style={[styles.quoteAuthor, { color: colors.textPrimary }]}>
          {quote ? authorOf(original ?? quote) : t("doctorConsultationReplyToMessage")}
        </Text>
        <Text numberOfLines={2} style={[styles.quoteText, { color: colors.textSecondary }]}>
          {quote ? replyPreview(quote) : t("doctorConsultationReplyUnavailable")}
        </Text>
      </Pressable>
    );
  };

  const renderMessageReactions = (message: TaskMessage) => {
    if (!message.reactions?.length || isUnsent(message))
      return null;
    return (
      <View style={styles.messageReactionRow}>
        {message.reactions.map(({ emoji, count, reacted_by_me }) => (
          <Pressable
            key={emoji}
            accessibilityRole="button"
            accessibilityLabel={`${t("doctorConsultationReact")} ${emoji} ${count}`}
            accessibilityState={{ selected: reacted_by_me, disabled: !conversationOpen || messageActionBusy }}
            disabled={!conversationOpen || messageActionBusy}
            hitSlop={4}
            onPress={() => changeReaction(message, emoji)}
            style={[styles.messageReactionChip, {
              backgroundColor: colors.surface,
              borderColor: reacted_by_me ? colors.primary : colors.border,
            }]}
          >
            <Text style={[styles.messageReactionText, { color: colors.textPrimary }]}>
              {emoji}{count > 1 ? ` ${count}` : ""}
            </Text>
          </Pressable>
        ))}
      </View>
    );
  };

  const renderMessageBubble = (message: TaskMessage, content: ReactNode, isMedia = false) => {
    const fromPatient = message.sender_type === "patient";
    return (
      <View style={fromPatient ? styles.patientBubbleStack : styles.doctorBubbleStack}>
        <Pressable
          delayLongPress={350}
          onLongPress={() => showMessageActions(message)}
          style={[
            isMedia ? styles.mediaBubble : styles.messageBubble,
            !isMedia && (fromPatient
              ? {
                  backgroundColor: isDark ? "rgba(224, 248, 244, 0.18)" : "#E0F7F4",
                  borderColor: isDark ? colors.border : "#B2DFDB",
                }
              : {
                  backgroundColor: isDark ? colors.surface : "#FFFFFF",
                  borderColor: isDark ? colors.border : "#EAEAEA",
                }),
          ]}
        >
          {content}
        </Pressable>
        {renderMessageReactions(message)}
      </View>
    );
  };

  const renderDatePill = (label: string) => (
    <View style={styles.datePillContainer}>
      <View style={[styles.datePill, { backgroundColor: colors.surfaceMuted }]}>
        <Text style={[styles.datePillText, { color: colors.textSecondary }]}>{label}</Text>
      </View>
    </View>
  );

  const renderSystemMessage = (content: string, support?: string, testID?: string) => (
    <View testID={testID} style={[styles.systemMessage, { backgroundColor: colors.surfaceMuted }]}>
      <View style={styles.systemLabelRow}>
        <Image
          source={asinuConsultation}
          style={styles.systemIcon}
          resizeMode="contain"
          accessible={false}
        />
        <Text style={[styles.systemLabel, { color: colors.textSecondary }]}>{t("doctorConsultationSystem")}</Text>
      </View>
      <Text style={[styles.systemContent, { color: colors.textPrimary }]}>{content}</Text>
      {support && <Text style={[styles.systemContent, { color: colors.textSecondary }]}>{support}</Text>}
    </View>
  );

  const renderEditedLabel = (message: TaskMessage) =>
    !isUnsent(message) && (message.is_edited || message.edited_at) ? (
      <Text style={[styles.editedLabel, { color: colors.textSecondary }]}>
        {t("doctorConsultationMessageEdited")}
      </Text>
    ) : null;

  const canCall = taskStatus?.call_available === true && !waitingForAcceptance && !statusIsTerminal;

  const openCall = async (
    { video_room: videoRoom, mode, request_id: requestId }: Pick<CallRequestResponse, "mode" | "video_room"> & { request_id?: string },
    invitation?: string,
  ) => {
    if (videoRoom?.provider === "livekit") {
      if (!taskId || mode !== (videoRoom.mode ?? "voice") || !isDirectCallRoomId(videoRoom.id)) {
        showToast(t("doctorConsultationCallError"), "error");
        return;
      }
      if (invitation && (invitation !== videoRoom.join_url || parseDirectCallInvitation(invitation)?.roomName !== videoRoom.id)) {
        showToast(t("doctorConsultationInvitationExpired"), "info");
        return;
      }
      composerInputRef.current?.blur();
      setConsultationCall({ mode, requestId, directRoom: { id: videoRoom.id, taskId, tenantId: activeTenantId, mode } });
      return;
    }
    const room = videoRoom?.provider === "jitsi" && parseConsultationRoom(videoRoom.join_url);
    if (!room) {
      showToast(t("doctorConsultationCallUnavailable"), "error");
      return;
    }
    if (invitation) {
      const invitedRoom = parseConsultationRoom(invitation);
      if (!invitedRoom || invitedRoom.url.origin !== room.url.origin || invitedRoom.roomName !== room.roomName) {
        showToast(t("doctorConsultationInvitationExpired"), "info");
        return;
      }
    }
    const call = { ...room, mode, requestId };
    if (Platform.OS === "web") await Linking.openURL(consultationBrowserUrl(call, t("doctorConsultationRoomTitle")));
    else {
      composerInputRef.current?.blur();
      setConsultationCall(call);
    }
  };

  const showCallOutcome = (status: CallRequestResponse["status"]) => {
    if (status === "declined") showToast(t("doctorConsultationCallDeclined"), "info");
    else if (status === "expired") showToast(t("doctorConsultationCallMissed"), "info");
    else if (status === "unavailable") showToast(t("doctorConsultationCallEnded"), "info");
  };

  // Until the other participant joins, the media SDK cannot report that they hung up.
  const invitedRoomId = !consultationCall?.requestId ? consultationCall?.directRoom?.id : undefined;
  const mediaCallId = consultationCall && (consultationCall.directRoom || consultationCall.mode === "voice") ? consultationCall.requestId ?? invitedRoomId : undefined;
  const connectingCallId = mediaCallId !== connectedCallId ? mediaCallId : undefined;
  useEffect(() => {
    const requestId = pendingCall?.request_id ?? connectingCallId;
    if (!taskId || !requestId || !focused || statusIsTerminal || cancellingCall) return;
    const token = tokenStore.getToken();
    const deadline = pendingCall ? Date.parse(pendingCall.expires_at) : Infinity;
    let disposed = false;
    let polling = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let appState = AppState.currentState;
    const current = () => !disposed && token === tokenStore.getToken() && appState === "active";
    const poll = async () => {
      if (!current() || polling) return;
      polling = true;
      let waiting = true;
      try {
        if (invitedRoomId && connectingCallId) {
          const response = await apiClient<{ data: { active: boolean } }>(`/api/doctor/tasks/${encodeURIComponent(taskId)}/call-requests`, {
            method: "POST", body: { tenant_id: activeTenantId, room_id: invitedRoomId, action: "room-status" },
          });
          if (current() && !response.data.active) {
            waiting = false;
            setConsultationCall(null);
            showToast(t("doctorConsultationCallEnded"), "info");
          }
          return;
        }
        const result = await requestConsultationCall(taskId, activeTenantId, requestId, { action: "status" });
        if (!current() || callRequestRef.current || result.status === "ringing") return;
        if (connectingCallId) {
          if (result.status === "accepted") return;
          waiting = false;
          setConsultationCall(null);
          showToast(t("doctorConsultationCallEnded"), "info");
          return;
        }
        waiting = false;
        setPendingCall(null);
        if (result.status === "accepted") await openCall(result);
        else showCallOutcome(result.status);
      } catch (error) {
        if (!current() || callRequestRef.current) return;
        const unavailable = (error as { code?: string } | null)?.code === "CONSULTATION_CALL_UNAVAILABLE";
        if (unavailable || !waiting || Date.now() > deadline + 5000) {
          waiting = false;
          setPendingCall(null);
          if (connectingCallId) setConsultationCall(null);
          showToast(t(unavailable ? "doctorConsultationCallUnavailable" : "doctorConsultationCallError"), "error");
        }
      } finally {
        polling = false;
        if (waiting && current()) timer = setTimeout(poll, connectingCallId ? 8000 : 1500);
      }
    };
    timer = setTimeout(poll, connectingCallId ? 8000 : 1000);
    const subscription = AppState.addEventListener("change", (state) => {
      appState = state;
      clearTimeout(timer);
      if (state === "active") void poll();
    });
    return () => {
      disposed = true;
      clearTimeout(timer);
      subscription.remove();
    };
  }, [taskId, activeTenantId, pendingCall, invitedRoomId, connectingCallId, focused, statusIsTerminal, cancellingCall]);

  const startCall = async (mode: ConsultationCallMode, invitation?: string) => {
    if (!taskId || statusIsTerminal || (!invitation && (!isPatientConsultationCallControlsEnabled || !canCall)) || consultationCall || pendingCall || callRequestRef.current) return;
    const token = tokenStore.getToken();
    const request = Symbol();
    callRequestRef.current = request;
    setCallingMode(mode);
    const current = () => callRequestRef.current === request && tokenStore.getToken() === token;
    try {
      if (invitation) {
        const response = await apiClient<ThreadResponse>(`${messagesEndpoint}?${tenantQuery}`);
        if (!current()) return;
        const liveStatus = response.data?.task_status;
        if (!liveStatus) {
          showToast(t("doctorConsultationCallError"), "error");
          return;
        }
        setTaskStatus(liveStatus);
        const callAvailable = !awaitingDoctor(liveStatus.status) && liveStatus.call_available === true;
        if (!callAvailable || !liveStatus.video_room) {
          showToast(t(callAvailable ? "doctorConsultationInvitationExpired" : "doctorConsultationCallUnavailable"), "info");
          return;
        }
        await openCall({ video_room: liveStatus.video_room, mode }, invitation);
        return;
      }
      const result = await requestConsultationCall(taskId, activeTenantId, createClientMessageId(), { action: "request", mode });
      if (!current()) return;
      if (result.status === "ringing") setPendingCall(result);
      else if (result.status === "accepted") await openCall(result);
      else showCallOutcome(result.status);
    } catch (error) {
      if (!current()) return;
      const unavailable = (error as { code?: string } | null)?.code === "CONSULTATION_CALL_UNAVAILABLE";
      showToast(t(unavailable ? "doctorConsultationCallUnavailable" : "doctorConsultationCallError"), "error");
    } finally {
      if (callRequestRef.current === request) {
        callRequestRef.current = null;
        setCallingMode(null);
      }
    }
  };

  const cancelCall = async () => {
    if (!taskId || !pendingCall || callRequestRef.current) return;
    const request = Symbol();
    const token = tokenStore.getToken();
    callRequestRef.current = request;
    setCancellingCall(true);
    const current = () => callRequestRef.current === request && token === tokenStore.getToken();
    try {
      await requestConsultationCall(taskId, activeTenantId, pendingCall.request_id, { action: "cancel" });
      if (current()) setPendingCall(null);
    } catch {
      if (current()) showToast(t("doctorConsultationCallCancelFailed"), "error");
    } finally {
      if (callRequestRef.current === request) {
        callRequestRef.current = null;
        setCancellingCall(false);
      }
    }
  };

  const endConsultationCall = () => {
    if (pendingCall) {
      void cancelCall();
      return;
    }
    setConsultationCall(null);
    if (taskId && consultationCall && (consultationCall.directRoom || consultationCall.mode === "voice") && (consultationCall.requestId || consultationCall.directRoom)) {
      const token = tokenStore.getToken();
      const ended = consultationCall.requestId
        ? requestConsultationCall(taskId, activeTenantId, consultationCall.requestId, { action: "cancel" })
        : apiClient(`/api/doctor/tasks/${encodeURIComponent(taskId)}/call-requests`, {
            method: "POST", body: { tenant_id: activeTenantId, action: "end-room", room_id: consultationCall.directRoom!.id },
          });
      void ended
        .catch((error) => {
          if (token === tokenStore.getToken() && error?.code !== "CONSULTATION_CALL_UNAVAILABLE") {
            showToast(t("doctorConsultationEndSyncFailed"), "error");
          }
        });
    }
  };

  const renderDoctorAvatar = (doctor: ConsultationDoctor | null | undefined, inMessage = false) => (
    <View style={[
      styles.doctorAvatar,
      inMessage && styles.doctorMessageAvatar,
      { backgroundColor: colors.primaryLight },
    ]}>
      <Ionicons accessible={false} name={doctor || inMessage ? "person-outline" : "medical-outline"} size={19} color={colors.primaryText} />
      {doctor?.avatar_url && <Image source={{ uri: doctor.avatar_url }} style={styles.doctorAvatarImage} />}
    </View>
  );

  useEffect(() => {
    const now = Date.now();
    const timers = [doctorPresenceExpiresAt, doctorDutyExpiresAt]
      .filter((expiresAt) => expiresAt > now)
      .map((expiresAt) => setTimeout(() => setStatusClock(Date.now()), expiresAt - now + 30));
    return () => timers.forEach(clearTimeout);
  }, [doctorPresenceExpiresAt, doctorDutyExpiresAt]);

  useEffect(() => {
    const followUpUntil = taskStatus?.follow_up_until;
    if (
      !followUpUntil ||
      !["completed", "cancelled", "expired"].includes(taskStatus?.status ?? "")
    )
      return;
    const expiresAt = new Date(followUpUntil).getTime();
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      setStatusClock(Date.now());
      return;
    }
    const timer = setTimeout(
      () => setStatusClock(Date.now()),
      expiresAt - Date.now() + 50
    );
    return () => clearTimeout(timer);
  }, [taskStatus?.follow_up_until, taskStatus?.status]);

  useEffect(() => {
    if (conversationOpen) return;
    if (currentStatus && draft) setDraft("");
    if (recording) {
      const activeRecording = recordingRef.current;
      if (activeRecording) {
        void activeRecording.stopAndUnloadAsync?.().catch(() => undefined);
      }
      recordingRef.current = null;
      setRecording(false);
    }
  }, [conversationOpen, currentStatus, draft, recording]);

  useEffect(() => {
    if (!taskId || !conversationOpen) return;
    let lastSignalAt: number | null = null;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const publish = (isTyping: boolean) => {
      const token = tokenStore.getToken();
      if (!token) return;
      const signalAt = lastSignalAt;
      typingSendQueue.current = typingSendQueue.current
        .then(() => {
          if (tokenStore.getToken() !== token) return;
          if (isTyping && signalAt !== lastSignalAt) return;
          return apiClient(
            `/api/doctor/tasks/${encodeURIComponent(taskId)}/messages/action`,
            {
              method: "POST",
              timeoutMs: 3_000,
              body: {
                tenant_id: activeTenantId,
                action: "typing",
                is_typing: isTyping,
              },
            },
          );
        })
        .catch(() => undefined);
    };
    const stop = () => {
      clearTimeout(idleTimer);
      if (lastSignalAt === null) return;
      lastSignalAt = null;
      publish(false);
    };
    patientTypingRef.current = {
      renew: () => {
        const now = Date.now();
        if (lastSignalAt === null || now - lastSignalAt >= 2_000) {
          lastSignalAt = now;
          publish(true);
        }
        clearTimeout(idleTimer);
        idleTimer = setTimeout(stop, 3_000);
      },
      stop,
    };
    return () => {
      patientTypingRef.current = null;
      stop();
    };
  }, [activeTenantId, conversationOpen, taskId]);

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: isDark ? colors.background : "#F5FBFC" },
      ]}
    >
      <Stack.Screen options={{ headerShown: false }} />

      <ChristmasBackdrop />

      {/* Standard Top Header Bar matching all app screens */}
      <View
        style={[
          styles.headerBar,
          {
            paddingTop: insets.top + 6,
            backgroundColor: christmas ? colors.primaryLight : isDark ? colors.surface : "#F5FBFC",
            borderBottomColor: isDark ? colors.border : "#E2ECE9",
          },
        ]}
      >
        <ScreenBackButton onPress={() => router.back()} />
        <Pressable
          style={styles.headerIdentity}
          disabled={!assignedDoctor}
          accessible={Boolean(assignedDoctor)}
          accessibilityRole={assignedDoctor ? "button" : undefined}
          accessibilityLabel={assignedDoctor ? t("doctorProfileOpenNamed", { name: assignedDoctor.name }) : undefined}
          accessibilityHint={showDoctorPresence ? t(presenceKey) : undefined}
          onPress={() => setProfileDoctorId(assignedDoctor?.id ?? null)}
        >
          {renderDoctorAvatar(assignedDoctor)}
          <View style={styles.headerInfo}>
            <View style={styles.headerNameRow}>
              <Text
                style={[
                  styles.headerTitle,
                  { color: isDark ? colors.textPrimary : "#0F172A" },
                ]}
                numberOfLines={1}
              >
                {assignedDoctor?.name ?? t("doctorConsultationConversation")}
              </Text>
              {assignedDoctor ? (
                <Ionicons accessible={false} name="chevron-forward" size={13} color={colors.textSecondary} />
              ) : null}
            </View>
            {showDoctorPresence && (
              <View style={styles.headerStatusRow}>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: doctorOnline || doctorOnDuty ? "#10B981" : "#94A3B8" },
                  ]}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.headerSubtitle,
                    { color: isDark ? colors.textSecondary : "#64748B" },
                  ]}
                >
                  {t(presenceKey)}
                </Text>
              </View>
            )}
          </View>
        </Pressable>

        {isPatientConsultationCallControlsEnabled && <View style={styles.headerCalls}>
          {([
            { mode: "voice", icon: "call-outline", label: t("doctorConsultationVoiceCall") },
            { mode: "video", icon: "videocam-outline", label: t("doctorConsultationVideoCall") },
          ] as const).map(({ mode, icon, label }) => (
            <Pressable
              key={mode}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ disabled: !canCall || callingMode !== null || !!pendingCall, busy: callingMode === mode }}
              disabled={!canCall || callingMode !== null || !!pendingCall}
              onPress={() => void startCall(mode)}
              style={({ pressed }) => [
                styles.headerCallButton,
                callingMode === mode && styles.loadingIconControl,
                pressed && styles.headerCallPressed,
              ]}
            >
              {callingMode === mode ? <LoadingIndicator stacked size="small" color={colors.primaryText} /> : (
                <Ionicons accessible={false} name={icon} size={21} color={canCall ? colors.primaryText : colors.textSecondary} />
              )}
            </Pressable>
          ))}
        </View>}
      </View>

      {!loading && !!initialRequest?.answers.length && (
        <Pressable
          accessibilityRole="button"
          testID="consultation-review-initial-answers"
          onPress={() => jumpToMessage(initialRequestAnchor)}
          style={[
            styles.pinnedMessageBar,
            { backgroundColor: colors.surfaceMuted, borderBottomColor: colors.border },
          ]}
        >
          <Ionicons accessible={false} name="clipboard-outline" size={20} color={colors.primaryText} />
          <View style={styles.pinnedMessageContent}>
            <Text style={[styles.quoteAuthor, { color: colors.textPrimary }]}>
              {t("doctorConsultationReviewInitialAnswers")}
            </Text>
          </View>
          <Ionicons accessible={false} name="chevron-up" size={18} color={colors.textSecondary} />
        </Pressable>
      )}
      <DoctorIvrEntry
        tenantId={activeTenantId}
        taskId={taskId}
        linkedSessionIds={messages.map((message) => message.ivr_session_id)}
        onAskDoctor={
          conversationOpen ? () => composerInputRef.current?.focus() : undefined
        }
      />
      {!loading && pinnedMessage && (
        <Pressable
          accessibilityRole="button"
          accessibilityHint={t("doctorConsultationJumpToMessage")}
          onPress={() => jumpToMessage(pinnedMessage.id)}
          style={[
            styles.pinnedMessageBar,
            { backgroundColor: colors.surfaceMuted, borderBottomColor: colors.border },
          ]}
        >
          <Ionicons accessible={false} name="pin-outline" size={20} color={colors.primaryText} />
          <View style={styles.pinnedMessageContent}>
            <Text style={[styles.quoteAuthor, { color: colors.textPrimary }]}>
              {t("doctorConsultationPinnedMessage")}
            </Text>
            <Text numberOfLines={1} style={[styles.quoteText, { color: colors.textSecondary }]}>
              {replyPreview(pinnedMessage)}
            </Text>
          </View>
          <Ionicons accessible={false} name="chevron-down" size={18} color={colors.textSecondary} />
        </Pressable>
      )}
      <KeyboardAvoidingView
        enabled={conversationOpen}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        {showLoading ? (
          <FeatureLoadingScreen />
        ) : (
          <ScrollView
            {...scrollHandlers}
            ref={scrollRef}
            style={styles.messageViewport}
            contentContainerStyle={styles.messagesScroll}
            keyboardShouldPersistTaps="handled"
          >
            {renderDatePill(dateLabel(visibleMessages[0]?.created_at))}

            {outcomeEntries.length > 0 && (
              <View style={styles.summaryCard}>
                <View style={styles.summaryHeading}>
                  <Ionicons
                    name="document-text-outline"
                    size={20}
                    color="#008B76"
                  />
                  <Text
                    style={[styles.summaryTitle, { color: colors.textPrimary }]}
                  >
                    {t("doctorConsultationOutcomeTitle")}
                  </Text>
                </View>
                {outcomeEntries.map(({ field, label, text }) => (
                  <View style={styles.summaryItem} key={field}>
                    <Text
                      style={[
                        styles.summaryItemLabel,
                        { color: colors.textSecondary },
                      ]}
                    >
                      {t(label)}
                    </Text>
                    <Text
                      style={[
                        styles.summaryItemValue,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {text}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {(summary || initialRequest) && (
              <View
                testID={initialRequestAnchor}
                onLayout={({ nativeEvent }) => {
                  messageOffsets.current.set(initialRequestAnchor, nativeEvent.layout.y);
                }}
                style={[styles.bubbleWrapper, styles.patientWrapper]}
              >
                <View style={[
                  styles.patientCard,
                  { backgroundColor: colors.primaryLight, borderColor: colors.border },
                ]}>
                  <Text accessibilityRole="header" style={[styles.initialRequestTag, { color: colors.primaryText }]}>
                    {t("doctorConsultationInitialRequest")}
                  </Text>
                  <Text style={[styles.initialRequestContent, { color: colors.textPrimary }]}>
                    {initialRequest?.description ?? summary}
                  </Text>
                  {initialRequest && (
                    <>
                      <Text accessibilityRole="header" style={[styles.initialRequestTag, { color: colors.primaryText }]}>
                        {t("doctorConsultationDeclaredAnswers")}
                      </Text>
                      {initialRequest.answers.map(({ step, question, answer, selected_options }) => (
                        <View key={step} style={styles.initialAnswer}>
                          <Text style={[styles.initialQuestion, { color: colors.textPrimary }]}>{question}</Text>
                          <Text style={[styles.initialAnswerValue, { color: colors.textPrimary }]}>
                            {selected_options?.length ? selected_options.join("\n") : answer}
                          </Text>
                        </View>
                      ))}
                      {initialRequest.risk_label && (
                        <Text style={[styles.initialRisk, { color: colors.primaryText }]}>{initialRequest.risk_label}</Text>
                      )}
                    </>
                  )}
                </View>
              </View>
            )}

            {/* Chat Messages */}
            {visibleMessages.map((message, index) => {
              const removed = isUnsent(message);
              const newDay = index > 0 &&
                new Date(message.created_at).toDateString() !==
                  new Date(visibleMessages[index - 1].created_at).toDateString();
              const row = (content: ReactNode) => (
                <Fragment key={message.id}>
                  {newDay && renderDatePill(dateLabel(message.created_at))}
                  <View onLayout={({ nativeEvent }) => {
                    messageOffsets.current.set(message.id, nativeEvent.layout.y);
                  }}>
                    {content}
                  </View>
                </Fragment>
              );
              if (message.ivr_session_id && !removed) {
                return row(
                  <DoctorIvrInvitation
                    sessionId={message.ivr_session_id}
                    status={message.ivr_session_status}
                    hasReply={message.ivr_session_status === "replied" || message.ivr_session_status === "closed"}
                    showReviewHint={!!currentStatus && !statusIsTerminal && message.id === lastDoctorUpdate?.id}
                  />
                );
              }
              const fromPatient = message.sender_type === "patient";
              const content = removed ? "" : message.content ?? "";
              const attachment = parseAttachment(content);
              const voice = parseVoice(content);
              const messageLink = !attachment && !voice && !removed
                ? content.match(/https?:\/\/[^\s<>"']+/)?.[0] ?? null
                : null;
              const invitationMode = message.sender_type === "doctor" && messageLink
                ? consultationInvitationMode(messageLink) : null;
              const isCallInvitation = invitationMode !== null && messageLink !== null;
              const messageText = isCallInvitation
                ? content.replace(messageLink, "").trimEnd()
                : content;
              const isVoiceCallLink = invitationMode === "voice";
              const timeStr = formatMessageTime(message.created_at);

              if (isSystemMessage(message)) {
                if (removed) return null;
                return row(renderSystemMessage(content));
              }

              if (fromPatient) {
                return row(
                  <View
                    style={[styles.bubbleWrapper, styles.patientWrapper]}
                  >
                    {renderMessageBubble(message, <>
                      {renderMessageQuote(message)}
                      {editingMessageId === message.id ? (
                        <View style={styles.editMessageBox}>
                          <TextInput
                            autoFocus
                            maxLength={5000}
                            editable={!messageActionBusy}
                            onChangeText={setEditingDraft}
                            style={[
                              styles.editMessageInput,
                              { color: colors.textPrimary },
                            ]}
                            value={editingDraft}
                          />
                          <View style={styles.editMessageActions}>
                            <Pressable
                              onPress={() => setEditingMessageId(null)}
                              disabled={messageActionBusy}
                            >
                              <Text style={styles.editCancelText}>
                                {t("doctorConsultationCancel")}
                              </Text>
                            </Pressable>
                            <Pressable
                              disabled={editMessageSaveDisabled}
                              accessibilityRole="button"
                              accessibilityState={{
                                disabled: editMessageSaveDisabled,
                                busy: messageActionBusy,
                              }}
                              style={
                                editMessageSaveDisabled &&
                                styles.editSaveDisabled
                              }
                              onPress={() =>
                                void runMessageAction(
                                  message.id,
                                  "edit",
                                  editingDraft.trim()
                                )
                              }
                            >
                              <Text style={styles.editSaveText}>
                                {t("doctorConsultationSave")}
                              </Text>
                            </Pressable>
                          </View>
                        </View>
                      ) : removed ? (
                        <Text
                          style={[
                            styles.deletedMessageText,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {t("doctorConsultationOwnMessageUnsent")}
                        </Text>
                      ) : attachment ? (
                        <View style={styles.attachmentContent}>
                          {renderAttachmentPreview(attachment, message.id)}
                          <View style={[styles.attachmentBottomRow, isPhoto(attachment) && styles.photoBottomRow]}>
                            {!isPhoto(attachment) && <Text
                              numberOfLines={1}
                              style={[
                                styles.attachmentName,
                                {
                                  color: isDark
                                    ? colors.textSecondary
                                    : "#334155",
                                },
                              ]}
                            >
                              {attachment.name}
                            </Text>}
                            <View style={styles.messageFooterRight}>
                              {timeStr ? (
                                <Text
                                  style={[
                                    styles.timestampText,
                                    {
                                      color: isDark
                                        ? colors.textSecondary
                                        : "#64748B",
                                    },
                                  ]}
                                >
                                  {timeStr}
                                </Text>
                              ) : null}
                              <Ionicons
                                name="checkmark-done"
                                size={16}
                                color={
                                  message.delivery_status === "seen"
                                    ? "#3B82F6"
                                    : "#00A88F"
                                }
                                style={styles.checkIcon}
                              />
                              {message.delivery_status === "seen" ? (
                                <Text
                                  style={[
                                    styles.deliveryStatusText,
                                    { color: "#3B82F6" },
                                  ]}
                                >
                                  {t("doctorConsultationMessageSeen")}
                                </Text>
                              ) : null}
                            </View>
                          </View>
                        </View>
                      ) : voice ? (
                        <>
                          {renderVoice(message.id, voice)}
                          <View style={styles.messageFooterRight}>
                            <Text
                              style={[
                                styles.timestampText,
                                {
                                  color: isDark
                                    ? colors.textSecondary
                                    : "#64748B",
                                },
                              ]}
                            >
                              {timeStr}
                            </Text>
                            <Ionicons
                              name="checkmark-done"
                              size={16}
                              color={
                                message.delivery_status === "seen"
                                  ? "#3B82F6"
                                  : "#00A88F"
                              }
                            />
                          </View>
                        </>
                      ) : (
                        <>
                          <Text
                            style={[
                              styles.messageBodyText,
                              {
                                color: isDark ? colors.textPrimary : "#0F172A",
                              },
                            ]}
                          >
                            {content}
                          </Text>
                          <View style={styles.messageFooterRight}>
                            {timeStr ? (
                              <Text
                                style={[
                                  styles.timestampText,
                                  {
                                    color: isDark
                                      ? colors.textSecondary
                                      : "#64748B",
                                  },
                                ]}
                              >
                                {timeStr}
                              </Text>
                            ) : null}
                            <Ionicons
                              name="checkmark-done"
                              size={16}
                              color={
                                message.delivery_status === "seen"
                                  ? "#3B82F6"
                                  : "#00A88F"
                              }
                              style={styles.checkIcon}
                            />
                            {message.delivery_status === "seen" ? (
                              <Text
                                style={[
                                  styles.deliveryStatusText,
                                  { color: "#3B82F6" },
                                ]}
                              >
                                {t("doctorConsultationMessageSeen")}
                              </Text>
                            ) : null}
                          </View>
                        </>
                      )}
                      {renderEditedLabel(message)}
                    </>, Boolean(voice || (attachment && isPhoto(attachment))))}
                  </View>
                );
              }

              const messageDoctor = message.sender_ref === assignedDoctor?.id ? assignedDoctor : null;
              return row(
                <View
                  style={[styles.bubbleWrapper, styles.doctorWrapper]}
                >
                  {renderDoctorAvatar(messageDoctor, true)}
                  {renderMessageBubble(message, <>
                    <Text
                      style={[
                        styles.doctorHeaderName,
                        { color: isDark ? "#48CBB5" : "#008B76" },
                      ]}
                    >
                      {messageDoctor?.name ?? t("doctorConsultationDoctor")}
                    </Text>
                    {renderMessageQuote(message)}

                    {removed ? (
                      <Text
                        style={[
                          styles.deletedMessageText,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {t("doctorConsultationMessageUnsent")}
                      </Text>
                    ) : editingMessageId === message.id ? (
                      <View style={styles.editMessageBox}>
                        <TextInput
                          autoFocus
                          maxLength={5000}
                          editable={!messageActionBusy}
                          onChangeText={setEditingDraft}
                          style={[
                            styles.editMessageInput,
                            { color: colors.textPrimary },
                          ]}
                          value={editingDraft}
                        />
                        <View style={styles.editMessageActions}>
                          <Pressable
                            disabled={messageActionBusy}
                            onPress={() => setEditingMessageId(null)}
                          >
                            <Text style={styles.editCancelText}>
                              {t("doctorConsultationCancel")}
                            </Text>
                          </Pressable>
                          <Pressable
                            disabled={editMessageSaveDisabled}
                            accessibilityRole="button"
                            accessibilityState={{
                              disabled: editMessageSaveDisabled,
                              busy: messageActionBusy,
                            }}
                            style={
                              editMessageSaveDisabled && styles.editSaveDisabled
                            }
                            onPress={() =>
                              void runMessageAction(
                                message.id,
                                "edit",
                                editingDraft.trim()
                              )
                            }
                          >
                            <Text style={styles.editSaveText}>
                              {t("doctorConsultationSave")}
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : attachment ? (
                      <View style={styles.attachmentContent}>
                        {renderAttachmentPreview(attachment, message.id)}
                        {!isPhoto(attachment) && <Text
                          style={[
                            styles.attachmentName,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {attachment.name}
                        </Text>}
                      </View>
                    ) : voice ? (
                      renderVoice(message.id, voice)
                    ) : (
                      <Text
                        style={[
                          styles.messageBodyText,
                          { color: colors.textPrimary },
                        ]}
                      >
                        {messageText}
                      </Text>
                    )}

                    {messageLink ? (
                      <Pressable
                        accessibilityRole="link"
                        onPress={() => {
                          if (isCallInvitation) {
                            void startCall(isVoiceCallLink ? "voice" : "video", messageLink);
                          } else {
                            void Linking.openURL(messageLink);
                          }
                        }}
                        style={[
                          styles.videoLink,
                          {
                            borderColor: "#00A88F",
                            backgroundColor: isDark
                              ? "rgba(0,168,143,0.12)"
                              : "#F0FAF8",
                          },
                        ]}
                      >
                        <Ionicons
                          name={
                            !isCallInvitation
                              ? "link-outline"
                              : isVoiceCallLink ? "call-outline" : "videocam-outline"
                          }
                          size={18}
                          color="#00A88F"
                        />
                        <Text
                          style={[styles.videoLinkText, { color: "#00A88F" }]}
                        >
                          {t(
                            !isCallInvitation
                              ? "doctorConsultationOpenLink"
                              : isVoiceCallLink
                              ? "doctorConsultationJoinVoice"
                              : "doctorConsultationJoinVideo"
                          )}
                        </Text>
                      </Pressable>
                    ) : null}

                    {timeStr ? (
                      <View style={styles.messageFooterLeft}>
                        <Text
                          style={[
                            styles.timestampText,
                            {
                              color: isDark ? colors.textSecondary : "#8E9EAC",
                            },
                          ]}
                        >
                          {timeStr}
                        </Text>
                      </View>
                    ) : null}
                    {renderEditedLabel(message)}
                  </>, Boolean(voice || (attachment && isPhoto(attachment))))}
                </View>
              );
            })}
            {!!progressCopyKey && renderSystemMessage(
              t(`doctorConsultationChatProgress.${progressCopyKey}`, { name: progressDoctorName }),
              t(`doctorConsultationChatProgress.${chatSupportKey}`),
              "consultation-chat-progress",
            )}
            {focused && doctorTyping ? (
              <View
                style={styles.typingIndicator}
                accessible
                accessibilityRole="text"
                accessibilityLabel={t("doctorConsultationDoctorTyping")}
              >
                {renderDoctorAvatar(assignedDoctor, true)}
                <Text
                  style={[styles.typingText, { color: colors.textSecondary }]}
                >
                  {t("doctorConsultationDoctorTyping")}
                </Text>
                <TypingDots color={colors.primaryText} />
              </View>
            ) : null}

            {(rateable || ratingSubmitted) && (
              <View style={styles.ratingCard}>
                <Text
                  style={[styles.ratingTitle, { color: colors.textPrimary }]}
                >
                  {t("doctorConsultationRateDoctor")}
                </Text>
                {renderRatingStars(ratingSubmitted ? rating : 0, ratingSubmitted ? undefined : (score) => {
                  composerInputRef.current?.blur();
                  setRating(score);
                  setRatingModalVisible(true);
                })}
                {ratingSubmitted && (
                  <Text style={{ color: colors.textSecondary }}>
                    {t("doctorConsultationRatingSuccess")}
                  </Text>
                )}
              </View>
            )}
          </ScrollView>
        )}

        {/* Composer Toolbar */}
        {conversationOpen && followUpOpen && (
          <View style={[styles.followUpNotice, { backgroundColor: colors.surfaceMuted }]}>
            <View style={styles.followUpNoticeTitle} accessibilityLiveRegion="polite">
              <Ionicons name="time-outline" size={19} color={colors.primaryText} />
              <Text style={[styles.followUpNoticeHeading, { color: colors.textPrimary }]}>
                {followUpDeadlineLabel
                  ? t(followUpDeadline - Date.now() <= 600_000
                      ? "doctorConsultationFollowUpWindow"
                      : "doctorConsultationFollowUpDeadline", { deadline: followUpDeadlineLabel })
                  : t("doctorConsultationFollowUpOpen")}
              </Text>
            </View>
            <Text style={[styles.followUpNoticeBody, { color: colors.textSecondary }]}>
              {t("doctorConsultationFollowUpResponse")}
            </Text>
            <View style={styles.followUpActions}>
              <Pressable
                accessibilityRole="button"
                disabled={closingFollowUp}
                onPress={() => composerInputRef.current?.focus()}
                style={styles.followUpAction}
              >
                <Text style={[styles.followUpActionText, { color: colors.primaryText }]}>
                  {t("doctorConsultationFollowUpAsk")}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ busy: closingFollowUp }}
                disabled={closingFollowUp || sending || recording}
                onPress={() => void endFollowUp()}
                style={styles.followUpAction}
              >
                {closingFollowUp ? <LoadingIndicator size="small" color={colors.textSecondary} /> : (
                  <Text style={[styles.followUpActionText, { color: colors.textSecondary }]}>
                    {t("doctorConsultationFollowUpEnd")}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        )}
        {conversationOpen && replyTarget && (
          <View style={[styles.replyComposer, { backgroundColor: colors.surfaceMuted }]}>
            <View style={styles.replyComposerContent}>
              <Text numberOfLines={1} style={[styles.quoteAuthor, { color: colors.textPrimary }]}>
                {t("doctorConsultationReplyingTo", { name: authorOf(replyTarget) })}
              </Text>
              <Text numberOfLines={1} style={[styles.quoteText, { color: colors.textSecondary }]}>
                {replyPreview(replyTarget)}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("doctorConsultationCancelReply")}
              onPress={() => setReplyToId(null)}
              style={styles.replyDismiss}
            >
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>
        )}
        {conversationOpen ? (
          <View
            style={[
              styles.composerWrapper,
              {
                paddingBottom: Math.max(insets.bottom, 12),
              },
            ]}
          >
            <View
              style={[
                styles.inputContainer,
                {
                  backgroundColor: isDark ? colors.surface : "#FFFFFF",
                  borderColor: isDark ? colors.border : "#E2E8F0",
                },
              ]}
            >
              <Pressable
                onPress={() => void handlePickImage()}
                disabled={sending || recording || closingFollowUp}
                style={styles.imagePickerBtn}
                hitSlop={8}
                accessibilityLabel={t("doctorConsultationAttachPhoto")}
              >
                <Ionicons
                  name="image-outline"
                  size={24}
                  color={isDark ? colors.textSecondary : "#64748B"}
                />
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  recording
                    ? t("doctorConsultationStopVoice")
                    : t("doctorConsultationRecordVoice")
                }
                disabled={sending || closingFollowUp}
                onPress={() =>
                  recording
                    ? void stopVoiceRecording()
                    : void startVoiceRecording()
                }
                style={[
                  styles.imagePickerBtn,
                  recording && styles.recordingButton,
                ]}
              >
                <Ionicons
                  name={recording ? "stop" : "mic-outline"}
                  size={22}
                  color={
                    recording
                      ? "#EF4444"
                      : isDark
                      ? colors.textSecondary
                      : "#6F7F8E"
                  }
                />
              </Pressable>

              <TextInput
                ref={composerInputRef}
                multiline
                editable={!closingFollowUp}
                maxLength={5000}
                onBlur={() => patientTypingRef.current?.stop()}
                onChangeText={(text) => {
                  setDraft(text);
                  if (text.trim()) patientTypingRef.current?.renew();
                  else patientTypingRef.current?.stop();
                }}
                placeholder={t("doctorConsultationReplyPlaceholder")}
                placeholderTextColor={isDark ? colors.textSecondary : "#94A3B8"}
                style={[
                  styles.textInput,
                  {
                    color: colors.textPrimary,
                  },
                ]}
                value={draft}
              />
            </View>

            <Pressable
              disabled={!draft.trim() || sending || closingFollowUp}
              onPress={() => void send()}
              style={[
                styles.sendCircleButton,
                sending && styles.loadingIconControl,
                {
                  opacity: !draft.trim() || sending || closingFollowUp ? 0.6 : 1,
                },
              ]}
            >
              {sending ? (
                <LoadingIndicator stacked color={colors.primaryText} size="small" />
              ) : (
                <Ionicons
                  name="paper-plane"
                  size={20}
                  color={colors.primaryText}
                  style={{ marginLeft: 2 }}
                />
              )}
            </Pressable>
          </View>
        ) : !loading && (
          <View
            style={[
              styles.closedComposer,
              hasClosedAction && styles.closedComposerWithAction,
              {
                backgroundColor: isDark ? colors.surface : "#FFFFFF",
                borderTopColor: isDark ? colors.border : "#E2E8F0",
                paddingBottom: Math.max(insets.bottom, 16),
              },
            ]}
          >
            {(!statusUnknown || paidRetry || retryWaiting) && (
              <Image
                source={asinuConsultationLocked}
                style={styles.closedComposerIcon}
                resizeMode="contain"
                accessible={false}
              />
            )}
            <Text
              style={[
                styles.closedComposerText,
                hasClosedAction && styles.closedComposerWithActionText,
                { color: colors.textSecondary },
              ]}
            >
              {t(
                paidRetry ? "doctorConsultationPaidRetryCreated"
                  : retryWaiting ? "doctorConsultationPaidRetryWaiting"
                  : statusUnknown ? "doctorConsultationStatusSyncingHint" : "doctorConsultationConversationClosed"
              )}
            </Text>
            {statusUnknown && !paidRetry && !retryWaiting && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("common:retry")}
                onPress={() => void loadThread(true)}
                style={styles.closedComposerRetry}
              >
                <Text style={{ color: colors.primaryText, fontWeight: "600" }}>
                  {t("common:retry")}
                </Text>
              </Pressable>
            )}
            {hasClosedAction && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(paidRetry ? "doctorConsultationOpenPaidRetry" : "doctorConsultationContinueFindingDoctor")}
                accessibilityState={{ busy: retryingConsultation, disabled: retryingConsultation }}
                disabled={retryingConsultation}
                onPress={() => paidRetry ? openPaidRetry(paidRetry) : void continueDoctorSearch()}
                style={({ pressed }) => [
                  styles.continueDoctorSearch,
                  { backgroundColor: colors.primaryText, opacity: pressed ? 0.82 : 1 },
                ]}
              >
                <Text style={[styles.followUpActionText, { color: isDark ? colors.background : colors.surface }]}>
                  {t(paidRetry ? "doctorConsultationOpenPaidRetry"
                    : retryingConsultation ? "doctorConsultationPaidRetrySearching" : "doctorConsultationContinueFindingDoctor")}
                </Text>
              </Pressable>
            )}
          </View>
        )}
      </KeyboardAvoidingView>
      {focused && ratingModalVisible && rateable && !ratingSubmitted && (
        <QueuedModal visible transparent animationType="fade" onRequestClose={closeRating}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={[styles.ratingOverlay, { paddingTop: insets.top + spacing.sm, paddingBottom: insets.bottom + spacing.sm }]}
          >
            <Pressable
              accessible={false}
              style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]}
              onPress={closeRating}
            />
            <View accessibilityViewIsModal style={[styles.ratingDialog, { backgroundColor: colors.surface }]}>
              <ScrollView style={styles.ratingScroll} contentContainerStyle={styles.ratingDialogContent}
                keyboardShouldPersistTaps="handled" bounces={false}>
                <View style={styles.ratingDialogHeader}>
                  <Text accessibilityRole="header" style={[styles.ratingTitle, styles.ratingDialogTitle, { color: colors.textPrimary }]}>
                    {t("doctorConsultationRateDoctor")}
                  </Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={t("common:close")}
                    disabled={ratingSubmitting} style={styles.ratingStar} onPress={closeRating}>
                    <Ionicons accessible={false} name="close" size={23} color={colors.textSecondary} />
                  </Pressable>
                </View>
                {renderRatingStars(rating, setRating)}
                <TextInput
                  accessibilityLabel={t("doctorConsultationRatingPlaceholder")}
                  editable={!ratingSubmitting}
                  multiline
                  maxLength={1000}
                  onChangeText={setRatingComment}
                  placeholder={t("doctorConsultationRatingPlaceholder")}
                  placeholderTextColor={colors.textSecondary}
                  style={[styles.ratingInput, {
                    color: colors.textPrimary,
                    backgroundColor: colors.background,
                    borderColor: colors.border,
                  }]}
                  value={ratingComment}
                />
                <Pressable accessibilityRole="button" accessibilityLabel={t("doctorConsultationSubmitRating")}
                  accessibilityState={{ busy: ratingSubmitting, disabled: rating < 1 || ratingSubmitting }}
                  disabled={rating < 1 || ratingSubmitting}
                  onPress={() => void submitRating()}
                  style={[styles.ratingButton, {
                    backgroundColor: colors.primaryText,
                    opacity: rating < 1 || ratingSubmitting ? 0.55 : 1,
                  }]}>
                  {ratingSubmitting ? <LoadingIndicator color={colors.surface} labelStyle={{ color: colors.surface }} /> : (
                    <Text style={[styles.ratingButtonText, { color: colors.surface }]}>{t("doctorConsultationSubmitRating")}</Text>
                  )}
                </Pressable>
              </ScrollView>
              <ModalToastHost />
            </View>
          </KeyboardAvoidingView>
        </QueuedModal>
      )}
      {photo && photoIndex >= 0 && (
        <ConsultationPhotoViewer attempt={photo.attempt} uri={photo.uri} label={photo.attachment.name}
          index={photoIndex}
          total={gallery.length}
          onNavigate={(direction) => {
            const next = gallery[photoIndex + direction];
            if (next) void openPhoto(next.id, next.attachment);
          }}
          mimeType={photo.attachment.mime_type}
          resolveDownloadUrl={() => resolveMediaUrl(photo.messageId, photo.uri, "attachment")}
          onRetry={() => void openPhoto(photo.messageId, photo.attachment, true)}
          onClose={() => { photoAttempt.current++; setPhoto(null); }}
        />
      )}
      <AppActionSheetModal
        visible={actionMessage !== null}
        title={t("doctorConsultationMessageActions")}
        cancelLabel={t("doctorConsultationCancel")}
        actions={messageActions}
        headerContent={actionMessage && conversationOpen && (
          <View style={styles.reactionChoices}>
            {messageReactions.map((emoji) => {
              const selected = actionMessage.reactions?.some((item) => item.emoji === emoji && item.reacted_by_me);
              return (
                <Pressable
                  key={emoji}
                  accessibilityRole="button"
                  accessibilityLabel={`${t("doctorConsultationReact")} ${emoji}`}
                  accessibilityState={{ selected }}
                  disabled={messageActionBusy}
                  onPress={() => {
                    setActionMessageId(null);
                    changeReaction(actionMessage, emoji);
                  }}
                  style={[styles.reactionChoice, {
                    backgroundColor: colors.surfaceMuted,
                    borderColor: selected ? colors.primary : colors.border,
                  }]}
                >
                  <Text style={styles.reactionEmoji}>{emoji}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
        onDismiss={() => setActionMessageId(null)}
      />
      {focused && busyModalVisible && (
        reopenOpen ? (
          <AppAlertModal
            visible
            stackButtons
            scrollable
            title={t("doctorConsultationReopenTitle")}
            message={t("doctorConsultationReopenMessage")}
            icon={{ name: "clock-alert-outline", color: "#D97706" }}
            onDismiss={() => setBusyModalVisible(false)}
            buttons={[
              { text: t("doctorConsultationContinue") },
              { text: t("doctorConsultationBusyDismiss"), style: "cancel" },
            ]}
          />
        ) : (
          <ConsultationBusyModal
            onClose={() => setBusyModalVisible(false)}
            onFindDoctor={currentStatus === "expired"
              ? continueDoctorSearch
              : () => router.replace("/doctor-consultation")}
          />
        )
      )}
      {assignedDoctor && assignedDoctor.id === profileDoctorId ? (
        <ProfessionalProfileModal
          key={assignedDoctor.id}
          doctor={{
            id: assignedDoctor.id,
            name: assignedDoctor.name,
            avatarUrl: assignedDoctor.avatar_url,
            availabilityLabel: showDoctorPresence ? t(presenceKey) : undefined,
            available: doctorOnline || doctorOnDuty,
            professionalProfile: assignedDoctor.professional_profile,
          }}
          onClose={() => setProfileDoctorId(null)}
        />
      ) : null}
      {(consultationCall || pendingCall) && !statusIsTerminal ? (
        <ConsultationCallScreen
          key={consultationCall?.directRoom?.id ?? "call"}
          call={consultationCall}
          pendingMode={pendingCall?.mode}
          doctorName={assignedDoctor?.name}
          doctorAvatar={assignedDoctor?.avatar_url}
          cancelling={cancellingCall}
          onClose={endConsultationCall}
          onBrowserHandoff={() => setConsultationCall(null)}
          onPeerConnected={setConnectedCallId}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  headerBar: {
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 8,
    paddingBottom: 12,
    paddingHorizontal: 12,
    zIndex: 10,
  },
  headerIdentity: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    gap: 8,
    minWidth: 0,
  },
  headerInfo: {
    flex: 1,
    justifyContent: "center",
    minWidth: 0,
  },
  headerNameRow: { alignItems: "center", flexDirection: "row", gap: 4 },
  headerTitle: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  headerStatusRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
    marginTop: 2,
  },
  statusDot: {
    borderRadius: 3.5,
    height: 7,
    width: 7,
  },
  headerSubtitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    fontWeight: "500",
  },
  doctorAvatar: {
    alignItems: "center",
    borderRadius: 20,
    height: 40,
    justifyContent: "center",
    overflow: "hidden",
    width: 40,
  },
  doctorMessageAvatar: {
    borderRadius: 18,
    height: 36,
    marginTop: 2,
    width: 36,
  },
  doctorAvatarImage: {
    position: "absolute",
    width: "100%",
    height: "100%",
  },
  headerCalls: {
    flexDirection: "row",
    gap: 4,
  },
  headerCallButton: {
    alignItems: "center",
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  headerCallPressed: {
    opacity: 0.75,
  },
  loadingIconControl: {
    width: 68,
    height: "auto",
    minHeight: 44,
    paddingVertical: 3,
  },
  center: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
  pinnedMessageBar: {
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  pinnedMessageContent: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  messageViewport: { flex: 1, minHeight: 0 },
  messagesScroll: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 24,
  },
  datePillContainer: {
    alignItems: "center",
    marginVertical: 10,
  },
  datePill: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  datePillText: {
    fontSize: 12,
    fontWeight: "500",
  },
  summaryCard: {
    gap: spacing.md,
    marginBottom: spacing.lg,
    paddingVertical: spacing.md,
  },
  summaryHeading: {
    alignItems: "center",
    flexDirection: "row",
    gap: spacing.xs,
  },
  summaryTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: "800",
  },
  summaryItem: {
    gap: 3,
  },
  summaryItemLabel: {
    fontSize: 12,
    fontWeight: "700",
  },
  summaryItemValue: {
    fontSize: 14,
    lineHeight: 21,
  },
  bubbleWrapper: {
    marginBottom: 12,
    width: "100%",
  },
  patientWrapper: {
    alignItems: "flex-end",
  },
  doctorWrapper: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 8,
  },
  systemMessage: {
    alignSelf: "center",
    borderRadius: 12,
    gap: 4,
    marginBottom: 12,
    maxWidth: "92%",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  systemLabelRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 5,
    justifyContent: "center",
  },
  systemIcon: { width: 22, height: 22 },
  systemLabel: {
    fontSize: 12,
    fontWeight: "700",
  },
  systemContent: {
    fontSize: 14,
    textAlign: "center",
  },
  patientCard: {
    borderRadius: 16,
    borderWidth: 1,
    gap: 10,
    minWidth: 0,
    maxWidth: "94%",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  initialRequestTag: {
    fontSize: 15,
    fontWeight: "700",
  },
  initialRequestContent: {
    fontSize: 17,
    fontWeight: "600",
  },
  initialAnswer: {
    gap: 2,
  },
  initialQuestion: {
    fontSize: 15,
    fontWeight: "600",
  },
  initialAnswerValue: {
    fontSize: 16,
  },
  initialRisk: {
    fontSize: 14,
    fontWeight: "600",
  },
  patientBubbleStack: {
    minWidth: 0,
    maxWidth: "85%",
  },
  doctorBubbleStack: {
    flex: 1,
    minWidth: 0,
  },
  messageBubble: {
    borderRadius: 16,
    borderWidth: 1,
    minWidth: 0,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  mediaBubble: {
    minWidth: 0,
    paddingVertical: 3,
  },
  doctorHeaderName: {
    fontSize: 13,
    fontWeight: "700",
    marginBottom: 6,
  },
  messageBodyText: {
    flexShrink: 1,
    fontSize: 15,
    lineHeight: 22,
  },
  messageDocument: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
    minHeight: 44,
  },
  messageDocumentLabel: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "700",
  },
  messagePhoto: {
    aspectRatio: 4 / 3,
    borderRadius: 14,
    maxWidth: "100%",
    width: 236,
    overflow: "hidden",
  },
  messageAttachment: {
    width: "100%",
    height: "100%",
  },
  attachmentContent: {
    alignItems: "flex-start",
  },
  attachmentBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    maxWidth: "100%",
    width: 220,
    marginTop: 4,
  },
  photoBottomRow: {
    justifyContent: "flex-end",
    width: 236,
    marginTop: 0,
  },
  attachmentName: {
    fontSize: 13,
    fontWeight: "500",
    flex: 1,
  },
  messageFooterRight: {
    alignItems: "center",
    alignSelf: "flex-end",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    justifyContent: "flex-end",
    marginTop: 6,
    maxWidth: "100%",
  },
  messageFooterLeft: {
    alignItems: "center",
    alignSelf: "flex-start",
    flexDirection: "row",
    gap: 4,
    marginTop: 6,
  },
  timestampText: {
    fontSize: 12,
    fontWeight: "500",
  },
  editedLabel: {
    fontSize: 12,
    marginTop: spacing.xs,
  },
  checkIcon: {
    marginLeft: 2,
  },
  deliveryStatusText: {
    fontSize: 10,
    fontWeight: "700",
  },
  deletedMessageText: {
    fontSize: 14,
    fontStyle: "italic",
  },
  editMessageBox: {
    gap: 8,
    minWidth: 210,
  },
  editMessageInput: {
    borderColor: "#B2DFDB",
    borderRadius: 10,
    borderWidth: 1,
    minHeight: 42,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  editMessageActions: {
    alignItems: "center",
    flexDirection: "row",
    gap: 14,
    justifyContent: "flex-end",
  },
  editCancelText: {
    color: "#64748B",
    fontSize: 12,
    fontWeight: "600",
  },
  editSaveDisabled: {
    opacity: 0.4,
  },
  editSaveText: {
    color: "#008B76",
    fontSize: 12,
    fontWeight: "800",
  },
  voiceMessageButton: {
    alignItems: "center",
    borderRadius: 24,
    flexDirection: "row",
    gap: 10,
    width: 208,
    maxWidth: "100%",
    minHeight: 48,
    paddingLeft: 6,
    paddingRight: 12,
    paddingVertical: 5,
  },
  voiceControl: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  voiceTrack: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    overflow: "hidden",
  },
  voiceProgress: {
    height: "100%",
  },
  voiceMessageText: {
    fontSize: 13,
    fontVariant: ["tabular-nums"],
  },
  typingIndicator: {
    alignItems: "center",
    alignSelf: "flex-start",
    flexDirection: "row",
    gap: 8,
    marginBottom: spacing.sm,
  },
  typingText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: "600",
  },
  recordingButton: {
    borderRadius: 18,
  },
  videoLink: {
    alignItems: "center",
    alignSelf: "flex-start",
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: "row",
    gap: spacing.xs,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  videoLinkText: {
    fontSize: 14,
    fontWeight: "700",
  },
  messageQuote: {
    borderRadius: radius.md,
    gap: 2,
    marginBottom: spacing.xs,
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  quoteAuthor: {
    fontSize: 13,
    fontWeight: "700",
  },
  quoteText: {
    fontSize: 13,
  },
  messageReactionRow: {
    alignSelf: "flex-end",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    justifyContent: "flex-end",
    marginEnd: 6,
    marginStart: 6,
    marginTop: -8,
    zIndex: 1,
  },
  messageReactionChip: {
    alignItems: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 24,
    minWidth: 24,
    paddingHorizontal: 5,
  },
  messageReactionText: {
    fontSize: 14,
  },
  reactionChoices: {
    alignSelf: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    justifyContent: "center",
    marginBottom: spacing.sm,
    maxWidth: 294,
  },
  reactionChoice: {
    alignItems: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  reactionEmoji: {
    fontSize: 20,
  },
  replyComposer: {
    alignItems: "center",
    borderRadius: radius.md,
    flexDirection: "row",
    marginHorizontal: 16,
    paddingStart: spacing.md,
  },
  replyComposerContent: {
    flex: 1,
    gap: 2,
    minWidth: 0,
    paddingVertical: spacing.xs,
  },
  replyDismiss: {
    alignItems: "center",
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  composerWrapper: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 8,
    backgroundColor: "transparent",
  },
  followUpNotice: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    borderRadius: 12,
  },
  followUpNoticeTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  followUpNoticeHeading: {
    flex: 1,
    fontSize: 13,
    fontWeight: "700",
  },
  followUpNoticeBody: {
    fontSize: 13,
    marginTop: spacing.xs,
  },
  followUpActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
  },
  followUpAction: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: "center",
  },
  followUpActionText: {
    fontSize: 13,
    fontWeight: "700",
  },
  closedComposer: {
    alignItems: "center",
    borderTopWidth: 1,
    flexDirection: "row",
    gap: spacing.sm,
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  closedComposerWithAction: { flexWrap: "wrap" },
  closedComposerWithActionText: { flex: 1 },
  continueDoctorSearch: {
    width: "100%",
    minHeight: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  closedComposerIcon: {
    width: 48,
    height: 48,
    flexShrink: 0,
  },
  closedComposerText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: "600",
    textAlign: "left",
  },
  closedComposerRetry: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.xs,
  },
  inputContainer: {
    alignItems: "center",
    borderRadius: 28,
    borderWidth: 1,
    flex: 1,
    flexDirection: "row",
    minHeight: 52,
    paddingHorizontal: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  imagePickerBtn: {
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    maxHeight: 100,
    minHeight: 40,
    paddingVertical: Platform.OS === "ios" ? 12 : 8,
  },
  sendCircleButton: {
    alignItems: "center",
    borderRadius: 25,
    height: 50,
    justifyContent: "center",
    width: 50,
  },
  ratingCard: {
    gap: spacing.sm,
    marginTop: spacing.md,
    paddingVertical: spacing.md,
  },
  ratingTitle: { fontSize: 16, fontWeight: "800" },
  stars: { flexDirection: "row", gap: spacing.xs },
  ratingStar: { width: 44, minHeight: 44, flexShrink: 1, alignItems: "center", justifyContent: "center" },
  ratingOverlay: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: spacing.md },
  ratingDialog: { width: "100%", maxWidth: 440, maxHeight: "100%", flexShrink: 1, borderRadius: radius.xl },
  ratingScroll: { flexGrow: 0, flexShrink: 1 },
  ratingDialogContent: { padding: spacing.md, gap: spacing.sm },
  ratingDialogHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  ratingDialogTitle: { flex: 1 },
  ratingInput: {
    borderRadius: radius.md,
    borderWidth: 1,
    fontSize: 14,
    minHeight: 96,
    maxHeight: 160,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    textAlignVertical: "top",
  },
  ratingButton: {
    alignItems: "center",
    borderRadius: radius.md,
    justifyContent: "center",
    minHeight: 46,
  },
  ratingButtonText: { fontSize: 15, fontWeight: "800" },
});
