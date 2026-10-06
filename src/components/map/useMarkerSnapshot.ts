import { useEffect, useState } from 'react';

/**
 * Whether a custom marker should be taking its picture right now.
 *
 * On Android a custom marker is drawn into a bitmap, and `tracksViewChanges`
 * re-takes it every frame — fine for one marker, a stutter for a fleet. Off,
 * the bitmap is frozen: a lorry that stopped kept its moving colour. And a
 * picture taken before the map is up is blank. So a marker tracks from mount
 * until a moment after the map is ready, and again for a moment each time its
 * `look` (everything the bitmap depends on) changes — never torn down and
 * remounted, which crashed Fabric under a 3-second poll. Apple's map draws
 * live views and ignores the flag.
 */
export function useMarkerSnapshot(mapReady: boolean, look: string): boolean {
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    if (!mapReady) {
      return;
    }
    const timer = setTimeout(() => setSettled(look), 900);
    return () => clearTimeout(timer);
  }, [mapReady, look]);
  return !mapReady || settled !== look;
}
