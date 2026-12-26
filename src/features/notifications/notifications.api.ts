import { apiClient } from '../../lib/apiClient';
import { dataPermissionDisplay } from '../../lib/data-permission-display';
import { notifyTaskReminderPreferenceChanged } from '../../lib/device-permission-events';
import { permissionDisplayCache } from '../../lib/permission-display-cache';
import { tokenStore } from '../../lib/tokenStore';

export interface NotificationData {
  id: number;
  type: string;
  title: string;
  message: string;
  data: any;
  is_read: boolean;
  created_at: string;
  read_at: string | null;
  priority?: 'low' | 'medium' | 'high' | 'critical';
}

export interface NotificationsResponse {
  ok: boolean;
  notifications?: NotificationData[];
  pagination?: {
    page: number;
    limit: number;
    total: number;
    unreadCount: number;
  };
  error?: string;
}

/**
 * Fetch notifications from backend
 */
export function fetchNotifications(page = 1, limit = 20, includeDoctorCare = true): Promise<NotificationsResponse> {
  return apiClient<NotificationsResponse>(
    `/api/notifications?page=${page}&limit=${limit}&include_doctor_care=${includeDoctorCare}`,
  );
}

export async function fetchUnreadCount(includeDoctorCare: boolean): Promise<number> {
  const response = await apiClient<NotificationsResponse & { unreadCount?: number }>(
    `/api/notifications?summary=unread&limit=50&include_doctor_care=${includeDoctorCare}`,
  );
  if (response.ok && typeof response.unreadCount === 'number') { return response.unreadCount; }
  // Older backends ignore the summary parameter and return the first inbox page.
  if (response.ok && response.pagination) {
    const hidden = includeDoctorCare ? 0 : response.notifications?.filter(
      ({ type, is_read }) => !is_read && (type === 'doctor_care' || type === 'demo:doctor_care'),
    ).length ?? 0;
    return Math.max(0, response.pagination.unreadCount - hidden);
  }
  throw new Error('Could not load unread notifications');
}

/**
 * Mark notification as read
 */
export async function markNotificationAsRead(notificationId: number): Promise<{ ok: boolean; error?: string }> {
  return apiClient<{ ok: boolean; error?: string }>(`/api/notifications/${notificationId}/read`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    }
  });
}

/**
 * Mark all notifications as read
 */
export async function markAllNotificationsAsRead(): Promise<{ ok: boolean; error?: string }> {
  return apiClient<{ ok: boolean; error?: string }>('/api/notifications/mark-all-read', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    }
  });
}

/**
 * Delete a single notification
 */
export async function deleteNotification(notificationId: number): Promise<{ ok: boolean; error?: string }> {
  return apiClient<{ ok: boolean; error?: string }>(`/api/notifications/${notificationId}`, { method: 'DELETE' });
}

/**
 * Delete all notifications
 */
export async function deleteAllNotifications(): Promise<{ ok: boolean; error?: string }> {
  return apiClient<{ ok: boolean; error?: string }>('/api/notifications', { method: 'DELETE' });
}

export interface NotificationPreferences {
  ok: boolean;
  reminder_assistant_enabled?: boolean;
  // Legacy hour-only (kept for backward compat)
  morning_hour: number | null;
  evening_hour: number | null;
  water_hour:   number | null;
  inferred_morning_hour: number | null;
  inferred_evening_hour: number | null;
  inferred_water_hour:   number | null;
  inferred_at: string | null;
  effective_morning_hour: number;
  effective_evening_hour: number;
  effective_water_hour:   number | null;
  // HH:MM time strings (new)
  morning_time:   string | null;
  afternoon_time: string | null;
  evening_time:   string | null;
  inferred_morning_time:   string | null;
  inferred_afternoon_time: string | null;
  inferred_evening_time:   string | null;
  effective_morning_time:   string;
  effective_afternoon_time: string;
  effective_evening_time:   string;
  reminders_enabled: boolean;
  health_feed_enabled: boolean;
  reminder_templates?: Record<string, boolean>;
  reminder_template_groups?: string[][];
  error?: string;
}

let preferenceRead: { token: string | null; request: Promise<NotificationPreferences> } | null = null;

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  const token = tokenStore.getToken();
  if (preferenceRead?.token === token) return preferenceRead.request;
  // Permission rows mounted together share only the pending read, never cached consent.
  const read = { token, request: apiClient<NotificationPreferences>('/api/notifications/preferences') };
  preferenceRead = read;
  try {
    const preferences = await read.request;
    // Reuse confirmed values for display even when Home requested them.
    if (preferenceRead === read && preferences.ok) {
      if (typeof preferences.health_feed_enabled === 'boolean') {
        dataPermissionDisplay.remember(token, 'feed', preferences.health_feed_enabled);
      }
      if (typeof preferences.reminders_enabled === 'boolean') {
        permissionDisplayCache.remember(token, 'reminders', preferences.reminders_enabled);
      }
    }
    return preferences;
  } finally {
    if (preferenceRead === read) preferenceRead = null;
  }
}

export async function updateNotificationPreferences(prefs: {
  morning_hour?: number | null;
  evening_hour?: number | null;
  water_hour?:   number | null;
  morning_time?: string | null;
  afternoon_time?: string | null;
  evening_time?: string | null;
  reminders_enabled?: boolean;
  health_feed_enabled?: boolean;
  reminder_templates?: Record<string, boolean>;
}): Promise<NotificationPreferences> {
  // A read started before a save must not satisfy the refresh after that save.
  const token = tokenStore.getToken();
  preferenceRead = null;
  let response: NotificationPreferences;
  try {
    response = await apiClient<NotificationPreferences>('/api/notifications/preferences', {
      method: 'PUT',
      body: prefs,
    });
  } finally {
    preferenceRead = null;
  }
  if (response.ok && typeof prefs.reminders_enabled === 'boolean') {
    if (typeof response.reminders_enabled === 'boolean') {
      permissionDisplayCache.remember(token, 'reminders', response.reminders_enabled);
    }
    if (tokenStore.getToken() === token) notifyTaskReminderPreferenceChanged();
  }
  return response;
}
