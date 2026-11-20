import type React from 'react';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import type {
  FleetMapHandle,
  FleetVehicle,
  MapLine,
  MapPath,
  MapPin,
} from '@components/common/FleetMap';
import type { LatLng } from '@components/common/TripMap';
import type { RootStackParamList } from '@navigation/types';
import type { MapSignalPoint, MapSignals } from '@utils/gpsSignals';
import type { TwoToneLine } from '@utils/routeSplit';

import type { SheetSnap } from './BottomSheet';
import type { LegendEntry } from './legend';
import type { LiveState } from './TopBar';

/**
 * The contract between the Live Tracking screen and its three views.
 *
 * The screen owns the one map, the floating chrome and the sheet; each view
 * (on the road, GPS units, replay) owns its data and says what goes in them.
 * All three stay mounted, so switching views keeps each one's filters and
 * selection — only the active one talks to the network.
 */
export type TrackingContext = {
  /** The screen is focused and this is the view on show. */
  active: boolean;
  mapRef: React.RefObject<FleetMapHandle | null>;
  setSnap: (snap: SheetSnap) => void;
  navigation: NativeStackNavigationProp<RootStackParamList>;
};

export type TrackingViewModel = {
  subtitle: string;
  live: LiveState;

  markers: FleetVehicle[];
  /** Planned roads — a picked trip's directions line when it has no stored road. */
  lines: MapLine[];
  /** Recorded paths — the replay's trails, one per lorry. */
  paths?: MapPath[];
  /**
   * The picked trip's or unit's line in its two colours (`twoToneLine`):
   * completed — the route history / the day's trail, or the planned road up
   * to the lorry — and to complete, the planned road from the lorry to the
   * drop while the trip runs.
   */
  twoTone?: TwoToneLine | null;
  pins: MapPin[];
  /** A stop or halt pin tapped — the view opens its card. Absent: a tap names the pin. */
  onPinPress?: (pin: MapPin) => void;
  /** The pin whose card is open — ringed on the map. */
  highlightedPinId?: string | null;
  /**
   * A stop picked (pin, list or strip): the screen keeps it in the middle of
   * the map left above its card, re-aimed once the card has been measured.
   * A new `key` per pick, so picking the same stop again flies back to it.
   */
  focusStop?: { key: string; position: LatLng } | null;
  /**
   * A drawn route history's GPS points while the optional "Show GPS points"
   * diagnostic is on (off by default) — a dot per fix, nothing else.
   */
  signals?: MapSignals | null;
  /** The dot whose card is open — ringed on the map. */
  pickedSignal?: MapSignalPoint | null;
  /** A tap on the map while dots are drawn: the dot hit, or null for none. */
  onSignalPress?: (point: MapSignalPoint | null) => void;
  /**
   * A GPS dot picked: the screen keeps it in the middle of the map left above
   * its card, without zooming — re-aimed once the card has been measured. A
   * new `key` per pick.
   */
  focusPoint?: { key: string; position: LatLng } | null;
  /** The key to what this view has drawn; the view's fixed legend when absent. */
  legend?: LegendEntry[];
  /** Re-frames the map when it changes; null leaves the camera alone. */
  fitKey: string | null;
  fitCoordinates?: LatLng[];
  /** What "fit all" frames. */
  allCoordinates: LatLng[];
  selectedId: string | null;
  onSelectMarker: (id: string) => void;

  /** Floated under the top bar; null to keep the map clear. */
  topExtras: React.ReactNode | null;
  sheetHeader: React.ReactNode;
  sheetBody: React.ReactNode;
  /** Floated above the peeking sheet: the picked vehicle, or the player. */
  card: React.ReactNode | null;

  refreshing: boolean;
  onRefresh: () => void;
  /** Android back: undo the view's own state first. True when handled. */
  onBack: () => boolean;
  /** The office dragged the map — stop following. */
  onUserGesture: () => void;
};
