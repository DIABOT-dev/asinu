import { CACHE_KEYS } from './cacheKeys';
import { localCache } from './localCache';
import { tokenStore } from './tokenStore';

const kinds = ['ai', 'feed', 'reminders', 'sharing'] as const;
type PermissionKind = typeof kinds[number];
type Snapshot = Partial<Record<PermissionKind, boolean>>;
type Session = { read: Promise<void>; write: Promise<void> };

const initial: Snapshot = {};
let snapshot = initial;
let session: Session | null = null;
const listeners = new Set<() => void>();

function publish(next: Snapshot) {
  snapshot = next;
  listeners.forEach(listener => listener());
}

function persist(owner: Session) {
  owner.write = owner.write.then(async () => {
    await owner.read;
    if (session === owner) await localCache.setCached(CACHE_KEYS.PERMISSION_DISPLAY, '1', snapshot);
  });
}

tokenStore.subscribeSession(() => {
  session = null;
  publish(initial);
});

// A previous server receipt can paint the switch while its current value is checked.
export const permissionDisplayCache = {
  getSnapshot: () => snapshot,
  getServerSnapshot: () => initial,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  restore(token: string) {
    if (token !== tokenStore.getToken()) return;
    if (session) return session.read;
    const owner: Session = {
      read: localCache.getCached<Snapshot>(CACHE_KEYS.PERMISSION_DISPLAY, '1').then(saved => {
        if (session !== owner || !saved) return;
        const next = { ...snapshot };
        for (const kind of kinds) {
          const value = saved[kind];
          if (next[kind] === undefined && typeof value === 'boolean') next[kind] = value;
        }
        publish(next);
      }),
      write: Promise.resolve(),
    };
    session = owner;
    if (snapshot !== initial) persist(owner);
    return owner.read;
  },
  remember(token: string | null, kind: PermissionKind, value: boolean) {
    if (!token || token !== tokenStore.getToken() || snapshot[kind] === value) return;
    publish({ ...snapshot, [kind]: value });
    if (session) persist(session);
  },
};
