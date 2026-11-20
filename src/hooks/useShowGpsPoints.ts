import { useSyncExternalStore } from 'react';

import { showPointsKey } from '@utils/gpsSignals';

/**
 * "Show GPS points" on the route-history maps — an optional diagnostic, OFF
 * unless this operator turned it on, remembered per signed-in user on this
 * phone (`prefs`, keyed by `showPointsKey(profile id)`), and shared by every
 * map in the app the moment it flips. Off, the maps draw nothing but the
 * two-tone line. The web panel's `useShowGpsPoints`.
 *
 * Storage and the signed-in profile are reached lazily and guarded: MMKV and
 * the Redux store pull in native modules that a screen test does not load,
 * and a switch is never worth a crash — unreadable, it is simply off; unkept,
 * it still flips for this session.
 */

type Prefs = { getBool(key: string): boolean | null; setBool(key: string, value: boolean): void };
type ProfileStore = {
  getState(): { auth?: { profile?: { id?: string | null } | null } };
  subscribe(listener: () => void): () => void;
};

let prefsModule: Prefs | null | undefined;
function prefsStore(): Prefs | null {
  if (prefsModule === undefined) {
    try {
      prefsModule =
        (require('@services/storage') as { prefs?: Prefs }).prefs ?? null;
    } catch {
      prefsModule = null;
    }
  }
  return prefsModule;
}

let profileModule: ProfileStore | null | undefined;
function profileStore(): ProfileStore | null {
  if (profileModule === undefined) {
    try {
      profileModule =
        (require('@store/index') as { store?: ProfileStore }).store ?? null;
    } catch {
      profileModule = null;
    }
  }
  return profileModule;
}

function signedInId(): string | null {
  try {
    return profileStore()?.getState().auth?.profile?.id ?? null;
  } catch {
    return null;
  }
}

/** What each key was flipped to this session — kept even where storage is not. */
const flipped = new Map<string, boolean>();
const listeners = new Set<() => void>();

function readShown(): boolean {
  const key = showPointsKey(signedInId());
  const held = flipped.get(key);
  return held ?? prefsStore()?.getBool(key) ?? false;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Signing in or out changes whose switch it is.
  let unsubscribe: (() => void) | null = null;
  try {
    unsubscribe = profileStore()?.subscribe(listener) ?? null;
  } catch {
    unsubscribe = null;
  }
  return () => {
    listeners.delete(listener);
    unsubscribe?.();
  };
}

/** Flip "Show GPS points" for the signed-in user, on every map at once. */
export function setShowGpsPoints(next: boolean): void {
  const key = showPointsKey(signedInId());
  flipped.set(key, next);
  prefsStore()?.setBool(key, next);
  listeners.forEach(listener => listener());
}

export function useShowGpsPoints(): [boolean, (next: boolean) => void] {
  const shown = useSyncExternalStore(subscribe, readShown, readShown);
  return [shown, setShowGpsPoints];
}
