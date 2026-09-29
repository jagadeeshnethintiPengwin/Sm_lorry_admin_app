import type React from 'react';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import type {
  FleetMapHandle,
  FleetVehicle,
  MapLine,
  MapPin,
} from '@components/common/FleetMap';
import type { LatLng } from '@components/common/TripMap';
import type { RootStackParamList } from '@navigation/types';
import type { RouteSplit } from '@utils/routeSplit';

import type { SheetSnap } from './BottomSheet';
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
  lines: MapLine[];
  /** A trip's planned road in two colours — the picked trip's, if any. */
  route?: RouteSplit | null;
  pins: MapPin[];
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
