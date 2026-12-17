import { tokenStore } from './tokenStore';
import { permissionDisplayCache } from './permission-display-cache';

export type DataPermission = 'ai' | 'feed';
type PermissionRow = { value: boolean | null; loading: boolean };

const FRESH_FOR_MS = 60_000;
const RETRY_AFTER_MS = 10_000;
const initialRow: PermissionRow = { value: null, loading: true };
const initialRows = { ai: initialRow, feed: initialRow };
let rows = initialRows;
const nextCheck = new Map<DataPermission, number>();
const pending = new Map<DataPermission, Promise<void>>();
const listeners = new Set<() => void>();

function update(kind: DataPermission, value: boolean | null, loading: boolean) {
  const previous = rows[kind];
  if (previous.value === value && previous.loading === loading) { return; }
  rows = { ...rows, [kind]: { value, loading } };
  listeners.forEach(listener => listener());
}

tokenStore.subscribeSession(() => {
  nextCheck.clear();
  pending.clear();
  rows = initialRows;
  listeners.forEach(listener => listener());
});

// This cache supplies the switches in Settings. AI actions still read server consent.
export const dataPermissionDisplay = {
  getSnapshot: () => rows,
  getServerSnapshot: () => initialRows,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  remember(token: string | null, kind: DataPermission, value: boolean) {
    if (!token || token !== tokenStore.getToken()) { return; }
    pending.delete(kind);
    nextCheck.set(kind, Date.now() + FRESH_FOR_MS);
    update(kind, value, false);
    permissionDisplayCache.remember(token, kind, value);
  },
  refresh(token: string, kind: DataPermission, read: () => Promise<boolean | null>, force = false) {
    if (token !== tokenStore.getToken()) { return; }
    const running = pending.get(kind);
    if (running) { return running; }
    if (!force && (nextCheck.get(kind) ?? 0) > Date.now()) { return; }

    const request: Promise<void> = Promise.resolve()
      .then(() => pending.get(kind) === request && token === tokenStore.getToken() ? read() : null)
      .catch(() => null)
      .then(value => {
        if (pending.get(kind) !== request || token !== tokenStore.getToken()) { return; }
        pending.delete(kind);
        nextCheck.set(kind, Date.now() + (value === null ? RETRY_AFTER_MS : FRESH_FOR_MS));
        update(kind, value ?? rows[kind].value, false);
        if (value !== null) permissionDisplayCache.remember(token, kind, value);
      });
    pending.set(kind, request);
    if (rows[kind].value === null) { update(kind, null, true); }
    return request;
  },
};
