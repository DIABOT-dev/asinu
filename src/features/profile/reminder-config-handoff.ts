import { AppState } from 'react-native';
import {
  subscribeNotificationPermissionChanged,
  subscribeTaskReminderPreferenceChanged,
} from '../../lib/device-permission-events';
import { tokenStore } from '../../lib/tokenStore';
import type { NotificationPreferences } from '../notifications/notifications.api';

const NAVIGATION_WINDOW_MS = 3_000;
let handoff: { token: string; preferences: NotificationPreferences; expiresAt: number } | null = null;

function clearHandoff() {
  handoff = null;
}

tokenStore.subscribeSession(clearHandoff);
subscribeNotificationPermissionChanged(clearHandoff);
subscribeTaskReminderPreferenceChanged(clearHandoff);
AppState.addEventListener('change', state => {
  if (state !== 'active') clearHandoff();
});

// Share only the result that just authorized opening the schedule.
export function prepareReminderConfig(token: string | null, preferences: NotificationPreferences) {
  if (!token || token !== tokenStore.getToken()) return;
  if (AppState.currentState && AppState.currentState !== 'active') return;
  handoff = { token, preferences, expiresAt: Date.now() + NAVIGATION_WINDOW_MS };
}

export function peekReminderConfig(token: string | null) {
  if (handoff?.token === token && handoff.expiresAt > Date.now()) return handoff.preferences;
  return null;
}

export function takeReminderConfig(token: string | null) {
  const preferences = peekReminderConfig(token);
  clearHandoff();
  return preferences;
}
