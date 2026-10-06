import { FLEET_TONE, SOURCE_META } from '@utils/liveFleet';
import {
  GAP_GREY,
  PATH_BLUE,
  ROUTE_LINE_COLOURS,
  STOP_COLOURS,
} from '@utils/mapGraphics';

import { REPLAY_PALETTE, UNIT_TRAIL_COLOUR } from './helpers';
import type { TrackingView } from './types';

/**
 * The live map's legend — the pure part: which keys each picture needs.
 *
 * The web panel shows a key only for what is on the map: the route-history
 * keys (driven, road estimated, no signal, planned road, stop) each only when
 * the history has that, the halt key only while a trip's halts are pinned,
 * the gold route line only when a trip has no road of its own. Drawn by
 * `MapControls`.
 */

export type LegendEntry = {
  label: string;
  /**
   * A truck (the vehicles), a dot (a badge or a pin), a line swatch, a row of
   * dots (a stretch with no GPS), or a dashed line (road guessed across one).
   */
  shape: 'truck' | 'badge' | 'line' | 'pin' | 'dots' | 'dashes';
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
/* A picked trip's planned road: driven, then still to go. */
const routeCovered: LegendEntry = {
  label: 'Route · covered',
  shape: 'line',
  color: ROUTE_LINE_COLOURS.completed,
};
const routeRemaining: LegendEntry = {
  label: 'Route · remaining',
  shape: 'line',
  color: ROUTE_LINE_COLOURS.remaining,
};
/* A trip with no stored road: the gold leg between its ends. */
const routeLine: LegendEntry = { label: 'Route line', shape: 'line', color: '#f5a623' };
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
/* A recorded path across a silence no road was found for — grey dots. */
const noGps: LegendEntry = { label: 'No GPS signal', shape: 'dots', color: GAP_GREY };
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
  trips: [moving, idling, parked, noSignal, routeCovered, routeRemaining, lorryGps, driverMobile],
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
    { label: "Day's trail", shape: 'line', color: UNIT_TRAIL_COLOUR },
    noGps,
    // A unit whose lorry is on a trip also draws that trip's road.
    routeCovered,
    routeRemaining,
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
    noGps,
  ],
};

/** The single-trip screen: the fleet key, plus the halts it pins. */
export const TRIP_LEGEND: LegendEntry[] = [...LEGENDS.trips, halt, haltLive];

/** What a route history on the map has — each key shows only when it does. */
export type HistoryLegendFacts = {
  /** Road guessed across a GPS silence (`est` points) — dashed. */
  est: boolean;
  /** Holes no road was found for (`breaks`) — grey dots. */
  holes: boolean;
  /** The trip's planned road, faded underneath. */
  road: boolean;
  /** Numbered stops. */
  stops: boolean;
};

/**
 * The legend while a route history is drawn — the web panel's
 * `HISTORY_LEGEND`, the lines then the pins, each only when present.
 */
export function historyLegend(facts: HistoryLegendFacts): LegendEntry[] {
  const list: LegendEntry[] = [{ label: 'Driven', shape: 'line', color: PATH_BLUE }];
  if (facts.est) {
    list.push({ label: 'No GPS · road estimated', shape: 'dashes', color: PATH_BLUE });
  }
  if (facts.holes) {
    list.push(noGps);
  }
  if (facts.road) {
    list.push({ label: 'Planned road', shape: 'line', color: ROUTE_LINE_COLOURS.muted });
  }
  if (facts.stops) {
    list.push({ label: 'Stop', shape: 'pin', color: STOP_COLOURS.done });
  }
  return list;
}

/** What "Trips on the road" has on the map besides the trucks. */
export type TripsLegendFacts = {
  /** The picked trip's road in two colours. */
  split: boolean;
  /** The gold leg, for a trip with no stored road. */
  leg: boolean;
  /** The picked trip's halts are pinned. */
  halts: boolean;
  /** One of them is still going on. */
  haltLive: boolean;
};

/**
 * "Trips on the road": the trucks, the road as drawn (two colours, or the
 * gold leg), the feed badges, and the halt pins only while there are halts —
 * the web panel's `LEGEND` and its filters.
 */
export function tripsLegend(facts: TripsLegendFacts): LegendEntry[] {
  const list: LegendEntry[] = [moving, idling, parked, noSignal];
  if (facts.split) {
    list.push(routeCovered, routeRemaining);
  }
  if (facts.leg) {
    list.push(routeLine);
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

/** The legend facts of a drawn route history. */
export function historyFacts(
  history: { path: ReadonlyArray<{ est?: boolean }>; breaks: readonly number[] },
  road: boolean,
  stops: number,
): HistoryLegendFacts {
  return {
    est: history.path.some(p => p.est),
    holes: history.breaks.length > 0,
    road,
    stops: stops > 0,
  };
}
