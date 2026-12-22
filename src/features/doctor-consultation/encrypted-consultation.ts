import type { Configuration } from "@phantom/react-native-juicebox-sdk";
import { apiClient } from "../../lib/apiClient";
import { isExpertConsultationEnabled } from "../../lib/appEnv";

export type EncryptedConsultationSession = {
  mode: "encrypted";
  room_id: string;
  peer_user_id: string;
  can_send: boolean;
  matrix: { base_url: string; user_id: string; login_token: string };
  recovery: { config: Configuration; tokens: Record<string, string> };
};

export async function consultationEncryptionSession(taskId: string, tenantId: string) {
  if (!isExpertConsultationEnabled) throw new Error("Expert consultations are disabled");
  const result = await apiClient<{
    ok: true;
    data: EncryptedConsultationSession | { mode: "legacy" };
  }>(`/api/doctor/e2ee/tasks/${encodeURIComponent(taskId)}/session`, {
    method: "POST",
    body: { tenant_id: tenantId },
  });
  if (result.data?.mode !== "encrypted" && result.data?.mode !== "legacy") {
    throw new Error("Invalid encrypted consultation session");
  }
  return result.data;
}
