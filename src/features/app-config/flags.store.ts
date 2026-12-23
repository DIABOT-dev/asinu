import { create } from 'zustand';
import { tokenStore } from '../../lib/tokenStore';
import { flagsApi, FeatureFlags, ChatbotFlags, CareCircleFlags } from './flags.api';

type LockedFlags = {
  ENABLE_REWARDS_WALLET: boolean;
  ENABLE_FAMILY_MODE: boolean;
  ENABLE_ADVANCED_AI: boolean;
};

const defaultFlags: FeatureFlags & LockedFlags = {
  FEATURE_MOOD_TRACKER: false,
  FEATURE_JOURNAL: false,
  FEATURE_AUDIO: false,
  FEATURE_DAILY_CHECKIN: false,
  FEATURE_AI_FEED: false,
  FEATURE_AI_CHAT: false,
  ENABLE_REWARDS_WALLET: false,
  ENABLE_FAMILY_MODE: false,
  ENABLE_ADVANCED_AI: false,
  chatbot: undefined,
  care_circle: undefined,
  tier: undefined,
  plan_code: undefined,
  checkin: undefined,
  christmas_theme: undefined,
};

const hardDisabledFlags: LockedFlags = {
  // MVP v1.0.0: Intentionally hard-disabled by Tech Lead
  ENABLE_REWARDS_WALLET: false,
  // MVP v1.0.0: Intentionally hard-disabled by Tech Lead
  ENABLE_FAMILY_MODE: false,
  // MVP v1.0.0: Intentionally hard-disabled by Tech Lead
  ENABLE_ADVANCED_AI: false,
};

type FlagState = FeatureFlags & LockedFlags & {
  status: 'idle' | 'loading' | 'success' | 'error';
  fetchFlags: (options?: { force?: boolean }) => Promise<void>;
};

const FLAGS_TTL_MS = 15_000;
let flagsFetchedAt = 0;
let flagsRead: Promise<void> | null = null;

export const useFlagsStore = create<FlagState>((set) => ({
  ...defaultFlags,
  status: 'idle',
  async fetchFlags({ force = false } = {}) {
    if (!tokenStore.getToken()) { return; }
    if (flagsRead) { return flagsRead; }
    if (!force && Date.now() - flagsFetchedAt < FLAGS_TTL_MS) { return; }

    set({ status: 'loading' });
    const request = flagsApi.fetchFlags()
      .then((flags) => {
        if (flagsRead !== request) { return; }
        flagsFetchedAt = Date.now();
        set({ ...defaultFlags, ...flags, ...hardDisabledFlags, status: 'success' });
      })
      .catch(() => {
        if (flagsRead === request) { set({ ...defaultFlags, status: 'error' }); }
      })
      .finally(() => {
        if (flagsRead === request) { flagsRead = null; }
      });
    flagsRead = request;
    return request;
  },
}));

tokenStore.subscribeSession(() => {
  flagsFetchedAt = 0;
  flagsRead = null;
  useFlagsStore.setState({ ...defaultFlags, status: 'idle' });
});

/**
 * Chatbot UI is hidden in this app release, including direct links.
 * Server availability flags cannot reopen it. Other AI feature flags remain
 * available to check-in and call-center consumers.
 */
export const selectIsChatbotAvailable = (_s: FlagState): boolean => false;

export type { ChatbotFlags, CareCircleFlags };
