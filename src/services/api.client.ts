import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import {
  API_ORIGIN as CONFIGURED_ORIGIN,
  USE_LOCAL_API as CONFIGURED_USE_LOCAL,
} from '@env';
import { session } from './storage';
import { apiLog } from './api.log';
import { installHttpCache } from './apiCacheAdapter';

/**
 * Axios instance shared by every service. Screens never call the network
 * directly — they go through a service, which goes through this client.
 */
/**
 * The SMT backend. All four apps talk to the same NestJS service; each gets
 * its own role-scoped surface.
 *
 * `API_ORIGIN` as a usable origin, or a failure that says what is wrong.
 *
 * Two typos in this value used to surface identically, as "could not reach the
 * server" at the first request — which reads as the API being down when in fact
 * the address never could have resolved:
 *
 *   192.168.1.5.4000   a dot where the port's colon belongs
 *   http://host:4000/  a trailing slash, giving `…:4000//admin/v1`
 *
 * The slash is repaired silently because there is one obvious intent. A host
 * that cannot be what it appears to be is not repaired, because guessing which
 * dot was meant to be a colon is how you point a build somewhere unintended;
 * it throws instead, on a debug build, where the person who can fix the `.env`
 * is the person looking at the screen.
 */
function toOrigin(configured: string | undefined): string {
  const fallback = 'http://localhost:4000';
  const written = configured?.trim();
  if (!written) {
    return fallback;
  }

  const origin = written.replace(/\/+$/, '');
  if (!/^https?:\/\//.test(origin)) {
    if (__DEV__) {
      throw new Error(
        `API_ORIGIN is "${written}", which has no http:// or https:// — add one in ` +
          'SmLorryAdmin/.env, or run: npm run point-apps',
      );
    }
    return fallback;
  }

  /*
   * Only numeric hosts are checked, and only against the one thing they can be.
   * A name is left alone: this cannot know which hostnames exist, and DNS will
   * say so in a way that is already clear.
   */
  const host = origin.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  const numeric = /^[\d.]+$/.test(host);
  const octets = host.split('.');
  const isIpv4 =
    octets.length === 4 &&
    octets.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255);

  if (numeric && !isIpv4 && __DEV__) {
    throw new Error(
      `API_ORIGIN is "${written}", and "${host}" cannot be an address — a port ` +
        'is separated by a colon, not a dot (192.168.1.5:4000). Fix it in ' +
        'SmLorryAdmin/.env, or run: npm run point-apps',
    );
  }

  return origin;
}

/**
 * Whether this build has been deliberately pointed at a local API.
 *
 * `API_ORIGIN` used to be enough on its own, and that is what made the address
 * hard to trust. It is inlined by Babel at transform time, and Metro computes
 * the cache key that covers `.env` when it *starts* — so editing `.env` under a
 * bundler that is already running changes nothing, and the app keeps talking to
 * an address that is no longer written down anywhere. The same file left over
 * from last week's network had the same effect, silently.
 *
 * Requiring a second, explicit flag makes going local something a developer says
 * rather than something a stale file decides. `npm run point-apps` writes both,
 * so the workflow is unchanged.
 */
const WANTS_LOCAL_API = CONFIGURED_USE_LOCAL?.trim() === 'true';

/**
 * The deployed API — the default for every build, debug ones included.
 *
 * Hardcoded rather than read from `.env`: a release must not depend on a file
 * that is git-ignored and absent on a build machine, and an app that silently
 * shipped pointing at a developer's laptop is worse than one that fails to
 * build. Change it here and in the sibling apps together — see the deployment
 * note in the repo README.
 */
const PRODUCTION_API = 'https://api.simhadritransport.com';

/**
 * The server root, kept separate so the role prefix is written once.
 *
 * Exported because the realtime socket connects to the origin, not to
 * `/admin/v1` — the gateway lives at `/realtime` alongside the REST surfaces.
 *
 * The deployment is what you get unless you ask for something else, and asking
 * takes both `USE_LOCAL_API=true` and an `API_ORIGIN`. It used to be the other
 * way round — a debug build took whatever `.env` said — which meant the normal
 * case depended on a git-ignored file being right, and the failure was an app
 * pointed at an address that had not existed since the laptop last changed
 * Wi-Fi. A release build ignores both, as it always has.
 */
export const API_ORIGIN =
  __DEV__ && WANTS_LOCAL_API ? toOrigin(CONFIGURED_ORIGIN) : PRODUCTION_API;

export const API_BASE_URL = `${API_ORIGIN}/admin/v1`;

/*
 * Said once, at startup, because "which API am I actually talking to" was a
 * question the app never answered and every other answer here depends on.
 */
