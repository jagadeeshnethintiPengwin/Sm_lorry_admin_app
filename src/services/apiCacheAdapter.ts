/**
 * App-level caching for every API read, at the one place they all pass through
 * — the axios adapter. No screen has to opt in: every `apiClient.get` is
 * covered, and the three things that make an app feel like it re-downloads the
 * world on every tap are handled centrally.
 *
 *   1. In-flight de-duplication. A screen that mounts several cards firing the
 *      same GET at once (the profile, the dashboard, a roster) makes one
 *      request, not one per card — the rest await the same promise.
 *
 *   2. A short freshness window. A GET answered in the last `TTL_MS` is served
 *      from memory without touching the network, so flipping between tabs or
 *      stepping into a row and back does not re-fetch what was just fetched.
 *      After the window it goes to the server again.
 *
 *   3. An offline fallback. The last good answer for each GET is kept on disk
 *      (MMKV), so a read that fails with no response at all (no signal, a
 *      timeout) returns what the screen showed last instead of an error.
 *
 * Correctness is kept two ways: any write (POST/PATCH/DELETE) drops the memory
 * cache, so an edit is reflected on the next read; and an explicit refresh
 * (pull-to-refresh) calls `forceFreshReads()` first, which bypasses the window
 * for a moment so the user always gets a real round trip when they ask for one.
 * The quiet re-read a screen does when it regains focus does NOT force fresh —
 * that is exactly the repeat call this cache is here to avoid.
 *
 * Real-time reads (live board, tracking, trails, GPS) are never cached — they
 * are matched by URL and always go straight to the server.
 */
