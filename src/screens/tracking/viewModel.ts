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
import type { RouteSplit } from '@utils/routeSplit';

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
  /** Recorded paths — a unit's day, the replay's trails. */
  paths?: MapPath[];
  /** A trip's planned road in two colours — the picked trip's, if any. */
  route?: RouteSplit | null;
  /** That road stepped back — faded under a route history drawn over it. */
  routeMuted?: boolean;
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
