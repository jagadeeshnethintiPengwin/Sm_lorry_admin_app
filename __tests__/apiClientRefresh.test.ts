/**
 * When an expired token's renewal fails, who decides the session is over.
 *
 * Only `/auth/refresh` answering 400/401/403 ends it. A 5xx during a deploy, a
 * 429, a timeout or no signal used to clear it too — one bad minute on the
 * server signed every operator out. Those keep the tokens, and the request is
 * answered with the real reason rather than the 401 that started it (a 401 is
 * what the splash clears the session on). The shared in-flight refresh is
 * always released, so a failed attempt never blocks the next one.
 *
 * axios and storage are mocked; nothing leaves the test.
 */
const mockPost = jest.fn();
const mockReplay = jest.fn();
type Handlers = { rejected?: (error: unknown) => Promise<unknown> };

/*
 * The interceptor is registered while the client module loads — before this
 * file's own constants exist — so the mock keeps it on itself.
 */
jest.mock('axios', () => {
  const handlers: Handlers = {};
  const instance = Object.assign((...args: unknown[]) => mockReplay(...args), {
    interceptors: {
      request: { use: jest.fn() },
      response: {
        use: (_ok: unknown, rejected: (error: unknown) => Promise<unknown>) => {
          handlers.rejected = rejected;
        },
      },
    },
  });
  return {
    __esModule: true,
    default: {
      create: () => instance,
      post: (...args: unknown[]) => mockPost(...args),
      handlers,
    },
  };
});

const mockStore = new Map<string, string>();
jest.mock('../src/services/storage', () => ({
  session: {
    getToken: () => mockStore.get('token') ?? null,
    getRefreshToken: () => mockStore.get('refresh') ?? null,
    save: (token: string | null, refresh?: string | null) => {
      if (token) {
        mockStore.set('token', token);
      } else {
        mockStore.delete('token');
      }
      if (refresh) {
        mockStore.set('refresh', refresh);
      }
    },
    clear: () => mockStore.clear(),
  },
}));

jest.mock('../src/services/api.log', () => ({
  apiLog: { request: jest.fn(), response: jest.fn(), failure: jest.fn() },
}));

jest.spyOn(console, 'log').mockImplementation(() => undefined);

import axios from 'axios';
import { ApiError, onSessionEnded, renewOnce } from '../src/services/api.client';

const mockHandlers = (axios as unknown as { handlers: Handlers }).handlers;

/** A request the server refused with 401, as axios hands it to the interceptor. */
const expired = (data: unknown = undefined) => ({
  config: { method: 'get', url: '/trips', headers: {} as Record<string, string>, data },
  response: { status: 401, statusText: 'Unauthorized', data: { message: 'Unauthorized' } },
  message: 'Request failed with status code 401',
});

/** `/auth/refresh` failing the way axios reports it. */
const refreshFails = (status?: number, code?: string) =>
  Object.assign(new Error('refresh failed'), {
    ...(status ? { response: { status, data: { message: 'nope' } } } : {}),
    ...(code ? { code } : {}),
  });

const intercept = (error = expired()) => mockHandlers.rejected!(error);

beforeEach(() => {
  mockPost.mockReset();
  mockReplay.mockReset();
  mockStore.clear();
  mockStore.set('token', 'old-access');
  mockStore.set('refresh', 'old-refresh');
});

describe('a refresh that could not be answered keeps the session', () => {
  it.each([
    [500, 500],
    [502, 502],
    [503, 503],
    [429, 429],
  ])('refresh answers %i: tokens kept, request rejected with %i, not 401', async (status, expected) => {
    mockPost.mockRejectedValueOnce(refreshFails(status));
    const failure = await intercept().catch(e => e);
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).status).toBe(expected);
    expect(mockStore.get('token')).toBe('old-access');
    expect(mockStore.get('refresh')).toBe('old-refresh');
    expect(mockReplay).not.toHaveBeenCalled();
  });

  it('a timeout keeps the session and says it timed out', async () => {
    mockPost.mockRejectedValueOnce(refreshFails(undefined, 'ECONNABORTED'));
    const failure = (await intercept().catch(e => e)) as ApiError;
    expect(failure.status).toBe(408);
    expect(failure.message).toBe('Request timed out');
    expect(mockStore.get('refresh')).toBe('old-refresh');
  });

  it('no network keeps the session', async () => {
    mockPost.mockRejectedValueOnce(refreshFails());
    const failure = (await intercept().catch(e => e)) as ApiError;
    expect(failure.status).toBe(0);
    expect(mockStore.get('refresh')).toBe('old-refresh');
  });
});

describe('the server saying no ends it', () => {
  it.each([400, 401, 403])('refresh answers %i: session cleared, the 401 stands', async status => {
    mockPost.mockRejectedValueOnce(refreshFails(status));
    const failure = (await intercept().catch(e => e)) as ApiError;
    expect(failure.status).toBe(401);
    expect(mockStore.size).toBe(0);
    expect(mockReplay).not.toHaveBeenCalled();
  });

  it('leaves a session signed in since alone', async () => {
    mockPost.mockImplementationOnce(async () => {
      // Someone signs in afresh while the old refresh is being refused.
      mockStore.set('token', 'new-access');
      mockStore.set('refresh', 'new-refresh');
      throw refreshFails(401);
    });
    await intercept().catch(() => undefined);
    expect(mockStore.get('refresh')).toBe('new-refresh');
  });
});