if (__DEV__) {
  console.log(
    `[api] ${API_BASE_URL}${WANTS_LOCAL_API ? ' (local, from .env)' : ' (deployed)'}`,
  );
}

/**
 * Whether the API is a machine on this network rather than a deployed one.
 *
 * Only used to decide what to suggest when nothing answers. "Check the phone is
 * on the same network" is the right advice for a laptop on Wi-Fi and actively
 * misleading for `https://api.simhadritransport.com`, where the LAN has nothing
 * to do with it — that reading sends somebody to their router while the real
 * cause is the handset's own connection.
 */
const IS_LOCAL_API = false;
  /*/^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
    API_ORIGIN,
  );*/

const DEFAULT_TIMEOUT = 20_000;

/** An in-flight request, stamped so its duration can be reported. */
type TimedRequest = InternalAxiosRequestConfig & { startedAt?: number };

export class ApiError extends Error {
  readonly status: number;
  readonly payload: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

/**
 * The token now lives in MMKV, which reads synchronously — see `storage.ts`.
 *
 * The in-memory copy this used to keep is gone with it. It existed to avoid an
 * `AsyncStorage` round trip on every request, and a cache that shadows the
 * real store is a thing that can disagree with it: a logout elsewhere in the
 * app cleared storage while the stale copy kept authorising calls.
 *
 * Both are kept `async` so every existing caller still compiles; there is
 * simply nothing to wait for any more.
 */
export const setAuthToken = async (
  token: string | null,
  refreshToken?: string | null,
): Promise<void> => {
  session.save(token, refreshToken);
};

export const getAuthToken = async (): Promise<string | null> =>
  session.getToken();

export const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: DEFAULT_TIMEOUT,
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
});

/*
 * App-level read cache, installed on the one client every service uses: GETs
 * are de-duplicated, reused for a short window, and fall back to the last good
 * copy offline, so screens stop re-fetching what they just fetched. Writes and
 * an explicit refresh bypass it; real-time reads are never cached. See
 * `apiCacheAdapter`.
 */
installHttpCache(apiClient);

/** Attaches the bearer token to every non-anonymous request. */
apiClient.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    if (!config.headers?.['X-Anonymous']) {
      const token = await getAuthToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } else {
      delete config.headers['X-Anonymous'];
    }

    // Stamped here so the response side can report how long the call took.
    (config as TimedRequest).startedAt = Date.now();
    apiLog.request(config.method ?? 'get', config.url ?? '', config.data);
    return config;
  },
);

/**
 * Trades the refresh token for a new access token.
 *
 * The access token lasts fifteen minutes and nothing renewed it, so every
 * session died at the quarter-hour and dropped the operator back at the login
 * form mid-task — with a refresh token sitting unused in storage and a
 * `/auth/refresh` endpoint that has always worked.
 *
 * Uses a bare axios call rather than `apiClient`, so a failure here cannot
 * re-enter the interceptor below and recurse.
 *
 * Three outcomes, and only one of them ends the session:
 *
 *   - `token`: renewed — the request is replayed with it;
 *   - `ended`: the server said no (400/401/403) — the refresh token is spent,
 *     revoked or the account is blocked, so the session is cleared;
 *   - `failed`: the question was never answered — a 5xx during a deploy, a
 *     429, a timeout, no signal. This used to clear the session too, so one
 *     bad minute on the server signed every operator out mid-task. The tokens
 *     are kept and the next request simply tries again.
 */
export type Renewal =
  | { kind: 'token'; token: string }
  | { kind: 'ended' }
  | { kind: 'failed'; error: ApiError };

/** The statuses with which `/auth/refresh` says the session is over. */
const SESSION_OVER = new Set([400, 401, 403]);

export async function renewSession(): Promise<Renewal> {
  const refreshToken = session.getRefreshToken();
  if (!refreshToken) {
    return { kind: 'ended' };
  }
  try {
    const { data } = await axios.post<{
      token: string;
      refreshToken?: string;
    }>(`${API_BASE_URL}/auth/refresh`, { refreshToken }, {
      timeout: DEFAULT_TIMEOUT,
      headers: { 'Content-Type': 'application/json' },
    });
    /*
     * Signed out (or in as someone else) while this was in flight: the pair
     * belongs to a session that is over, and storing it would quietly sign the
     * handset back in behind the login form.
     */
    if (session.getRefreshToken() !== refreshToken) {
      return { kind: 'ended' };
    }
    if (!data?.token) {
      return {
        kind: 'failed',
        error: new ApiError(
          'The server could not renew your session just now. Try again in a minute.',
          502,
        ),
      };
    }
    session.save(data.token, data.refreshToken ?? refreshToken);
    return { kind: 'token', token: data.token };
  } catch (error) {
    const status = (error as AxiosError | undefined)?.response?.status ?? 0;
    if (SESSION_OVER.has(status)) {
      // Only the session this verdict is about — not one signed in since.
      if (session.getRefreshToken() === refreshToken) {
        session.clear();
      }
      return { kind: 'ended' };
    }
    const timedOut = (error as AxiosError | undefined)?.code === 'ECONNABORTED';
    return {
      kind: 'failed',
      error: new ApiError(
        status
          ? 'The server could not renew your session just now. Try again in a minute.'
          : timedOut
            ? 'Request timed out'
            : 'No connection. Check your network and try again.',
        status || (timedOut ? 408 : 0),
      ),
    };
  }
}

