import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
  type RefObject,
} from "react";
import { FeatureLoadingScreen } from "@/components/state/FeatureLoadingScreen";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import {
  AppState,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import {
  Redirect,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScaledText as Text } from "../../src/components/ScaledText";
import { ScreenBackButton } from "../../src/components/ScreenHeaderButton";
import { AppAlertModal } from "../../src/components/AppAlertModal";
import {
  AiDataConsentModal,
  hasAiDataConsent,
} from "../../src/components/AiDataConsentModal";
import { useGuardedRouter } from "../../src/hooks/useGuardedRouter";
import { useThemeColors } from "../../src/hooks/useThemeColors";
import { useAuthStore } from "../../src/features/auth/auth.store";
import {
  canAskDoctorAfterIvrReply,
  hasDoctorIvrReply,
  ivrApi,
  type IvrClosingPart,
  type IvrSession,
  type IvrOption,
} from "../../src/features/doctor-ivr/ivr.api";
import { ivrPromptAudio, loadIvrAnswerAudio } from "../../src/features/doctor-ivr/ivr-answer-audio";
import { createLiveDictation, getLiveDictationModule, type LiveDictation } from "../../src/features/guidance/live-dictation.service";
import {
  savePendingVoice,
  listPendingVoices,
  removePendingVoice,
  type PendingVoice,
} from "../../src/features/doctor-ivr/ivr-voice-queue";
import {
  CheckinCallAudio,
  type CallAudioState,
} from "../../src/features/checkin-call/checkin-call.audio";
import { readNarratorPreference, type NarratorId } from "../../src/features/checkin-call/narrator-preference";
import { canAcceptIvrSnapshot, ivrAutomaticNarration, ivrReplyContent, submittedIvrAnswers } from "../../src/features/doctor-ivr/ivr-state";
import { Audio } from "../../src/lib/audio";
import { runNativePermission } from "../../src/lib/native-permissions";
import { readAiDataConsent } from "../../src/lib/aiDataConsent";
import { ApiError, getApiErrorMessage } from "../../src/lib/apiClient";
import { DoctorIvrQuestion } from "../../src/features/doctor-ivr/DoctorIvrQuestion";
import { endDoctorIvrCall } from "../../src/features/doctor-ivr/ivr-call";
import { DoctorIvrBackdrop } from "../../src/features/doctor-ivr/DoctorIvrBackdrop";
import { IvrReplyVideoPlayer } from "../../src/features/doctor-ivr/IvrReplyVideoPlayer";
import { radius, spacing } from "../../src/styles/theme";

type IvrAiConsent = false | "recording" | "reply";

function isRecordingPending(session: IvrSession, queued: PendingVoice[]) {
  return queued.length > 0 || session.answers.some((answer) => answer.stt_status === "awaiting_upload");
}

export default function DoctorInterviewScreen() {
  const params = useLocalSearchParams<{ sessionId: string }>();
  const hydrated = useAuthStore((s) => s.hydrated),
    loading = useAuthStore((s) => s.loading),
    token = useAuthStore((s) => s.token),
    accountId = useAuthStore((s) => s.profile?.id);
  const { t } = useTranslation("home");
  const { colors } = useThemeColors();
  if (!hydrated || loading)
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          backgroundColor: colors.background,
        }}
      >
        <FeatureLoadingScreen message={t("ivr.preparing")} />
      </View>
    );
  if (!token) return <Redirect href="/login" />;
  return (
    <AuthenticatedDoctorInterview
      key={JSON.stringify([accountId, params.sessionId])}
    />
  );
}
function AuthenticatedDoctorInterview() {
  const params = useLocalSearchParams<{
      sessionId: string;
      callAttempt?: string;
      start?: string;
    }>(),
    id = Array.isArray(params.sessionId)
      ? params.sessionId[0]
      : params.sessionId;
  const { t, i18n } = useTranslation("home"),
    router = useGuardedRouter();
  const owner = useAuthStore((s) => s.profile?.id),
    token = useAuthStore((s) => s.token);
  const [session, setSession] = useState<IvrSession | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const autoStartAttempted = useRef(false);
  const [recording, setRecording] = useState(false),
    [seconds, setSeconds] = useState(0),
    [voiceOption, setVoiceOption] = useState<IvrOption | null>(null),
    [pending, setPending] = useState<PendingVoice[]>([]);
  const [textAnswer, setTextAnswer] = useState("");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [consentVisible, setConsentVisible] = useState(false),
    [aiConsent, setAiConsent] = useState<IvrAiConsent>(false),
    [audioState, setAudioState] = useState<CallAudioState>({
      phase: "idle",
      prompt: null,
      fallback: false,
    });
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [speechRate, setSpeechRate] = useState(0.9);
  const checkingReplyConsent = useRef(false);
  const lastAutoNarration = useRef<string | null>(null);
  const participated = useRef(false);
  const closingNarrated = useRef({ confirmation: false, safety: false });
  const playbackIntent = useRef(0);
  const [screenVisible, setScreenVisible] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [foregroundRevision, setForegroundRevision] = useState(0);
  const speechRateRef = useRef(speechRate);
  speechRateRef.current = speechRate;
  const responseRetries = useRef({ question: "", count: 0 });
  const contentScroll = useRef<ScrollView | null>(null);
  const focused = useRef(false),
    screenEpoch = useRef(0),
    state = useRef(session),
    inFlight = useRef(false),
    recorder = useRef<
      | Awaited<ReturnType<typeof Audio.Recording.createAsync>>["recording"]
      | null
    >(null);
  const recordingStart = useRef(0),
    heardSound = useRef(false),
    hasMetering = useRef(false),
    liveRecorder = useRef<LiveDictation | null>(null),
    requestingMicPermission = useRef(false),
    voiceStartVersion = useRef(0);
  const finishRecording = useRef<() => Promise<void>>(async () => {}),
    pendingOption = useRef<IvrOption | null>(null),
    audio = useRef<CheckinCallAudio | null>(null),
    queueBusy = useRef(false);
  const files = useRef(new Set<string>());
  state.current = session;
  const promptWaiter = useRef<{
    key: string;
    finish: () => void;
  } | null>(null);
  const waitForSpeech = useCallback(
    (key: string, text: string, limit: number) =>
      new Promise<void>((resolve) => {
        promptWaiter.current?.finish();
        const finish = () => {
          clearTimeout(timer);
          if (promptWaiter.current?.finish === finish) promptWaiter.current = null;
          resolve();
        };
        const timer = setTimeout(() => {
          void audio.current?.stop();
          finish();
        }, limit);
        promptWaiter.current = { key, finish };
        if (!audio.current) {
          finish();
          return;
        }
        void audio.current.play({ key, text, language: "vi" }).catch(finish);
      }),
    []
  );
  const recordingConsented = useRef(false);
  const stopPlayback = useCallback(() => {
    playbackIntent.current++;
    void audio.current?.stop();
  }, []);
  const close = () => {
    if (params.callAttempt && useAuthStore.getState().token === token)
      void endDoctorIvrCall(params.callAttempt).catch(() => {});
    stopPlayback();
    void stopRecording();
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  };
  const validId = /^[0-9a-f-]{36}$/iu.test(id || "");
  const accept = useCallback((value: IvrSession) => {
    if (focused.current && canAcceptIvrSnapshot(state.current, value)) {
      if (value.status === "in_progress") participated.current = true;
      setSession(value);
      state.current = value;
    }
  }, []);
  const fail = (e: unknown) => {
    if (focused.current) setError(getApiErrorMessage(e, t, "ivr.error"));
  };
  const stopRecording = useCallback(async () => {
    voiceStartVersion.current++;
    const current = recorder.current;
    liveRecorder.current?.cancel();
    liveRecorder.current = null;
    recorder.current = null;
    if (current) {
      await current.stopAndUnloadAsync().catch(() => {});
      const uri = current.getURI();
      if (uri)
        await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
    }
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      staysActiveInBackground: false,
    }).catch(() => {});
    if (focused.current) {
      setRecording(false);
      setSeconds(0);
    }
  }, []);
  const load = useCallback(async () => {
    if (!validId) return;
    const epoch = screenEpoch.current;
    try {
      const value = await ivrApi.get(id);
      if (focused.current && epoch === screenEpoch.current) {
        // A poll already in flight must not reveal the next question while
        // the saved answer is still being read back to the patient.
        if (!inFlight.current) accept(value);
        setLoading(false);
        return value;
      }
    } catch (e) {
      if (focused.current && epoch === screenEpoch.current) {
        setError(getApiErrorMessage(e, t, "ivr.error"));
        setLoading(false);
      }
    }
  }, [id, t, validId, accept]);
  const promptLanguage = i18n.resolvedLanguage?.startsWith("en") ? "en" : "vi";
  useEffect(() => {
    const cache = new Map<string, { narrator: NarratorId; pending: Promise<string> }>();
    let disposed = false;
    const loadPromptAudio = async (key: string) => {
      const narrator = await readNarratorPreference(owner);
      if (disposed) throw new Error("Playback ended");
      const cached = cache.get(key);
      if (cached?.narrator === narrator) return cached.pending;
      const pending = (async () => {
        const [kind, question] = key.split(":");
        if (kind === "instruction" || kind === "skipped")
          return loadIvrAnswerAudio(ivrPromptAudio[promptLanguage][kind]);
        let value: { base64: string; mimeType: string };
        if (kind === "closing") {
          const part = question as IvrClosingPart;
          if (part === "confirmation" && promptLanguage === "en")
            return loadIvrAnswerAudio(ivrPromptAudio.en.confirmation);
          try {
            const recording = await ivrApi.closingAudio(id, narrator, part);
            if (part === "confirmation" && recording.part !== part)
              return loadIvrAnswerAudio(ivrPromptAudio.vi.confirmation);
            value = recording;
          } catch (error) {
            if (part !== "confirmation") throw error;
            return loadIvrAnswerAudio(ivrPromptAudio[promptLanguage].confirmation);
          }
        } else if (kind === "reply") {
          value = await ivrApi.replyAudio(id, narrator, question === "explanation" ? question : undefined);
        } else {
          value = await ivrApi.audio(id, question, narrator);
        }
        if (disposed) throw new Error("Playback ended");
        const extension = value.mimeType.includes("wav")
          ? "wav"
          : value.mimeType.includes("mp4") || value.mimeType.includes("m4a")
          ? "m4a"
          : "mp3";
        const uri = `${FileSystem.cacheDirectory}ivr-${Crypto.randomUUID()}.${extension}`;
        files.current.add(uri);
        try {
          await FileSystem.writeAsStringAsync(uri, value.base64, {
            encoding: FileSystem.EncodingType.Base64,
          });
          if (disposed) throw new Error("Playback ended");
          return uri;
        } catch (error) {
          files.current.delete(uri);
          await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
          throw error;
        }
      })();
      cache.set(key, { narrator, pending });
      void pending.catch(() => {
        if (cache.get(key)?.pending === pending) cache.delete(key);
      });
      return pending;
    };
    const player = new CheckinCallAudio({
      load: (prompt) => loadPromptAudio(prompt.key),
      invalidate: async (prompt) => {
        const pending = cache.get(prompt.key)?.pending;
        cache.delete(prompt.key);
        const uri = await pending?.catch(() => undefined);
        if (uri && files.current.delete(uri)) {
          await FileSystem.deleteAsync(uri, { idempotent: true });
        }
      },
      prepare: () =>
        Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          playsInSilentModeIOS: true,
          staysActiveInBackground: false,
        }),
      create: async (uri) => {
        const { sound } = await Audio.Sound.createAsync(
          { uri },
          { shouldPlay: false, keepAudioSessionActive: true }
        );
        await sound.setRateAsync(speechRateRef.current);
        return sound;
      },
      stopSpeech: async () => {},
      allowDeviceSpeech: () => false,
      speak: (_prompt, callbacks) => callbacks.onError(),
      onState: (value) => {
        if (focused.current) setAudioState(value);
        const waiter = promptWaiter.current;
        if (waiter && value.prompt?.key === waiter.key && ["finished", "error", "idle"].includes(value.phase))
          waiter.finish();
      },
    });
    audio.current = player;
    return () => {
      disposed = true;
      promptWaiter.current?.finish();
      audio.current = null;
      void player.dispose();
      for (const uri of files.current)
        void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
      files.current.clear();
    };
  }, [id, owner, promptLanguage, token]);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      setScreenVisible(true);
      setForegroundRevision((value) => value + 1);
      screenEpoch.current++;
      void load();
      const subscription = AppState.addEventListener("change", (next) => {
        if ((requestingMicPermission.current && next === "inactive") || (next === "active" && focused.current)) return;
        if (next !== "active") {
          focused.current = false;
          setScreenVisible(false);
          screenEpoch.current++;
          voiceStartVersion.current++;
          promptWaiter.current?.finish();
          stopPlayback();
          void stopRecording();
        } else {
          focused.current = true;
          setScreenVisible(true);
          if (!inFlight.current) setBusy(false);
          setSelectedOption(null);
          setAudioState({ phase: "idle", prompt: null, fallback: false });
          setRecording(false);
          const previous = state.current;
          void load().then((value) => {
            if (
              focused.current &&
              value?.status === "in_progress" &&
              previous?.status === "in_progress" &&
              value.current_question_id === previous.current_question_id
            )
              setForegroundRevision((v) => v + 1);
          });
        }
      });
      return () => {
        focused.current = false;
        setScreenVisible(false);
        screenEpoch.current++;
        voiceStartVersion.current++;
        promptWaiter.current?.finish();
        subscription.remove();
        stopPlayback();
        void stopRecording();
      };
    }, [load, stopRecording, stopPlayback, owner, token])
  );
  useEffect(() => {
    if (!validId) {
      setLoading(false);
      setError(t("ivr.error"));
    }
  }, [validId, t]);
  const act = async (
    input: Record<string, unknown>,
    nextQuestionNotice?: { key: string; text: string }
  ) => {
    if (inFlight.current || !focused.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const epoch = screenEpoch.current;
    try {
      void audio.current?.stop();
      const value = await ivrApi.act(id, input);
      if (focused.current && epoch === screenEpoch.current) {
        if (nextQuestionNotice && value.status === "in_progress")
          await waitForSpeech(nextQuestionNotice.key, nextQuestionNotice.text, 10000);
        if (focused.current && epoch === screenEpoch.current) accept(value);
      }
      return value;
    } catch (e) {
      fail(e);
      if (e instanceof ApiError && e.statusCode === 409) void load();
      return undefined;
    } finally {
      inFlight.current = false;
      if (focused.current) {
        setBusy(false);
        if (epoch !== screenEpoch.current) void load();
      }
    }
  };
  useEffect(() => {
    if (
      params.start !== "1" ||
      params.callAttempt ||
      session?.status !== "sent" ||
      autoStartAttempted.current ||
      !focused.current ||
      inFlight.current
    )
      return;
    autoStartAttempted.current = true;
    void act({ action: "start" });
  }, [act, params.callAttempt, params.start, session?.status]);
  const refreshQueue = useCallback(async () => {
    if (!owner) return;
    const values = await listPendingVoices(String(owner), id);
    if (focused.current && useAuthStore.getState().profile?.id === owner)
      setPending((current) =>
        JSON.stringify(current) === JSON.stringify(values) ? current : values
      );
  }, [id, owner]);
  const retryUploads = useCallback(async () => {
    if (!owner || queueBusy.current || !focused.current || inFlight.current)
      return;
    queueBusy.current = true;
    try {
      for (const value of await listPendingVoices(String(owner), id)) {
        if (!focused.current || useAuthStore.getState().profile?.id !== owner)
          break;
        try {
          const updated = await ivrApi.voice(id, value.fields, value.uri);
          await removePendingVoice(value);
          if (focused.current && !inFlight.current) {
            accept(updated);
          }
        } catch (e) {
          if (
            e instanceof ApiError &&
            [401, 403, 404, 410].includes(e.statusCode)
          ) {
            fail(e);
            break;
          }
          break;
        }
      }
    } finally {
      queueBusy.current = false;
      await refreshQueue();
    }
  }, [id, owner, refreshQueue, accept]);
  useEffect(() => {
    void refreshQueue();
    const timer = setInterval(() => {
      if (focused.current) {
        void retryUploads();
        if (!inFlight.current && !recorder.current) void load();
      }
    }, 6000);
    return () => clearInterval(timer);
  }, [load, refreshQueue, retryUploads]);
  const q = session?.content.questions.find(
      (q) => q.id === session.current_question_id
    ),
    index = q ? session!.content.questions.indexOf(q) : 0;
  const activeQuestionId = session?.status === "in_progress" ? q?.id : undefined;
  const replay = useCallback(() => {
    const value = state.current,
      question = value?.content.questions.find(
        (q) => q.id === value.current_question_id
      );
    if (!focused.current || !question || !audio.current || recorder.current || liveRecorder.current || inFlight.current)
      return false;
    const text =
      question.speech_text ||
      `${index === 0 ? value?.content.greeting || "" : ""} ${
        question.text
      } ${question.options.map((o) => `${o.key}. ${o.label}.`).join(" ")}`;
    void audio.current.play({
      key: `question:${question.id}`,
      text,
      language: "vi",
    });
    return true;
  }, [index, speechRate]);
  const select = async (option: IvrOption) => {
    const current = state.current;
    const question = current?.content.questions.find(
      (item) => item.id === current.current_question_id
    );
    if (
      inFlight.current ||
      !focused.current ||
      busy ||
      recording ||
      voiceOption ||
      pending.some((p) => p.fields.question_id === question?.id) ||
      !current ||
      !question ||
      !question.options.some((item) => item.id === option.id)
    )
      return;
    if (option.type === "voice") {
      void audio.current?.stop();
      pendingOption.current = option;
      setTextAnswer("");
      setLiveTranscript("");
      setVoiceOption(option);
      return;
    }
    setSelectedOption(option.id);
    try {
      await act({
        action: "answer",
        question_id: question.id,
        option_id: option.id,
        request_id: Crypto.randomUUID(),
        revision: current.revision,
      });
    } finally {
      if (focused.current) setSelectedOption(null);
    }
  };
  const sendSkip = async (
    reason: "no_speech" | "no_response" | "user_skip"
  ) => {
    const value = state.current;
    if (!value?.current_question_id || inFlight.current || !focused.current)
      return;
    setVoiceOption(null);
    await act(
      {
        action: "answer",
        question_id: value.current_question_id,
        revision: value.revision,
        request_id: Crypto.randomUUID(),
        skip_reason: reason,
      },
      reason === "no_response"
        ? { key: "skipped", text: t("ivr.noResponse") }
        : undefined
    );
  };
  // QR-10: wait AFTER narration, replay once, then record an explicit
  // no_response skip. Never count playback, consent, background or upload time.
  useEffect(() => {
    if (responseRetries.current.question !== q?.id)
      responseRetries.current = { question: q?.id || "", count: 0 };
    if (
      !params.callAttempt ||
      !q ||
      session?.status !== "in_progress" ||
      busy ||
      recording ||
      voiceOption ||
      error ||
      pending.some((p) => p.fields.question_id === q.id) ||
      ["loading", "playing"].includes(audioState.phase)
    )
      return;
    const questionId = q.id,
      epoch = screenEpoch.current;
    const timer = setTimeout(() => {
      if (
        !focused.current ||
        epoch !== screenEpoch.current ||
        inFlight.current ||
        recorder.current ||
        state.current?.current_question_id !== questionId
      )
        return;
      if (responseRetries.current.count++ === 0) replay();
      else void sendSkip("no_response");
    }, (session.response_timeout_seconds || 10) * 1000);
    return () => clearTimeout(timer);
  }, [
    params.callAttempt,
    q?.id,
    session?.status,
    session?.response_timeout_seconds,
    busy,
    recording,
    voiceOption,
    error,
    pending,
    audioState.phase,
    replay,
  ]);
  useLayoutEffect(() => {
    contentScroll.current?.scrollTo({ y: 0, animated: false });
    if (recorder.current || liveRecorder.current) {
      void stopRecording();
      if (!inFlight.current) setBusy(false);
    }
    setVoiceOption(null);
    setTextAnswer("");
    setLiveTranscript("");
  }, [activeQuestionId, stopRecording]);
  const submitTextAnswer = async () => {
    const value = state.current;
    const option = pendingOption.current;
    const text = textAnswer.trim();
    if (!value?.current_question_id || !option || !text || liveRecorder.current || recorder.current) return;
    if (await act({
      action: "answer",
      question_id: value.current_question_id,
      option_id: option.id,
      revision: value.revision,
      request_id: Crypto.randomUUID(),
      text_answer: text,
    })) {
      setTextAnswer("");
      setVoiceOption(null);
    }
  };
  const requestRecording = async () => {
    if (inFlight.current || busy || !focused.current || liveRecorder.current || recorder.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const epoch = screenEpoch.current;
    try {
      const consented = await hasAiDataConsent();
      if (!focused.current || epoch !== screenEpoch.current) return;
      if (!consented) setAiConsent("recording");
      else if (recordingConsented.current) await beginRecording();
      else setConsentVisible(true);
    } catch (error) {
      fail(error);
    } finally {
      inFlight.current = false;
      if (focused.current && !liveRecorder.current) setBusy(false);
    }
  };
  const beginRecording = async () => {
    recordingConsented.current = true;
    setConsentVisible(false);
    const option = pendingOption.current,
      value = state.current;
    if (!option || !value?.current_question_id || !focused.current || liveRecorder.current || recorder.current) return;
    const questionId = value.current_question_id;
    const version = ++voiceStartVersion.current;
    const isCurrent = () => focused.current && version === voiceStartVersion.current &&
      state.current?.status === "in_progress" &&
      state.current?.current_question_id === questionId && state.current?.revision === value.revision;
    const maximum = option.max_record_s || 30;
    setBusy(true);
    setError(null);
    setLiveTranscript("");
    try {
      await audio.current?.stop();
      if (!isCurrent()) return;
      const speech = getLiveDictationModule();
      requestingMicPermission.current = true;
      const speechPermission = speech?.supportsRecording?.()
        ? await runNativePermission(() => speech.requestPermissionsAsync(), { key: "microphone", canRun: isCurrent }).catch(() => null)
        : null;
      if (!isCurrent()) return;
      if (speech && speechPermission?.granted) {
        const dictation = createLiveDictation(speech, {
          language: "vi",
          recording: {
            maxSeconds: maximum,
            onStart: (timestamp) => {
              if (!isCurrent()) return;
              recordingStart.current = timestamp;
              setRecording(true);
              setSeconds(maximum);
              setBusy(false);
            },
            onDiscard: discardVoiceFile,
          },
          onInterim: (text) => { if (isCurrent()) setLiveTranscript(text); },
          onDone: ({ audio: recorded, text }) => {
            if (liveRecorder.current === dictation) liveRecorder.current = null;
            if (!isCurrent()) {
              if (recorded) discardVoiceFile(recorded.uri);
              return;
            }
            setRecording(false);
            if (recorded) {
              void submitVoiceAnswer(recorded.uri, recorded.seconds, value, option);
            } else if (text) {
              setBusy(false);
              setTextAnswer((previous) => [previous, text].filter(Boolean).join("\n").slice(0, 2000));
            } else {
              setBusy(false);
              setError(t("ivr.silence"));
            }
          },
        });
        liveRecorder.current = dictation;
        dictation.start();
        return;
      }
      const permission = await Audio.requestPermissionsAsync(isCurrent);
      if (!isCurrent()) return;
      if (!permission.granted) {
        setError(t("ivr.microphone"));
        return;
      }
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
      });
      if (!isCurrent()) return;
      hasMetering.current = false;
      heardSound.current = false;
      recordingStart.current = 0;
      const result = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY,
        (status) => {
          if (version !== voiceStartVersion.current || !recorder.current ||
              typeof status.metering !== "number" || Number.isNaN(status.metering)) return;
          hasMetering.current = true;
          if (status.metering > -42) heardSound.current = true;
        }
      );
      if (!isCurrent()) {
        await result.recording.stopAndUnloadAsync();
        const uri = result.recording.getURI();
        if (uri) await FileSystem.deleteAsync(uri, { idempotent: true });
        return;
      }
      recordingStart.current = Date.now();
      recorder.current = result.recording;
      setRecording(true);
      setSeconds(option.max_record_s || 30);
    } catch (e) {
      fail(e);
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(
        () => {}
      );
    } finally {
      requestingMicPermission.current = false;
      if (focused.current && !liveRecorder.current) setBusy(false);
    }
  };
  const discardVoiceFile = (uri: string) => {
    void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
  };
  const submitVoiceAnswer = async (uri: string, elapsed: number, value: IvrSession, option: IvrOption) => {
    if (!value.current_question_id || !owner || !focused.current) {
      discardVoiceFile(uri);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setRecording(false);
    try {
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false, staysActiveInBackground: false }).catch(() => {});
      if (elapsed < 1) {
        setError(t("ivr.silence"));
        return;
      }
      const fields = {
        question_id: value.current_question_id,
        option_id: option.id,
        request_id: Crypto.randomUUID(),
        revision: String(value.revision),
        duration_s: String(elapsed),
        recording_consent: "true",
      };
      const queued = await savePendingVoice(String(owner), id, uri, fields);
      if (useAuthStore.getState().profile?.id !== owner) {
        await removePendingVoice(queued);
        return;
      }
      try {
        const updated = await ivrApi.voice(id, fields, queued.uri);
        await removePendingVoice(queued);
        accept(updated);
      } catch (e) {
        if (e instanceof ApiError && e.code === "IVR_AUDIO_TOO_SHORT") {
          await removePendingVoice(queued);
          setError(t("ivr.silence"));
          return;
        }
        // Reserve this voice answer with a small request; the original remains in
        // the private app directory and retries with the same idempotency key.
        try {
          accept(
            await ivrApi.act(id, {
              ...fields,
              action: "answer",
              revision: value.revision,
              voice_pending: true,
              recording_consent: true,
            })
          );
        } catch {
          fail(e);
        }
      }
      setVoiceOption(null);
      setTextAnswer("");
      await refreshQueue();
    } catch (e) {
      fail(e);
    } finally {
      discardVoiceFile(uri);
      inFlight.current = false;
      if (focused.current) setBusy(false);
    }
  };
  finishRecording.current = async () => {
    if (liveRecorder.current) {
      liveRecorder.current.stop();
      return;
    }
    const current = recorder.current;
    const value = state.current;
    const option = pendingOption.current;
    if (!current || !value || !option) return;
    recorder.current = null;
    inFlight.current = true;
    setBusy(true);
    setRecording(false);
    try {
      let durationMs: number | undefined;
      try { durationMs = current.getStatus().durationMillis; } catch {
        // Release the recorder even if its duration is unavailable.
      }
      await current.stopAndUnloadAsync();
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false, staysActiveInBackground: false });
      const uri = current.getURI();
      if (!uri) throw new Error("Missing recording");
      if (hasMetering.current && !heardSound.current) {
        discardVoiceFile(uri);
        setError(t("ivr.silence"));
        return;
      }
      const elapsed = (typeof durationMs === "number" && Number.isFinite(durationMs)
        ? durationMs : Date.now() - recordingStart.current) / 1000;
      await submitVoiceAnswer(uri, elapsed, value, option);
    } catch (error) {
      const uri = current.getURI();
      if (uri) discardVoiceFile(uri);
      fail(error);
    } finally {
      inFlight.current = false;
      if (focused.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (!recording) return;
    const maximum = voiceOption?.max_record_s || 30;
    const timer = setInterval(() => {
      if (!recorder.current && !liveRecorder.current) return;
      const elapsed = (Date.now() - recordingStart.current) / 1000;
      setSeconds(Math.max(0, Math.ceil(maximum - elapsed)));
      if (elapsed >= maximum) void finishRecording.current();
    }, 200);
    return () => clearInterval(timer);
  }, [recording, voiceOption?.max_record_s]);
  const listenClosing = useCallback((requestedPart?: IvrClosingPart) => {
    const result = state.current;
    if (!focused.current || !result || !["completed", "reported"].includes(result.status)) return;
    const hasAnswers = result.answers.some((answer) => answer.answer_type !== "skip");
    if (!hasAnswers && !result.safety_notice) return;
    const part = requestedPart ?? (result.safety_notice ? (hasAnswers ? "both" : "safety") : "confirmation");
    void audio.current?.play({
      key: `closing:${part}`,
      text: [part !== "safety" && t("ivr.answersConfirmed"), part !== "confirmation" && result.safety_notice]
        .filter(Boolean)
        .join(" "),
      language: promptLanguage,
    });
  }, [promptLanguage, t]);

  const listenResult = useCallback(async () => {
    const { summary, explanation } = ivrReplyContent(state.current);
    const reply = explanation || summary;
    if (!reply || !focused.current || checkingReplyConsent.current) return;
    const epoch = screenEpoch.current;
    const intent = ++playbackIntent.current;
    checkingReplyConsent.current = true;
    setError(null);
    try {
      const consented = await readAiDataConsent();
      if (!focused.current || screenEpoch.current !== epoch || playbackIntent.current !== intent) return;
      if (!consented) {
        setAiConsent("reply");
        return;
      }
      await audio.current?.play({
        key: explanation ? "reply:explanation" : "reply",
        text: reply,
        language: "vi",
      });
    } catch {
      if (focused.current && screenEpoch.current === epoch && playbackIntent.current === intent)
        setError(t("ivr.replyAudioUnavailable"));
    } finally {
      checkingReplyConsent.current = false;
    }
  }, [t]);
  const autoNarration = ivrAutomaticNarration(session, {
    ready: screenVisible && !videoOpen && !busy && !recording && !voiceOption,
    pendingRecording: Boolean(session && isRecordingPending(session, pending)),
    visit: foregroundRevision,
    speechRate,
    closing: participated.current ? closingNarrated.current : undefined,
  });
  const narrationKey = autoNarration?.key;
  const narrationKind = autoNarration?.kind;
  const closingPart = autoNarration?.kind === "closing" ? autoNarration.part : undefined;
  const closingPlaying = audioState.prompt?.key.startsWith("closing:") &&
    ["loading", "playing"].includes(audioState.phase);
  useEffect(() => {
    if (!narrationKey || !audio.current || inFlight.current || lastAutoNarration.current === narrationKey) return;
    if (narrationKind === "question" && !replay()) return;
    if (closingPart) {
      if (closingPlaying) return;
      if (closingPart !== "safety") closingNarrated.current.confirmation = true;
      if (closingPart !== "confirmation") closingNarrated.current.safety = true;
      listenClosing(closingPart);
    }
    lastAutoNarration.current = narrationKey;
  }, [closingPart, closingPlaying, narrationKey, narrationKind, replay, listenClosing]);
  const status = session?.status;
  useEffect(() => {
    if (status && !["in_progress", "completed", "reported", "replied", "closed"].includes(status)) stopPlayback();
  }, [status, stopPlayback]);

  return (
    <DoctorInterviewView
      state={{
        session,
        error,
        busy,
        loading,
        recording,
        seconds,
        voiceOption,
        textAnswer,
        liveTranscript,
        pending,
        remindersOpen,
        consentVisible,
        aiConsent,
        audioState,
        selectedOption,
        speechRate,
        callMode: !!params.callAttempt,
      }}
      actions={{
        close,
        openFollowUpChat: (result) => {
          if (!canAskDoctorAfterIvrReply(result)) return;
          stopPlayback();
          router.navigate({
            pathname: "/doctor-consultation/[taskId]",
            params: {
              taskId: result.task_id,
              tenantId: result.tenant_id,
              askDoctor: "1",
            },
          });
        },
        load,
        retryUploads,
        act,
        select,
        replay,
        listenResult,
        listenClosing,
        stopPlayback,
        onVideoVisibilityChange: setVideoOpen,
        sendSkip,
        finishRecording,
        audio,
        setError,
        setRemindersOpen,
        setAiConsent,
        setConsentVisible,
        setVoiceOption,
        setTextAnswer,
        requestRecording,
        submitTextAnswer,
        beginRecording,
        setSpeechRate,
      }}
      contentScroll={contentScroll}
    />
  );
}

