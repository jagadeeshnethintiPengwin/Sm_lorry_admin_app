/**
 * A small, persistent cache for API reads, so a screen shows what it had last
 * time the instant it opens and only then refreshes — rather than a spinner
 * and a round trip on every visit and every cold start.
 *
 * Backed by MMKV, which is synchronous: a read returns in the same tick, so
 * `useApi` can seed a screen's initial state from it with no flash of empty.
 * The store is its own MMKV instance (`api-cache`), kept apart from auth and
 * settings so clearing it never touches a session.
 *
 * What lives here is a convenience copy, never the source of truth: the server
 * stays authoritative, every seeded screen revalidates in the background, and
 * a miss or a parse failure simply reads as "nothing cached". So it is safe to
 * drop at any time, and anything sensitive enough that a stale copy on disk
 * would matter should not be cached (pass no `cacheKey` for it).
 */
// v4 mints instances through a factory rather than a constructor (see
// services/storage.ts), so the API cache gets its own named instance.
import { createMMKV } from 'react-native-mmkv';

/*
 * Inert under Jest. The cache is a runtime convenience, not behaviour a unit
 * test should see: seeding a screen from a leftover entry (the store is a
 * module-level singleton that would persist across tests) changes loading and
 * retry sequences the tests assert on. So in the test environment every read
 * misses and every write is dropped, and screens behave exactly as they did
 * before the cache existed.
 */
const TEST_ENV = (
  globalThis as { process?: { env?: Record<string, string | undefined> } }
).process?.env;
const IN_TEST =
  TEST_ENV?.JEST_WORKER_ID !== undefined || TEST_ENV?.NODE_ENV === 'test';

const store = IN_TEST ? null : createMMKV({ id: 'api-cache' });

export type CacheEntry<T> = {
  /** When it was written, epoch ms — lets a caller treat old entries as stale. */
  at: number;
  value: T;
};

/** The entry for a key, or null when absent or unreadable. Never throws. */
export function readCache<T>(key: string): CacheEntry<T> | null {
  if (!store) return null;
  try {
    const raw = store.getString(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    return parsed && typeof parsed.at === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

/** Writes an entry, stamped now. Never throws — a cache write must not fail a read. */
export function writeCache<T>(key: string, value: T): void {
  if (!store) return;
  try {
    store.set(key, JSON.stringify({ at: Date.now(), value } satisfies CacheEntry<T>));
  } catch {
    // Out of space or a value that will not serialise: skip it, the API still answered.
  }
}

/** Forgets one key. */
export function dropCache(key: string): void {
  if (!store) return;
  try {
    store.remove(key);
  } catch {
    /* nothing to do */
  }
}

/** Forgets everything — for sign-out, so the next operator starts clean. */
export function clearApiCache(): void {
  if (!store) return;
  try {
    store.clearAll();
  } catch {
    /* nothing to do */
  }
}
