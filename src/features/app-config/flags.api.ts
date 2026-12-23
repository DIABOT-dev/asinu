import { apiClient } from '../../lib/apiClient';

export type ChatbotFlags = {
  enabled: boolean;
  available: boolean;
  daily_limit: number | null;
  unlimited: boolean;
};

export type CareCircleFlags = {
  enabled: boolean;
  connection_limit: number;
  caregiver_alert_enabled: boolean;
  caregiver_view_logs_enabled: boolean;
  caregiver_ack_enabled: boolean;
};

export type FeatureFlags = {
  // Legacy flat booleans — keep so existing call sites don't break.
  FEATURE_MOOD_TRACKER: boolean;
  FEATURE_JOURNAL: boolean;
  FEATURE_AUDIO: boolean;
  FEATURE_DAILY_CHECKIN: boolean;
  FEATURE_AI_FEED: boolean;
  FEATURE_AI_CHAT: boolean;

  // Structured payload (added with backend MVP audit FIX #1 + #6).
  // Marked optional so older backend builds without these fields still load.
  chatbot?: ChatbotFlags;
  care_circle?: CareCircleFlags;
  // Check-in flow selector (audit lỗi 7). 'ai' = today's /checkin/start +
  // /checkin/triage flow; 'script' = the cached script-driven flow under
  // /checkin/script/*. Default to 'ai' if missing so older backends behave.
  checkin?: { mode: 'ai' | 'script' };
  christmas_theme?: { enabled: boolean };
  tier?: 'free' | 'antam';
  plan_code?: 'free' | 'antam_2' | 'antam_4' | 'antam_8';
};

export const flagsApi = {
  async fetchFlags() {
    const flags = await apiClient<FeatureFlags>('/api/mobile/flags');
    if (
      __DEV__ &&
      process.env.EXPO_PUBLIC_CHRISTMAS_PREVIEW === 'true' &&
      flags.christmas_theme === undefined
    ) {
      return { ...flags, christmas_theme: { enabled: true } };
    }
    return flags;
  },
};
