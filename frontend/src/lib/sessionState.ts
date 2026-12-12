import { useMemo, useSyncExternalStore } from 'react';

/**
 * Per-tab UI state that must outlive a page's unmount (last run, created runs, drafts).
 * Every entry is tagged with its owner, so one account never reads another's, and the
 * owner-change path in AuthContext removes every entry the next owner does not own.
 */
const PREFIX = 'vantage:session:';
const listeners = new Set<() => void>();

function rawGet(key: string): string | null {
  try {
    return sessionStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

function decode<T>(raw: string | null, ownerId: string | null): T | undefined {
  if (raw === null || ownerId === null) return undefined;
  try {
    const entry: unknown = JSON.parse(raw);
    if (entry && typeof entry === 'object' && (entry as { owner?: unknown }).owner === ownerId) {
      return (entry as { value: T }).value;
    }
  } catch {
    // malformed: read as absent
  }
  return undefined;
}

function readOwner(storageKey: string): unknown {
  try {
    return (JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as { owner?: unknown } | null)
      ?.owner;
  } catch {
    return undefined;
  }
}

export function readSession<T>(key: string, ownerId: string | null): T | undefined {
  return decode<T>(rawGet(key), ownerId);
}

/** `undefined` removes the entry. Storage errors are ignored: the app then behaves as before. */
export function writeSession<T>(key: string, ownerId: string | null, value: T | undefined): void {
  try {
    if (value === undefined || ownerId === null) sessionStorage.removeItem(PREFIX + key);
    else sessionStorage.setItem(PREFIX + key, JSON.stringify({ owner: ownerId, value }));
  } catch {
    // ignore storage errors
  }
  listeners.forEach((l) => l());
}

/** Removes every entry except those of `keepOwner` (all of them when it is null). */
export function clearSession(keepOwner: string | null = null): void {
  try {
    Object.keys(sessionStorage)
      .filter((k) => k.startsWith(PREFIX) && (keepOwner === null || readOwner(k) !== keepOwner))
      .forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
  listeners.forEach((l) => l());
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function useSessionValue<T>(key: string, ownerId: string | null): T | undefined {
  // Subscribe to the raw string, which is stable between writes; parsing it every render
  // would hand useSyncExternalStore a new object each time.
  const raw = useSyncExternalStore(subscribe, () => rawGet(key));
  return useMemo(() => decode<T>(raw, ownerId), [raw, ownerId]);
}