export type DoctorInterviewViewState = {
  session: IvrSession | null;
  error: string | null;
  busy: boolean;
  loading: boolean;
  recording: boolean;
  seconds: number;
  voiceOption: IvrOption | null;
  textAnswer?: string;
  liveTranscript?: string;
  pending: PendingVoice[];
  remindersOpen: boolean;
  consentVisible: boolean;
  aiConsent: IvrAiConsent;
  audioState: CallAudioState;
  selectedOption: string | null;
  speechRate?: number;
  callMode?: boolean;
};
export type DoctorInterviewViewActions = {
  close: () => void;
  openFollowUpChat?: (session: IvrSession) => void;
  load: () => Promise<unknown>;
  retryUploads: () => Promise<void>;
  act: (input: Record<string, unknown>) => Promise<unknown>;
  select: (option: IvrOption) => Promise<void>;
  replay: () => void;
  listenResult: () => Promise<void>;
  listenClosing?: (part?: IvrClosingPart) => void;
  stopPlayback?: () => void;
  onVideoVisibilityChange?: (open: boolean) => void;
  sendSkip: (
    reason: "no_speech" | "no_response" | "user_skip"
  ) => Promise<void>;
  finishRecording: { current: () => Promise<void> };
  audio: { current: Pick<CheckinCallAudio, "play" | "stop"> | null };
  setError: Dispatch<SetStateAction<string | null>>;
  setRemindersOpen: Dispatch<SetStateAction<boolean>>;
  setAiConsent: Dispatch<SetStateAction<IvrAiConsent>>;
  setConsentVisible: Dispatch<SetStateAction<boolean>>;
  setVoiceOption: Dispatch<SetStateAction<IvrOption | null>>;
  setTextAnswer?: (text: string) => void;
  requestRecording?: () => Promise<void>;
  submitTextAnswer?: () => Promise<void>;
  beginRecording: () => Promise<void>;
  setSpeechRate?: Dispatch<SetStateAction<number>>;
};

