import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { readAiDataConsent, revokeAiDataConsent } from '../../lib/aiDataConsent';
import { dataPermissionDisplay, type DataPermission } from '../../lib/data-permission-display';
import { tokenStore } from '../../lib/tokenStore';
import { setHealthFeedPreference } from '../../stores/health-feed-preference';
import { showToast } from '../../stores/toast.store';
import { useAuthStore } from '../auth/auth.store';
import { getNotificationPreferences } from '../notifications/notifications.api';

const unavailableRow = { value: null, loading: false };

async function readPermission(kind: DataPermission): Promise<boolean | null> {
  if (kind === 'ai') {
    return useAuthStore.getState().profile?.id ? readAiDataConsent() : null;
  }
  const prefs = await getNotificationPreferences();
  return prefs.ok && typeof prefs.health_feed_enabled === 'boolean' ? prefs.health_feed_enabled : null;
}

/** Keep controllers outside the permission dialog while confirmations use the presenter. */
export function useDataReminderPermissions(visible: boolean) {
  const { t } = useTranslation('settings');
  const { t: tc } = useTranslation('common');
  const token = useAuthStore(state => state.token);
  const rows = useSyncExternalStore(
    dataPermissionDisplay.subscribe,
    dataPermissionDisplay.getSnapshot,
    dataPermissionDisplay.getServerSnapshot,
  );
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState<DataPermission | null>(null);
  const focused = useRef(false);
  const generation = useRef(0);
  const operation = useRef<object | null>(null);
  const promptOwner = useRef<{ kind: DataPermission; version: number } | null>(null);
  const current = useCallback((version: number) =>
    Boolean(token) && focused.current && generation.current === version &&
    useAuthStore.getState().token === token && tokenStore.getToken() === token,
  [token]);
  const refresh = useCallback(async (kind: DataPermission, force = false) => {
    if (!token || !current(generation.current) || operation.current) { return; }
    await dataPermissionDisplay.refresh(token, kind, () => readPermission(kind), force);
  }, [current, token]);
  useFocusEffect(useCallback(() => {
    setBusy(false);
    setPrompt(null);
    if (!visible || !token) { return; }
    focused.current = true;
    generation.current++;
    const refreshRows = () => {
      refresh('ai').catch(() => {});
      refresh('feed').catch(() => {});
    };
    refreshRows();
    let wasInBackground = false;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') { wasInBackground = true; }
      if (state === 'active' && wasInBackground) {
        wasInBackground = false;
        if (promptOwner.current === null) { refreshRows(); }
      }
    });
    return () => {
      focused.current = false;
      generation.current++;
      operation.current = null;
      promptOwner.current = null;
      subscription.remove();
    };
  }, [refresh, token, visible]));
  const cancel = () => { promptOwner.current = null; setPrompt(null); };
  const save = async (kind: DataPermission, next: boolean) => {
    if (!current(generation.current) || operation.current) return;
    const owner = {}, version = generation.current;
    operation.current = owner;
    setBusy(true);
    try {
      let saved: boolean;
      if (kind === 'ai') {
        await revokeAiDataConsent();
        saved = false;
      } else {
        saved = await setHealthFeedPreference(next);
        dataPermissionDisplay.remember(token, kind, saved);
      }
      if (!current(version) || operation.current !== owner) return;
      if (saved !== next) throw new Error('Preference was not accepted');
      showToast(t(kind === 'ai' ? 'aiDataConsentRevoked'
        : saved ? 'healthFeedEnabled' : 'healthFeedDisabled'), 'success');
    } catch {
      if (current(version) && operation.current === owner) showToast(tc('saveError'), 'error');
    } finally {
      if (current(version) && operation.current === owner) {
        operation.current = null;
        setBusy(false);
      }
    }
  };
  const change = (kind: DataPermission, next: boolean) => {
    if (!current(generation.current) || operation.current || promptOwner.current !== null ||
      rows[kind].value === null || rows[kind].value === next) return;
    if (next) {
      promptOwner.current = { kind, version: generation.current };
      setPrompt(kind);
    } else void save(kind, false);
  };
  const expectedPrompt = promptOwner.current;
  const sessionReady = token && token === tokenStore.getToken();
  return {
    ai: sessionReady ? rows.ai : unavailableRow,
    feed: sessionReady ? rows.feed : unavailableRow,
    busy, prompt, refresh: (kind: DataPermission) => refresh(kind, true), change, cancel,
    agreeAi: () => {
      if (expectedPrompt?.kind !== 'ai' || promptOwner.current !== expectedPrompt || !current(expectedPrompt.version)) return;
      cancel();
      showToast(t('aiDataConsentGranted'), 'success');
    },
    agreeFeed: () => {
      if (expectedPrompt?.kind !== 'feed' || promptOwner.current !== expectedPrompt || !current(expectedPrompt.version)) return;
      cancel();
      void save('feed', true);
    },
  };
}
