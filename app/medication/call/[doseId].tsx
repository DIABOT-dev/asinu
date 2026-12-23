import { FeatureLoadingScreen } from "@/components/state/FeatureLoadingScreen";
import { useEffect, useRef, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { useGuardedRouter as useRouter } from "../../../src/hooks/useGuardedRouter";
import { randomUUID } from "expo-crypto";
import {
  loadPendingAnswer,
  savePendingAnswer,
  clearPendingAnswer,
} from "../../../src/features/v21/medication.pending";
import { useTranslation } from "react-i18next";
import {
  v21Api,
  MedDetail,
  MedAnswer,
} from "../../../src/features/v21/v21.api";
import {
  Action,
  Heading,
  Note,
  MedicationCallLayout,
  MedicationItemsToggle,
  MedicationDoseItem,
} from "../../../src/features/v21/MedicationCallView";
import { v21Error } from "../../../src/features/v21/V21Layout";
import { medicationDoseStatusKey } from "../../../src/features/v21/medication-dose-display";
import { useMedicationAudio } from "../../../src/features/v21/useMedicationAudio";
import { acceptMedicationCallOnce } from "../../../src/features/v21/medication.accept";
import { useAuthStore } from "../../../src/features/auth/auth.store";
import { endVoipCall } from "../../../src/lib/voip";
import { useToastStore } from "../../../src/stores/toast.store";
export default function MedicationCall() {
  const { doseId, attemptId, nativeAnswered, quickButton } =
      useLocalSearchParams<{
        doseId: string;
        attemptId?: string;
        nativeAnswered?: string;
        quickButton?: string;
      }>(),
    { t, i18n } = useTranslation("v21"),
    router = useRouter(),
    user = useAuthStore((s) => s.profile?.id),
    accountToken = useAuthStore((s) => s.token);
  const [data, setData] = useState<MedDetail | null>(null),
    [result, setResult] = useState<MedAnswer | null>(null),
    [busy, setBusy] = useState(false),
    [showItems, setShowItems] = useState(false),
    [checkin, setCheckin] = useState(false),
    [done, setDone] = useState(false),
    [failed, setFailed] = useState(false);
  const lock = useRef(false),
    played = useRef(false),
    quick = useRef(false),
    scope = useRef({ active: false, revision: 0 });
  const audio = useMedicationAudio(
    doseId,
    nativeAnswered === "1" ? attemptId : undefined,
    data?.attempt?.deadline,
    i18n.language,
  );
  const current = (revision: number, token: string | null) =>
    scope.current.active &&
    scope.current.revision === revision &&
    useAuthStore.getState().token === token;
  const refresh = async (quiet = false) => {
    const revision = scope.current.revision,
      token = useAuthStore.getState().token;
    try {
      const d = await v21Api.dose(doseId);
      if (!current(revision, token) || lock.current) return;
      setData(d);
      setFailed(false);
      setCheckin(d.needsCheckin ?? !!d.event.checkin_pending);
      if (d.event.state === "CANCELLED") {
        void audio.stop();
        if (attemptId) void endVoipCall(attemptId);
      }
      return d;
    } catch (e) {
      if (!current(revision, token)) return;
      setFailed(true);
      if (!quiet) v21Error(e, t);
    }
  };
  useEffect(() => {
    scope.current.active = true;
    scope.current.revision++;
    played.current = false;
    quick.current = false;
    lock.current = false;
    setBusy(false);
    setData(null);
    setResult(null);
    setCheckin(false);
    setDone(false);
    setFailed(false);
    setShowItems(false);
    void refresh();
    const timer = setInterval(() => {
      if (scope.current.active && !lock.current) void refresh(true);
    }, 3000);
    if (attemptId && nativeAnswered === "1")
      void acceptMedicationCallOnce(attemptId).catch(() => {});
    return () => {
      scope.current.active = false;
      scope.current.revision++;
      clearInterval(timer);
      void audio.stop();
      if (attemptId) void endVoipCall(attemptId);
    };
  }, [doseId, attemptId, user, accountToken]);
  const answer = async (button: number) => {
    if (lock.current || !data?.canAnswer) return;
    lock.current = true;
    setBusy(true);
    void audio.stop();
    const revision = ++scope.current.revision,
      token = useAuthStore.getState().token,
      owner = String(user);
    try {
      const stored = await loadPendingAnswer(owner, doseId);
      if (!current(revision, token)) return;
      // A changed choice is a new request, never silently replay another button.
      const requestId = stored?.button === button ? stored.id : randomUUID();
      await savePendingAnswer(owner, doseId, { button, id: requestId });
      if (!current(revision, token)) return;
      const r = await v21Api.answer(doseId, button, requestId);
      void clearPendingAnswer(owner, doseId);
      if (!current(revision, token)) return;
      setResult(r);
      setCheckin(!!r.needsCheckin);
      setData((d) =>
        d
          ? {
              ...d,
              event: { ...d.event, ...r.event },
              canAnswer: false,
              needsCheckin: r.needsCheckin,
              checkinDoseId: r.checkinDoseId,
            }
          : d,
      );
      // Another device may already have won, or the answer window may be over.
      // Speak only the result actually accepted by the server.
      if (!r.answerWindowClosed) {
        const phase =
          r.event.state === "TAKEN"
            ? "taken"
            : r.event.state === "SKIPPED"
              ? "skipped"
              : r.event.state === "OUT_OF_MEDS"
                ? "out"
                : null;
        if (phase) void audio.play(phase);
      }
    } catch (e) {
      if (current(revision, token)) v21Error(e, t);
    } finally {
      if (current(revision, token)) {
        lock.current = false;
        setBusy(false);
      }
    }
  };
  useEffect(() => {
    if (!data || played.current) return;
    played.current = true;
    if (data.canAnswer && !quickButton) void audio.play("prompt");
    else if (data.needsCheckin ?? data.event.checkin_pending)
      void audio.play("checkin");
  }, [data]);
  useEffect(() => {
    if (data?.canAnswer && quickButton && !quick.current) {
      const button = Number(quickButton);
      if ([1, 2, 3].includes(button)) {
        quick.current = true;
        void answer(button);
      }
    }
  }, [data?.canAnswer, quickButton]);
  useEffect(() => {
    if (
      result &&
      !checkin &&
      ["finished", "error"].includes(audio.state.phase) &&
      attemptId
    )
      void endVoipCall(attemptId);
  }, [result, checkin, audio.state.phase, attemptId]);
  useEffect(() => {
    if (
      checkin &&
      audio.state.prompt?.key === "taken" &&
      ["finished", "error"].includes(audio.state.phase)
    )
      void audio.play("checkin");
  }, [checkin, audio.state.phase, audio.state.prompt?.key]);
  const health = async (status: "fine" | "tired" | "very_tired") => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    void audio.stop();
    const revision = ++scope.current.revision,
      token = useAuthStore.getState().token;
    try {
      await v21Api.checkin(
        result?.checkinDoseId || data?.checkinDoseId || doseId,
        status,
      );
      if (!current(revision, token)) return;
      setDone(true);
      setCheckin(false);
      setData((d) =>
        d
          ? {
              ...d,
              needsCheckin: false,
              checkinDoseId: undefined,
              event: { ...d.event, checkin_pending: false },
            }
          : d,
      );
      if (attemptId) await endVoipCall(attemptId);
      useToastStore.getState().show(t("checkinSaved"), "success");
    } catch (e) {
      if (current(revision, token)) v21Error(e, t);
    } finally {
      if (current(revision, token)) {
        lock.current = false;
        setBusy(false);
      }
    }
  };
  const replayPhase = checkin
    ? "checkin"
    : data?.canAnswer && !result
      ? "prompt"
      : result && !result.answerWindowClosed
        ? result.event.state === "TAKEN"
          ? "taken"
          : result.event.state === "SKIPPED"
            ? "skipped"
            : result.event.state === "OUT_OF_MEDS"
              ? "out"
              : undefined
        : undefined;
  const canRespond = data?.canAnswer && !result;
  const isScheduled = data?.event.state === "SCHEDULED";
  const showHome = data && (!canRespond || done) && !checkin;
  const showStatusNote =
    !done && !checkin && !canRespond && (!result || result.answerWindowClosed);
  const inactiveHeading =
    isScheduled && !result?.answerWindowClosed
      ? "medicationScheduledTitle"
      : "medicationReminderEnded";
  const goBack = () => router.replace("/medication");

  return (
    <MedicationCallLayout
      title={t("medicationReminderTitle")}
      time={data?.event.time_local}
      status={data ? t(medicationDoseStatusKey(data.event)) : undefined}
      doseState={data?.event.state}
      busy={busy}
      onBack={goBack}
      audioPhase={audio.state.phase}
      audioEnabled={!!replayPhase}
      onReplay={() => {
        if (replayPhase) void audio.play(replayPhase);
      }}
      onStop={() => void audio.stop()}
      footer={
        showHome ? (
          <Action
            label={t("home")}
            icon="home-outline"
            disabled={busy}
            onPress={() => {
              void audio.stop();
              router.replace("/(tabs)/home");
            }}
          />
        ) : undefined
      }
    >
      {!data && (failed ? <Note>{t("error")}</Note> : <FeatureLoadingScreen onBack={busy ? undefined : goBack} />)}
      {failed && (
        <Action secondary label={t("retry")} onPress={() => void refresh()} />
      )}
      {data && (
        <>
          <Heading>
            {t(
              done
                ? "recorded"
                : checkin
                  ? "checkinQuestion"
                  : canRespond
                    ? "medicationCallQuestion"
                    : result && !result.answerWindowClosed
                      ? "recorded"
                      : inactiveHeading,
            )}
          </Heading>
          {checkin && !done ? (
            <>
              {(["fine", "tired", "very_tired"] as const).map((status) => (
                <Action
                  key={status}
                  label={t(status)}
                  secondary={status !== "fine"}
                  disabled={busy}
                  onPress={() => void health(status)}
                />
              ))}
            </>
          ) : canRespond ? (
            <>
              <Action
                label={t("TAKEN")}
                number={1}
                disabled={busy}
                onPress={() => void answer(1)}
              />
              <Action
                secondary
                label={t("SKIPPED")}
                number={2}
                disabled={busy}
                onPress={() => void answer(2)}
              />
              <Action
                secondary
                label={t("OUT_OF_MEDS")}
                number={3}
                disabled={busy}
                onPress={() => void answer(3)}
              />
            </>
          ) : null}
          {showStatusNote && (
            <Note>
              {t(
                isScheduled &&
                  !result &&
                  Date.parse(data.event.scheduled_at) > Date.now()
                  ? "notDue"
                  : "answerClosed",
              )}
            </Note>
          )}
          {data.items.length > 0 && (
            <MedicationItemsToggle
              label={t("viewItems")}
              expanded={showItems}
              disabled={busy}
              onPress={() => setShowItems((v) => !v)}
            >
              {showItems &&
                data.items.map((item) => (
                  <MedicationDoseItem key={item.id} item={item} />
                ))}
            </MedicationItemsToggle>
          )}
        </>
      )}
    </MedicationCallLayout>
  );
}
