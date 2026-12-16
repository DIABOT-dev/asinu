import { File as NativeFile } from "expo-file-system";
import { Platform } from "react-native";
import { apiClient } from "../../lib/apiClient";
import { tokenStore } from "../../lib/tokenStore";
import type { NarratorId } from "../checkin-call/narrator-preference";
export const answerAudioKey = (questionId: string, optionId: string) =>
  `selected:${questionId}:${optionId}`;
export type IvrOption = {
  id: string;
  key: number;
  label: string;
  type: "option" | "voice";
  max_record_s?: number;
  unknown?: boolean;
};
export type IvrQuestion = {
  id: string;
  text: string;
  fixed?: boolean;
  speech_text?: string;
  options: IvrOption[];
};
export type IvrSession = {
  id: string;
  tenant_id?: string;
  task_id: string;
  doctor_name: string;
  status: string;
  current_question_id: string | null;
  revision: number;
  updated_at?: string;
  expires_at: string | null;
  remind_at: string | null;
  safety_notice: string | null;
  response_timeout_seconds?: number;
  channel?: "app" | "call" | "both";
  doctor_reply: string | null;
  doctor_reply_sections?: { summary: string; explanation: string };
  doctor_reply_video?: { url: string | null };
  follow_up_chat_open?: boolean;
  follow_up_until?: string | null;
  content: { greeting: string; closing: string; questions: IvrQuestion[] };
  answers: Array<{
    question_id: string;
    option_id?: string | null;
    answer_type: string;
    stt_status: string;
    transcript?: string | null;
  }>;
};
export type IvrSessionSummary = Pick<IvrSession, "id" | "task_id" | "status"> & {
  has_reply: boolean;
  has_reply_video: boolean;
};
export const hasDoctorIvrReply = (session: IvrSession) =>
  Boolean(session.doctor_reply || session.doctor_reply_video);
export const canAskDoctorAfterIvrReply = (session: IvrSession) =>
  hasDoctorIvrReply(session) && Boolean(session.tenant_id) &&
  session.follow_up_chat_open === true &&
  (!session.follow_up_until || Date.parse(session.follow_up_until) > Date.now());
async function request<T>(path: string, body?: unknown, timeoutMs?: number, narrator?: NarratorId) {
  const token = tokenStore.getToken() || (await tokenStore.loadToken());
  if (!token) throw new Error("Authentication required");
  const response = await apiClient<{ ok: boolean; data: T }>(
    `/api/doctor/ivr/${path}`,
    {
      headers: { Authorization: `Bearer ${token}`, ...(narrator ? { "X-Asinu-Narrator": narrator } : {}) },
      ...(body ? { method: "POST" as const, body } : {}),
      ...(timeoutMs ? { timeoutMs } : {}),
    }
  );
  if (token !== tokenStore.getToken()) throw new Error("Session changed");
  return response.data;
}
export const ivrApi = {
  async list(tenant: string, task: string) {
    const result = await request<{ enabled?: boolean; sessions: (IvrSessionSummary | IvrSession)[] }>(
      `sessions?tenant_id=${encodeURIComponent(
        tenant
      )}&task_id=${encodeURIComponent(task)}&view=summary`
    );
    // Older backends accept the same request and return full sessions.
    const sessions = result.sessions.map((session): IvrSessionSummary =>
      "has_reply" in session ? session : {
        id: session.id,
        task_id: session.task_id,
        status: session.status,
        has_reply: hasDoctorIvrReply(session),
        has_reply_video: Boolean(session.doctor_reply_video),
      }
    );
    return { ...result, sessions };
  },
  get: (id: string) =>
    request<IvrSession>(`sessions/${encodeURIComponent(id)}`),
  async replyVideoUrl(id: string): Promise<string> {
    const session = await ivrApi.get(id);
    const url = session.doctor_reply_video?.url;
    if (!url || !url.startsWith("https://")) throw new Error("Missing video URL");
    return url;
  },
  act: (id: string, body: Record<string, unknown>) =>
    request<IvrSession>(`sessions/${encodeURIComponent(id)}/action`, body),
  audio: (id: string, question: string, narrator?: NarratorId) =>
    request<{ base64: string; mimeType: string }>(
      `sessions/${encodeURIComponent(id)}/audio/${encodeURIComponent(question)}`, undefined, 30000, narrator
    ),
  answerAudio: (id: string, question: string, option: string, narrator?: NarratorId) =>
    request<{ base64: string; mimeType: string }>(
      `sessions/${encodeURIComponent(id)}/audio/${encodeURIComponent(question)}/answers/${encodeURIComponent(option)}`, undefined, 30000, narrator
    ),
  closingAudio: (id: string, narrator?: NarratorId) =>
    request<{ base64: string; mimeType: string }>(
      `sessions/${encodeURIComponent(id)}/closing-audio`, undefined, 30000, narrator
    ),
  replyAudio: (id: string, narrator?: NarratorId, part?: "explanation") =>
    request<{ base64: string; mimeType: string }>(
      `sessions/${encodeURIComponent(id)}/reply-audio${part === "explanation" ? "?part=explanation" : ""}`,
      undefined, 150000, narrator
    ),
  voice: async (id: string, fields: Record<string, string>, uri: string) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    if (Platform.OS === "web") {
      const response = await fetch(uri);
      if (!response.ok) throw new Error("Cannot read saved recording");
      const [extension, type] = uri.endsWith(".wav")
        ? ["wav", "audio/wav"]
        : uri.endsWith(".webm") ? ["webm", "audio/webm"] : ["m4a", "audio/mp4"];
      form.append("file", new globalThis.File(
        [await response.blob()],
        `answer.${extension}`,
        { type },
      ));
    } else {
      // Expo Fetch reads the file bytes through File, including on a retry.
      form.append("file", new NativeFile(uri));
    }
    return request<IvrSession>(
      `sessions/${encodeURIComponent(id)}/voice`,
      form
    );
  },
};
