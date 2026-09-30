import {
  PermissionsAndroid,
  Platform,
  Vibration,
  type Permission,
} from 'react-native';

/**
 * A buzz for an alarm the operator has to notice with the app open.
 *
 * Android's `Vibrator.vibrate` throws a SecurityException when the app does
 * not hold `android.permission.VIBRATE`, and a throw inside a native module is
 * a crash, not a caught error. The permission is declared in the manifest, but
 * a build installed before it was added does not have it — so on Android the
 * grant is checked (once, then remembered) before the first buzz, and a phone
 * without it simply stays still. iOS needs no permission.
 */
const VIBRATE = 'android.permission.VIBRATE' as Permission;

let allowed: Promise<boolean> | null = null;

function canVibrate(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return Promise.resolve(true);
  }
  allowed ??= PermissionsAndroid.check(VIBRATE).catch(() => false);
  return allowed;
}

/** Six short pulses — urgent without being a siren; the web buzzer's rhythm. */
export const ALARM_PATTERN = [0, 400, 200, 400, 200, 400];

export function buzz(pattern: number[] = ALARM_PATTERN): void {
  canVibrate()
    .then(ok => {
      if (ok) {
        Vibration.vibrate(pattern);
      }
    })
    .catch(() => undefined);
}
