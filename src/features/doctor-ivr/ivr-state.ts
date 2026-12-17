import type { IvrClosingPart, IvrSession } from "./ivr.api";

type Snapshot = {
  id: string;
  revision: number;
  status: string;
  updated_at?: string;
};

export function ivrInvitationUnavailable(status?: string | null) {
  if (!status || ["sent", "in_progress"].includes(status)) return null;
  if (status === "draft") return "preparing";
  if (status === "cancelled") return "cancelled";
  if (status === "expired") return "expired";
  if (status === "completed" || status === "reported") return "answered";
  return "ended";
}

export function canReviewIvrAnswers(status?: string | null) {
  return ["completed", "reported", "replied", "closed"].includes(status ?? "");
}

export function ivrAutomaticNarration(
  session: IvrSession | null,
  { ready, pendingRecording, visit, speechRate, closing }: {
    ready: boolean;
    pendingRecording: boolean;
    visit: number;
    speechRate: number;
    closing?: { confirmation: boolean; safety: boolean };
  },
) {
  if (!session || !ready) return null;
  if (session.status === "in_progress" && session.current_question_id) {
    return {
      kind: "question" as const,
      key: JSON.stringify([session.id, session.current_question_id, session.revision, visit, speechRate]),
    };
  }
  if (!closing || !["completed", "reported"].includes(session.status)) return null;
  const confirm = !closing.confirmation && !pendingRecording &&
    session.answers.some((answer) => answer.answer_type !== "skip");
  const warn = Boolean(session.safety_notice) && !closing.safety;
  if (!confirm && !warn) return null;
  const part: IvrClosingPart = confirm ? (warn ? "both" : "confirmation") : "safety";
  return { kind: "closing" as const, key: `${session.id}:closing:${part}`, part };
}

export function ivrReplyContent(session: IvrSession | null) {
  return {
    summary: session?.doctor_reply_sections?.summary?.trim() || session?.doctor_reply?.trim(),
    explanation: session?.doctor_reply_sections?.explanation?.trim(),
  };
}

export function submittedIvrAnswers(session: IvrSession) {
  const answers = new Map(session.answers.map((answer) => [answer.question_id, answer]));
  return session.content.questions.flatMap((question) => {
    const answer = answers.get(question.id);
    if (!answer) return [];
    const statusKey = answer.stt_status === "awaiting_upload"
      ? "ivr.answerPending"
      : answer.answer_type === "skip"
        ? "ivr.answerSkipped"
        : answer.answer_type === "voice"
          ? "ivr.voiceAnswerRecorded"
          : "ivr.answerRecorded";
    const value = answer.answer_type === "option"
      ? question.options.find((option) => option.id === answer.option_id)?.label
      : ["voice", "text"].includes(answer.answer_type)
        ? answer.transcript?.trim()
        : undefined;
    return [{ id: question.id, question: question.text, value, statusKey }];
  });
}
const order: Record<string, number> = {
  draft: 0,
  sent: 1,
  in_progress: 2,
  completed: 3,
  expired: 3,
  unreachable: 3,
  reported: 4,
  replied: 5,
  closed: 6,
  cancelled: 7,
};
/** A slow poll/upload response must not undo a newer answer or final reply.
 * Going back is valid because the server still increments the revision. */
export function canAcceptIvrSnapshot(
  current: Snapshot | null,
  incoming: Snapshot
) {
  if (!current || current.id !== incoming.id) return true;
  if (incoming.revision !== current.revision)
    return incoming.revision > current.revision;
  if ((order[incoming.status] ?? -1) !== (order[current.status] ?? -1))
    return (order[incoming.status] ?? -1) > (order[current.status] ?? -1);
  return (
    !current.updated_at ||
    !incoming.updated_at ||
    new Date(incoming.updated_at).getTime() >=
      new Date(current.updated_at).getTime()
  );
}
