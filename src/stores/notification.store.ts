import { create } from 'zustand';
import { Notification } from '../components/NotificationBell';
import { isDoctorCareEnabled } from '../lib/appEnv';
import {
    deleteAllNotifications,
    deleteNotification,
    fetchNotifications,
    markAllNotificationsAsRead,
    markNotificationAsRead,
    NotificationData
} from '../features/notifications/notifications.api';

interface NotificationStore {
  notifications: Notification[];
  unreadCount: number;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  page: number;
  error: string | null;
  _fetching: boolean;
  _generation: number;
  _hiddenUnreadIds: Set<string>;
  reset: () => void;
  fetchFromBackend: (options?: { page?: number; append?: boolean }) => Promise<void>;
  addNotification: (notification: Omit<Notification, 'id' | 'timestamp' | 'read'>) => void;
  markAsRead: (notificationId: string) => Promise<boolean>;
  markAllAsRead: () => Promise<boolean>;
  removeNotification: (notificationId: string) => Promise<boolean>;
  clearAll: () => Promise<boolean>;
}

// Convert backend notification to UI notification
function convertNotification(data: NotificationData): Notification {
  // Inbox-only previews use a separate stored type so they never satisfy
  // the backend's real-event deduplication queries. Display their original
  // category only when both the preview marker and namespace agree.
  const preview = data.data;
  const type = preview?.demo === true
    && typeof preview.demoBatch === 'string' && preview.demoBatch.length > 0
    && typeof preview.type === 'string'
    && data.type === `demo:${preview.type}`
    ? preview.type : data.type;
  return {
    id: String(data.id),
    type,
    title: data.title,
    body: data.message,
    timestamp: new Date(data.created_at.endsWith('Z') ? data.created_at : data.created_at + 'Z'),
    read: data.is_read,
    data: data.data,
    priority: data.priority,
  };
}