import axios, {
  type AxiosAdapter,
  type AxiosError,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';

import { readCache, writeCache } from '../utils/apiCache';

/** How long a GET answer is reused before the next read goes to the server. */
const TTL_MS = 60_000;

/** Reads that must always be live — never served from the cache. */
const NO_CACHE = [
  /\/tracking(\/|$|\?)/,
  /\/trips\/live(\/|$|\?)/,
  /\/trail/,
  /\/signals/,
  /\/gps/,
  /\/replay/,
  /route-history/,
  /\/duty(\/|$|\?)/,
  // The sign-in-codes board polls every 5s for a 2FA code just sent to the
  // security phone; a 60s freshness window would hold it back almost a minute.
  /\/sign-in-codes(\/|$|\?)/,
  // Driver records carry the full licence / Aadhaar / PAN numbers; never write
  // those identity documents to the on-disk cache (plaintext MMKV). They are
  // fetched live each time instead.
  /\/drivers(\/|$|\?)/,
];

type MemEntry = {
  at: number;
  data: unknown;
  status: number;
  statusText: string;
  headers: AxiosResponse['headers'];
};

const mem = new Map<string, MemEntry>();
const inflight = new Map<string, Promise<AxiosResponse>>();

/** While `Date.now()` is below this, the freshness window is bypassed. */
let forceFreshUntil = 0;

/**
 * Make the next moment's reads skip the freshness window and hit the server.
 * Called by an explicit refresh so pull-to-refresh is always a real round trip.
 */
export function forceFreshReads(windowMs = 1500): void {
  forceFreshUntil = Date.now() + windowMs;
}

/** Forget the in-memory cache — on sign-out, and after any write. */
export function resetHttpCache(): void {
  mem.clear();
  inflight.clear();
}

const diskKey = (key: string): string => `http:${key}`;

function isGet(config: InternalAxiosRequestConfig): boolean {
  return (config.method ?? 'get').toLowerCase() === 'get';
}

function cacheable(config: InternalAxiosRequestConfig): boolean {
  if (!isGet(config)) return false;
  if (config.headers?.['X-No-Cache']) return false;
  // Binary bodies (PDF downloads) must never be cached: the cache clones every
  // response via JSON.stringify, which turns an ArrayBuffer into `{}` and
  // leaves the download zero bytes ("came back empty"). Let them pass through.
  const responseType = String(config.responseType ?? '');
  if (responseType === 'arraybuffer' || responseType === 'blob') return false;
  const url = String(config.url ?? '');
  return !NO_CACHE.some((re) => re.test(url));
}

function keyOf(config: InternalAxiosRequestConfig): string {
  let params = '';
  try {
    params = config.params ? JSON.stringify(config.params) : '';
  } catch {
    params = '';
  }
  return `${config.baseURL ?? ''}${config.url ?? ''}?${params}`;
}

/** A JSON-safe copy, so a consumer that mutates response data cannot poison the cache. */
function clone<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

function respond(
  config: InternalAxiosRequestConfig,
  src: Pick<MemEntry, 'data' | 'status' | 'statusText' | 'headers'>,
): AxiosResponse {
  return {
    data: clone(src.data),
    status: src.status,
    statusText: src.statusText,
    headers: src.headers,
    config,
    request: undefined,
  } as AxiosResponse;
}

/** Wraps the real adapter with the dedupe + freshness + offline behaviour above. */
export function makeCachingAdapter(base: AxiosAdapter): AxiosAdapter {
  return async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
    // A write changes data: run it, then drop the read cache so the next read
    // reflects it rather than a copy taken a moment ago.
    if (!isGet(config)) {
      const res = await base(config);
      resetHttpCache();
      return res;
    }

    if (!cacheable(config)) {
      return base(config);
    }

    const key = keyOf(config);
    const forcing = Date.now() < forceFreshUntil;

    if (!forcing) {
      const hit = mem.get(key);
      if (hit && Date.now() - hit.at < TTL_MS) {
        return respond(config, hit);
      }
    }

    // Join a request already on the wire rather than starting a second one.
    const existing = inflight.get(key);
    if (existing) {
      const res = await existing;
      return respond(config, res);
    }

    const pending = base(config)
      .then((res) => {
        mem.set(key, {
          at: Date.now(),
          data: res.data,
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
        });
        writeCache(diskKey(key), res.data);
        return res;
      })
      .catch((error: AxiosError) => {
        // No response at all (offline, timeout): fall back to the last good
        // copy on disk so the screen keeps what it had rather than erroring.
        if (!error.response) {
          const disk = readCache<unknown>(diskKey(key));
          if (disk) {
            return respond(config, {
              data: disk.value,
              status: 200,
              statusText: 'OK (offline cache)',
              headers: {} as AxiosResponse['headers'],
            });
          }
        }
        throw error;
      });

    inflight.set(key, pending);
    try {
      const res = await pending;
      return respond(config, res);
    } finally {
      inflight.delete(key);
    }
  };
}

/** Wires the caching adapter onto an axios instance, wrapping its default one. */
export function installHttpCache(instance: {
  defaults?: { adapter?: unknown };
}): void {
  /*
   * Defensive and inert under test. When axios is mocked (unit tests) there is
   * no real `defaults`/`getAdapter`, and the read cache is a runtime
   * convenience a test should not see, so this is a no-op there rather than a
   * crash or a source of cross-test request de-duplication.
   */
  const testEnv = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env;
  const inTest =
    testEnv?.JEST_WORKER_ID !== undefined || testEnv?.NODE_ENV === 'test';
  if (inTest || typeof axios.getAdapter !== 'function') {
    return;
  }
  try {
    // A fresh instance carries no adapter of its own — it uses the library
    // default, so resolve that when the instance has none.
    const chosen = instance.defaults?.adapter ?? axios.defaults?.adapter;
    if (!chosen) {
      return;
    }
    const base = axios.getAdapter(
      chosen as Parameters<typeof axios.getAdapter>[0],
    );
    instance.defaults!.adapter = makeCachingAdapter(base);
  } catch {
    // axios shape unexpected (mocked, or a version change) — leave the client
    // on its default adapter; the cache is an optimisation, not a requirement.
  }
}