/**
 * One renewal at a time.
 *
 * A screen typically fires several requests at once, so an expired token
 * produces a burst of 401s. Without this each one would start its own refresh,
 * and every refresh after the first would present a token the previous one had
 * already rotated away — turning a recoverable expiry into a forced logout.
 */
let renewal: Promise<Renewal> | null = null;

/*
 * The slot is cleared by the shared promise itself, whatever it settles to —
 * a resolved "ended" or "failed" left cached would hand every later 401 the
 * same stale answer and the session could never be renewed again.
 */
export function renewOnce(): Promise<Renewal> {
  renewal ??= renewSession().finally(() => {
    renewal = null;
  });
  return renewal;
}

/**
 * Who is told when a session ends in the middle of use.
 *
 * Clearing the tokens was all this client used to do when the server refused
 * a session — the refresh token revoked, the password reset by another admin,
 * access removed. Nothing navigated, so the operator was left on whatever
 * screen they had open, with every panel and every poll failing on a 401 until
 * they found Logout or killed the app. The web panel sends a 401 that survives
 * its one retry straight to sign-in (`client-api.ts` → `signOut`); the app now
 * does the same, through whatever subscribes here — the root navigator, which
 * is the one place that can reset the stack.
 *
 * A listener rather than an import of the navigator: every service imports
 * this file, and the navigator imports screens that import services, so the
 * dependency has to point this way round.
 */
type SessionEndedListener = () => void;

const sessionEndedListeners = new Set<SessionEndedListener>();

export function onSessionEnded(listener: SessionEndedListener): () => void {
  sessionEndedListeners.add(listener);
  return () => {
    sessionEndedListeners.delete(listener);
  };
}

/**
 * The bearer whose ending was last announced.
 *
 * A screen fires several requests at once, so a dead session arrives as a
 * burst of 401s that all share one refused renewal. Each would otherwise
 * reset the stack again, wiping the sign-in form while it was being typed in.
 */
let announcedEnd: string | null = null;

/**
 * Announces that the session a request carried is over.
 *
 * Only that session, and only once:
 *
 *   - a request sent with no bearer (sign-in, the code steps) has no session
 *     to end — its 401 is "wrong password", not "signed out";
 *   - the `/auth/*` calls answer for themselves — `logout` is sent after the
 *     tokens are already cleared and may well 401, and that is not news;
 *   - a session signed in since the request left is a different one, and is
 *     left alone — the same rule `renewSession` keeps for the tokens.
 */
function announceSessionEnded(request: InternalAxiosRequestConfig): void {
  const sent = request.headers?.Authorization;
  const bearer = typeof sent === 'string' ? sent : null;
  if (!bearer || (request.url ?? '').replace(/^\/+/, '').startsWith('auth/')) {
    return;
  }
  const current = session.getToken();
  if (current && `Bearer ${current}` !== bearer) {
    return;
  }
  // Whatever is left of it goes too — the web's `endSession` does the same.
  session.clear();
  if (announcedEnd === bearer) {
    return;
  }
  announcedEnd = bearer;
  sessionEndedListeners.forEach(listener => {
    try {
      listener();
    } catch {
      // One listener failing must not stop the others, or the rejection.
    }
  });
}

/**
 * A rejected request in one sentence.
 *
 * Nest sends a single string for most failures but an *array* of them when a
 * DTO fails validation — one per broken rule. Assigning that array to
 * `Error.message` stringified it as `Enter the model,Year must be 1980 or
 * later`, with no space after the comma and no way for a screen to tell it was
 * ever a list. Joining deliberately keeps it readable, and `payload` still
 * carries the original array for callers that want to attach each message to
 * its own field.
 */
const messageFrom = (
  data: { message?: string | string[] } | undefined,
  fallback: string,
): string => {
  const message = data?.message;
  if (Array.isArray(message)) {
    return message.join('\n') || fallback;
  }
  return message ?? fallback;
};

