import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

const revisitDelay = 4 * 60_000;
const lastAppearance: Partial<Record<'home' | 'rewards', number>> = {};

export function useChristmasWalk(location: 'home' | 'rewards', enabled: boolean, inView = true) {
  const focused = useIsFocused();
  const reduceMotion = useReducedMotion();
  const [appActive, setAppActive] = useState(() => !AppState.currentState || AppState.currentState === 'active');
  const [walking, setWalking] = useState(false);
  const attempted = useRef(false);
  const eligible = enabled && focused && appActive && !reduceMotion;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!eligible) {
      attempted.current = false;
      setWalking(false);
      return;
    }
    if (!inView || attempted.current) {
      return;
    }

    const timer = setTimeout(() => {
      attempted.current = true;
      const previous = lastAppearance[location];
      const now = Date.now();
      if (previous !== undefined && (now - previous < revisitDelay || Math.random() >= 0.35)) {
        return;
      }
      lastAppearance[location] = now;
      setWalking(true);
    }, 450);
    return () => clearTimeout(timer);
  }, [eligible, inView, location]);

  const finish = useCallback(() => setWalking(false), []);
  return { walking: eligible && walking, finish };
}
