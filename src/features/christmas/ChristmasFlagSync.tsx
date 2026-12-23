import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useFlagsStore } from '../app-config/flags.store';
import { useAuthStore } from '../auth/auth.store';
import { refreshChristmasAppearance } from './christmas.store';

const refreshIntervalMs = 60_000;

export function ChristmasFlagSync() {
  const token = useAuthStore((state) => state.token);
  const fetchFlags = useFlagsStore((state) => state.fetchFlags);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const refresh = (force: boolean) => {
      void refreshChristmasAppearance();
      if (token) void fetchFlags({ force });
    };
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const start = () => {
      if (timer !== undefined) return;
      refresh(true);
      timer = setInterval(() => refresh(false), refreshIntervalMs);
    };

    if (!AppState.currentState || AppState.currentState === 'active') start();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') start();
      else stop();
    });
    return () => {
      stop();
      subscription.remove();
    };
  }, [fetchFlags, token]);

  return null;
}
