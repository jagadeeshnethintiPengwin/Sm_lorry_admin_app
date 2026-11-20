import React, { memo, useMemo } from 'react';
import { Polyline } from 'react-native-maps';

import { LINE_COLOURS, LINE_WIDTHS } from '@utils/mapGraphics';
import type { LatLng } from '@utils/polyline';

/**
 * The SMT map line — the premium two-colour look every admin map shares (the
 * web panel's `RouteMap` draws it the same way).
 *
 * One solid line laid on the map like a printed sticker: a soft shadow, a
 * crisp white casing and the colour on top, round caps and joins, whatever
 * the tiles beneath. Nothing rides on it — no dots, no dashes, no arrows: road
 * guessed across a GPS silence and the silences themselves are simply part of
 * the line (the GPS signals panel lists the gaps).
 *
 * `tone` picks one of the only two colours a trip or unit line has:
 * `completed` (where the lorry has driven — the default) or `toComplete` (the
 * planned road still ahead). A fleet replay may hand each lorry its own
 * `color` instead.
 *
 * Fragments of map children: render them inside a `MapView`, under the
 * markers. The to-complete line sits under the completed one (z 1–3 vs 4–6).
 */

export type LineTone = 'completed' | 'toComplete';

/** Each tone's core width and stacking — completed wider, and on top. */
const TONE = {
  completed: { width: LINE_WIDTHS.completed, z: 4 },
  toComplete: { width: LINE_WIDTHS.toComplete, z: 1 },
} as const;

/** One sticker line: shadow, white casing, coloured core. */
export const LineSticker: React.FC<{
  coordinates: readonly LatLng[];
  tone?: LineTone;
  /** Overrides the tone's colour — a fleet replay's lorry colour. */
  color?: string;
  /** The shadow's z; the casing and the core stack just above it. */
  zIndex?: number;
}> = memo(({ coordinates, tone = 'completed', color, zIndex }) => {
  const spec = TONE[tone];
  const z = zIndex ?? spec.z;
  const line = coordinates as LatLng[];
  if (line.length < 2) {
    return null;
  }
  return (
    <>
      <Polyline
        coordinates={line}
        strokeColor={LINE_COLOURS.shadow}
        strokeWidth={LINE_WIDTHS.shadow}
        lineCap="round"
        lineJoin="round"
        zIndex={z}
      />
      <Polyline
        coordinates={line}
        strokeColor={LINE_COLOURS.edge}
        strokeWidth={LINE_WIDTHS.edge}
        lineCap="round"
        lineJoin="round"
        zIndex={z + 1}
      />
      <Polyline
        coordinates={line}
        strokeColor={color ?? LINE_COLOURS[tone]}
        strokeWidth={spec.width}
        lineCap="round"
        lineJoin="round"
        zIndex={z + 2}
      />
    </>
  );
});
LineSticker.displayName = 'LineSticker';

export type PathLinesProps = {
  /** A recorded path — a day's trail, a replay — in order. */
  points: readonly LatLng[];
  /** Completed unless said otherwise. */
  tone?: LineTone;
  /** A fleet replay's lorry colour; the tone's colour otherwise. */
  color?: string;
  /** The shadow's z; the casing and the core stack just above it. */
  zIndex?: number;
};

/**
 * A recorded path as one unbroken completed line — every point joined in
 * order, `est` stretches and GPS holes included.
 */
export const PathLines: React.FC<PathLinesProps> = memo(({ points, tone, color, zIndex }) => {
  const coordinates = useMemo(
    () => points.map(p => ({ latitude: p.latitude, longitude: p.longitude })),
    [points],
  );
  return <LineSticker coordinates={coordinates} tone={tone} color={color} zIndex={zIndex} />;
});
PathLines.displayName = 'PathLines';
