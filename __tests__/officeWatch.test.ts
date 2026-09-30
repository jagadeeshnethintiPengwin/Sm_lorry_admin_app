/**
 * The app's one background poller: one interval, separations every tick, the
 * pending count every fourth, nothing while the app is in the background or
 * nobody is signed in, and a quick re-read when a notification arrives.
 */
import {
  createOfficeWatch,
  type WatchDeps,
} from '../src/utils/officeWatchCore';
import type { Separation } from '../src/utils/separations';

const sep: Separation = {
  tripId: 't1',
  reference: 'SMT1',
  registration: 'AP31',
  driverName: 'Ramesh',
  metres: 200,
  place: null,
  since: '2026-09-30T08:00:00.000Z',
  alertedAt: '2026-09-30T08:04:00.000Z',
};

/** Lets the promise callbacks queued by a tick run. */
const flush = async () => {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
  }
};

function setup(over: Partial<WatchDeps> = {}) {
  let appListener: ((active: boolean) => void) | null = null;
  let notificationListener: (() => void) | null = null;
  let session = true;
  const deps: WatchDeps = {
    fetchSeparations: jest.fn(async () => [sep]),
    fetchPendingBookings: jest.fn(async () => 3),
    hasSession: () => session,
    isAppActive: () => true,
    onAppActive: listener => {
      appListener = listener;
      return () => {
        appListener = null;
      };
    },
    onNotification: listener => {
      notificationListener = listener;
      return () => {
        notificationListener = null;
      };
    },
    tickMs: 1000,
    countsEvery: 4,
    ...over,
  };
  const watch = createOfficeWatch(deps);
  return {
    watch,
    deps,
    background: () => appListener?.(false),
    foreground: () => appListener?.(true),
    notify: () => notificationListener?.(),
    signOut: () => {
      session = false;
    },
  };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('reads both at once on start, then separations each tick and counts every fourth', async () => {
  const { watch, deps } = setup();
  watch.start();
  await flush();
  expect(deps.fetchSeparations).toHaveBeenCalledTimes(1);
  expect(deps.fetchPendingBookings).toHaveBeenCalledTimes(1);
  expect(watch.getState()).toEqual({ separations: [sep], pendingBookings: 3 });

  for (let i = 0; i < 4; i += 1) {
    jest.advanceTimersByTime(1000);
    await flush();
  }
  expect(deps.fetchSeparations).toHaveBeenCalledTimes(5);
  expect(deps.fetchPendingBookings).toHaveBeenCalledTimes(2);
  watch.stop();
});

it('starting twice does not stack a second interval', async () => {
  const { watch, deps } = setup();
  watch.start();
  watch.start();
  await flush();
  jest.advanceTimersByTime(1000);
  await flush();
  expect(deps.fetchSeparations).toHaveBeenCalledTimes(2);
  watch.stop();
});

it('stops in the background and catches up on return', async () => {
  const { watch, deps, background, foreground } = setup();
  watch.start();
  await flush();
  background();
  jest.advanceTimersByTime(10_000);
  await flush();
  expect(deps.fetchSeparations).toHaveBeenCalledTimes(1);

  foreground();
  await flush();
  expect(deps.fetchSeparations).toHaveBeenCalledTimes(2);
  expect(deps.fetchPendingBookings).toHaveBeenCalledTimes(2);
  watch.stop();
});

it('does not start polling when the app opens in the background', async () => {
  const { watch, deps } = setup({ isAppActive: () => false });
  watch.start();
  jest.advanceTimersByTime(5000);
  await flush();
  expect(deps.fetchSeparations).not.toHaveBeenCalled();
  watch.stop();
});

it('reads nothing signed out, and clears what the last account saw', async () => {
  const { watch, deps, signOut } = setup();
  const listener = jest.fn();
  watch.subscribe(listener);
  watch.start();
  await flush();
  expect(watch.getState().pendingBookings).toBe(3);

  signOut();
  jest.advanceTimersByTime(1000);
  await flush();
  expect(watch.getState()).toEqual({ separations: [], pendingBookings: null });
  expect(deps.fetchSeparations).toHaveBeenCalledTimes(1);
  watch.stop();
});

it('re-reads the counts shortly after a notification, once for a burst', async () => {
  const { watch, deps, notify } = setup();
  watch.start();
  await flush();
  notify();
  notify();
  notify();
  jest.advanceTimersByTime(900);
  await flush();
  expect(deps.fetchPendingBookings).toHaveBeenCalledTimes(2);
  watch.stop();
});

it('does not re-render listeners for an unchanged answer', async () => {
  const { watch } = setup();
  const listener = jest.fn();
  watch.subscribe(listener);
  watch.start();
  await flush();
  const after = listener.mock.calls.length;
  jest.advanceTimersByTime(1000);
  await flush();
  expect(listener.mock.calls.length).toBe(after);
  watch.stop();
});

it('keeps the last answer when a read fails', async () => {
  const fetchSeparations = jest
    .fn()
    .mockResolvedValueOnce([sep])
    .mockRejectedValueOnce(new Error('offline'));
  const { watch } = setup({ fetchSeparations });
  watch.start();
  await flush();
  jest.advanceTimersByTime(1000);
  await flush();
  expect(watch.getState().separations).toEqual([sep]);
  watch.stop();
});