export const useNotificationStore = create<NotificationStore>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  loading: false,
  loadingMore: false,
  hasMore: true,
  page: 0,
  error: null,

  _fetching: false,
  _generation: 0,
  _hiddenUnreadIds: new Set(),
  // Local-only reset. Logging out must never delete inbox history on the server.
  reset: () => set((state) => ({
    _generation: state._generation + 1,
    _hiddenUnreadIds: new Set(),
    notifications: [], unreadCount: 0, loading: false, loadingMore: false,
    hasMore: true, page: 0, error: null, _fetching: false,
  })),
  fetchFromBackend: async ({ page = 1, append = false } = {}) => {
    // Prevent concurrent fetches (mount + AppState + interval can overlap)
    if (get()._fetching) return;
    const generation = get()._generation;
    set({ _fetching: true });
    if (append) set({ loadingMore: true });
    // Only show loading on first fetch, not on polling (avoids rerender every 30s)
    const isFirstFetch = !append && get().notifications.length === 0 && !get().error;
    if (isFirstFetch) set({ loading: true, error: null });
    try {
      let nextPage = page;
      const hiddenUnreadIds = new Set(append ? get()._hiddenUnreadIds : []);
      while (true) {
        const response = await fetchNotifications(nextPage, 50);
        if (generation !== get()._generation) return;
        if (!response.ok || !response.notifications) {
          throw new Error('Could not load notifications');
        }
        const incoming = response.notifications.map(convertNotification).filter((item) => {
          if (isDoctorCareEnabled || (item.type !== 'doctor_care' && item.type !== 'demo:doctor_care')) return true;
          if (!item.read) hiddenUnreadIds.add(item.id);
          return false;
        });
        const pagination = response.pagination;
        const currentPage = pagination?.page ?? nextPage;
        const limit = pagination?.limit ?? 50;
        const total = pagination?.total;
        const hasMore = typeof total === 'number'
          ? currentPage * limit < total
          : response.notifications.length >= limit;
        // A hidden-only page would leave the inbox with no row to scroll past.
        if (!incoming.length && response.notifications.length && hasMore) {
          nextPage = currentPage + 1;
          continue;
        }
        const notifications = append
          ? [...get().notifications, ...incoming.filter(
            (item) => !get().notifications.some((current) => current.id === item.id),
          )]
          : incoming;
        set({
          _hiddenUnreadIds: hiddenUnreadIds,
          notifications,
          unreadCount: Math.max(0, (pagination?.unreadCount ?? 0) - hiddenUnreadIds.size),
          loading: false,
          loadingMore: false,
          hasMore,
          page: currentPage,
          error: null,
        });
        break;
      }
    } catch (error) {
      if (generation !== get()._generation) return;
      set({ error: 'notification_load_failed', loading: false, loadingMore: false });
    } finally {
      if (generation === get()._generation) set({ _fetching: false, loadingMore: false });
    }
  },

  addNotification: (notification) =>
    set((state) => {
      const newNotification: Notification = {
        ...notification,
        id: `notif_${Date.now()}_${Math.random()}`,
        timestamp: new Date(),
        read: false,
      };
      
      const notifications = [newNotification, ...state.notifications];
      const unreadCount = notifications.filter(n => !n.read).length;
      
      return { notifications, unreadCount };
    }),

  markAsRead: async (notificationId) => {
    const generation = get()._generation;
    const prev = get().notifications;
    // Optimistic update
    set((state) => {
      const notifications = state.notifications.map((n) =>
        n.id === notificationId ? { ...n, read: true } : n
      );
      const unreadCount = notifications.filter(n => !n.read).length;
      return { notifications, unreadCount };
    });

    // Sync to backend — rollback on failure
    const numericId = parseInt(notificationId);
    if (!isNaN(numericId)) {
      try {
        const response = await markNotificationAsRead(numericId);
        if (!response.ok) throw new Error(response.error || 'Could not mark notification as read');
        return true;
      } catch {
        if (generation !== get()._generation) return false;
        set({ notifications: prev, unreadCount: prev.filter(n => !n.read).length });
        return false;
      }
    }
    return true;
  },

  markAllAsRead: async () => {
    const generation = get()._generation;
    const prev = get().notifications;
    const prevUnread = get().unreadCount;
    // Optimistic update
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, read: true })),
      unreadCount: 0,
    }));

    // Sync to backend — rollback on failure
    try {
      const response = await markAllNotificationsAsRead();
      if (!response.ok) throw new Error(response.error || 'Could not mark notifications as read');
      return true;
    } catch {
      if (generation !== get()._generation) return false;
      set({ notifications: prev, unreadCount: prevUnread });
      return false;
    }
  },

  removeNotification: async (notificationId) => {
    const generation = get()._generation;
    const prev = get().notifications;
    const prevUnread = get().unreadCount;
    set((state) => ({
      notifications: state.notifications.filter((n) => n.id !== notificationId),
      unreadCount: state.notifications.filter((n) => n.id !== notificationId && !n.read).length,
    }));
    const numericId = parseInt(notificationId);
    if (!isNaN(numericId)) {
      try {
        const response = await deleteNotification(numericId);
        if (!response.ok) throw new Error(response.error || 'Could not delete notification');
        return true;
      } catch {
        if (generation !== get()._generation) return false;
        set({ notifications: prev, unreadCount: prevUnread });
        return false;
      }
    }
    return true;
  },

  clearAll: async () => {
    const generation = get()._generation;
    const prev = get().notifications;
    const prevUnread = get().unreadCount;
    set({ notifications: [], unreadCount: 0, hasMore: false, page: 0 });
    try {
      const response = await deleteAllNotifications();
      if (!response.ok) throw new Error(response.error || 'Could not delete notifications');
      return true;
    } catch {
      if (generation !== get()._generation) return false;
      set({ notifications: prev, unreadCount: prevUnread });
      return false;
    }
  },
}));