describe('a renewal that works', () => {
  it('stores the rotated pair and replays the request with it', async () => {
    mockPost.mockResolvedValueOnce({ data: { token: 'fresh', refreshToken: 'fresh-refresh' } });
    mockReplay.mockResolvedValueOnce({ data: 'ok' });
    await expect(intercept()).resolves.toEqual({ data: 'ok' });
    expect(mockStore.get('token')).toBe('fresh');
    expect(mockStore.get('refresh')).toBe('fresh-refresh');
    expect(mockReplay.mock.calls[0][0].headers.Authorization).toBe('Bearer fresh');
  });

  it('does not store a pair for a session signed out while it was in flight', async () => {
    mockPost.mockImplementationOnce(async () => {
      mockStore.clear();
      return { data: { token: 'fresh', refreshToken: 'fresh-refresh' } };
    });
    await intercept().catch(() => undefined);
    expect(mockStore.size).toBe(0);
    expect(mockReplay).not.toHaveBeenCalled();
  });
});

describe('the shared in-flight refresh', () => {
  it('serves a burst of 401s with one refresh', async () => {
    mockPost.mockResolvedValueOnce({ data: { token: 'fresh', refreshToken: 'r2' } });
    mockReplay.mockResolvedValue({ data: 'ok' });
    await Promise.all([intercept(), intercept(), intercept()]);
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockReplay).toHaveBeenCalledTimes(3);
  });

  it('is released after a failure, so the next 401 asks again', async () => {
    mockPost.mockRejectedValueOnce(refreshFails(503));
    await intercept().catch(() => undefined);
    mockPost.mockResolvedValueOnce({ data: { token: 'fresh', refreshToken: 'r2' } });
    mockReplay.mockResolvedValueOnce({ data: 'ok' });
    await expect(intercept()).resolves.toEqual({ data: 'ok' });
    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it('is released after "no refresh token", too', async () => {
    mockStore.delete('refresh');
    await expect(renewOnce()).resolves.toEqual({ kind: 'ended' });
    mockStore.set('refresh', 'later');
    mockPost.mockResolvedValueOnce({ data: { token: 'fresh' } });
    await expect(renewOnce()).resolves.toEqual({ kind: 'token', token: 'fresh' });
  });
});

/**
 * A session the server ended mid-use sends the operator back to sign-in —
 * the web's `signOut` on a 401 that survived its retry. The client announces
 * it; the root navigator (subscribed) resets to Login.
 */
describe('announcing a session that ended mid-use', () => {
  /** A request that carried the stored bearer, refused with 401. */
  const signedIn = (url = '/trips', bearer = 'old-access', retried = false) => ({
    config: {
      method: 'get',
      url,
      headers: { Authorization: `Bearer ${bearer}` } as Record<string, string>,
      data: undefined as unknown,
      ...(retried ? { retried: true } : {}),
    },
    response: { status: 401, statusText: 'Unauthorized', data: { message: 'Session has expired — sign in again' } },
    message: 'Request failed with status code 401',
  });

  let ended: jest.Mock;
  let off: () => void;
  beforeEach(() => {
    ended = jest.fn();
    off = onSessionEnded(ended);
  });
  afterEach(() => off());

  it('announces once when the refresh is refused, for a burst of 401s', async () => {
    mockPost.mockRejectedValue(refreshFails(401));
    await Promise.all([
      intercept(signedIn()).catch(() => undefined),
      intercept(signedIn('/bookings')).catch(() => undefined),
      intercept(signedIn('/reports/dashboard')).catch(() => undefined),
    ]);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(mockStore.size).toBe(0);
  });

  it('announces a 401 that survives the replay with a fresh token', async () => {
    mockStore.set('token', 'fresh-1');
    const failure = await intercept(signedIn('/trips', 'fresh-1', true)).catch(e => e);
    expect((failure as ApiError).status).toBe(401);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(mockStore.size).toBe(0);
  });

  it('announces a 401 with no refresh token to try', async () => {
    mockStore.set('token', 'lonely');
    mockStore.delete('refresh');
    await intercept(signedIn('/trips', 'lonely')).catch(() => undefined);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('does not announce a renewal that could not be asked', async () => {
    mockPost.mockRejectedValueOnce(refreshFails(503));
    await intercept(signedIn('/trips', 'once-more')).catch(() => undefined);
    expect(ended).not.toHaveBeenCalled();
    expect(mockStore.get('refresh')).toBe('old-refresh');
  });

  it('does not announce a wrong password, nor the sign-out call itself', async () => {
    mockStore.clear();
    await intercept(expired()).catch(() => undefined);
    await intercept(signedIn('/auth/logout', 'just-cleared')).catch(() => undefined);
    expect(ended).not.toHaveBeenCalled();
  });

  it('leaves alone a session signed in since the request left', async () => {
    mockStore.set('token', 'someone-new');
    mockStore.delete('refresh');
    await intercept(signedIn('/trips', 'the-old-one')).catch(() => undefined);
    expect(ended).not.toHaveBeenCalled();
    expect(mockStore.get('token')).toBe('someone-new');
  });

  it('does not announce an upload whose token was renewed (it resends itself)', async () => {
    mockPost.mockResolvedValueOnce({ data: { token: 'fresh-up', refreshToken: 'r9' } });
    const form = new FormData();
    const upload = { ...signedIn('/uploads', 'up-1'), config: { ...signedIn('/uploads', 'up-1').config, data: form } };
    mockStore.set('token', 'up-1');
    await intercept(upload).catch(() => undefined);
    expect(ended).not.toHaveBeenCalled();
    expect(mockStore.get('token')).toBe('fresh-up');
  });
});
