type AppEnv = "dev" | "staging" | "prod";

const rawEnv = (process.env.EXPO_PUBLIC_APP_ENV || "dev").toLowerCase();
const appEnv: AppEnv =
  rawEnv === "staging" || rawEnv === "prod" ? (rawEnv as AppEnv) : "dev";

export const isDevBuild = appEnv === "dev";
export const isStagingBuild = appEnv === "staging";
export const isProdBuild = appEnv === "prod";
// Legacy doctor screens stay in local development.
export const isDoctorFeaturesEnabled: boolean =
  typeof __DEV__ !== "undefined" && __DEV__ && isDevBuild;
export const isDoctorIvrCallEnabled =
  isDoctorFeaturesEnabled ||
  (isStagingBuild && process.env.EXPO_PUBLIC_DOCTOR_IVR_CALLS_ENABLED === "true");
// Expert consultations and their in-app questionnaires are available in every build.
export const isExpertConsultationEnabled: boolean = true;
// Temporarily hide specialist care plans independently of consultations.
export const isDoctorCareEnabled =
  isExpertConsultationEnabled && process.env.EXPO_PUBLIC_DOCTOR_CARE_ENABLED === "true";
export const isPatientConsultationCallControlsEnabled: boolean = false;
export const isAsinuAssistantEnabled: boolean =
  process.env.EXPO_PUBLIC_ASINU_ASSISTANT_ENABLED === "true";
// Temporarily hide the UI catalogue in every build, including development.
export const isCheckinUiGalleryEnabled: boolean = false;
// Hide test-only gift reopening in every build, even with an old local opt-in.
export const isCheckinGiftReplayEnabled: boolean = false;
export { appEnv };
