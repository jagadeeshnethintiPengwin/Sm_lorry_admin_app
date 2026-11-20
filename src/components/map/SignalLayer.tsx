import React, { memo, useCallback, useMemo } from 'react';
import { Dimensions } from 'react-native';
import { Circle } from 'react-native-maps';

import {
  pointStyle,
  thinPoints,
  type MapSignalPoint,
  type MapSignals,
} from '@utils/gpsSignals';
import {
  MAX_MAP_DOTS,
  dotScale,
  metresPerPoint,
  nearestDot,
  sameDot,
  withAlpha,
  type MapArea,
  type MapRegion,
  type MapSpot,
} from '@utils/signalMap';

/**
 * A route-history map's "GPS points" layer — the web panel's `SignalLayer`,
 * an optional diagnostic behind "Show GPS points" (off by default): a small
 * dot at every fix the history was built from (navy for the driver's phone,
 * teal for the lorry's GPS unit, see-through when it was replayed or arrived
 * late, a wider ring when it was unsure of itself by more than 100 m).
 * Silences are not drawn on the map — the two-tone line runs straight on,
 * and the GPS signals panel lists every gap.
 *
 * The dots are `Circle` overlays, not markers — a day holds hundreds of
 * fixes, and a custom marker is a bitmap each. Their radius is in metres,
 * so the map hands down `metresPerPoint` (rounded to steps by `dotScale`):
 * a dot keeps ~3.5 points across at any zoom, and a pan that does not zoom
 * redraws nothing. Circles cannot be tapped; the map matches a tap to the
 * nearest dot (`nearestDot`) and passes the picked one back as `picked`,
 * which is ringed.
 *
 * A fragment of map children, drawn over the path (z 4–6) and under the
 * markers.
 */

const Z = { ring: 8, dot: 9, picked: 10 } as const;
const WHITE = '#ffffff';
const NO_DOTS: MapSignalPoint[] = [];

/**
 * What a map needs to draw the layer and answer a tap on it: the dots
 * (thinned to `MAX_MAP_DOTS`), their scale at this zoom, and `hit` — the dot
 * nearest a tap, within a finger's reach, or null. Before the map has
 * measured itself the window's width stands in.
 */
export function useSignalDots(
  signals: MapSignals | null | undefined,
  region: MapRegion,
  area: MapArea | null,
): { dots: MapSignalPoint[]; scale: number | null; hit: (tap: MapSpot) => MapSignalPoint | null } {
  const dots = useMemo(
    () => (signals ? thinPoints(signals.points, MAX_MAP_DOTS) : NO_DOTS),
    [signals],
  );
  const width = area?.width || Dimensions.get('window').width;
  const height = area?.height || Dimensions.get('window').height;
  const scale = dotScale(metresPerPoint(region, width));
  const hit = useCallback(
    (tap: MapSpot) => nearestDot(dots, tap, region, { width, height }),
    [dots, region, width, height],
  );
  return { dots, scale, hit };
}

export type SignalLayerProps = {
  /** Already thinned (`thinPoints`) — every dot here is drawn. */
  dots: readonly MapSignalPoint[];
  signals: MapSignals;
  /** Metres per screen point at this zoom (`dotScale(metresPerPoint(…))`); null draws no dots. */
  scale: number | null;
  /** The dot whose card is open — ringed. */
  picked?: MapSignalPoint | null;
  /** From the map's `onMapReady`; kept for the callers' sake — circles need no snapshot. */
  mapReady?: boolean;
};

export const SignalLayer: React.FC<SignalLayerProps> = memo(
  ({ dots, scale, picked = null }) => {
    const pickedDot = picked && scale !== null ? dots.find(d => sameDot(d, picked)) ?? null : null;
    return (
      <>
        {scale !== null
          ? dots.map((dot, index) => (
              <SignalDot key={`dot:${dot.at}:${index}`} dot={dot} scale={scale} />
            ))
          : null}
        {pickedDot && scale !== null ? (
          <Circle
            center={{ latitude: pickedDot.lat, longitude: pickedDot.lng }}
            radius={pointStyle(pickedDot).ringRadius * scale}
            strokeColor={pointStyle(pickedDot).colour}
            strokeWidth={2.5}
            fillColor={withAlpha(pointStyle(pickedDot).colour, 0.18)}
            zIndex={Z.picked}
          />
        ) : null}
      </>
    );
  },
);
SignalLayer.displayName = 'SignalLayer';

/** One fix: its ring when it was unsure, then the dot; skipped while the zoom holds. */
const SignalDot: React.FC<{ dot: MapSignalPoint; scale: number }> = memo(({ dot, scale }) => {
  const style = pointStyle(dot);
  const center = useMemo(() => ({ latitude: dot.lat, longitude: dot.lng }), [dot.lat, dot.lng]);
  return (
    <>
      {style.ring ? (
        <Circle
          center={center}
          radius={style.ringRadius * scale}
          strokeColor={withAlpha(style.colour, style.faded ? 0.35 : 0.6)}
          strokeWidth={1.2}
          fillColor={withAlpha(style.colour, 0.08)}
          zIndex={Z.ring}
        />
      ) : null}
      <Circle
        center={center}
        radius={style.radius * scale}
        strokeColor={withAlpha(WHITE, style.faded ? 0.5 : 0.95)}
        strokeWidth={1.2}
        fillColor={withAlpha(style.colour, style.opacity)}
        zIndex={Z.dot}
      />
    </>
  );
});
SignalDot.displayName = 'SignalDot';
