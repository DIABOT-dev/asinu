import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { env } from '../../lib/env';
import { useFlagsStore } from '../app-config/flags.store';

type ChristmasPreference = {
  enabled: boolean;
  loaded: boolean;
  setEnabled: (enabled: boolean) => void;
  finishLoading: () => void;
};

export const useChristmasPreference = create<ChristmasPreference>()(persist(
  (set) => ({
    enabled: true,
    loaded: false,
    setEnabled: (enabled) => set({ enabled }),
    finishLoading: () => set({ loaded: true }),
  }),
  {
    name: 'asinu.christmas-theme',
    storage: createJSONStorage(() => AsyncStorage),
    partialize: ({ enabled }) => ({ enabled }),
    onRehydrateStorage: (state) => () => state.finishLoading(),
  },
));

const useChristmasAppearance = create<{ enabled?: boolean }>(() => ({}));
let appearanceRead: Promise<void> | null = null;

export function refreshChristmasAppearance() {
  if (appearanceRead) return appearanceRead;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  appearanceRead = (async () => {
    try {
      const response = await fetch(`${env.apiBaseUrl}/api/mobile/appearance`, {
        credentials: 'omit',
        signal: controller.signal,
      });
      if (response.ok) {
        const appearance = await response.json();
        useChristmasAppearance.setState({ enabled: appearance?.christmas_theme?.enabled === true });
      } else if (response.status === 404) {
        useChristmasAppearance.setState({ enabled: undefined });
      }
    } catch {
      // A failed appearance check must never delay app startup.
    } finally {
      clearTimeout(timeout);
    }
  })().finally(() => { appearanceRead = null; });
  return appearanceRead;
}

export function useChristmasAvailable() {
  const publicAppearance = useChristmasAppearance((state) => state.enabled);
  const accountAppearance = useFlagsStore((state) => state.christmas_theme?.enabled === true);
  return publicAppearance ?? accountAppearance;
}

export function useChristmasEnabled() {
  const available = useChristmasAvailable();
  const enabled = useChristmasPreference((state) => state.loaded && state.enabled);
  return available && enabled;
}
