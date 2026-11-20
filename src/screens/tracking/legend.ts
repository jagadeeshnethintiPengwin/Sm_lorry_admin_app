import { FLEET_TONE, SOURCE_META } from '@utils/liveFleet';
import { LINE_COLOURS, STOP_COLOURS } from '@utils/mapGraphics';

import { REPLAY_PALETTE } from './helpers';
import type { TrackingView } from './types';

/**
 * The live map's legend — the pure part: which keys each picture needs.
 *
 * The web panel shows a key only for what is on the map. A line has exactly
 * two keys — "Completed" and "To complete" (the latter only while a trip
 * still has road ahead) — and the rest are the trucks, the feed badges and the
 * pins (stops, halts). Drawn by `MapControls`.
 */

export type LegendEntry = {
  label: string;
  /** A truck (the vehicles), a dot (a badge or a pin), or a line swatch. */
  shape: 'truck' | 'badge' | 'line' | 'pin';
  color: string;
};

/* The trucks' colours — the status badges' own, so the map and lists agree. */
const moving: LegendEntry = {
  label: FLEET_TONE.moving.legend,
  shape: 'truck',
  color: FLEET_TONE.moving.color,
};
const idling: LegendEntry = {
  label: FLEET_TONE.idling.legend,
  shape: 'truck',
  color: FLEET_TONE.idling.color,
};
const parked: LegendEntry = {
  label: FLEET_TONE.parked.legend,
  shape: 'truck',
  color: FLEET_TONE.parked.color,
};
const noSignal: LegendEntry = {
  label: FLEET_TONE.no_signal.legend,
  shape: 'truck',
  color: FLEET_TONE.no_signal.color,
};
/* The line's only two colours: where the lorry has driven, and the road ahead. */
const completed: LegendEntry = {
  label: 'Completed',
  shape: 'line',
  color: LINE_COLOURS.completed,
};
const toComplete: LegendEntry = {
  label: 'To complete',
  shape: 'line',
  color: LINE_COLOURS.toComplete,
};
const lorryGps: LegendEntry = {
  label: 'Tracked · Lorry GPS',
  shape: 'badge',
  color: SOURCE_META.tracker.color,
};
const driverMobile: LegendEntry = {
  label: 'Tracked · Driver mobile',
  shape: 'badge',
  color: SOURCE_META.app.color,
};
const halt: LegendEntry = { label: 'Halt', shape: 'pin', color: STOP_COLOURS.done };
const haltLive: LegendEntry = {
  label: 'Halt · still there',
  shape: 'pin',
  color: STOP_COLOURS.ongoing,
};

/**
 * The fixed key for each view, drawn from the same tables the markers are —
 * what the map can show before anything is picked.
 */
export const LEGENDS: Record<TrackingView, LegendEntry[]> = {
  trips: [moving, idling, parked, noSignal, completed, toComplete, lorryGps, driverMobile],
  units: [
    moving,
    idling,
    parked,
    noSignal,
    lorryGps,
    {
      label: 'Last known position',
      shape: 'badge',
      color: SOURCE_META['last-known'].color,
    },
    // The day's trail is completed; a unit on a trip also has road to complete.
    completed,
    toComplete,
    { label: 'Stop', shape: 'pin', color: STOP_COLOURS.done },
    { label: 'Stop · still there', shape: 'pin', color: STOP_COLOURS.ongoing },
  ],
  replay: [
    moving,
    idling,
    parked,
    {
      label: 'Recorded trail · one colour per lorry',
      shape: 'line',
      color: REPLAY_PALETTE[0],
    },
  ],
};

/** The single-trip screen: the fleet key, plus the halts it pins. */
export const TRIP_LEGEND: LegendEntry[] = [...LEGENDS.trips, halt, haltLive];

/** What a route history on the map has — each key shows only when it does. */
export type HistoryLegendFacts = {
  /** The planned road from the lorry to the drop is drawn — the trip still runs. */
  toComplete: boolean;
  /** Numbered stops. */
  stops: boolean;
};

/**
 * The legend while a route history is drawn — the web panel's
 * `HISTORY_LEGEND`: the line (completed, then to complete when there is road
 * ahead), then the stop pins.
 */
export function historyLegend(facts: HistoryLegendFacts): LegendEntry[] {
  const list: LegendEntry[] = [completed];
  if (facts.toComplete) {
    list.push(toComplete);
  }
  if (facts.stops) {
    list.push({ label: 'Stop', shape: 'pin', color: STOP_COLOURS.done });
  }
  return list;
}

/** What "Trips on the road" has on the map besides the trucks. */
export type TripsLegendFacts = {
  /** The picked trip's line has a completed part. */
  completed: boolean;
  /** …and road still to complete (the planned road, or the leg of a trip with none stored). */
  toComplete: boolean;
  /** The picked trip's halts are pinned. */
  halts: boolean;
  /** One of them is still going on. */
  haltLive: boolean;
};

/**
 * "Trips on the road": the trucks, the line as drawn (completed, to
 * complete), the feed badges, and the halt pins only while there are halts —
 * the web panel's `LEGEND` and its filters.
 */
export function tripsLegend(facts: TripsLegendFacts): LegendEntry[] {
  const list: LegendEntry[] = [moving, idling, parked, noSignal];
  if (facts.completed) {
    list.push(completed);
  }
  if (facts.toComplete) {
    list.push(toComplete);
  }
  list.push(lorryGps, driverMobile);
  if (facts.halts) {
    list.push(halt);
    if (facts.haltLive) {
      list.push(haltLive);
    }
  }
  return list;
}

/**
 * The legend facts of a drawn route history: whether the planned road still
 * to complete is drawn with it (a trip still running), and how many stops.
 */
export function historyFacts(roadAhead: boolean, stops: number): HistoryLegendFacts {
  return { toComplete: roadAhead, stops: stops > 0 };
}
