import React, { memo, useMemo } from 'react';
import { PixelRatio, Platform } from 'react-native';
import { Polyline } from 'react-native-maps';

import {
  PATH_BLUE,
  arrowMarks,
  pathRuns,
  type PathPoint,
  type PathRun,
} from '@utils/mapGraphics';

import { DirectionArrow } from './DirectionArrow';

/**
 * A recorded path — a day's trail, a replay — as every SMT map draws it.
 *
 * One colour, laid on the map like a printed sticker rather than a stroke of
 * paint: a soft shadow, a crisp white edge and the blue line on top, whatever
 * the tiles beneath. Where the GPS went quiet the line says so instead of
 * passing a guess off as a road driven: the road the server guessed across a
 * silence (`est` points) is the same blue dashed, and a jump no road was
 * found for is a row of dots — the line's colour, or `gapColor` (the live
 * maps pass the web's slate grey) — never a solid straight line. Asked for
 * (`arrowSpacingKm`), small white arrows ride the driven stretches.
 *
 * A fragment of map children: render it inside a `MapView`, above the planned
 * road (`TwoToneRoute` sits at z 1–3) and under the markers.
 *
 * Widths are the shared spec's, in points, not run through `s()` — the same
 * weight in every app, like the two-colour road beside it.
 */

const WIDTH = {
  shadow: 13,
  edge: 9,
  core: 5.5,
  estEdge: 8,
  estCore: 4.5,
  dot: 4.5,
} as const;
const SHADOW = 'rgba(15,23,42,0.14)';
const EDGE = '#ffffff';
const EST_EDGE = 'rgba(255,255,255,0.9)';
/** A guessed road: 7pt dashes, 6pt apart. */
const DASH = [7, 6];
/** A hole: dots this far apart, edge to edge. */
const DOT_GAP = 6;

const ANDROID = Platform.OS === 'android';
/** Dash lengths are points on iOS but raw pixels on Android's Google map. */
const toNative = (points: number) =>
  ANDROID ? PixelRatio.getPixelSizeForLayoutSize(points) : points;

const DASH_PATTERN = DASH.map(toNative);
/*
 * Dots. Google draws a round-capped dash as a dot the width of the line, so
 * the dash length is moot and the gap is the visible gap. Apple caps a
 * near-zero dash round into a dot centred on it, so the gap has to clear the
 * dot itself too.
 */
const DOT_PATTERN = ANDROID ? [1, toNative(DOT_GAP)] : [0.01, DOT_GAP + WIDTH.dot];

export type PathLinesProps = {
  points: readonly PathPoint[];
  /** Indexes where the payload says a hole in the readings begins. */
  breaks?: readonly number[] | null;
  /** The line's colour — blue unless a replay gives each lorry its own. */
  color?: string;
  /**
   * Stepped back under a trip's two-colour road: one thin see-through line,
   * no sticker, so the road stays the line to read.
   */
  faint?: { color: string; width: number } | null;
  /** The shadow's z; the edge and line stack just above it. */
  zIndex?: number;
  /** The dots across a hole — the line's own colour unless given. */
  gapColor?: string;
  /**
   * Direction arrows along the driven stretches, this far apart on the
   * ground — worked out from the map's zoom (`arrowSpacingKm`), so they keep
   * ~110 points apart on screen. None when absent.
   */
  arrowSpacingKm?: number | null;
  /** From the map's `onMapReady` — the arrows' pictures are taken after it. */
  mapReady?: boolean;
};

export const PathLines: React.FC<PathLinesProps> = memo(
  ({
    points,
    breaks,
    color = PATH_BLUE,
    faint,
    zIndex = 4,
    gapColor,
    arrowSpacingKm = null,
    mapReady = true,
  }) => {
    const runs = useMemo(() => (faint ? [] : pathRuns(points, breaks)), [points, breaks, faint]);
    const arrows = useMemo(
      () => (faint || !arrowSpacingKm ? [] : arrowMarks(points, breaks, arrowSpacingKm)),
      [points, breaks, faint, arrowSpacingKm],
    );
    const all = useMemo(
      () => (faint ? points.map(p => ({ latitude: p.latitude, longitude: p.longitude })) : []),
      [points, faint],
    );
    if (faint) {
      return all.length > 1 ? (
        <Polyline
          coordinates={all}
          strokeColor={faint.color}
          strokeWidth={faint.width}
          lineCap="round"
          lineJoin="round"
          zIndex={zIndex}
        />
      ) : null;
    }
    return (
      <>
        {runs.map((run, index) => (
          <Run
            key={`${index}:${run.kind}`}
            run={run}
            color={color}
            gapColor={gapColor ?? color}
            zIndex={zIndex}
          />
        ))}
        {/* Moved in place as the zoom changes, never remounted. */}
        {arrows.map((arrow, index) => (
          <DirectionArrow
            key={`arrow:${index}`}
            coordinate={arrow}
            bearing={arrow.bearing}
            mapReady={mapReady}
          />
        ))}
      </>
    );
  },
);
PathLines.displayName = 'PathLines';

/** One run of the path; skipped on re-render while its line is the same. */
const Run: React.FC<{ run: PathRun; color: string; gapColor: string; zIndex: number }> = memo(
  ({ run, color, gapColor, zIndex }) => {
    const { coordinates } = run;
    if (run.kind === 'road') {
      return (
        <>
          <Polyline
            coordinates={coordinates}
            strokeColor={SHADOW}
            strokeWidth={WIDTH.shadow}
            lineCap="round"
            lineJoin="round"
            zIndex={zIndex}
          />
          <Polyline
            coordinates={coordinates}
            strokeColor={EDGE}
            strokeWidth={WIDTH.edge}
            lineCap="round"
            lineJoin="round"
            zIndex={zIndex + 1}
          />
          <Polyline
            coordinates={coordinates}
            strokeColor={color}
            strokeWidth={WIDTH.core}
            lineCap="round"
            lineJoin="round"
            zIndex={zIndex + 2}
          />
        </>
      );
    }
    if (run.kind === 'est') {
      return (
        <>
          <Polyline
            coordinates={coordinates}
            strokeColor={EST_EDGE}
            strokeWidth={WIDTH.estEdge}
            lineCap="round"
            lineJoin="round"
            zIndex={zIndex + 1}
          />
          {/* Butt caps: Google turns every round-capped dash into a dot. */}
          <Polyline
            coordinates={coordinates}
            strokeColor={color}
            strokeWidth={WIDTH.estCore}
            lineCap="butt"
            lineJoin="round"
            lineDashPattern={DASH_PATTERN}
            zIndex={zIndex + 2}
          />
        </>
      );
    }
    return (
      <Polyline
        coordinates={coordinates}
        strokeColor={gapColor}
        strokeWidth={WIDTH.dot}
        lineCap="round"
        lineJoin="round"
        lineDashPattern={DOT_PATTERN}
        zIndex={zIndex + 2}
      />
    );
  },
);
Run.displayName = 'PathRun';
