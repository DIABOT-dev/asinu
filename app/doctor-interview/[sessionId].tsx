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
import {
  ActivityIndicator,
  AppState,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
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
  answerAudioKey,
  canAskDoctorAfterIvrReply,
  hasDoctorIvrReply,
  ivrApi,
  type IvrSession,
  type IvrOption,
} from "../../src/features/doctor-ivr/ivr.api";
import { ivrAnswerAudio, ivrPromptAudio, loadIvrAnswerAudio } from "../../src/features/doctor-ivr/ivr-answer-audio";
import viHome from "../../src/i18n/locales/vi/home.json";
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
import { DEFAULT_NARRATOR, readNarratorPreference, type NarratorId } from "../../src/features/checkin-call/narrator-preference";
import { canAcceptIvrSnapshot } from "../../src/features/doctor-ivr/ivr-state";
import { Audio } from "../../src/lib/audio";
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
        <ActivityIndicator color={colors.primary} />
        <Text style={{ color: colors.textPrimary }}>{t("ivr.preparing")}</Text>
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
    recordRetry = useRef<Record<string, number>>({}),
    voiceStartVersion = useRef(0);
  const finishRecording = useRef<() => Promise<void>>(async () => {}),
    pendingOption = useRef<IvrOption | null>(null),
    audio = useRef<CheckinCallAudio | null>(null),
    loadAudio = useRef<((key: string) => Promise<string>) | null>(null),
    queueBusy = useRef(false);
  const files = useRef(new Set<string>()),
    closingPlayed = useRef(false);
  state.current = session;
  const promptWaiter = useRef<{
    key: string;
    finish: () => void;
    onPlaying: () => void;
  } | null>(null);
  const cue = useRef<
    Awaited<ReturnType<typeof Audio.Sound.createAsync>>["sound"] | null
  >(null);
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
        promptWaiter.current = {
          key,
          finish,
          onPlaying: () => {
            if (key.startsWith("selected:")) clearTimeout(timer);
          },
        };
        if (!audio.current) {
          finish();
          return;
        }
        void audio.current.play({ key, text, language: "vi" }).catch(finish);
      }),
    []
  );
  const recordingConsented = useRef(false);
  const close = () => {
    if (params.callAttempt && useAuthStore.getState().token === token)
      void endDoctorIvrCall(params.callAttempt).catch(() => {});
    void audio.current?.stop();
    void stopRecording();
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  };
  const validId = /^[0-9a-f-]{36}$/iu.test(id || "");
  const accept = useCallback((value: IvrSession) => {
    if (focused.current && canAcceptIvrSnapshot(state.current, value)) {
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
    const tone = cue.current;
    cue.current = null;
    if (tone) {
      await tone.pauseAsync().catch(() => {});
      await tone.unloadAsync().catch(() => {});
    }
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
        const [kind, question, option] = key.split(":");
        if (kind === "instruction" || kind === "skipped")
          return loadIvrAnswerAudio(ivrPromptAudio[promptLanguage][kind]);
        if (kind === "selected" && narrator === DEFAULT_NARRATOR) {
          const label = state.current?.content.questions
            .find((item) => item.id === question)?.options.find((item) => item.id === option)?.label.trim();
          const common = viHome.ivr.preview;
          const source = label === common.yes ? ivrAnswerAudio.vi.yes
            : label === common.no ? ivrAnswerAudio.vi.no : undefined;
          if (source !== undefined) {
            const uri = await loadIvrAnswerAudio(source).catch(() => null);
            if (uri) return uri;
          }
        }
        let value: { base64: string; mimeType: string };
        if (kind === "closing") {
          try {
            value = await ivrApi.closingAudio(id, narrator);
          } catch (error) {
            if (state.current?.safety_notice) throw error;
            return loadIvrAnswerAudio(ivrPromptAudio[promptLanguage].closing);
          }
        } else if (kind === "reply") {
          value = await ivrApi.replyAudio(id, narrator);
        } else {
          value = kind === "selected"
            ? await ivrApi.answerAudio(id, question, option, narrator)
            : await ivrApi.audio(id, question, narrator);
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
    loadAudio.current = loadPromptAudio;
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
        if (waiter && value.prompt?.key === waiter.key) {
          if (value.phase === "playing") waiter.onPlaying();
          else if (["finished", "error", "idle"].includes(value.phase))
            waiter.finish();
        }
      },
    });
    audio.current = player;
    return () => {
      disposed = true;
      loadAudio.current = null;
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
      screenEpoch.current++;
      void load();
      const subscription = AppState.addEventListener("change", (next) => {
        if (next !== "active") {
          focused.current = false;
          screenEpoch.current++;
          voiceStartVersion.current++;
          promptWaiter.current?.finish();
          void audio.current?.stop();
          void stopRecording();
        } else {
          focused.current = true;
          if (!inFlight.current) setBusy(false);
          setSelectedOption(null);
          setAudioState({ phase: "idle", prompt: null, fallback: false });
          setRecording(false);
          setVoiceOption(null);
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
        screenEpoch.current++;
        voiceStartVersion.current++;
        promptWaiter.current?.finish();
        subscription.remove();
        void audio.current?.stop();
        void stopRecording();
      };
    }, [load, stopRecording, owner, token])
  );
  useEffect(() => {
    if (!validId) {
      setLoading(false);
      setError(t("ivr.error"));
    }
  }, [validId, t]);
  const act = async (
    input: Record<string, unknown>,
    confirmation?: { key: string; text: string }
  ) => {
    if (inFlight.current || !focused.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const epoch = screenEpoch.current;
    try {
      // Save immediately and keep the current question visible through readback.
      // The deadline bounds startup. Once a selected answer plays, wait for its end.
      void audio.current?.stop();
      const value = await ivrApi.act(id, input);
      if (focused.current && epoch === screenEpoch.current) {
        if (confirmation)
          await waitForSpeech(confirmation.key, confirmation.text, 10000);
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
  const replay = useCallback(() => {
    const value = state.current,
      question = value?.content.questions.find(
        (q) => q.id === value.current_question_id
      );
    if (!focused.current || !question || recorder.current || inFlight.current)
      return;
    const text =
      question.speech_text ||
      `${index === 0 ? value?.content.greeting || "" : ""} ${
        question.text
      } ${question.options.map((o) => `${o.key}. ${o.label}.`).join(" ")}`;
    void audio.current?.play({
      key: `question:${question.id}`,
      text,
      language: "vi",
    });
    for (const option of question.options) {
      if (option.type === "option")
        void loadAudio.current?.(answerAudioKey(question.id, option.id)).catch(() => {});
    }
  }, [index, speechRate]);
  useEffect(() => {
    if (session?.status === "in_progress" && q && !recording && !voiceOption) {
      replay();
    }
    return () => {
      void audio.current?.stop();
    };
  }, [session?.status, q?.id, replay, foregroundRevision]);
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
    setSelectedOption(option.id);
    if (option.type === "voice") {
      inFlight.current = true;
      setBusy(true);
      void audio.current?.stop();
      pendingOption.current = option;
      setVoiceOption(option);
      const epoch = screenEpoch.current;
      try {
        const consented = await hasAiDataConsent();
        if (!focused.current || epoch !== screenEpoch.current) return;
        if (!consented) setAiConsent("recording");
        else if (recordingConsented.current) await beginRecording();
        else setConsentVisible(true);
      } catch (e) {
        fail(e);
        if (focused.current) setVoiceOption(null);
      } finally {
        inFlight.current = false;
        if (focused.current) {
          setBusy(false);
          setSelectedOption(null);
        }
      }
      return;
    }
    try {
      await act(
        {
          action: "answer",
          question_id: question.id,
          option_id: option.id,
          request_id: Crypto.randomUUID(),
          revision: current.revision,
        },
        {
          key: answerAudioKey(question.id, option.id),
          text: t("ivr.selected", { answer: option.label }),
        }
      );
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
  }, [q?.id]);
  const beginRecording = async () => {
    recordingConsented.current = true;
    setConsentVisible(false);
    const option = pendingOption.current,
      value = state.current;
    if (!option || !value?.current_question_id || !focused.current) return;
    // AppAlertModal dismisses before invoking Agree. Restore the active option
    // so its recording limit (60 seconds for the final question) survives dismissal.
    setVoiceOption(option);
    const version = ++voiceStartVersion.current;
    setBusy(true);
    setError(null);
    try {
      await audio.current?.stop();
      const permission = await Audio.requestPermissionsAsync();
      if (!permission.granted) {
        setError(t("ivr.microphone"));
        setVoiceOption(null);
        return;
      }
      if (!focused.current || version !== voiceStartVersion.current) return;
      // Keep the instruction and beep outside the recording.
      await waitForSpeech(
        "instruction",
        t("ivr.recordInstruction"),
        6000
      );
      if (!focused.current || version !== voiceStartVersion.current) return;
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
      });
      const beep = (
        await Audio.Sound.createAsync(
          require("../../assets/sounds/ivr_beep.wav"),
          // The iOS player otherwise schedules audio-session deactivation at the end of the beep.
          { shouldPlay: false, keepAudioSessionActive: true }
        )
      ).sound;
      if (!focused.current || version !== voiceStartVersion.current) {
        await beep.unloadAsync();
        return;
      }
      cue.current = beep;
      beep.play();
      await new Promise<void>((resolve) => setTimeout(resolve, 180));
      if (cue.current === beep) cue.current = null;
      await beep.unloadAsync().catch(() => {});
      if (!focused.current || version !== voiceStartVersion.current) return;
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
      });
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
      if (!focused.current || version !== voiceStartVersion.current) {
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
      setVoiceOption(null);
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(
        () => {}
      );
    } finally {
      if (focused.current) setBusy(false);
    }
  };
  finishRecording.current = async () => {
    const current = recorder.current,
      value = state.current,
      option = pendingOption.current;
    if (!current || !value || !option || !owner) return;
    recorder.current = null;
    inFlight.current = true;
    setBusy(true);
    setRecording(false);
    const question = value.current_question_id!;
    const retryShortRecording = async () => {
      recordRetry.current[question] = (recordRetry.current[question] || 0) + 1;
      setVoiceOption(null);
      inFlight.current = false;
      setBusy(false);
      if (recordRetry.current[question] < 2) {
        setError(t("ivr.silence"));
        setVoiceOption(option);
        setConsentVisible(true);
      } else await sendSkip("no_speech");
    };
    try {
      let durationMs: number | undefined;
      try {
        durationMs = current.getStatus().durationMillis;
      } catch {
        // Still stop and release the recorder if its status is unavailable.
      }
      const elapsed = (typeof durationMs === "number" && Number.isFinite(durationMs)
        ? durationMs : Date.now() - recordingStart.current) / 1000;
      await current.stopAndUnloadAsync();
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        staysActiveInBackground: false,
      });
      const uri = current.getURI();
      if (!uri) throw new Error("Missing recording");
      if (elapsed < 1 || (hasMetering.current && !heardSound.current)) {
        await FileSystem.deleteAsync(uri, { idempotent: true });
        await retryShortRecording();
        return;
      }
      const fields = {
        question_id: question,
        option_id: option.id,
        request_id: Crypto.randomUUID(),
        revision: String(value.revision),
        duration_s: String(elapsed),
        recording_consent: "true",
      };
      const queued = await savePendingVoice(String(owner), id, uri, fields);
      await FileSystem.deleteAsync(uri, { idempotent: true });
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
          await retryShortRecording();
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
      await refreshQueue();
    } catch (e) {
      fail(e);
      if (focused.current) setVoiceOption(null);
    } finally {
      inFlight.current = false;
      if (focused.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (!recording) return;
    const maximum = voiceOption?.max_record_s || 30;
    const timer = setInterval(() => {
      if (!recorder.current) return;
      const elapsed = (Date.now() - recordingStart.current) / 1000;
      setSeconds(Math.max(0, Math.ceil(maximum - elapsed)));
      if (elapsed >= maximum) void finishRecording.current();
    }, 200);
    return () => clearInterval(timer);
  }, [recording, voiceOption?.max_record_s]);
  useEffect(() => {
    if (
      !session ||
      !["completed", "reported"].includes(session.status) ||
      (!session.safety_notice && isRecordingPending(session, pending)) ||
      closingPlayed.current
    )
      return;
    closingPlayed.current = true;
    void audio.current?.play({
      key: "closing",
      text: [session.content.closing, session.safety_notice]
        .filter(Boolean)
        .join(" "),
      language: "vi",
    });
  }, [session, pending]);

  const listenResult = async () => {
    const reply = state.current?.doctor_reply;
    if (!reply || !focused.current || checkingReplyConsent.current) return;
    const epoch = screenEpoch.current;
    checkingReplyConsent.current = true;
    setError(null);
    try {
      const consented = await readAiDataConsent();
      if (!focused.current || screenEpoch.current !== epoch) return;
      if (!consented) {
        setAiConsent("reply");
        return;
      }
      await audio.current?.play({ key: "reply", text: reply, language: "vi" });
    } catch {
      if (focused.current && screenEpoch.current === epoch)
        setError(t("ivr.replyAudioUnavailable"));
    } finally {
      checkingReplyConsent.current = false;
    }
  };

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
          void audio.current?.stop();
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
        sendSkip,
        finishRecording,
        audio,
        setError,
        setRemindersOpen,
        setAiConsent,
        setConsentVisible,
        setVoiceOption,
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
    sendSkip,
    finishRecording,
    audio,
    setError,
    setRemindersOpen,
    setAiConsent,
    setConsentVisible,
    setVoiceOption,
    beginRecording,
    setSpeechRate,
  } = actions;
  const { t } = useTranslation("home"),
    insets = useSafeAreaInsets(),
    { colors, isDark } = useThemeColors();
  const [videoSessionId, setVideoSessionId] = useState<string | null>(null);
  const hasReply = !!session && hasDoctorIvrReply(session);
  const canAskDoctor = Boolean(session && openFollowUpChat && canAskDoctorAfterIvrReply(session));
  const awaitingReview = session?.status === "completed" || session?.status === "reported";
  const awaitingRecording = awaitingReview && isRecordingPending(session, pending);
  const replyAudioPhase = audioState.prompt?.key === "reply" ? audioState.phase : "idle";
  const q = session?.content.questions.find(
    (question) => question.id === session.current_question_id
  );
  const index = q ? session!.content.questions.indexOf(q) : 0;
  const textColor = { color: colors.textPrimary };
  const button = (
    label: string,
    handler: () => void,
    secondary = false,
    disabled = false
  ) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={handler}
      accessibilityState={{ disabled: busy || disabled, busy }}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: secondary ? colors.surface : colors.primaryDark,
          borderColor: secondary ? colors.primary + "30" : colors.primaryDark,
          opacity: busy || disabled ? 0.5 : pressed ? 0.82 : 1,
        },
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          { color: secondary ? colors.primaryText : "#f8fffd" },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
  const terminal =
    !!session && !["draft", "sent", "in_progress"].includes(session.status);
  return (
    <View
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
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 32 },
        ]}
      >
        {loading && <ActivityIndicator size="large" color={colors.primary} />}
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
            <ActivityIndicator color={colors.primary} />
            <Text style={textColor}>{t("ivr.preparing")}</Text>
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
            {voiceOption && !recording && (
              <Text style={[styles.body, textColor]}>
                {t("ivr.recordReady")}
              </Text>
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
            <Text style={[styles.question, styles.centerText, textColor]}>
              {t(
                hasReply
                  ? "ivr.result"
                  : awaitingRecording
                  ? "ivr.waitingForRecording"
                  : awaitingReview
                  ? "ivr.finished"
                  : "ivr.ended"
              )}
            </Text>
            {!!session.safety_notice && (
              <Text accessibilityRole="alert" style={[styles.body, { color: colors.danger }]}>
                {session.safety_notice}
              </Text>
            )}
            {(session.doctor_reply || (!session.doctor_reply_video && !awaitingRecording)) && (
              <Text
                style={[
                  styles.body,
                  !session.doctor_reply && styles.centerText,
                  textColor,
                ]}
              >
                {session.doctor_reply ||
                  t(
                    awaitingReview
                      ? "ivr.waitDoctor"
                      : "ivr.contactDoctor"
                  )}
              </Text>
            )}
            {session.doctor_reply &&
              button(
                t(replyAudioPhase === "loading" ? "ivr.preparingReplyAudio" : "ivr.listenResult"),
                () => void listenResult(),
                true,
                replyAudioPhase === "loading" || replyAudioPhase === "playing"
              )}
            {replyAudioPhase === "error" && (
              <Text accessibilityRole="alert" style={[styles.body, { color: colors.danger }]}>
                {t("ivr.replyAudioUnavailable")}
              </Text>
            )}
            {session.doctor_reply_video &&
              button(
                t("ivr.watchReplyVideo"),
                () => setVideoSessionId(session.id),
                true
              )}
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
        )}
        {session?.status !== "in_progress" &&
          (audioState.phase === "playing" || audioState.phase === "loading") &&
          button(t("ivr.stopAudio"), () => void audio.current?.stop(), true)}
      </ScrollView>
      {session?.doctor_reply_video && videoSessionId === session.id && (
        <IvrReplyVideoPlayer sessionId={session.id} onClose={() => setVideoSessionId(null)} />
      )}
      <AiDataConsentModal
        visible={Boolean(aiConsent)}
        onAgree={() => {
          setAiConsent(false);
          if (aiConsent === "reply") void listenResult();
          else setConsentVisible(true);
        }}
        onDecline={() => {
          setAiConsent(false);
          setVoiceOption(null);
        }}
      />
      <AppAlertModal
        visible={consentVisible}
        title={t("ivr.consentTitle")}
        message={t("ivr.consentBody")}
        onDismiss={() => {
          setConsentVisible(false);
          setVoiceOption(null);
        }}
        buttons={[
          {
            text: t("ivr.cancel"),
            style: "cancel",
            onPress: () => {
              setConsentVisible(false);
              setVoiceOption(null);
            },
          },
          { text: t("ivr.agree"), onPress: () => void beginRecording() },
        ]}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1 },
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
  centerText: { textAlign: "center" },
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
