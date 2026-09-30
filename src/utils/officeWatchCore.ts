import type { Separation } from './separations';

/**
 * The one timer behind the office's always-on signals: the driver-away alarm
 * and the pending-bookings badge.
 *
 * Both used to be — or would otherwise have become — their own poller in their
 * own component, each with an interval that kept running with the phone in a
 * pocket. This is a single interval for the whole app: separations every tick
 * (15 s, the web panel's buzzer cadence), the counters every fourth (a minute,
 * or at once when a notification arrives). It stops while the app is in the
 * background — the push reaches a locked phone; polling it would only spend
 * battery — and catches up the moment the app is in front again.
 *
 * Built as a factory with every dependency passed in, so the scheduling can be
 * tested with fake timers and no network, and the real wiring lives in
 * `services/officeWatch.ts`.
 */

export type WatchState = {
  separations: Separation[];
  /** Bookings awaiting approval; null until the first read lands. */
  pendingBookings: number | null;
};

export type WatchDeps = {
  fetchSeparations: () => Promise<Separation[]>;
  fetchPendingBookings: () => Promise<number>;
  /** False when nobody is signed in — every read is skipped, the state cleared. */
  hasSession: () => boolean;
  /** Subscribes to foreground/background; returns the unsubscribe. */
  onAppActive: (listener: (active: boolean) => void) => () => void;
  /** Whether the app is in front right now. */
  isAppActive: () => boolean;
  /** A live notification arrived — counters may have moved. Optional. */
  onNotification?: (listener: () => void) => () => void;
  tickMs?: number;
  countsEvery?: number;
};

export type OfficeWatch = {
  start: () => void;
  stop: () => void;
  /** Re-read the counters now (debounced), e.g. after approving a booking. */
  refreshCounts: () => void;
  getState: () => WatchState;
  subscribe: (listener: () => void) => () => void;
};

const EMPTY: WatchState = { separations: [], pendingBookings: null };

export function createOfficeWatch(deps: WatchDeps): OfficeWatch {
  const tickMs = deps.tickMs ?? 15_000;
  const countsEvery = Math.max(1, deps.countsEvery ?? 4);

  let state: WatchState = EMPTY;
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let soon: ReturnType<typeof setTimeout> | null = null;
  let ticks = 0;
  let running = false;
  let offActive: (() => void) | null = null;
  let offNotification: (() => void) | null = null;
  /* A slow network must not stack reads of the same thing on top of each other. */
  let readingSeparations = false;
  let readingCounts = false;

  const emit = () =>
    listeners.forEach(listener => {
      try {
        listener();
      } catch {
        // One listener throwing must not cost the others their update.
      }
    });

  const set = (next: Partial<WatchState>) => {
    state = { ...state, ...next };
    emit();
  };

  const readCounts = () => {
    if (readingCounts || !deps.hasSession()) {
      return;
    }
    readingCounts = true;
    deps
      .fetchPendingBookings()
      .then(count => {
        const pendingBookings = Math.max(0, Number(count) || 0);
        if (pendingBookings !== state.pendingBookings) {
          set({ pendingBookings });
        }
      })
      .catch(() => undefined)
      .finally(() => {
        readingCounts = false;
      });
  };

  const tick = () => {
    if (!deps.hasSession()) {
      /* Signed out: the next account must not inherit this one's alarms. */
      if (state.separations.length > 0 || state.pendingBookings !== null) {
        state = EMPTY;
        emit();
      }
      return;
    }
    if (!readingSeparations) {
      readingSeparations = true;
      deps
        .fetchSeparations()
        .then(separations => {
          /* An unchanged answer re-renders nobody — this runs every 15 s. */
          if (
            JSON.stringify(separations) !== JSON.stringify(state.separations)
          ) {
            set({ separations });
          }
        })
        /* A missed read is retried on the next tick; the last answer stands. */
        .catch(() => undefined)
        .finally(() => {
          readingSeparations = false;
        });
    }
    if (ticks % countsEvery === 0) {
      readCounts();
    }
    ticks += 1;
  };

  const arm = () => {
    if (timer) {
      return;
    }
    ticks = 0;
    tick();
    timer = setInterval(tick, tickMs);
  };

  const disarm = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  return {
    start() {
      if (running) {
        return;
      }
      running = true;
      offActive = deps.onAppActive(active => (active ? arm() : disarm()));
      offNotification =
        deps.onNotification?.(() => {
          if (soon) {
            clearTimeout(soon);
          }
          /* A burst of notifications is one read, a beat later. */
          soon = setTimeout(readCounts, 800);
        }) ?? null;
      if (deps.isAppActive()) {
        arm();
      }
    },

    stop() {
      running = false;
      disarm();
      if (soon) {
        clearTimeout(soon);
        soon = null;
      }
      offActive?.();
      offActive = null;
      offNotification?.();
      offNotification = null;
    },

    refreshCounts() {
      if (soon) {
        clearTimeout(soon);
      }
      soon = setTimeout(readCounts, 300);
    },

    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