/** Normalises every failure into `ApiError` so callers handle one shape. */
apiClient.interceptors.response.use(
  response => {
    const started = (response.config as TimedRequest).startedAt;
    apiLog.response(
      response.config.method ?? 'get',
      response.config.url ?? '',
      response.status,
      started ? Date.now() - started : 0,
      response.data,
    );
    return response;
  },
  async (error: AxiosError) => {
    /*
     * An expired token is renewed and the request replayed, once.
     *
     * `retried` marks the replay so a token that is refused a second time
     * falls through as a real 401 instead of looping. The refresh call itself
     * never reaches here — it goes out on a bare axios instance.
     */
    const request = error.config as
      | (InternalAxiosRequestConfig & { retried?: boolean; startedAt?: number })
      | undefined;

    apiLog.failure(
      request?.method ?? 'get',
      request?.url ?? '',
      error.response?.status ?? 0,
      request?.startedAt ? Date.now() - request.startedAt : 0,
      (error.response?.data as { message?: string } | undefined)?.message ??
        error.message,
    );

    if (
      error.response?.status === 401 &&
      request &&
      !request.retried &&
      session.getRefreshToken()
    ) {
      request.retried = true;
      const renewed = await renewOnce();
      /*
       * The renewal could not be asked, so the session stands — and this
       * request is answered with why, not with the 401 that started it. A 401
       * reads as "signed out" to every caller (the splash clears the session
       * on one), which is exactly what a server blip must not cause.
       */
      if (renewed.kind === 'failed') {
        return Promise.reject(renewed.error);
      }
      const token = renewed.kind === 'token' ? renewed.token : null;
      /*
       * A multipart upload cannot be replayed from here: React Native consumes
       * a FormData's file parts on the first send, so re-issuing this config
       * would post an empty body and the server would reject it as "no file".
       * The token has still been refreshed, so we fall through and reject — and
       * `uploadService.upload` catches the 401 and resends a freshly built form.
       * Every other (JSON) request replays in place, exactly as before.
       */
      if (token && !(request.data instanceof FormData)) {
        request.headers.Authorization = `Bearer ${token}`;
        return apiClient(request);
      }
      /*
       * The server refused the renewal: the session is over, and the operator
       * goes back to sign-in rather than staying on a screen that can only
       * fail from here on.
       */
      if (renewed.kind === 'ended') {
        announceSessionEnded(request);
      }
    } else if (error.response?.status === 401 && request) {
      /*
       * A 401 that survived its one retry, or one with no refresh token to
       * try: either way nothing can renew this session. The web panel signs
       * out on exactly this (`client-api.ts:71`).
       */
      announceSessionEnded(request);
    }

    if (error.response) {
      const data = error.response.data as
        | { message?: string | string[] }
        | undefined;
      return Promise.reject(
        new ApiError(
          messageFrom(data, error.response.statusText),
          error.response.status,
          error.response.data,
        ),
      );
    }
    if (error.code === 'ECONNABORTED') {
      return Promise.reject(new ApiError('Request timed out', 408));
    }
    /*
     * Nothing answered. "Network error" is true and useless — the usual cause in
     * development is the app pointing where the API is not, and the address is
     * the one thing worth saying. What to check depends on where it points, so
     * the two cases are said separately rather than one message hedging across
     * both. Named only on a debug build; a signed-in operator has no use for it.
     */
    return Promise.reject(
      new ApiError(
        __DEV__
          ? IS_LOCAL_API
            ? `Could not reach the API at ${API_BASE_URL}.\n\n` +
              'It is a local address, so check that the API is running, that it ' +
              "is this machine's current LAN address (npm run where — it changes " +
              'with the network), and that the phone is on the same Wi-Fi.\n\n' +
              'To use the deployed API instead:\n' +
              '  npm run point-apps https://api.simhadritransport.com'
            : `Could not reach the API at ${API_BASE_URL}.\n\n` +
              'It is a deployed address, so the LAN is not involved — check the ' +
              "handset's own internet connection and that the host is up."
          : 'No connection. Check your network and try again.',
        0,
      ),
    );
  },
);

/*
 * `USE_MOCK_DATA` and `mockDelay` lived here.
 *
 * They belonged to the reference design, which shipped without a backend and
 * served fixtures so every screen rendered the content from the HTML mock. The
 * flag had already been switched off, which left the branches behind them dead
 * — but present, and dead code that pretends to be a working fallback is worse
 * than none: it reads as an offline mode nobody maintains, and it is where a
 * screen quietly goes when its request fails.
 *
 * Every screen now reads from the API and says so when it cannot.
 */