// The live route and development gallery render this exact native view.
// Only their state/actions differ; this component performs no API or storage calls.
export function DoctorInterviewView({
  state,
  actions,
  contentScroll,
}: {
  state: DoctorInterviewViewState;
  actions: DoctorInterviewViewActions;
  contentScroll?: RefObject<ScrollView | null>;
}) {
  const {
    session,
    error,
    busy,
    loading,
    recording,
    seconds,
    voiceOption,
    textAnswer = "",
    liveTranscript,
    pending,
    remindersOpen,
    consentVisible,
    aiConsent,
    audioState,
    selectedOption,
    speechRate = 0.9,
    callMode = false,
  } = state;
  const {
    close,
    openFollowUpChat,
    load,
    retryUploads,
    act,
    select,
    replay,
    listenResult,
    listenClosing,
    stopPlayback,
    onVideoVisibilityChange,
    sendSkip,
    finishRecording,
    audio,
    setError,
    setRemindersOpen,
    setAiConsent,
    setConsentVisible,
    setVoiceOption,
    setTextAnswer,
    requestRecording,
    submitTextAnswer,
    beginRecording,
    setSpeechRate,
  } = actions;
  const { t } = useTranslation("home"),
    insets = useSafeAreaInsets(),
    { colors, isDark } = useThemeColors();
  const [videoSessionId, setVideoSessionId] = useState<string | null>(null);
  const [expandedReplyId, setExpandedReplyId] = useState<string | null>(null);
  const { summary: replySummary, explanation: replyExplanation } = ivrReplyContent(session);
  const replyExpanded = session?.id === expandedReplyId;
  const hasReply = !!session && hasDoctorIvrReply(session);
  useLayoutEffect(() => {
    if (hasReply) contentScroll?.current?.scrollTo({ y: 0, animated: false });
  }, [hasReply, contentScroll]);
  const canAskDoctor = Boolean(session && openFollowUpChat && canAskDoctorAfterIvrReply(session));
  const awaitingReview = session?.status === "completed" || session?.status === "reported";
  const awaitingRecording = awaitingReview && isRecordingPending(session, pending);
  const resultAudioKind = audioState.prompt?.key.split(":")[0];
  const resultAudioPlaying = ["reply", "closing"].includes(resultAudioKind || "") &&
    ["loading", "playing"].includes(audioState.phase);
  const stopResultAudio = stopPlayback ?? (() => void audio.current?.stop());
  const q = session?.content.questions.find(
    (question) => question.id === session.current_question_id
  );
  const index = q ? session!.content.questions.indexOf(q) : 0;
  const textColor = { color: colors.textPrimary };
  const button = (
    label: string,
    handler: () => void,
    secondary = false,
    disabled = false,
    video = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={handler}
      accessibilityState={{ disabled: busy || disabled, busy }}
      style={({ pressed }) => [
        styles.button,
        video && styles.resultVideoButton,
        {
          backgroundColor: secondary ? colors.surface : colors.primaryDark,
          borderColor: secondary ? colors.primary + "30" : colors.primaryDark,
          opacity: busy || disabled ? 0.5 : pressed ? 0.82 : 1,
        },
      ]}
    >
      {video && <Ionicons name="play-circle" size={28} color="#f8fffd" accessible={false} />}
      <Text
        style={[
          styles.buttonText,
          video && styles.resultVideoLabel,
          { color: secondary ? colors.primaryText : "#f8fffd" },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
  const terminal =
    !!session && !["draft", "sent", "in_progress"].includes(session.status);
  const reviewedAnswers = terminal && session ? submittedIvrAnswers(session) : [];
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={[
        styles.screen,
        { backgroundColor: isDark ? colors.background : "#f3fbf8" },
      ]}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <DoctorIvrBackdrop />
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 6,
          },
        ]}
      >
        <ScreenBackButton
          onPress={close}
        />
        <View style={styles.flex}>
          <Text style={[styles.headerText, textColor]}>{t("ivr.title")}</Text>
          {session && (
            <Text
              style={[styles.headerSubtitle, { color: colors.textSecondary }]}
              numberOfLines={2}
            >
              {t("ivr.doctor", {
                name: session.doctor_name.replace(
                  /^(?:bác sĩ|bs\.?|dr\.?)\s+/iu,
                  ""
                ),
              })}
            </Text>
          )}
        </View>
        <Image
          source={require("../../assets/icon.png")}
          style={styles.brandMark}
          accessibilityIgnoresInvertColors
        />
      </View>
      <ScrollView
        ref={contentScroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 32 },
        ]}
      >
        {loading && session?.status !== "draft" && <FeatureLoadingScreen message={t("ivr.preparing")} onBack={close} />}
        {error && (
          <View
            style={[
              styles.notice,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text accessibilityRole="alert" style={textColor}>
              {error}
            </Text>
            {button(
              t("ivr.retry"),
              () => {
                setError(null);
                void load();
                void retryUploads();
              },
              true
            )}
          </View>
        )}
        {!!pending.length && (
          <View
            style={[
              styles.notice,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={textColor}>{t("ivr.pendingUpload")}</Text>
            {button(t("ivr.retryUpload"), () => void retryUploads(), true)}
          </View>
        )}
        {session?.status === "draft" && (
          <>
            <LoadingIndicator color={colors.primary} label={t("ivr.preparing")} labelStyle={textColor} />
            {button(t("ivr.retry"), () => void load(), true)}
          </>
        )}
        {session?.status === "sent" && (
          <>
            <View
              style={[
                styles.hero,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.primary + "25",
                  shadowColor: colors.primaryText,
                },
              ]}
            >
              <View
                style={[
                  styles.heroIcon,
                  { backgroundColor: colors.primaryLight },
                ]}
              >
                <Image
                  source={require("../../assets/icon.png")}
                  style={styles.invitationLogo}
                  resizeMode="contain"
                />
              </View>
              <Text style={[styles.question, styles.centerText, textColor]}>
                {t("ivr.invitation")}
              </Text>
              <Text
                style={[
                  styles.body,
                  styles.centerText,
                  { color: colors.textSecondary },
                ]}
              >
                {t("ivr.intro")}
              </Text>
              <View
                style={[
                  styles.sessionPill,
                  { backgroundColor: colors.primaryLight },
                ]}
              >
                <Ionicons
                  name="list-outline"
                  size={18}
                  color={colors.primaryText}
                />
                <Text
                  style={[styles.sessionInfo, { color: colors.primaryText }]}
                >
                  {t("ivr.questionCount", {
                    count: session.content.questions.length,
                  })}
                </Text>
              </View>
              {button(t("ivr.start"), () => void act({ action: "start" }))}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: remindersOpen }}
              onPress={() => setRemindersOpen((value) => !value)}
              style={styles.laterToggle}
            >
              <Ionicons
                name="time-outline"
                size={20}
                color={colors.textSecondary}
              />
              <Text
                style={[styles.secondaryLabel, { color: colors.textSecondary }]}
              >
                {t("ivr.remind")}
              </Text>
              <Ionicons
                name={remindersOpen ? "chevron-up" : "chevron-down"}
                size={18}
                color={colors.textSecondary}
              />
            </Pressable>
            {remindersOpen &&
              [15, 60, "tonight"].map((delay) => (
                <View key={delay}>
                  {button(
                    t(
                      delay === 15
                        ? "ivr.in15"
                        : delay === 60
                        ? "ivr.in60"
                        : "ivr.tonight"
                    ),
                    () => void act({ action: "snooze", minutes: delay }),
                    true
                  )}
                </View>
              ))}
            {session.remind_at && (
              <Text style={{ color: colors.primary }}>
                {t("ivr.reminderSaved")}
              </Text>
            )}
          </>
        )}
        {session?.status === "in_progress" && q && (
          <>
            <DoctorIvrQuestion
              key={q.id}
              question={q}
              index={index}
              total={session.content.questions.length}
              disabled={
                busy ||
                recording ||
                !!voiceOption ||
                pending.some((p) => p.fields.question_id === q.id)
              }
              selectedOptionId={selectedOption}
              audioPhase={audioState.phase}
              recording={recording}
              onSelect={(option) => void select(option)}
              onReplay={replay}
              onStopAudio={() => void audio.current?.stop()}
              speechRate={speechRate}
              onSpeechRate={setSpeechRate}
              callMode={callMode}
            />
            {!recording &&
              !q.fixed &&
              !q.options.some((option) => option.unknown) && (
                <Pressable
                  accessibilityRole="button"
                  disabled={
                    busy ||
                    !!voiceOption ||
                    pending.some((p) => p.fields.question_id === q.id)
                  }
                  onPress={() => void sendSkip("user_skip")}
                  style={({ pressed }) => [
                    styles.skip,
                    { opacity: pressed || busy || !!voiceOption ? 0.5 : 1 },
                  ]}
                >
                  <Text
                    style={[
                      styles.secondaryLabel,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t("ivr.skip")}
                  </Text>
                </Pressable>
              )}
            {voiceOption && !recording && setTextAnswer && submitTextAnswer && requestRecording && (
              <View
                onLayout={() => contentScroll?.current?.scrollToEnd({ animated: true })}
                style={[styles.recorder, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <TextInput
                  accessibilityLabel={t("ivr.textAnswerPlaceholder")}
                  placeholder={t("ivr.textAnswerPlaceholder")}
                  placeholderTextColor={colors.textSecondary}
                  editable={!busy}
                  maxLength={2000}
                  multiline
                  style={[styles.textAnswer, textColor, { borderColor: colors.border }]}
                  value={textAnswer}
                  onChangeText={setTextAnswer}
                />
                <View style={styles.answerActions}>
                  {button(t("ivr.startRecording"), () => void requestRecording(), true)}
                  {button(t("ivr.sendTextAnswer"), () => void submitTextAnswer(), false, !textAnswer.trim())}
                  {button(t("ivr.cancel"), () => setVoiceOption(null), true)}
                </View>
              </View>
            )}
            {voiceOption && !recording && !requestRecording && (
              <Text style={[styles.body, textColor]}>{t("ivr.recordReady")}</Text>
            )}
            {recording && (
              <View
                onLayout={() =>
                  contentScroll?.current?.scrollToEnd({ animated: true })
                }
                style={[
                  styles.recorder,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.primary + "30",
                  },
                ]}
              >
                <View
                  style={[
                    styles.recordingRing,
                    {
                      backgroundColor: colors.primaryLight,
                      borderColor: colors.primary + "25",
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.recordingIcon,
                      { backgroundColor: colors.surface },
                    ]}
                  >
                    <Ionicons name="mic" color={colors.primaryText} size={36} />
                  </View>
                </View>
                <Text
                  style={[
                    styles.body,
                    styles.centerText,
                    { color: colors.textSecondary },
                  ]}
                >
                  {t("ivr.recordHint")}
                </Text>
                {!!liveTranscript && (
                  <Text style={[styles.body, textColor, styles.liveTranscript]}>
                    {liveTranscript}
                  </Text>
                )}
                <View style={styles.recordingTime}>
                  <View
                    style={[
                      styles.recordingDot,
                      { backgroundColor: colors.danger },
                    ]}
                  />
                  <Text
                    style={[styles.question, textColor]}
                    accessibilityLiveRegion="polite"
                  >
                    {t("ivr.recording", { seconds })}
                  </Text>
                </View>
                <View
                  style={[
                    styles.recordingTrack,
                    { backgroundColor: colors.primaryLight },
                  ]}
                >
                  <View
                    style={[
                      styles.recordingFill,
                      {
                        backgroundColor: colors.primary,
                        width: `${Math.min(
                          100,
                          Math.max(
                            0,
                            (seconds / (voiceOption?.max_record_s || 30)) * 100
                          )
                        )}%`,
                      },
                    ]}
                  />
                </View>
                {button(
                  (callMode ? "# · " : "") + t("ivr.finishRecording"),
                  () => void finishRecording.current()
                )}
              </View>
            )}
            {index > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("ivr.previous")}
                accessibilityState={{
                  disabled: busy || recording || !!voiceOption,
                }}
                disabled={busy || recording || !!voiceOption}
                onPress={() =>
                  void act({ action: "back", revision: session.revision })
                }
                style={({ pressed }) => [
                  styles.previous,
                  {
                    opacity:
                      pressed || busy || recording || !!voiceOption ? 0.5 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="arrow-back"
                  size={19}
                  color={colors.textSecondary}
                />
                <Text
                  style={[
                    styles.secondaryLabel,
                    { color: colors.textSecondary },
                  ]}
                >
                  {callMode ? "0 · " : ""}
                  {t("ivr.previous")}
                </Text>
              </Pressable>
            )}
          </>
        )}
        {terminal && session && (
          <View
            style={[
              styles.hero,
              {
                backgroundColor: colors.surface,
                borderColor: colors.primary + "25",
                shadowColor: colors.primaryText,
              },
            ]}
          >
            <Text accessibilityRole="header" style={[styles.question, styles.centerText, textColor]}>
              {t(hasReply ? "ivr.result" : awaitingRecording ? "ivr.waitingForRecording" : awaitingReview ? "ivr.finished" : "ivr.ended")}
            </Text>
            {!!session.safety_notice && (
              <Text accessibilityRole="alert" style={[styles.body, { color: colors.danger }]}>
                {session.safety_notice}
              </Text>
            )}
            {!!replySummary && (
              <Text testID="doctor-ivr-reply-summary" style={[styles.body, textColor]}>
                {replySummary}
              </Text>
            )}
            {!!replyExplanation && (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: replyExpanded }}
                  onPress={() => {
                    if (replyExpanded) stopResultAudio();
                    setExpandedReplyId(replyExpanded ? null : session.id);
                  }}
                  style={styles.resultDetailsToggle}
                >
                  <Text style={[styles.resultDetailsLabel, { color: colors.primaryText }]}>
                    {t(replyExpanded ? "ivr.hideReplyExplanation" : "ivr.showReplyExplanation")}
                  </Text>
                  <Ionicons
                    name={replyExpanded ? "chevron-up" : "chevron-down"}
                    color={colors.primaryText}
                    size={18}
                  />
                </Pressable>
                {replyExpanded && (
                  <View style={styles.resultActions}>
                    <Text testID="doctor-ivr-reply-explanation" style={[styles.body, textColor]}>
                      {replyExplanation}
                    </Text>
                    {button(t("ivr.listenReplyExplanation"), () => void listenResult(), true, resultAudioPlaying)}
                  </View>
                )}
              </>
            )}
            <View style={styles.resultActions}>
              {session.doctor_reply_video && button(
                t("ivr.watchReplyVideo"),
                () => {
                  stopResultAudio();
                  onVideoVisibilityChange?.(true);
                  setVideoSessionId(session.id);
                },
                false,
                false,
                true,
              )}
              {replySummary && !replyExplanation &&
                button(t("ivr.listenResult"), () => void listenResult(), true, resultAudioPlaying)}
              {awaitingReview && listenClosing &&
                (session.safety_notice || (!awaitingRecording && session.answers.some((answer) => answer.answer_type !== "skip"))) &&
                button(t("ivr.listenClosing"), () => listenClosing(awaitingRecording ? "safety" : undefined), true, resultAudioPlaying)}
              {resultAudioPlaying && button(t("ivr.stopAudio"), stopResultAudio, true)}
              {canAskDoctor && (
                <>
                  <Text style={[styles.body, textColor]}>{t("ivr.followUpQuestion")}</Text>
                  {button(t("ivr.askDoctor"), () => openFollowUpChat?.(session))}
                </>
              )}
              {session.status === "replied" &&
                button(t("ivr.understood"), () => void act({ action: "ack" }), canAskDoctor)}
              {button(t("ivr.close"), close, true)}
            </View>
            {resultAudioKind === "reply" && audioState.phase === "loading" && (
              <Text accessibilityRole="progressbar" style={[styles.body, textColor]}>
                {t("ivr.preparingReplyAudio")}
              </Text>
            )}
            {resultAudioKind === "reply" && audioState.phase === "error" && (
              <Text accessibilityRole="alert" style={[styles.body, { color: colors.danger }]}>
                {t("ivr.replyAudioUnavailable")}
              </Text>
            )}
            {["completed", "reported", "replied", "closed"].includes(
              session.status
            ) ? (
              <Image
                source={require("../../assets/images/checkin-call/checkin_success_art.png")}
                style={styles.resultArt}
                resizeMode="contain"
                accessible={false}
              />
            ) : (
              <View
                style={[
                  styles.heroIcon,
                  { backgroundColor: colors.primaryLight },
                ]}
              >
                <Ionicons
                  name="document-text-outline"
                  size={40}
                  color={colors.primaryText}
                />
              </View>
            )}
            {!replySummary && !session.doctor_reply_video && !awaitingRecording && (
              <Text style={[styles.body, styles.centerText, textColor]}>
                {t(awaitingReview ? "ivr.waitDoctor" : "ivr.contactDoctor")}
              </Text>
            )}
            {reviewedAnswers.length > 0 && (
              <View testID="doctor-ivr-submitted-answers" style={styles.submittedAnswers}>
                <Text accessibilityRole="header" style={[styles.submittedAnswersTitle, textColor]}>
                  {t("ivr.submittedAnswers")}
                </Text>
                {reviewedAnswers.map((answer) => (
                  <View key={answer.id} style={[styles.submittedAnswer, { backgroundColor: colors.surfaceMuted }]}>
                    <Text style={[styles.submittedQuestion, textColor]}>{answer.question}</Text>
                    <Text style={[styles.body, textColor]}>{answer.value || t(answer.statusKey)}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>
      {session?.doctor_reply_video && videoSessionId === session.id && (
        <IvrReplyVideoPlayer sessionId={session.id} onClose={() => {
          setVideoSessionId(null);
          onVideoVisibilityChange?.(false);
        }} />
      )}
      <AiDataConsentModal
        visible={Boolean(aiConsent)}
        onAgree={() => {
          setAiConsent(false);
          if (aiConsent === "reply") void listenResult();
          else void requestRecording?.();
        }}
        onDecline={() => {
          setAiConsent(false);
        }}
      />
      <AppAlertModal
        visible={consentVisible}
        title={t("ivr.consentTitle")}
        message={t("ivr.consentBody")}
        onDismiss={() => {
          setConsentVisible(false);
          if (!requestRecording) setVoiceOption(null);
        }}
        buttons={[
          {
            text: t("ivr.cancel"),
            style: "cancel",
            onPress: () => {
              setConsentVisible(false);
              if (!requestRecording) setVoiceOption(null);
            },
          },
          { text: t("ivr.agree"), onPress: () => void beginRecording() },
        ]}
      />
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1 },
  textAnswer: {
    width: "100%",
    minHeight: 110,
    padding: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
    fontSize: 16,
    textAlignVertical: "top",
  },
  answerActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  liveTranscript: { width: "100%" },
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  headerText: { fontSize: 18, fontWeight: "700", letterSpacing: -0.2 },
  headerSubtitle: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  brandMark: { width: 40, height: 40, borderRadius: radius.md },
  content: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    padding: spacing.lg,
    gap: spacing.lg,
    flexGrow: 1,
  },
  hero: {
    padding: spacing.xxl,
    borderRadius: radius.xxl,
    borderWidth: 1,
    gap: spacing.lg,
    marginTop: spacing.md,
    shadowOpacity: 0.05,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  heroIcon: {
    width: 96,
    height: 96,
    borderRadius: radius.full,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  invitationLogo: { width: 68, height: 68, borderRadius: radius.lg },
  resultArt: { width: 210, height: 110, alignSelf: "center" },
  resultActions: { gap: spacing.sm },
  resultDetailsToggle: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing.xs,
    minHeight: 44,
  },
  resultDetailsLabel: { fontSize: 15, fontWeight: "600" },
  resultVideoButton: { minHeight: 66, flexDirection: "row", gap: spacing.sm },
  resultVideoLabel: { fontSize: 18, fontWeight: "700", flexShrink: 1 },
  centerText: { textAlign: "center" },
  submittedAnswers: { gap: spacing.md },
  submittedAnswersTitle: { fontSize: 18, fontWeight: "700" },
  submittedAnswer: { borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  submittedQuestion: { fontSize: 15, lineHeight: 22, fontWeight: "700" },
  sessionPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
  },
  sessionInfo: { fontSize: 16, fontWeight: "600" },
  question: {
    fontSize: 24,
    lineHeight: 34,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  body: { fontSize: 20, lineHeight: 30 },
  button: {
    minHeight: 60,
    borderWidth: 1,
    borderRadius: radius.full,
    padding: spacing.lg,
    justifyContent: "center",
    alignItems: "center",
    alignSelf: "stretch",
  },
  buttonText: { fontSize: 20, fontWeight: "600", textAlign: "center" },
  secondaryLabel: { fontSize: 16, lineHeight: 23, flexShrink: 1 },
  skip: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
  },
  recorder: {
    borderWidth: 1,
    borderRadius: radius.xxl,
    padding: spacing.xxl,
    gap: spacing.xl,
  },
  recordingRing: {
    width: 104,
    height: 104,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
  },
  recordingIcon: {
    width: 76,
    height: 76,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  recordingTime: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  recordingDot: { width: 8, height: 8, borderRadius: radius.full },
  recordingTrack: { height: 6, overflow: "hidden", borderRadius: radius.full },
  recordingFill: { height: 6, borderRadius: radius.full },
  laterToggle: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    padding: spacing.sm,
  },
  previous: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    padding: spacing.sm,
    marginTop: spacing.xs,
  },
  notice: {
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
});
