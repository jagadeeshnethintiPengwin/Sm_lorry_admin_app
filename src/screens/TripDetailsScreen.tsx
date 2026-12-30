import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { LayoutChangeEvent, ScrollViewInstance } from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import {
  SafeAreaProvider,
  initialWindowMetrics,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import {
  CommonActions,
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  BlinkDot,
  Button,
  Card,
  ConfirmDialog,
  ContactPersonRow,
  Content,
  CustomerCard,
  DeliveryProblemBanner,
  DeliveryReportCard,
  DeliveryReportSummary,
  ReportConversationCard,
  DriverGeoMap,
  FleetPapers,
  Footer,
  HaltUpdates,
  Icon,
  IconWell,
  Input,
  ListState,
  RadialGlow,
  Screen,
  Toast,
  TRACKING_LABEL,
  TRACKING_SOURCES,
  TrackingEditChip,
  TrackingSourceSheet,
  SimHealthCard,
  asTrackingSource,
  bookedForOf,
  canChangeTracking,
  prettyMobile,
  samePerson,
} from '@components/index';
import { alpha, gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { IconName } from '@components/common/Icon';
import type { ConfirmTone } from '@components/modals/ConfirmDialog';
import type { RootStackParamList } from '@navigation/types';
import { TripDocumentsSection } from '@components/cards/TripDocuments';
import {
  documentService,
  driverService,
  tripService,
  vehicleService,
  type AdminDocument,
  type Halt,
  type SimStatus,
  type TrackingSource,
  type TripDocumentRequest,
  type TripFinance,
} from '@services/fleet.service';
import {
  exportTripExcel,
  exportTripInvoice,
  exportTripPdf,
  exportTripPod,
  exportTripScan,
} from '@services/tripReport.service';
import { directionsService, type RoadRoute } from '@services/directions.service';
import { openExternalUrl } from '@utils/openExternalUrl';
import {
  lastSeenOf,
  noSignalNote,
  quietFeedLine,
  signalOf,
  trackingFixOf,
  truckOf,
} from '@utils/liveFleet';
import { QuietNotice } from './tracking/ui';
import { DriverAppCard } from '@components/fleet/DriverAppStatus';
import { TripGpsSignals } from '@components/fleet/GpsSignalsPanel';
import { arrivalLabel, distanceOf, kmProgress } from '@utils/distance';
import { tripStatusLabel } from '@utils/tripPhase';
import { deliveryReportOf } from '@utils/deliveryReport';
import { scrollTargetY } from '@utils/scrollTarget';
import {
  problemMarkOf,
  showsConversation,
  threadResolution,
  tripResolution,
} from '@utils/reportReplies';
import {
  canManageTripDocuments,
  paperTrailOf,
  tripDocumentsOf,
  type TripDocumentRow,
} from '@utils/tripDocuments';
import { useApi } from '@hooks/useApi';
import { CompletionReviewSheet } from '@components/trips/CompletionReviewSheet';
import { EditTripLocationsSheet } from '@components/trips/EditTripLocationsSheet';
import {
  CancelledBanner,
  EmergencyBanner,
  ReplacementBanner,
} from '@components/trips/TripAlerts';
import { HaltWatchRow, RouteWatchCard } from '@components/trips/TripWatch';
import { OfficeRequestsCard } from '@components/trips/OfficeRequestsCard';
import { TripFactsCard } from '@components/trips/TripFactsCard';
import { BookingChangeHistory } from '@components/bookings/BookingChangeHistory';
import { bookingKeyOfTrip } from '@utils/bookingEdit';
import { useFleetHaltMinutes } from '@components/inputs/HaltAlertsPicker';
import { tripOpsService } from '@services/tripOps.service';
import {
  activeEmergency,
  canTrackLive,
  deviationOf,
  isLiveTrip,
  outstandingReplacement,
  replacementNeedOf,
  shouldAskAboutDeviation,
} from '@utils/tripAlerts';
import { cancelReasonOf } from '@utils/tripFacts';
import {
  canEditTripLocations,
  customerIdOf,
  loadAboard,
} from '@utils/tripLocations';
import { useReportThread } from '@hooks/useReportThread';
import { useRouteSplit } from '@hooks/useTripRoute';

/** How often a trip on the road is re-read while this screen is on show. */
const IN_TRANSIT_REFRESH_MS = 30_000;

/**
 * Screen 19 — Trip Details.
 *
 *   navy hero (#TR-2026-8836, IN TRANSIT chip, route, 21% rail + ETA) ·
 *   DRIVER & VEHICLE card with a dashed divider and GPS freshness, and the
 *   LIVE TRACKING row (Edit while the trip is on the road) ·
 *   CUSTOMER card (the full record, call / WhatsApp, Full details) ·
 *   DRIVER & VEHICLE PAPERS — the licence and RC / INS / FIT / PUC with
 *   Issued · Valid till, each half opening its record ·
 *   DOCUMENTS · 5 as a 2-up grid · Timeline / Track Live footer
 */
/** A pending decision or outcome shown by the dialog at the foot of the screen. */
type Dialog = {
  tone: ConfirmTone;
  icon: IconName;
  title: string;
  message: string;
  confirmLabel: string;
  /** Only a decision offers a way out; a result or failure just closes. */
  cancelLabel?: string;
  onConfirm: () => void;
};

/**
 * How a document request's state reads — asked and waiting, answered with a
 * file, or withdrawn by the office before anyone answered it.
 */
const REQUEST_STATUS: Record<
  TripDocumentRequest['status'],
  { label: string; icon: IconName; bg: string; color: string }
> = {
  PENDING: { label: 'Pending', icon: 'clock', bg: palette.goldSoft, color: palette.goldText },
  FULFILLED: { label: 'Received', icon: 'file-check', bg: palette.greenTint, color: palette.green },
  CANCELLED: { label: 'Withdrawn', icon: 'x', bg: palette.gray200, color: palette.slate500 },
};

/** `2026-09-26T05:12:00Z` -> `26 Sep, 10:42 am`, or blank when unreadable. */
function formatWhen(iso: string | null | undefined): string {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime())
    ? at.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';
}

/**
 * One line of the completion checklist — a numbered disc that turns into a
 * green tick once that party has signed off, what they did, and whatever the
 * office can do about it underneath.
 */
const CompletionStep: React.FC<{
  n: number;
  done: boolean;
  title: string;
  detail?: string;
  note?: string | null;
  /** Hairline above — every step after the first. */
  divided?: boolean;
  children?: React.ReactNode;
}> = ({ n, done, title, detail, note, divided, children }) => (
  <View style={[stepStyles.row, divided && stepStyles.divided]}>
    <View style={[stepStyles.disc, done && stepStyles.discDone]}>
      {done ? (
        <Icon name="check" size={12} color={palette.white} strokeWidth={3} />
      ) : (
        <Text style={stepStyles.discText}>{n}</Text>
      )}
    </View>
    <View style={stepStyles.body}>
      <Text style={[stepStyles.title, done && stepStyles.titleDone]}>
        {title}
      </Text>
      {detail ? <Text style={stepStyles.detail}>{detail}</Text> : null}
      {note ? <Text style={stepStyles.note}>{note}</Text> : null}
      {children}
    </View>
  </View>
);

const stepStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  divided: {
    marginTop: s(10),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  disc: {
    width: s(22),
    height: s(22),
    borderRadius: radius.full,
    backgroundColor: palette.gray200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discDone: { backgroundColor: palette.green },
  discText: font(10, '800', { color: palette.slate500 }),
  body: { flex: 1, minWidth: 0, marginLeft: s(10) },
  title: font(11, '800', { color: palette.navy }),
  titleDone: { color: palette.green },
  detail: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(2),
  },
  note: {
    ...font(9, '600', { color: palette.slate700, lineHeight: 1.4 }),
    marginTop: s(3),
  },
});

/**
 * A small link that scrolls the screen down to one of its own sections — the
 * replies to the customer, when there is no report summary to carry it.
 */
const JumpLink: React.FC<{
  icon: IconName;
  label: string;
  onPress: () => void;
}> = ({ icon, label, onPress }) => (
  <Pressable
    onPress={onPress}
    hitSlop={8}
    accessibilityRole="button"
    accessibilityLabel={label}
    style={({ pressed }) => [jumpStyles.link, pressed && jumpStyles.pressed]}
  >
    <Icon name={icon} size={11} color={palette.navy} strokeWidth={2.4} />
    <Text style={jumpStyles.text}>{label}</Text>
    <Icon name="chevron-right" size={11} color={palette.navy} strokeWidth={2.6} />
  </Pressable>
);

const jumpStyles = StyleSheet.create({
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(6),
  },
  text: {
    ...font(9.5, '800', { color: palette.navy }),
    marginHorizontal: s(3),
    textDecorationLine: 'underline',
  },
  pressed: { opacity: 0.7 },
});

export const TripDetailsScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'TripDetails'>>();
  const { tripId, focus, saved } = route.params;

  /*
   * The trip this screen was opened for.
   *
   * It loaded nothing at all. Every value below — the reference, the status,
   * both cities, the progress rail, the driver, the lorry and the customer —
   * was written into the markup, so opening any trip in the fleet showed
   * `#TR-2026-8836 · Ramesh Kumar · AP 31 XX 1234 · Sri Sai Traders`. An
   * operator checking on a consignment was reading somebody else's, every
   * time, and the screen gave no sign of it.
   *
   * One request carries all of it: the trip, its booking, the vehicle, the
   * driver and the customer.
   */
  const { data, loading, refreshing, error, refetch } = useApi(
    () => tripService.get(tripId),
    [tripId],
    { cacheKey: 'trip' },
  );

  const trip = (data ?? null) as Record<string, any> | null;
  const booking = trip?.booking;
  /*
   * The booking behind the trip, for Edit booking details and its change
   * history. Coming back from the edit re-reads this screen on focus, so the
   * route, the load and the history all show the save.
   */
  const bookingKey = bookingKeyOfTrip(trip);
  const editBooking = useCallback(() => {
    if (bookingKey) {
      navigation.navigate('EditBooking', { bookingId: bookingKey });
    }
  }, [navigation, bookingKey]);
  const driverName: string = trip?.driver?.user?.name ?? '—';
  const driverMobile: string = trip?.driver?.user?.mobile ?? '';
  const registration: string = trip?.vehicle?.registration ?? '—';
  const vehicleType: string = trip?.vehicle?.type ?? '';

  /*
   * The pair's papers, read from their own records.
   *
   * The trip joins the vehicle's columns and the driver's name and number —
   * no documents — so the licence and the truck's RC / INS / FIT / PUC, with
   * their dates, come from `/drivers/:id` and `/vehicles/:id`.
   */
  const tripDriverId = String(trip?.driverId ?? trip?.driver?.id ?? '');
  const tripVehicleId = String(trip?.vehicleId ?? trip?.vehicle?.id ?? '');
  const driverRecord = useApi(
    () =>
      tripDriverId ? driverService.get(tripDriverId) : Promise.resolve(null),
    [tripDriverId],
  );
  const vehicleRecord = useApi(
    () =>
      tripVehicleId ? vehicleService.get(tripVehicleId) : Promise.resolve(null),
    [tripVehicleId],
  );

  /*
   * The lorry and its driver on one map.
   *
   * The live fix comes from the fleet board; while the trip runs both sit at
   * that one point (the driver rides in the cab), spread side by side. A trip
   * that is not live carries no fix, so the map reads "not reported" instead of
   * guessing a spot.
   */
  const live = useApi(() => tripService.live(), []);
  const liveRow = useMemo(
    () => (live.data ?? []).find(t => t.tripId === tripId) ?? null,
    [live.data, tripId],
  );
  /*
   * The trip's own tracking read: its halts and route split below, and the
   * last known spot when the board has none for it (a server before the
   * contract dropped a stale point from the board but kept it here).
   */
  const trackingApi = useApi(() => tripService.tracking(tripId), [tripId]);
  const feed = trackingFixOf(trackingApi.data);
  const liveLoc =
    liveRow?.location ?? (liveRow && feed.fix ? { lat: feed.fix.lat, lng: feed.fix.lng } : null);
  /*
   * Gone quiet: the lorry stays on the map at its last known spot, greyed
   * and labelled with when it was last heard from, and the section says whose
   * feed to chase — never an empty map or a "live" truck that is not.
   */
  const liveSignal = liveRow ? signalOf(liveRow) : 'none';
  const lastSeenAt = (liveRow ? lastSeenOf(liveRow) : null) ?? feed.at;
  const quietSource = liveRow?.source ?? feed.source;
  // The truck coloured, turned and badged by the board row, as on Live Tracking.
  const geoVehicle =
    liveLoc && registration && registration !== '—'
      ? {
          position: { latitude: liveLoc.lat, longitude: liveLoc.lng },
          reg: registration,
          ...truckOf(liveRow),
          note: liveSignal === 'stale' ? noSignalNote(lastSeenAt) : null,
        }
      : null;
  const geoDriver =
    liveLoc && driverName && driverName !== '—'
      ? {
          position: { latitude: liveLoc.lat, longitude: liveLoc.lng },
          name: driverName,
          onTrip: true,
        }
      : null;

  /*
   * The whole journey on the map, not just the live fix.
   *
   * Pickup and drop are nullable — a booking typed in over the phone has no
   * autocomplete behind it and so no coordinate — so the trip map is drawn only
   * when both ends are known; otherwise the driver/vehicle map stands in. When
   * they are known the map draws the pickup→drop line, a pin at each end, a
   * pause pin at every halt, and the lorry (with its driver) where it last
   * reported.
   */
  // Memoised on the raw coordinates so the object identity is stable across
  // renders — the map props and the export callback both depend on it.
  const pickupCoord = useMemo(
    () =>
      booking?.pickupLat != null && booking?.pickupLng != null
        ? {
            latitude: Number(booking.pickupLat),
            longitude: Number(booking.pickupLng),
          }
        : null,
    [booking?.pickupLat, booking?.pickupLng],
  );
  const dropCoord = useMemo(
    () =>
      booking?.dropLat != null && booking?.dropLng != null
        ? {
            latitude: Number(booking.dropLat),
            longitude: Number(booking.dropLng),
          }
        : null,
    [booking?.dropLat, booking?.dropLng],
  );
  /*
   * Where the lorry stopped for too long along the way — the same halt log the
   * Live Track screen shows, so a delivered trip still carries its stops. The
   * tracking endpoint rolls consecutive still fixes into halts; absent or empty
   * means the section self-hides.
   */
  const halts: Halt[] = useMemo(
    () =>
      Array.isArray(trackingApi.data?.halts) ? trackingApi.data.halts : [],
    [trackingApi.data],
  );

  /*
   * The trip's planned road in two colours — dark blue where the lorry has been,
   * navy where it still has to go. The road is read once per trip; the split
   * comes from the tracking read (snapped to the lorry's fix), else the trip
   * record's own marker (by distance covered). `null` = the trip has no stored
   * road, and the map keeps the directions line below.
   */
  const { split: routeSplit } = useRouteSplit(
    tripId,
    trackingApi.data?.routeProgress,
    trip?.routeProgress,
  );
  const needRoad = routeSplit === null;

  /*
   * The real road between pickup and drop, so the line follows the carriageway
   * rather than cutting across country as a straight pickup→drop segment —
   * for a trip with no stored planned road (looked up only then).
   *
   * Fetched once per leg — the route between two fixed addresses does not change
   * while the lorry drives it — by keying the effect on the two endpoints as
   * strings, not on the object identities that change every render. On failure
   * or an unconfigured key `road()` answers null and the map falls back to the
   * straight line, which is a worse picture but still a true one.
   */
  const [road, setRoad] = useState<RoadRoute | null>(null);
  const pickupKey = pickupCoord
    ? `${pickupCoord.latitude},${pickupCoord.longitude}`
    : '';
  const dropKey = dropCoord
    ? `${dropCoord.latitude},${dropCoord.longitude}`
    : '';

  useEffect(() => {
    if (!needRoad || !pickupKey || !dropKey) {
      setRoad(null);
      return;
    }
    let alive = true;
    const [plat, plng] = pickupKey.split(',').map(Number);
    const [dlat, dlng] = dropKey.split(',').map(Number);
    directionsService
      .road(
        { latitude: plat, longitude: plng },
        { latitude: dlat, longitude: dlng },
      )
      .then(found => {
        if (alive) {
          setRoad(found);
        }
      })
      .catch(() => {
        // `road()` already answers null on failure; the map draws straight.
      });
    return () => {
      alive = false;
    };
  }, [needRoad, pickupKey, dropKey]);
  // The whole Customer row plus its `user { name, mobile }` — the card reads it.
  const customer = booking?.customer;
  // The name as the customer is known, without the placeholder — for sentences.
  const knownCustomer: string | undefined =
    customer?.company || customer?.user?.name || undefined;

  // The route, with the full street address the driver actually needs on the
  // road — the booking carries a short place ("Kondapur") and a fuller address.
  const pickupPlace: string = String(booking?.pickupPlace ?? '—');
  const dropPlace: string = String(booking?.dropPlace ?? '—');
  const pickupAddress: string = booking?.pickupAddress
    ? String(booking.pickupAddress)
    : '';
  const dropAddress: string = booking?.dropAddress
    ? String(booking.dropAddress)
    : '';

  /*
   * Every document filed against this consignment — the trip's own papers
   * (pickup photos, e-way bill, invoice, LR, proof of delivery…) and the
   * customer's booking-time scans — once each, the e-way bill and invoice
   * first.
   *
   * Read from `GET /documents?tripId=`, which answers both sets with each
   * row's `tripId`: the trip record itself carries no documents on the
   * current server, so the list used to read empty. Anything an older server
   * still embeds on the trip or its booking is merged in. A paper carrying
   * this trip's id is the trip's own, and the office can change it.
   */
  const docTripId = String(trip?.id ?? '');
  const docList = useApi<AdminDocument[]>(
    () =>
      docTripId
        ? documentService.list({ tripId: docTripId, limit: 100 })
        : Promise.resolve([]),
    [docTripId],
  );
  const documents = useMemo(
    () =>
      tripDocumentsOf({
        tripId: docTripId || tripId,
        listed: docList.data,
        tripDocuments: trip?.documents,
        bookingDocuments: booking?.documents,
      }),
    [docTripId, tripId, docList.data, trip?.documents, booking?.documents],
  );

  /*
   * The trip's money, read for the downloadable report.
   *
   * The card lower down opens the full Payments & Revenue screen; the report
   * needs the same figures inline. A failure here degrades to `null` — the
   * report is still produced, it simply falls back to the booking's fare
   * estimate — so a locked-down finance surface never blocks the download.
   */
  const finance = useApi<TripFinance>(() => tripService.finance(tripId), [tripId]);

  /*
   * Papers asked for on this trip — of the customer by the office or the
   * driver, or of the office by the driver — newest first. `useApi` re-reads
   * it whenever this screen regains focus (its own `useFocusEffect`), so
   * coming back from Request Documents shows the rows just sent.
   */
  const {
    data: requestData,
    loading: requestsLoading,
    error: requestsError,
    refetch: refetchRequests,
  } = useApi(() => tripService.documentRequestHistory(tripId), [tripId]);
  const docRequests: TripDocumentRequest[] = requestData ?? [];
  const [withdrawing, setWithdrawing] = useState<string | null>(null);

  const [openingDoc, setOpeningDoc] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  type ExportKind = 'excel' | 'pdf' | 'invoice' | 'pod';
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  const [fullMap, setFullMap] = useState(false);
  const closeDialog = useCallback(() => setDialog(null), []);
  const closeFullMap = useCallback(() => setFullMap(false), []);

  /**
   * Builds the trip report and hands it to the OS share sheet — an `.xlsx` the
   * office can file, or a `.pdf` that embeds the delivery photos and scans. The
   * heavy work runs in the service; here we only disable the buttons while it
   * runs and surface a failure through the same dialog the rest of the screen
   * uses. A dismissed share sheet is not a failure and is swallowed downstream.
   */
  const runExport = useCallback(
    async (kind: ExportKind) => {
      if (!trip) {
        return;
      }
      setExporting(kind);
      try {
        if (kind === 'invoice') {
          await exportTripInvoice(trip);
        } else if (kind === 'pod') {
          await exportTripPod(trip);
        } else {
          const build = kind === 'excel' ? exportTripExcel : exportTripPdf;
          // Halts and the pickup/drop coordinates travel with the trip so the
          // report can draw the route map and list the stops, like the web admin.
          await build(trip, finance.data ?? null, documents, {
            halts,
            pickup: pickupCoord,
            drop: dropCoord,
          });
        }
      } catch (failure) {
        setDialog({
          tone: 'danger',
          icon: 'alert-circle',
          title:
            kind === 'pod'
              ? 'Could not open the proof of delivery'
              : kind === 'invoice'
                ? 'Could not download the invoice'
                : 'Could not create the report',
          message:
            failure instanceof Error && failure.message
              ? failure.message
              : 'The document could not be downloaded. Try again.',
          confirmLabel: 'Close',
          onConfirm: () => setDialog(null),
        });
      } finally {
        setExporting(null);
      }
    },
    [trip, finance.data, documents, halts, pickupCoord, dropCoord],
  );

  /**
   * Opens one submitted document — the file itself, through a signed link, in
   * the device's own viewer. Deliberately not a jump to another screen: the
   * office wants to see the scan the driver or customer actually filed.
   */
  const viewDocument = useCallback(async (id: string, signedUrl?: string) => {
    setOpeningDoc(id);
    try {
      // A link already signed by the API is opened as given; otherwise one
      // is asked for.
      await openExternalUrl(signedUrl ?? (await documentService.downloadUrl(id)));
    } catch (failure) {
      setDialog({
        tone: 'danger',
        icon: 'alert-circle',
        title: 'Could not open it',
        message:
          failure instanceof Error
            ? failure.message
            : 'That document is not available.',
        confirmLabel: 'Close',
        onConfirm: () => setDialog(null),
      });
    } finally {
      setOpeningDoc(null);
    }
  }, []);

  const viewTripDocument = useCallback(
    (doc: TripDocumentRow) => viewDocument(doc.id),
    [viewDocument],
  );

  /**
   * Downloads one filed paper as a PDF — the per-document Download the web
   * panel offers. The server returns a stored PDF as-is or wraps an image scan
   * onto a page, and the file lands in Downloads (Android) / Files (iOS). A
   * failure is shown through the same dialog the rest of the screen uses.
   */
  const [downloadingDoc, setDownloadingDoc] = useState<string | null>(null);
  const downloadTripDocument = useCallback(
    async (doc: TripDocumentRow) => {
      if (!trip) {
        return;
      }
      setDownloadingDoc(doc.id);
      try {
        await exportTripScan(trip, doc.id, doc.name);
      } catch (failure) {
        setDialog({
          tone: 'danger',
          icon: 'alert-circle',
          title: 'Could not download it',
          message:
            failure instanceof Error && failure.message
              ? failure.message
              : 'That document could not be downloaded. Try again.',
          confirmLabel: 'Close',
          onConfirm: () => setDialog(null),
        });
      } finally {
        setDownloadingDoc(null);
      }
    },
    [trip],
  );

  /*
   * The trip's paperwork can be managed on every trip — completed and
   * cancelled ones included, the same as the web panel. Once delivered, the server records every change
   * on the timeline with who made it, and the section says so.
   */
  const manageDocuments = canManageTripDocuments(trip);
  const documentTrail = paperTrailOf(trip);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  /*
   * Edit Booking's confirmation, handed back on this route — "Booking #SMB214
   * updated — Drop. The customer and driver have been told." — said in the
   * toast for seven seconds, as the web panel's notice under the Route card
   * is, then taken off the route so the same words can come back next time.
   */
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const routeKey = route.key;
  useEffect(() => {
    if (!saved) {
      return;
    }
    setSavedToast(saved);
    setToast(saved);
    navigation.dispatch({ ...CommonActions.setParams({ saved: undefined }), source: routeKey });
  }, [saved, navigation, routeKey]);
  const refetchDocuments = docList.refetch;
  // After an add / replace / rename / re-type / delete: re-read the papers,
  // and the trip too — its timeline has the change on it once delivered.
  const onDocumentsChanged = useCallback(
    (message: string) => {
      setToast(message);
      refetchDocuments();
      refetch();
    },
    [refetchDocuments, refetch],
  );

  /*
   * Planned, covered, percent and ETA as the server worked them out, rather
   * than a percent rounded here from two flat fields that could disagree with
   * the Track Live screen for the same trip.
   */
  const dist = useMemo(() => distanceOf(trip), [trip]);
  const arrival = arrivalLabel(dist);

  /*
   * A trip on the road keeps moving while this screen is open. `useApi` only
   * re-reads on focus, so the kilometres, the halts and the map's fix stood
   * still for as long as the office watched; re-read them every half minute
   * while the trip is in transit and the screen is on show.
   */
  const isFocused = useIsFocused();
  const inTransit = trip?.status === 'IN_TRANSIT';
  const refetchTracking = trackingApi.refetch;
  const refetchLive = live.refetch;
  useEffect(() => {
    if (!isFocused || !inTransit) {
      return;
    }
    const timer = setInterval(() => {
      refetch();
      refetchTracking();
      refetchLive();
    }, IN_TRANSIT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [isFocused, inTransit, refetch, refetchTracking, refetchLive]);

  /*
   * Pull to refresh. Only a trip on the road re-reads itself on a timer, so
   * an office waiting on a scheduled run — or on a customer's confirmation
   * or a paper being answered — had to leave the screen and come back to see
   * it land. The spinner is the pull's own, cleared when the trip's re-read
   * lands: tied to `refreshing` alone it would also spin on every
   * half-minute tick and every return to the screen.
   */
  const [pulled, setPulled] = useState(false);
  const refetchFinance = finance.refetch;
  const pullToRefresh = useCallback(() => {
    setPulled(true);
    refetch();
    refetchDocuments();
    refetchRequests();
    refetchTracking();
    refetchLive();
    refetchFinance();
  }, [
    refetch,
    refetchDocuments,
    refetchRequests,
    refetchTracking,
    refetchLive,
    refetchFinance,
  ]);
  useEffect(() => {
    if (!refreshing) {
      setPulled(false);
    }
  }, [refreshing]);

  /** `RK` from `Ramesh Kumar`, for the avatar. */
  const initialsOf = (name: string) =>
    name
      .split(/\s+/)
      .slice(0, 2)
      .map(word => word[0] ?? '')
      .join('')
      .toUpperCase();

  /**
   * Rings the driver on this trip.
   *
   * It dialled a fixed seed number, so "Call driver" reached one person
   * regardless of who was actually carrying the load — on a screen whose whole
   * purpose is to check on a consignment in progress.
   */
  const callDriver = useCallback(() => {
    if (!driverMobile) {
      return;
    }
    Linking.openURL(`tel:${driverMobile}`).catch(() => undefined);
  }, [driverMobile]);

  const openReassign = useCallback(
    () => navigation.navigate('ReassignTrip', { tripId }),
    [navigation, tripId],
  );

  const openStatus = useCallback(
    () => navigation.navigate('UpdateTripStatus', { tripId }),
    [navigation, tripId],
  );

  /*
   * Edit locations — moving a running trip's pickup or drop from here, the
   * web panel's button beside Reassign. Once the load is aboard (the timeline
   * has PICKUP_COMPLETED) the pickup is locked and only the drop can move.
   * Saving re-plans the road server-side, so the trip and its tracking (the
   * planned road's version, the off-route watch) are both read again.
   */
  const [editingLocations, setEditingLocations] = useState(false);
  const pickupLocked = useMemo(() => loadAboard(trip?.events), [trip?.events]);
  const openLocations = useCallback(() => setEditingLocations(true), []);
  const closeLocations = useCallback(() => setEditingLocations(false), []);
  const onLocationsSaved = useCallback(
    (message: string) => {
      setEditingLocations(false);
      setToast(message);
      refetch();
      refetchTracking();
    },
    [refetch, refetchTracking],
  );

  const openDriverRecord = useCallback(() => {
    if (tripDriverId) {
      navigation.navigate('DriverDetails', { driverId: tripDriverId });
    }
  }, [navigation, tripDriverId]);

  const openVehicleRecord = useCallback(() => {
    if (tripVehicleId) {
      navigation.navigate('VehicleDetails', { vehicleId: tripVehicleId });
    }
  }, [navigation, tripVehicleId]);

  const openRequestDocuments = useCallback(
    () =>
      navigation.navigate('RequestDocuments', {
        tripId,
        reference: trip?.reference,
        customerName: knownCustomer,
      }),
    [navigation, tripId, trip?.reference, knownCustomer],
  );

  /**
   * Opens the paper that answered a request. The stored document gets a
   * freshly signed link, as the grid above does; the history's own signed
   * link stands in when there is no id to sign.
   */
  const openRequested = useCallback(
    (request: TripDocumentRequest) => {
      if (request.documentId) {
        viewDocument(request.documentId);
      } else if (request.documentUrl) {
        viewDocument(request.id, request.documentUrl);
      }
    },
    [viewDocument],
  );

  const runWithdraw = useCallback(
    async (request: TripDocumentRequest) => {
      setDialog(null);
      setWithdrawing(request.id);
      try {
        await tripService.cancelDocumentRequest(tripId, request.id);
      } catch (failure) {
        setDialog({
          tone: 'danger',
          icon: 'alert-circle',
          title: 'Could not withdraw it',
          message:
            failure instanceof Error
              ? failure.message
              : 'The request was not withdrawn. Check your signal and try again.',
          confirmLabel: 'Close',
          onConfirm: () => setDialog(null),
        });
      } finally {
        setWithdrawing(null);
        // Either way the list is re-read — a failure usually means it was
        // answered or withdrawn elsewhere, and the row should say so.
        refetchRequests();
      }
    },
    [tripId, refetchRequests],
  );

  const confirmWithdraw = useCallback(
    (request: TripDocumentRequest) => {
      setDialog({
        tone: 'danger',
        icon: 'x',
        title: 'Withdraw this request?',
        message: `${knownCustomer ?? 'The customer'} will stop being asked for the ${request.documentType}. You can request it again later.`,
        confirmLabel: 'Withdraw',
        cancelLabel: 'Keep request',
        onConfirm: () => runWithdraw(request),
      });
    },
    [knownCustomer, runWithdraw],
  );

  /*
   * Where the trip is in the three-way close.
   *
   * The driver ending the run sets `deliveredAt` but leaves the trip
   * IN_TRANSIT, with the lorry and driver still on it, until the customer has
   * confirmed and the office has approved. So "in transit" alone no longer
   * means on the road. A trip closed under the old rule (DELIVERED, never
   * signed off) can still be approved without the customer — `legacyDelivered`
   * keeps that path open.
   */
  const deliveredAt: string | null = (trip?.deliveredAt as string | null) ?? null;
  const approvedAt: string | null =
    (trip?.completionApprovedAt as string | null) ?? null;
  const approvalNote: string | null =
    (trip?.completionNote as string | null) ?? null;
  const customerConfirmedAt: string | null =
    (trip?.customerConfirmedAt as string | null) ?? null;
  const customerConfirmNote: string | null =
    (trip?.customerConfirmNote as string | null) ?? null;
  /*
   * What the customer said about the hand-over when they confirmed — rating,
   * condition, what went wrong, photos, comments. Null when there is no report
   * (an older trip, or the office confirmed for the customer), and then
   * `customerConfirmNote` is shown as it always was.
   */
  const report = useMemo(() => deliveryReportOf(trip), [trip]);
  const problem = report?.problem ?? false;
  /*
   * The office's replies to the customer about their report — read once the
   * customer has confirmed, and re-read every minute while this screen is on
   * show (and at once on a "Customer replied" notification). Whether a
   * reported problem is resolved comes from the thread, or from the trip
   * record until the thread has loaded. A resolved problem no longer leads
   * the completion card in red or asks "Approve anyway?".
   */
  const replies = useReportThread(
    trip?.id ? String(trip.id) : null,
    Boolean(customerConfirmedAt),
    isFocused,
  );
  const resolution = replies.thread
    ? threadResolution(replies.thread)
    : tripResolution(trip);
  const replyMark = problemMarkOf({
    problem,
    resolvedAt: trip?.customerReportResolvedAt,
    thread: replies.thread,
  });
  const openProblem = problem && !resolution;
  const showReplies = showsConversation(trip, replies.thread);
  const handedOver = trip?.status === 'IN_TRANSIT' && Boolean(deliveredAt);
  const legacyDelivered = trip?.status === 'DELIVERED' && !approvedAt;
  const awaitingCompletion = handedOver || legacyDelivered;
  const customerDone = Boolean(customerConfirmedAt);
  // The driver's half is in by definition here; the customer's is the gate.
  const readyToComplete = awaitingCompletion && (customerDone || legacyDelivered);
  /*
   * From the timeline, not the status alone: the server sets IN_TRANSIT at
   * Start, so a trip still driving out to load read "in transit" here.
   */
  const statusText: string = tripStatusLabel(trip);

  /*
   * The receiver at the drop — whom the booking named, and once the load is
   * handed over, who actually signed for it. The two are set side by side and
   * compared, so a load taken by someone else stands out before the office
   * approves the run. No verdict when either side is unknown.
   */
  const delivered = Boolean(deliveredAt) || trip?.status === 'DELIVERED';
  const namedReceiver = {
    name: booking?.receiverName,
    phone: booking?.receiverPhone,
  };
  const signedReceiver = { name: trip?.receiverName, phone: trip?.receiverPhone };
  const receiverMatch = delivered
    ? samePerson(namedReceiver, signedReceiver)
    : null;
  const signedPhone: string = trip?.receiverPhone
    ? prettyMobile(String(trip.receiverPhone))
    : '';
  const signedBy: string = trip?.receiverName
    ? `${trip.receiverName}${signedPhone ? ` (${signedPhone})` : ''}`
    : signedPhone;

  // Only a running trip can be handed over or moved on; a delivered or
  // cancelled one is settled, so these actions are offered only while there is
  // something to change. Once the load is handed over the server refuses
  // pickups, milestones, reassigning and cancelling, so they go too.
  const canReassign =
    (trip?.status === 'SCHEDULED' || trip?.status === 'IN_TRANSIT') &&
    !deliveredAt;
  const canEditLocations = canEditTripLocations(trip);

  /*
   * How the live map follows this run — the driver's phone, the lorry's GPS
   * box, or both. Chosen at approval, and switchable from here while the trip
   * is on the road: a phone that died or a box gone quiet mid-route otherwise
   * leaves the office watching a map that has stopped moving.
   *
   * `savedTracking` bridges the moment between Save and the re-read landing,
   * so the row never shows the old feed under a note naming the new one; any
   * fresh read of the trip is the truth again.
   */
  const canEditTracking = canChangeTracking(trip);
  const [trackingSheet, setTrackingSheet] = useState(false);
  const [savedTracking, setSavedTracking] = useState<TrackingSource | null>(
    null,
  );
  const [trackingNote, setTrackingNote] = useState('');
  const tracking = savedTracking ?? asTrackingSource(trip?.trackingSource);
  const trackingIcon: IconName =
    TRACKING_SOURCES.find(option => option.value === tracking)?.icon ??
    'layers';

  useEffect(() => {
    setSavedTracking(null);
  }, [data]);

  // A confirmation, not a record — the timeline keeps that — so it clears.
  useEffect(() => {
    if (!trackingNote) {
      return;
    }
    const timer = setTimeout(() => setTrackingNote(''), 6000);
    return () => clearTimeout(timer);
  }, [trackingNote]);

  const openTrackingSheet = useCallback(() => setTrackingSheet(true), []);
  const closeTrackingSheet = useCallback(() => setTrackingSheet(false), []);

  /*
   * Said on the card rather than in the dialog: the sheet is still leaving
   * when this runs, and a second modal raised over a closing one is dropped
   * on iOS.
   */
  const onTrackingSaved = useCallback(
    (source: TrackingSource) => {
      setTrackingSheet(false);
      setSavedTracking(source);
      setTrackingNote(`Tracking changed to ${TRACKING_LABEL[source]}.`);
      refetch();
    },
    [refetch],
  );

  /*
   * The completion checklist's own state — the approval in flight, the
   * record-for-the-customer form (inline rather than a sheet, so the keyboard
   * pushes the screen and not a modal), and whatever the server last refused,
   * shown on the card itself.
   */
  const [recordingForCustomer, setRecordingForCustomer] = useState(false);
  const [customerNote, setCustomerNote] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [completionError, setCompletionError] = useState('');

  /*
   * Trip Complete opens the review first — the customer's report, who
   * received the load, the photos from the drop and the loading, the papers on
   * file and a note for the record — rather than a yes/no that asked the
   * office to have scrolled through all of that. The sheet makes the call; a
   * reported problem still open is asked about once more inside it.
   */
  const [reviewing, setReviewing] = useState(false);
  const confirmApproval = useCallback(() => {
    setCompletionError('');
    setReviewing(true);
  }, []);
  const onCompleted = useCallback(() => {
    setReviewing(false);
    refetch();
    setDialog({
      tone: 'success',
      icon: 'check-circle-2',
      title: 'Trip completed',
      message:
        'This run is closed — the lorry and the driver are free for the next trip. The customer and the driver have been told.',
      confirmLabel: 'Done',
      onConfirm: () => setDialog(null),
    });
  }, [refetch]);

  /*
   * What the timeline says needs the office — derived, so each clears itself
   * once answered (see `utils/tripAlerts`). Only on a trip still on the road:
   * a handed-over or closed run has nobody left to rescue.
   */
  const onRoad = isLiveTrip(trip);
  /* Scheduled or running, and not yet signed off by the office. */
  const driverAppNeeded =
    (trip?.status === 'SCHEDULED' || trip?.status === 'IN_TRANSIT') &&
    !trip?.completionApprovedAt;
  const emergency = useMemo(
    () => (onRoad ? activeEmergency(trip?.events) : null),
    [onRoad, trip?.events],
  );
  const replacement = useMemo(
    () => (onRoad ? outstandingReplacement(trip?.events) : null),
    [onRoad, trip?.events],
  );
  const replacementNeed = replacementNeedOf(replacement?.note);
  const cancelReason = cancelReasonOf(trip);
  const deviation = deviationOf(trackingApi.data);
  const fleetHaltMinutes = useFleetHaltMinutes();

  const answerReplacement = useCallback(
    () =>
      navigation.navigate('ReassignTrip', {
        tripId,
        ...(replacementNeed ? { need: replacementNeed } : {}),
      }),
    [navigation, tripId, replacementNeed],
  );

  /*
   * Allowing a detour stops the off-route alarms for this trip only, and is
   * reversible from the same switch. Refusals are the server's sentences.
   */
  const [routeBusy, setRouteBusy] = useState(false);
  const refetchRouteWatch = trackingApi.refetch;
  const setDetour = useCallback(
    async (allowed: boolean) => {
      setRouteBusy(true);
      try {
        await tripOpsService.setDeviation(tripId, allowed);
        refetchRouteWatch();
        setToast(
          allowed
            ? 'Detour allowed — no off-route alerts for this trip.'
            : 'Route watch is back on for this trip.',
        );
      } catch (failure) {
        setDialog({
          tone: 'danger',
          icon: 'alert-circle',
          title: 'Could not change the route permission',
          message:
            failure instanceof Error
              ? failure.message
              : 'It did not go through. Check your signal and try again.',
          confirmLabel: 'Close',
          onConfirm: () => setDialog(null),
        });
      } finally {
        setRouteBusy(false);
      }
    },
    [tripId, refetchRouteWatch],
  );

  /*
   * Opened from an alert (`focus`), the trip acts on it at once — the web
   * panel's `?deviation=1` and `?reassign=1`. Once per visit: coming back from
   * the reassign screen must not throw the office straight into it again.
   */
  const focusHandled = useRef(false);
  const trackingSettled = !trackingApi.loading || trackingApi.data != null;
  useEffect(() => {
    if (focusHandled.current || !focus || !trip) {
      return;
    }
    if (focus === 'reassign') {
      focusHandled.current = true;
      if (onRoad && (replacement || emergency)) {
        answerReplacement();
      }
      return;
    }
    if (!trackingSettled) {
      return;
    }
    focusHandled.current = true;
    if (onRoad && deviation && shouldAskAboutDeviation(deviation)) {
      const since = deviation.since
        ? ` since ${new Date(deviation.since).toLocaleTimeString('en-IN', {
            hour: 'numeric',
            minute: '2-digit',
          })}`
        : '';
      setDialog({
        tone: 'danger',
        icon: 'alert-triangle',
        title: 'This driver is off the planned route',
        message: `The lorry has left the route quoted for this trip by more than ${deviation.limitMeters} m${since}.\n\nAllowing the detour stops the off-route alerts for this trip only — every other trip stays watched, and the deviation is still recorded. Keep alerting if you would rather ring the driver first.`,
        confirmLabel: 'Allow this detour',
        cancelLabel: 'Keep alerting',
        onConfirm: () => {
          setDialog(null);
          setDetour(true);
        },
      });
    }
  }, [
    focus,
    trip,
    onRoad,
    replacement,
    emergency,
    answerReplacement,
    trackingSettled,
    deviation,
    setDetour,
  ]);

  /*
   * The driver's asks are re-read whenever the trip is — on focus and on the
   * half-minute tick while it runs. A counter rather than the trip itself,
   * which the reader would otherwise serialise on every render to compare.
   */
  const [requestsTick, setRequestsTick] = useState(0);
  useEffect(() => {
    setRequestsTick(tick => tick + 1);
  }, [data]);

  const openTrail = useCallback(
    () =>
      navigation.navigate('TripTrail', {
        tripId: String(trip?.id ?? tripId),
        reference: trip?.reference,
      }),
    [navigation, tripId, trip?.id, trip?.reference],
  );

  /*
   * The customer's delivery report and the conversation about it sit at the
   * very end of the screen, below everything else — the trip itself reads
   * first, as on the web panel. The completion card keeps the summary, and its
   * "View report" and "Reply" bring those two into view.
   *
   * Each offset is measured where it is drawn, a direct child of the scroll
   * content, so the number is the scroll position. Near the foot of the page
   * a section can be less than a screen from the end, so the target stops at
   * the furthest the content can scroll (past it, iOS leaves blank space).
   */
  const scrollRef = useRef<ScrollViewInstance>(null);
  const reportY = useRef(0);
  const repliesY = useRef(0);
  const contentHeight = useRef(0);
  const viewportHeight = useRef(0);
  const scrollToAnchor = useCallback((anchorY: number) => {
    scrollRef.current?.scrollTo({
      y: scrollTargetY(anchorY, {
        contentHeight: contentHeight.current,
        viewportHeight: viewportHeight.current,
        lead: s(8),
      }),
      animated: true,
    });
  }, []);
  const scrollToReport = useCallback(
    () => scrollToAnchor(reportY.current),
    [scrollToAnchor],
  );
  const scrollToReplies = useCallback(
    () => scrollToAnchor(repliesY.current),
    [scrollToAnchor],
  );
  const onContentSize = useCallback((_: number, height: number) => {
    contentHeight.current = height;
  }, []);
  const onViewport = useCallback((event: LayoutChangeEvent) => {
    viewportHeight.current = event.nativeEvent.layout.height;
  }, []);

  /*
   * The customer's confirmation, recorded by the office — a customer who said
   * so on a call, or has no app. The note has to say who confirmed and how:
   * it is what the timeline shows in place of their own tick.
   */
  const saveCustomerConfirmation = useCallback(async () => {
    const note = customerNote.trim();
    if (note.length < 5) {
      setCompletionError('Say who confirmed and how — at least a few words.');
      return;
    }
    setSavingCustomer(true);
    setCompletionError('');
    try {
      await tripService.confirmForCustomer(tripId, note);
      setRecordingForCustomer(false);
      setCustomerNote('');
      refetch();
    } catch (failure) {
      setCompletionError(
        failure instanceof Error
          ? failure.message
          : 'The confirmation was not recorded. Check your signal and try again.',
      );
    } finally {
      setSavingCustomer(false);
    }
  }, [customerNote, tripId, refetch]);

  const openTimeline = useCallback(
    () => navigation.navigate('TripTimeline', { tripId }),
    [navigation, tripId],
  );

  const trackLive = useCallback(
    () => navigation.navigate('LiveTripTrack', { tripId }),
    [navigation, tripId],
  );

  /*
   * The whole trip played back — offered once it has started (a scheduled run
   * has no road behind it yet), live, delivered or completed.
   */
  const started =
    Boolean(trip?.startedAt) ||
    trip?.status === 'IN_TRANSIT' ||
    trip?.status === 'DELIVERED';
  const openReplay = useCallback(
    () =>
      navigation.navigate('TripReplay', {
        tripId: String(trip?.id ?? tripId),
        reference: trip?.reference,
      }),
    [navigation, tripId, trip?.id, trip?.reference],
  );
  /* The GPS signals panel's "View on route history". */
  const openRouteHistory = useCallback(
    () =>
      navigation.navigate('RouteHistory', {
        tripId: String(trip?.id ?? tripId),
        reference: trip?.reference,
      }),
    [navigation, tripId, trip?.id, trip?.reference],
  );

  /* The signal log, moved to its own screen to keep this one light. */
  const openSignalLog = useCallback(
    () =>
      navigation.navigate('TripSignalLog', {
        tripId: String(trip?.id ?? tripId),
        reference: trip?.reference,
      }),
    [navigation, tripId, trip?.id, trip?.reference],
  );

  const openFinance = useCallback(
    () =>
      navigation.navigate('TripFinance', {
        tripId,
        reference: trip?.reference ?? tripId,
      }),
    [navigation, tripId, trip?.reference],
  );

  /** The report and the replies close the page — below Payments & Revenue. */
  const hasTail = Boolean(report) || showReplies;

  /*
   * View POD — the proof of delivery the server renders (who received the
   * load, where and when, the photos at the drop, the customer's
   * confirmation), opened to read: previewed on iOS, saved to Downloads and
   * opened on Android. The same file as the web panel's View POD and the
   * Delivery Proof download further down, whose busy state it shares.
   */
  const podButton = (
    <Button
      label="View POD"
      variant="outline"
      icon="package-check"
      iconSize={13}
      padding={8}
      fontSize={11}
      gap={6}
      borderColor={palette.border}
      loading={exporting === 'pod'}
      disabled={exporting !== null}
      accessibilityLabel="View the proof of delivery"
      accessibilityHint="Opens the proof of delivery PDF — photos, receiver and the customer's confirmation"
      onPress={() => runExport('pod')}
      style={styles.stepAction}
    />
  );

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title={trip?.reference ? `Trip ${trip.reference}` : 'Trip'}
        subtitle={
          trip?.status
            ? statusText.toLowerCase()
            : loading
              ? 'Loading…'
              : ''
        }
        showBack
        onBackPress={navigation.goBack}
      />

      <Content
        ref={scrollRef}
        onContentSizeChange={onContentSize}
        onLayout={onViewport}
        refreshControl={
          <RefreshControl
            refreshing={pulled}
            onRefresh={pullToRefresh}
            tintColor={palette.navy}
          />
        }
      >
        {/*
          A screen that fetches has to say when it cannot.
          
          Loading, failure and not-found were all impossible states before,
          because nothing was ever requested — the invented trip rendered
          instantly and always.
        */}
        {/* A failed background re-read keeps the last good one on screen; the
            next half-minute read tries again. */}
        <ListState
          loading={loading}
          error={trip ? null : error}
          empty={!loading && !error && !trip}
          what="trip"
          emptyIcon="truck"
          emptyHint="This trip could not be found."
          onRetry={refetch}
        />

        {trip ? (
        <>
        {/* Hero */}
        <LinearGradient
          colors={gradients.navyHero as unknown as string[]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <RadialGlow
            size={120}
            color={palette.gold}
            opacity={0.3}
            top={-25}
            right={-25}
          />

          <View style={styles.heroBody}>
            <View style={styles.heroHead}>
              <Text style={styles.heroRef} numberOfLines={1}>
                #{trip?.reference ?? '—'}
              </Text>
              <View style={styles.heroChip}>
                {/* Nothing is moving once it is handed over — no live dot. */}
                {handedOver ? (
                  <Icon name="package-check" size={10} color={palette.gold} />
                ) : (
                  <BlinkDot color={palette.gold} size={5} />
                )}
                <Text style={styles.heroChipText} numberOfLines={1}>
                  {statusText.toUpperCase() || '—'}
                </Text>
              </View>
            </View>

            <View style={styles.heroRoute}>
              <Text
                style={[styles.heroCity, styles.heroCityFrom]}
                numberOfLines={1}
              >
                {booking?.pickupPlace ?? '—'}
              </Text>
              <Icon name="arrow-right" size={14} color={palette.gold} />
              <Text
                style={[styles.heroCity, styles.heroCityTo]}
                numberOfLines={1}
              >
                {booking?.dropPlace ?? '—'}
              </Text>
            </View>

            <View style={styles.progressBlock}>
              <View style={styles.progressHead}>
                <Text style={styles.progressText}>{kmProgress(dist)}</Text>
                <Text style={styles.progressText}>{dist.percent}%</Text>
              </View>
              <View style={styles.track}>
                <LinearGradient
                  colors={[palette.gold, palette.red]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  /* The rail was a fixed width, so every trip looked 21% run. */
                  style={[styles.fill, { width: `${dist.percent}%` }]}
                />
              </View>
              {/*
                The ETA once read `ETA 2:45 PM` on every trip with nothing
                behind it. It is the server's now, from the lorry's recent
                pace, and shown only while the load is still on its way.
              */}
              {arrival ? <Text style={styles.heroEta}>{arrival}</Text> : null}
            </View>
          </View>
        </LinearGradient>

        {/* The alarms — above everything, as on the web panel. */}
        {emergency ? (
          <EmergencyBanner
            event={emergency}
            onReassign={canReassign ? openReassign : undefined}
          />
        ) : null}
        {replacement ? (
          <ReplacementBanner
            event={replacement}
            driverName={driverName}
            registration={registration}
            onAnswer={answerReplacement}
          />
        ) : null}
        {cancelReason ? <CancelledBanner reason={cancelReason} /> : null}

        {/* Route — from and to with full addresses, what a driver on the road
            reads to reach the pickup and the drop, and whom to hand it to.
            Edit booking details sits in its header, as on the web panel: a
            wrong drop address is noticed while looking at the route, and the
            booking — route, load, schedule, contacts — can be corrected at
            any stage, delivered included. */}
        <View style={styles.routeHead}>
          <Text style={styles.routeHeadTitle}>ROUTE</Text>
          {bookingKey ? (
            <Pressable
              onPress={editBooking}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityHint="Change the route, vehicle type, cargo, schedule, contacts or instructions"
              style={({ pressed }) => [styles.editBookingBtn, pressed && styles.pressed]}
            >
              <Icon name="pencil" size={11} color={palette.navy} />
              <Text style={styles.editBookingText}>Edit booking details</Text>
            </Pressable>
          ) : null}
        </View>
        <Card padding={12}>
          <View style={styles.routeRow}>
            <IconWell
              icon="map-pin"
              size={32}
              iconSize={15}
              backgroundColor={palette.navyTint}
              color={palette.navy}
              borderRadius={radius.md}
            />
            <View style={styles.routeBody}>
              <Text style={styles.routeLabel}>FROM</Text>
              <Text style={styles.routePlace} numberOfLines={1}>
                {pickupPlace}
              </Text>
              {pickupAddress ? (
                <Text style={styles.routeAddr}>{pickupAddress}</Text>
              ) : null}
            </View>
          </View>

          <View style={styles.routeDivider} />

          <View style={styles.routeRow}>
            <IconWell
              icon="map-pin"
              size={32}
              iconSize={15}
              backgroundColor={palette.redTint}
              color={palette.red}
              borderRadius={radius.md}
            />
            <View style={styles.routeBody}>
              <Text style={styles.routeLabel}>TO</Text>
              <Text style={styles.routePlace} numberOfLines={1}>
                {dropPlace}
              </Text>
              {dropAddress ? (
                <Text style={styles.routeAddr}>{dropAddress}</Text>
              ) : null}

              {/* Who takes the load here. Before the handover, whom the
                  booking named; after it, that and who actually signed. */}
              {delivered ? (
                <>
                  <ContactPersonRow
                    label="RECEIVER ON THE BOOKING"
                    {...namedReceiver}
                    emptyText="No receiver named on the booking"
                    style={styles.receiverGap}
                  />
                  <ContactPersonRow
                    label="RECEIVED BY"
                    icon="package-check"
                    {...signedReceiver}
                    emptyText="Not recorded at the handover"
                    note={
                      receiverMatch === true
                        ? '✓ The receiver named on the booking'
                        : receiverMatch === false
                          ? 'Not the receiver named on the booking'
                          : null
                    }
                    noteTone={receiverMatch === false ? 'warn' : 'ok'}
                    style={styles.receiverGapTight}
                  />
                </>
              ) : (
                <ContactPersonRow
                  label="RECEIVER AT THE DROP"
                  {...namedReceiver}
                  emptyText="No receiver named on the booking"
                  style={styles.receiverGap}
                />
              )}
            </View>
          </View>
        </Card>

        {/* What is on the lorry, and what the lorry is. */}
        {trip ? <TripFactsCard trip={trip} /> : null}

        {/* Every edit made to the booking, by whom. */}
        {bookingKey ? (
          <BookingChangeHistory bookingId={bookingKey} style={styles.historyGap} />
        ) : null}

        {/* Driver + vehicle */}
        <Text style={styles.section}>DRIVER &amp; VEHICLE</Text>
        <Card padding={11}>
          <View style={styles.driverRow}>
            <View>
              <LinearGradient
                colors={gradients.navyHero as unknown as string[]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.driverAvatar}
              >
                <Text style={styles.driverInitials}>
                  {initialsOf(driverName)}
                </Text>
              </LinearGradient>
              <View style={styles.presence} />
            </View>

            <View style={styles.driverBody}>
              <Text style={styles.driverName} numberOfLines={1}>
                {driverName}
              </Text>
              <Text style={styles.driverPhone}>
                {driverMobile || 'No number on file'}
              </Text>
            </View>

            <Pressable
              onPress={callDriver}
              disabled={!driverMobile}
              accessibilityRole="button"
              accessibilityLabel={
                driverMobile ? `Call ${driverName}` : 'No number on file'
              }
              style={({ pressed }) => [styles.callGold, pressed && styles.pressed]}
            >
              <Icon name="phone" size={14} color={palette.navy} />
            </Pressable>
          </View>

          <View style={styles.vehicleRow}>
            <IconWell
              icon="truck"
              size={38}
              iconSize={20}
              backgroundColor={palette.goldTint}
              color={palette.gold}
              borderRadius={radius.lg}
            />
            <View style={styles.driverBody}>
              <Text style={styles.driverName} numberOfLines={1}>
                {registration}
              </Text>
              {/*
                No speed. `62 km/h` was fixed text on a screen that fetches
                nothing, and a speed is exactly the sort of figure an operator
                repeats to a customer asking where their load is.
              */}
              <Text style={styles.driverPhone}>{vehicleType || '—'}</Text>
            </View>
            {/*
              Removed. `GPS · 12s ago` was fixed text, so a lorry that had not
              reported for an hour still claimed a fix from twelve seconds ago
              — which is the one thing on this card an operator would use to
              decide whether to worry.
            */}
          </View>

          {/* Live tracking — which of the two above feeds the live map. It
              sits with them because they are the choice: the driver's phone,
              the lorry's box, or both. */}
          <View style={styles.trackingRow}>
            <IconWell
              icon={trackingIcon}
              size={38}
              iconSize={18}
              backgroundColor={palette.navy}
              color={palette.gold}
              borderRadius={radius.lg}
            />
            <View style={styles.trackingBody}>
              <Text style={styles.trackingKicker}>LIVE TRACKING</Text>
              <Text style={styles.driverName} numberOfLines={1}>
                {TRACKING_LABEL[tracking]}
              </Text>
              <Text style={styles.trackingHelp}>
                {canEditTracking
                  ? 'Where the live map gets its position — switch it if a feed goes quiet.'
                  : 'How the live map followed this trip.'}
              </Text>
            </View>
            {canEditTracking ? (
              <TrackingEditChip onPress={openTrackingSheet} />
            ) : null}
          </View>
          {trackingNote ? (
            <View style={styles.trackingNote}>
              <Icon name="check-circle-2" size={12} color={palette.green} />
              <Text style={styles.trackingNoteText}>{trackingNote}</Text>
            </View>
          ) : null}
          {/* SIM tracking's own health + repairs — parity with the web admin. */}
          {tracking === 'SIM' && trip ? (
            <SimHealthCard
              tripId={trip.id}
              sim={trip.sim as SimStatus | null | undefined}
              onChanged={refetch}
            />
          ) : null}
          {/*
            * The driver app, live — while the trip still needs it: until the
            * office approves completion, not only until the hand-over. The
            * lorry and driver stay on the trip while it awaits approval, and
            * the web keeps the card that long (`TripProfile.tsx:3273-3276`).
            */}
          {driverAppNeeded ? (
            <DriverAppCard driverId={tripDriverId} style={styles.driverApp} />
          ) : null}

          {/* The route watch and the halt alerts — what the office is being
              warned about on this run, each with its switch. */}
          {deviation && deviation.hasRoute && onRoad ? (
            <RouteWatchCard
              deviation={deviation}
              editable={onRoad}
              busy={routeBusy}
              onChange={setDetour}
            />
          ) : null}
          {onRoad || trip?.haltEnabled === false ? (
            <HaltWatchRow
              trip={trip}
              fleetMinutes={fleetHaltMinutes}
              onChange={onRoad ? openStatus : undefined}
            />
          ) : null}

          {/* Office controls — change the status, or swap the driver/lorry. */}
          {canReassign ? (
            <>
              <Button
                label="Update trip status"
                variant="outline"
                icon="clipboard-check"
                iconSize={14}
                padding={9}
                fontSize={11}
                gap={6}
                borderColor={palette.border}
                onPress={openStatus}
                style={styles.reassignBtn}
              />
              <Button
                label="Reassign driver or vehicle"
                variant="outline"
                icon="user-cog"
                iconSize={14}
                padding={9}
                fontSize={11}
                gap={6}
                borderColor={palette.border}
                onPress={openReassign}
                style={styles.reassignBtn}
              />
            </>
          ) : null}
          {canEditLocations ? (
            <Button
              label="Edit locations"
              variant="outline"
              icon="route"
              iconSize={14}
              padding={9}
              fontSize={11}
              gap={6}
              borderColor={palette.border}
              onPress={openLocations}
              accessibilityHint={
                pickupLocked
                  ? 'Change the drop — the load is aboard, so the pickup is fixed'
                  : 'Change the pickup or the drop'
              }
              style={styles.reassignBtn}
            />
          ) : null}
        </Card>

        {/* Customer — the full record, not just a name and a number, and on
            every status: scheduled, on the road, delivered and completed. It
            sits beside the driver and the lorry so the three parties to the
            run are read together, without scrolling past the map. */}
        <CustomerCard
          customer={customer}
          sender={{ name: booking?.senderName, phone: booking?.senderPhone }}
          bookedFor={bookedForOf(booking)}
        />

        {/* Driver & vehicle papers — the licence, and the truck's RC / INS /
            FIT / PUC, each with Issued · Valid till and how long it has left,
            read today. Either half opens that record, where every paper is
            reviewed in full. */}
        {tripDriverId || tripVehicleId ? (
          <>
            <Text style={[styles.section, styles.sectionGap]}>
              DRIVER &amp; VEHICLE PAPERS
            </Text>
            <Card padding={11} marginBottom={0}>
              {tripDriverId ? (
                <Pressable
                  onPress={openDriverRecord}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${driverName}'s record`}
                  style={({ pressed }) => [pressed && styles.pressed]}
                >
                  <View style={styles.papersHead}>
                    <Icon name="id-card" size={13} color={palette.gold} />
                    <Text style={styles.papersName} numberOfLines={1}>
                      {driverName}
                    </Text>
                    <Icon name="chevron-right" size={14} color={palette.slate400} />
                  </View>
                  {driverRecord.data ? (
                    <FleetPapers
                      of="driver"
                      record={driverRecord.data}
                      alerts
                      style={styles.papersBody}
                    />
                  ) : (
                    <Text style={styles.papersState}>
                      {driverRecord.error
                        ? 'Could not load the licence — tap to open the driver.'
                        : 'Loading the licence…'}
                    </Text>
                  )}
                </Pressable>
              ) : null}

              {tripVehicleId ? (
                <Pressable
                  onPress={openVehicleRecord}
                  accessibilityRole="button"
                  accessibilityLabel={`Open vehicle ${registration}`}
                  style={({ pressed }) => [
                    tripDriverId ? styles.papersSplit : null,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.papersHead}>
                    <Icon name="truck" size={13} color={palette.gold} />
                    <Text style={styles.papersName} numberOfLines={1}>
                      {registration}
                    </Text>
                    <Icon name="chevron-right" size={14} color={palette.slate400} />
                  </View>
                  {vehicleRecord.data ? (
                    <FleetPapers
                      of="vehicle"
                      record={vehicleRecord.data}
                      chip="issues"
                      alerts
                      style={styles.papersBody}
                    />
                  ) : (
                    <Text style={styles.papersState}>
                      {vehicleRecord.error
                        ? 'Could not load the papers — tap to open the vehicle.'
                        : 'Loading the papers…'}
                    </Text>
                  )}
                </Pressable>
              ) : null}
            </Card>
          </>
        ) : null}

        {/* Geo location — the whole journey on one map: the pickup→drop line,
            a pin at each end, a pause pin at every halt, and the lorry with its
            driver where it last reported. When the booking has no pickup/drop
            coordinate (one typed in over the phone) the driver/vehicle map
            stands in, reading "not reported" when nothing is live. */}
        <Text style={[styles.section, styles.sectionGap]}>GEO LOCATION</Text>
        {/* On the road with the feed gone quiet: when it last reported, and
            what to do — the web trip page's words. */}
        {canTrackLive(trip) && liveRow && liveSignal !== 'live' ? (
          <QuietNotice
            text={quietFeedLine(quietSource, lastSeenAt)}
            style={styles.quietNotice}
          />
        ) : null}
        <DriverGeoMap
          driver={geoDriver}
          vehicle={geoVehicle}
          pickup={pickupCoord}
          drop={dropCoord}
          routeCoordinates={road?.path}
          route={routeSplit}
          distance={dist}
          halts={halts}
          height={s(200)}
          onPress={() => setFullMap(true)}
        />
        {started ? (
          <Button
            label="Replay trip"
            variant="outline"
            icon="play"
            iconSize={13}
            padding={9}
            fontSize={11}
            gap={6}
            borderColor={palette.border}
            accessibilityHint="Plays the whole trip back on the map — the road driven, every stop and halt"
            onPress={openReplay}
            style={styles.replayBtn}
          />
        ) : null}
        {started ? (
          <Button
            label="Route history"
            variant="outline"
            icon="history"
            iconSize={13}
            padding={9}
            fontSize={11}
            gap={6}
            borderColor={palette.border}
            accessibilityHint="Lists every drive and numbered stop of the trip over the road driven"
            onPress={() =>
              navigation.navigate('RouteHistory', {
                tripId: String(trip?.id ?? tripId),
                reference: trip?.reference,
              })
            }
            style={styles.replayBtn}
          />
        ) : null}
        {started ? (
          <Button
            label="Location by day"
            variant="outline"
            icon="calendar-days"
            iconSize={13}
            padding={9}
            fontSize={11}
            gap={6}
            borderColor={palette.border}
            accessibilityHint="Shows one day of the trip's GPS fixes on the map"
            onPress={openTrail}
            style={styles.replayBtn}
          />
        ) : null}

        {/* GPS signals — what the driver's phone actually sent across the
            trip: the newest signal, five-minute coverage hour by hour, every
            gap and the log — once the trip has started. */}
        {started ? (
          <View style={styles.sectionGap}>
            <TripGpsSignals
              tripId={String(trip?.id ?? tripId)}
              live={onRoad}
              onOpenHistory={openRouteHistory}
              onOpenLog={openSignalLog}
            />
          </View>
        ) : null}

        {/* Halts — where the lorry stopped along the way, with the driver's
            reason, place, time and photos. Self-hides when there are none. */}
        {halts.length > 0 ? (
          <View style={styles.sectionGap}>
            {/* Said where the halts are read, so a long stop that raised no
                alarm is not mistaken for one the office missed. */}
            {trip?.haltEnabled === false ? (
              <View style={styles.haltsOff}>
                <Icon name="bell" size={13} color={palette.redDark} />
                <Text style={styles.haltsOffText}>
                  Idle-halt alerts are OFF for this trip — these stops were
                  recorded but raised no alerts.
                </Text>
              </View>
            ) : null}
            <HaltUpdates halts={halts} />
          </View>
        ) : null}

        {/* Trip completion — driver, customer, office, sitting directly after
            the tracking and halts it is a judgement on, and above the papers it
            is a judgement of. Shown once the load is handed over: a trip closes
            only when all three agree, and until then the lorry and driver stay
            on it. The button stays greyed until the first two are in — the
            server refuses it otherwise. */}
        {approvedAt || awaitingCompletion ? (
          <>
            <Text style={[styles.section, styles.sectionGap]}>
              TRIP COMPLETION
            </Text>
            <Card padding={12}>
              {approvedAt ? (
                <>
                  <View style={styles.approveHead}>
                    <IconWell
                      icon="check-circle-2"
                      size={38}
                      iconSize={20}
                      backgroundColor={palette.greenTint}
                      color={palette.green}
                      borderRadius={radius.lg}
                    />
                    {/* The web panel's words. The approval time sat in the
                        line under the heading only when no note was left, so
                        a run closed with a note never said when. */}
                    <View style={styles.driverBody}>
                      <Text style={styles.driverName}>
                        Trip completed · approved {formatWhen(approvedAt)}
                      </Text>
                      <Text style={styles.driverPhone}>
                        {approvalNote ||
                          'The delivery paperwork was checked and this run closed by the office.'}
                      </Text>
                    </View>
                  </View>
                  {customerConfirmedAt ? (
                    <Text style={styles.custLine}>
                      Customer confirmed ✓ · {formatWhen(customerConfirmedAt)}
                      {/* With a report the comment is part of it, below. */}
                      {customerConfirmNote && !report ? (
                        <Text style={styles.custNote}>
                          {` — ${customerConfirmNote}`}
                        </Text>
                      ) : null}
                    </Text>
                  ) : null}
                  {/* The customer's remarks stay on the closed trip too; the
                      full report and the replies are at the foot of the page. */}
                  {report ? (
                    <DeliveryReportSummary
                      report={report}
                      onViewReport={scrollToReport}
                      onReply={showReplies ? scrollToReplies : undefined}
                      mark={replyMark}
                    />
                  ) : showReplies ? (
                    <JumpLink
                      icon="message-circle"
                      label="Replies to the customer"
                      onPress={scrollToReplies}
                    />
                  ) : null}
                  {podButton}
                </>
              ) : (
                <>
                  {/* Said before anything else, so it is read before the
                      approval rather than found after it. */}
                  {problem && report ? (
                    <DeliveryProblemBanner
                      report={report}
                      resolution={resolution}
                      onReply={showReplies ? scrollToReplies : undefined}
                      style={styles.problemBanner}
                    />
                  ) : null}
                  <Text style={styles.checkIntro}>
                    {legacyDelivered
                      ? 'Delivered before customer confirmation was needed — the office approval alone closes it.'
                      : `Completes when the driver, the customer and the office have all signed off. Until then ${registration} and ${driverName} stay on this trip.`}
                  </Text>

                  <CompletionStep
                    n={1}
                    done
                    title="Driver completed ✓"
                    detail={[
                      formatWhen(deliveredAt),
                      signedBy ? `received by ${signedBy}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  >
                    {podButton}
                  </CompletionStep>

                  <CompletionStep
                    n={2}
                    done={customerDone}
                    divided
                    title={
                      customerDone
                        ? 'Customer confirmed ✓'
                        : legacyDelivered
                          ? 'Customer has not confirmed'
                          : 'Waiting for the customer'
                    }
                    detail={
                      customerDone
                        ? formatWhen(customerConfirmedAt)
                        : legacyDelivered
                          ? 'Optional on this older trip.'
                          : 'They confirm in the customer app by accepting the Terms & Conditions.'
                    }
                    /* With a report the comment is part of it; without one
                       this is the office's note, shown as it always was. */
                    note={customerDone && !report ? customerConfirmNote : null}
                  >
                    {customerDone ? (
                      report ? (
                        <DeliveryReportSummary
                          report={report}
                          onViewReport={scrollToReport}
                          onReply={showReplies ? scrollToReplies : undefined}
                          mark={replyMark}
                        />
                      ) : showReplies ? (
                        <JumpLink
                          icon="message-circle"
                          label="Replies to the customer"
                          onPress={scrollToReplies}
                        />
                      ) : null
                    ) : recordingForCustomer ? (
                      <View style={styles.stepAction}>
                        <Input
                          label="Who confirmed and how"
                          required
                          placeholder="e.g. Ravi confirmed on a call at 5 PM"
                          value={customerNote}
                          onChangeText={setCustomerNote}
                          maxLength={300}
                          multiline
                          minHeight={56}
                          editable={!savingCustomer}
                        />
                        <View style={styles.formActions}>
                          <Button
                            label="Cancel"
                            variant="ghost"
                            flex={1}
                            padding={9}
                            fontSize={11}
                            style={styles.btnGap}
                            disabled={savingCustomer}
                            onPress={() => {
                              setRecordingForCustomer(false);
                              setCompletionError('');
                            }}
                          />
                          <Button
                            label={savingCustomer ? 'Saving…' : 'Save'}
                            variant="gold"
                            icon="check"
                            iconSize={13}
                            flex={1.4}
                            padding={9}
                            fontSize={11}
                            gap={5}
                            loading={savingCustomer}
                            disabled={
                              savingCustomer || customerNote.trim().length < 5
                            }
                            onPress={saveCustomerConfirmation}
                          />
                        </View>
                      </View>
                    ) : (
                      <Button
                        label="Record customer's confirmation"
                        variant="outline"
                        icon="user-check"
                        iconSize={13}
                        padding={8}
                        fontSize={11}
                        gap={6}
                        borderColor={palette.border}
                        onPress={() => {
                          setCustomerNote('');
                          setCompletionError('');
                          setRecordingForCustomer(true);
                        }}
                        style={styles.stepAction}
                      />
                    )}
                  </CompletionStep>

                  <CompletionStep
                    n={3}
                    done={false}
                    divided
                    title="Office approval"
                    detail={
                      readyToComplete
                        ? openProblem
                          ? 'The customer reported a problem — read their report below before you complete the trip.'
                          : problem
                            ? 'The customer\u2019s problem is resolved — check the photos and papers below, then complete the trip.'
                            : 'Check the photos and papers below, then complete the trip — the lorry and the driver are freed and the booking closes.'
                        : 'Unlocks once the customer confirms.'
                    }
                  >
                    <Button
                      label="Trip Complete"
                      variant={readyToComplete ? 'gold' : 'outline'}
                      icon={readyToComplete ? 'check-circle-2' : 'lock'}
                      iconSize={14}
                      padding={10}
                      fontSize={12}
                      gap={6}
                      borderColor={readyToComplete ? undefined : palette.border}
                      disabled={!readyToComplete}
                      onPress={confirmApproval}
                      style={styles.stepAction}
                    />
                  </CompletionStep>

                  {completionError ? (
                    <Text style={styles.completionError}>{completionError}</Text>
                  ) : null}
                </>
              )}
            </Card>
          </>
        ) : null}

        {/* Documents — every paper on the consignment, each opening its file.
            On any trip that is not cancelled (completed ones included) each of
            the trip's own documents has an Edit button — View, Replace file,
            Rename, Change type, Delete — and Add document sits under the list.
            Counted, not claimed. */}
        <TripDocumentsSection
          tripId={docTripId || tripId}
          reference={trip?.reference}
          documents={documents}
          manageable={manageDocuments}
          trail={documentTrail}
          loading={docList.loading}
          error={docList.error}
          onRetry={refetchDocuments}
          openingId={openingDoc}
          onView={viewTripDocument}
          onDownload={downloadTripDocument}
          downloadingId={downloadingDoc}
          onChanged={onDocumentsChanged}
        />

        {/* Document requests — every paper asked for on this trip and where
            it stands. A received one opens the file that answered it; one the
            office asked of the customer can be withdrawn while it waits. */}
        {/* What the driver is waiting on the office for — answered here. */}
        <View style={styles.sectionGap}>
          <OfficeRequestsCard
            tripId={docTripId || tripId}
            refreshKey={requestsTick}
            onAnswered={onDocumentsChanged}
          />
        </View>
        <Text style={styles.section}>DOCUMENT REQUESTS</Text>
        {docRequests.length ? (
          <Card padding={12}>
            {docRequests.map((request, index) => {
              const meta =
                REQUEST_STATUS[request.status] ?? REQUEST_STATUS.PENDING;
              const received = request.status === 'FULFILLED';
              const openable =
                received && Boolean(request.documentId || request.documentUrl);
              const openKey = request.documentId ?? request.id;
              const canWithdraw =
                request.status === 'PENDING' &&
                request.requestedBy === 'office' &&
                request.requestedFrom === 'customer';
              const asked = [
                request.requestedBy === 'office'
                  ? 'Asked by you'
                  : 'Asked by driver',
                // A driver asking the office is the office's to answer.
                request.requestedFrom === 'office' ? 'for the office' : '',
                formatWhen(request.createdAt),
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <Pressable
                  key={request.id}
                  onPress={openable ? () => openRequested(request) : undefined}
                  disabled={!openable || openingDoc !== null}
                  accessibilityRole={openable ? 'button' : undefined}
                  accessibilityLabel={
                    openable
                      ? `Open the ${request.documentType} received`
                      : `${request.documentType}, ${meta.label}`
                  }
                  style={({ pressed }) => [
                    styles.reqRow,
                    index > 0 ? styles.reqRowDivided : null,
                    pressed && openable ? styles.pressed : null,
                  ]}
                >
                  {openingDoc === openKey ? (
                    <View style={[styles.reqWell, { backgroundColor: meta.bg }]}>
                      <ActivityIndicator size="small" color={meta.color} />
                    </View>
                  ) : (
                    <IconWell
                      icon={meta.icon}
                      size={30}
                      iconSize={14}
                      backgroundColor={meta.bg}
                      color={meta.color}
                      borderRadius={radius.md}
                    />
                  )}
                  <View style={styles.reqBody}>
                    <View style={styles.reqHead}>
                      <Text style={styles.reqType} numberOfLines={1}>
                        {request.documentType}
                      </Text>
                      <View
                        style={[styles.reqPill, { backgroundColor: meta.bg }]}
                      >
                        <Text style={[styles.reqPillText, { color: meta.color }]}>
                          {meta.label}
                        </Text>
                        {openable ? (
                          <View style={styles.reqPillIcon}>
                            <Icon name="eye" size={11} color={meta.color} />
                          </View>
                        ) : null}
                      </View>
                    </View>
                    <Text style={styles.reqMeta} numberOfLines={1}>
                      {asked}
                    </Text>
                    {received ? (
                      <Text style={styles.reqMeta} numberOfLines={1}>
                        {[
                          `Received ${formatWhen(request.fulfilledAt)}`.trim(),
                          request.documentName,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    ) : null}
                    {request.note ? (
                      <Text style={styles.reqNote}>“{request.note}”</Text>
                    ) : null}
                    {canWithdraw ? (
                      <Pressable
                        onPress={() => confirmWithdraw(request)}
                        disabled={withdrawing !== null}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Withdraw the ${request.documentType} request`}
                        accessibilityState={{ busy: withdrawing === request.id }}
                        style={({ pressed }) => [
                          styles.reqWithdraw,
                          (pressed || withdrawing === request.id) &&
                            styles.pressed,
                        ]}
                      >
                        <Icon name="x" size={11} color={palette.red} />
                        <Text style={styles.reqWithdrawText}>
                          {withdrawing === request.id
                            ? 'Withdrawing…'
                            : 'Withdraw'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </Card>
        ) : requestsLoading ? (
          <View style={styles.docEmpty}>
            <ActivityIndicator size="small" color={palette.navy} />
            <Text style={styles.docEmptyText}>Loading requests…</Text>
          </View>
        ) : requestsError ? (
          <Pressable
            onPress={refetchRequests}
            accessibilityRole="button"
            accessibilityLabel="Retry loading the document requests"
            style={({ pressed }) => [styles.docEmpty, pressed && styles.pressed]}
          >
            <Icon name="alert-circle" size={14} color={palette.slate400} />
            <Text style={styles.docEmptyText}>
              Could not load the requests. Tap to try again.
            </Text>
          </Pressable>
        ) : (
          <View style={styles.docEmpty}>
            <Icon name="file-text" size={14} color={palette.slate400} />
            <Text style={styles.docEmptyText}>No documents requested yet.</Text>
          </View>
        )}
        {/* A cancelled trip has nothing left to document — the API refuses. */}
        {trip?.status !== 'CANCELLED' ? (
          <Button
            label="Request documents"
            variant="outline"
            icon="file-text"
            iconSize={14}
            padding={9}
            fontSize={11}
            gap={6}
            borderColor={palette.border}
            onPress={openRequestDocuments}
          />
        ) : null}

        {/* The four papers the web admin produces for a trip, all handed to
            the OS share sheet: the report as a filed workbook or as a PDF with
            the photos and scans embedded, the customer's tax invoice, and the
            proof of delivery with the driver's snaps at the drop. */}
        <Text style={[styles.section, styles.sectionGap]}>DOWNLOADS</Text>
        <View style={styles.reportRow}>
          <Button
            label="Report Excel"
            variant="outline"
            icon="download"
            iconSize={14}
            flex={1}
            padding={10}
            fontSize={11}
            gap={6}
            borderColor={palette.border}
            loading={exporting === 'excel'}
            disabled={exporting !== null}
            onPress={() => runExport('excel')}
            style={styles.btnGap}
          />
          <Button
            label="Report PDF"
            variant="outline"
            icon="file-text"
            iconSize={14}
            flex={1}
            padding={10}
            fontSize={11}
            gap={6}
            borderColor={palette.border}
            loading={exporting === 'pdf'}
            disabled={exporting !== null}
            onPress={() => runExport('pdf')}
          />
        </View>
        <View style={[styles.reportRow, styles.reportRowGap]}>
          <Button
            label="Invoice"
            variant="outline"
            icon="receipt"
            iconSize={14}
            flex={1}
            padding={10}
            fontSize={11}
            gap={6}
            borderColor={palette.border}
            loading={exporting === 'invoice'}
            disabled={exporting !== null}
            onPress={() => runExport('invoice')}
            style={delivered ? styles.btnGap : undefined}
          />
          {/*
            * Only once the load has been handed over — the web shows its POD
            * on `hasDelivery` (`TripProfile.tsx:3024-3039`). Before that there
            * is nothing to prove, and the server refuses the file, so the
            * button only ever led to an error.
            */}
          {delivered ? (
            <Button
              label="Delivery Proof"
              variant="outline"
              icon="clipboard-check"
              iconSize={14}
              flex={1}
              padding={10}
              fontSize={11}
              gap={6}
              borderColor={palette.border}
              loading={exporting === 'pod'}
              disabled={exporting !== null}
              onPress={() => runExport('pod')}
            />
          ) : null}
        </View>
        </>
        ) : null}

        {/* Money — revenue billed, payments received, running costs. The last
            card when no report follows, so the page ends on the content
            padding alone. */}
        {trip ? (
          <Card
            padding={11}
            marginBottom={hasTail ? 10 : 0}
            onPress={openFinance}
            accessibilityLabel="Payments and revenue"
          >
            <View style={styles.financeRow}>
              <IconWell
                icon="credit-card"
                size={34}
                iconSize={16}
                backgroundColor={palette.navyTint}
                color={palette.navy}
                borderRadius={radius.md}
              />
              <View style={styles.financeBody}>
                <Text style={styles.financeTitle}>Payments &amp; Revenue</Text>
                <Text style={styles.financeSub} numberOfLines={1}>
                  Fare, payments received and trip expenses
                </Text>
              </View>
              <Icon name="chevron-right" size={18} color={palette.slate400} />
            </View>
          </Card>
        ) : null}

        {/* The customer's delivery report in full — rating, condition, what
            went wrong, photos and comments — and under it the office's
            conversation with the customer about it: at the very end, below
            everything else, as on the web panel. The completion card above
            keeps the summary, and its "View report" / "Reply" scroll here.
            Each block is a direct child of the scroll content, so its measured
            offset is the scroll position. The last card drops its bottom
            margin, so the page ends on the content padding alone. */}
        {trip && report ? (
          <View
            onLayout={event => {
              reportY.current = event.nativeEvent.layout.y;
            }}
          >
            <Text style={[styles.section, styles.sectionGap]}>
              {'CUSTOMER\u2019S DELIVERY REPORT'}
            </Text>
            <DeliveryReportCard
              report={report}
              style={showReplies ? undefined : styles.lastCard}
            />
          </View>
        ) : null}
        {trip && showReplies ? (
          <View
            onLayout={event => {
              repliesY.current = event.nativeEvent.layout.y;
            }}
          >
            {report ? null : (
              <Text style={[styles.section, styles.sectionGap]}>
                REPLIES TO THE CUSTOMER
              </Text>
            )}
            <ReportConversationCard
              problem={problem}
              replies={replies}
              customerName={knownCustomer}
              onNotice={setToast}
              style={[report ? styles.conversationGap : null, styles.lastCard]}
            />
          </View>
        ) : null}
      </Content>

      {/* What the last document change did — between the content and the
          footer, so it never covers the button reached for next. */}
      <Toast
        message={toast}
        onHide={hideToast}
        // A longer confirmation (Edit locations names who was told) stays
        // longer, and Edit Booking's for seven seconds, as on the web panel.
        duration={toast && (toast.length > 90 || toast === savedToast) ? 7000 : undefined}
      />

      <Footer row>
        <Button
          label="Timeline"
          variant="outline"
          icon="clipboard-list"
          iconSize={14}
          flex={1}
          padding={10}
          fontSize={11}
          gap={5}
          borderColor={palette.border}
          onPress={openTimeline}
        />
        {/* Only while the load is moving — a scheduled trip has nothing to
            follow yet, and a delivered or cancelled one has stopped. */}
        {canTrackLive(trip) ? (
          <Button
            label="Track Live"
            variant="gold"
            icon="map-pin"
            iconSize={14}
            flex={1.5}
            padding={10}
            fontSize={11}
            gap={5}
            onPress={trackLive}
          />
        ) : null}
      </Footer>

      {trip ? (
        <CompletionReviewSheet
          visible={reviewing}
          tripId={String(trip.id ?? tripId)}
          reference={String(trip.reference ?? '')}
          deliveredAt={deliveredAt}
          receiver={{
            name: (trip.receiverName as string | null) ?? null,
            phone: signedPhone || null,
            remarks: (trip.remarks as string | null) ?? null,
          }}
          report={report}
          resolution={resolution}
          mark={replyMark}
          openProblem={openProblem}
          readyToComplete={readyToComplete}
          documents={documents}
          onClose={() => setReviewing(false)}
          onCompleted={onCompleted}
        />
      ) : null}

      {trip && editingLocations ? (
        <EditTripLocationsSheet
          booking={booking}
          bookingKey={String(booking?.reference ?? '') || bookingKey}
          tripReference={String(trip.reference ?? '')}
          customerId={customerIdOf(booking)}
          pickupLocked={pickupLocked}
          driverName={trip.driver?.user?.name ?? null}
          onClose={closeLocations}
          onSaved={onLocationsSaved}
        />
      ) : null}

      <ConfirmDialog
        visible={dialog !== null}
        tone={dialog?.tone}
        icon={dialog?.icon}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        confirmLabel={dialog?.confirmLabel}
        cancelLabel={dialog?.cancelLabel}
        onConfirm={() => dialog?.onConfirm()}
        onCancel={closeDialog}
      />

      {/* Change tracking — opened by the Edit on the live-tracking row. */}
      <TrackingSourceSheet
        visible={trackingSheet}
        tripId={tripId}
        current={tracking}
        onClose={closeTrackingSheet}
        onSaved={onTrackingSaved}
      />

      {/* Full-screen map — the same Google map, now with gestures, a
          satellite toggle and recentre, fed the same route, halts and fixes. */}
      <Modal
        visible={fullMap}
        animationType="slide"
        onRequestClose={closeFullMap}
        statusBarTranslucent
        navigationBarTranslucent
      >
        <SafeAreaProvider initialMetrics={initialWindowMetrics}>
          <FullMapFrame onClose={closeFullMap}>
            {topInset => (
              <DriverGeoMap
                interactive
                topInset={topInset}
                driver={geoDriver}
                vehicle={geoVehicle}
                pickup={pickupCoord}
                drop={dropCoord}
                routeCoordinates={road?.path}
                route={routeSplit}
                distance={dist}
                halts={halts}
                style={styles.fullMap}
              />
            )}
          </FullMapFrame>
        </SafeAreaProvider>
      </Modal>
    </Screen>
  );
};

/**
 * The full-screen map's window.
 *
 * A Modal is a window of its own, drawn edge to edge, so it measures its own
 * safe area (a provider inside it) rather than borrowing the screen's. The
 * insets used to come from the screen: the top was right by luck, but nothing
 * lifted the bottom, so the Map | Satellite switch and the legend — pinned to
 * the map's bottom edge — sat under the iPhone home indicator and the Android
 * gesture bar, where a tap is a system swipe. The map now stops above it.
 */
const FullMapFrame: React.FC<{
  onClose: () => void;
  children: (topInset: number) => React.ReactNode;
}> = ({ onClose, children }) => {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.fullWrap, { paddingBottom: insets.bottom }]}>
      {children(insets.top)}
      <Pressable
        style={[styles.mapClose, { top: insets.top + s(12) }]}
        onPress={onClose}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="Close full-screen map"
      >
        <Icon name="x" size={20} color={palette.navy} />
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  routeRow: { flexDirection: 'row', alignItems: 'flex-start' },
  quietNotice: { marginBottom: s(8) },
  driverApp: { marginTop: s(10) },
  routeBody: { flex: 1, minWidth: 0, marginLeft: s(11) },
  routeLabel: font(8, '800', { color: palette.slate500, letterSpacing: 0.8 }),
  routePlace: font(13, '800', { color: palette.navy }),
  routeAddr: font(10, '500', { color: palette.slate500 }),
  routeDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.border,
    marginVertical: s(10),
    marginLeft: s(43),
  },
  receiverGap: { marginTop: s(8) },
  receiverGapTight: { marginTop: s(6) },
  // ROUTE, with Edit booking details at its right — the web's card header.
  routeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(8),
  },
  routeHeadTitle: font(9, '800', { color: palette.red, letterSpacing: 1 }),
  editBookingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  editBookingText: { ...font(9.5, '800', { color: palette.navy }), marginLeft: s(4) },
  // Under LOAD & VEHICLE (whose card keeps 10 below it).
  historyGap: { marginTop: s(4) },

  financeRow: { flexDirection: 'row', alignItems: 'center' },
  financeBody: { flex: 1, minWidth: 0, marginHorizontal: s(11) },
  financeTitle: font(12, '800', { color: palette.navy }),
  financeSub: font(9, '500', { color: palette.slate500 }),

  hero: {
    borderRadius: radius.xl,
    padding: s(14),
    marginBottom: s(12),
    overflow: 'hidden',
  },
  heroBody: { position: 'relative' },
  heroHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(8),
  },
  heroRef: { ...font(14, '800', { color: palette.white }), marginRight: s(8) },
  // `flexShrink` so the longest phase ("DELIVERED · AWAITING COMPLETION")
  // truncates at a large system font size instead of running off the hero.
  heroChip: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    paddingVertical: s(4),
    paddingHorizontal: s(10),
    backgroundColor: alpha.gold20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.gold40,
    borderRadius: s(20),
  },
  heroChipText: {
    ...font(8, '800', { color: palette.gold, letterSpacing: 1 }),
    marginLeft: s(5),
    flexShrink: 1,
  },
  heroRoute: { flexDirection: 'row', alignItems: 'center' },
  // `flexShrink: 1` so a long place truncates instead of pushing the arrow and
  // the drop off the card.
  heroCity: { ...font(13, '800', { color: palette.white }), flexShrink: 1 },
  heroCityFrom: { marginRight: s(8) },
  heroCityTo: { marginLeft: s(8) },
  progressBlock: { marginTop: s(10) },
  progressHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: s(4),
  },
  progressText: { ...font(9, '800', { color: palette.white }), opacity: 0.85 },
  track: {
    height: s(5),
    backgroundColor: alpha.white15,
    borderRadius: s(3),
    overflow: 'hidden',
  },
  fill: { height: '100%', width: '21%', borderRadius: s(3) },
  heroEta: { ...font(9.5, '800', { color: palette.gold }), marginTop: s(6) },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(14) },

  replayBtn: { marginTop: s(8) },
  haltsOff: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: s(10),
    marginBottom: s(8),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
    borderWidth: 1,
    borderColor: palette.redSoft,
  },
  haltsOffText: {
    ...font(9.5, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(8),
  },
  fullWrap: { flex: 1, backgroundColor: palette.screenBg },
  fullMap: { borderRadius: 0 },
  mapClose: {
    position: 'absolute',
    left: s(12),
    width: s(40),
    height: s(40),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.mapMarker,
  },

  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(8),
  },
  driverAvatar: {
    width: s(36),
    height: s(36),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverInitials: font(11, '800', { color: palette.white }),
  presence: {
    position: 'absolute',
    bottom: s(-1),
    right: s(-1),
    width: s(11),
    height: s(11),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
    borderWidth: s(2),
    borderColor: palette.white,
  },
  // Shared by the driver, vehicle and completion rows; always second in each.
  driverBody: { flex: 1, marginLeft: s(10) },
  driverName: font(11, '800', { color: palette.navy }),
  driverPhone: font(9, '400', { color: palette.slate500 }),
  callGold: {
    width: s(30),
    height: s(30),
    marginLeft: s(10),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vehicleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: s(8),
    borderTopWidth: s(1),
    borderTopColor: palette.gray200,
    borderStyle: 'dashed',
  },
  // The third row of the card, under the vehicle, with the same dashed rule.
  trackingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(8),
    paddingTop: s(8),
    borderTopWidth: s(1),
    borderTopColor: palette.gray200,
    borderStyle: 'dashed',
  },
  trackingBody: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  trackingKicker: font(8, '800', { color: palette.slate500, letterSpacing: 0.8 }),
  trackingHelp: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(1),
  },
  // What Save just did, in green, until it clears a few seconds later.
  trackingNote: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(8),
    paddingVertical: s(6),
    paddingHorizontal: s(9),
    backgroundColor: palette.greenTint,
    borderRadius: radius.md,
  },
  trackingNoteText: {
    ...font(9, '700', { color: palette.green }),
    flex: 1,
    marginLeft: s(6),
  },
  reassignBtn: { marginTop: s(10) },

  /* DRIVER & VEHICLE PAPERS — a head per party, its papers under it. */
  papersHead: { flexDirection: 'row', alignItems: 'center' },
  papersName: {
    ...font(11, '800', { color: palette.navy }),
    flex: 1,
    minWidth: 0,
    marginHorizontal: s(6),
  },
  papersBody: { marginTop: s(7) },
  papersState: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(6),
  },
  // The vehicle half, under the driver's, behind the card's dashed rule.
  papersSplit: {
    marginTop: s(10),
    paddingTop: s(10),
    borderTopWidth: s(1),
    borderTopColor: palette.gray200,
    borderStyle: 'dashed',
  },
  /* The completion card's heading row — icon beside the state it reports. */
  approveHead: { flexDirection: 'row', alignItems: 'center' },
  // The customer's confirmation under an approved trip's heading.
  custLine: {
    ...font(9, '800', { color: palette.green }),
    marginTop: s(8),
  },
  // The office's note for the customer, run on after the tick.
  custNote: font(9, '500', { color: palette.slate500 }),
  /* The completion checklist — margins, not `gap`, for the column spacing. */
  checkIntro: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginBottom: s(10),
  },
  stepAction: { marginTop: s(8) },
  problemBanner: { marginBottom: s(10) },
  conversationGap: { marginTop: s(10) },
  /** The page's final card — the content padding alone ends the scroll. */
  lastCard: { marginBottom: 0 },
  formActions: { flexDirection: 'row', marginTop: s(8) },
  /** The row gap on the first of two side-by-side buttons. */
  btnGap: { marginRight: s(8) },
  completionError: {
    ...font(10, '700', { color: palette.red, lineHeight: 1.4 }),
    marginTop: s(10),
  },
  gps: font(9, '800', { color: palette.gold }),

  // The empty / loading / retry line under Document requests.
  docEmpty: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(12),
    padding: s(11),
    backgroundColor: palette.surfaceAlt,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  reportRow: { flexDirection: 'row', marginBottom: s(12) },
  // The second pair sits tight under the first — one block of downloads, not
  // two lists that happen to be near each other.
  reportRowGap: { marginTop: s(-4) },
  docEmptyText: {
    ...font(9, '600', { color: palette.slate500 }),
    flex: 1,
    marginLeft: s(8),
  },

  /* Document requests — one row per ask, divided by a hairline. Margins, not
     `gap`, keep the column spacing honest on the New Architecture. */
  reqRow: { flexDirection: 'row', alignItems: 'flex-start' },
  reqRowDivided: {
    marginTop: s(10),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  // Stands in for the icon well while the received paper is being opened.
  reqWell: {
    width: s(30),
    height: s(30),
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reqBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  reqHead: { flexDirection: 'row', alignItems: 'center' },
  reqType: {
    ...font(11, '800', { color: palette.navy }),
    flex: 1,
    marginRight: s(8),
  },
  reqPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.sm,
  },
  reqPillText: {
    ...font(8, '800', { letterSpacing: 0.4 }),
    textTransform: 'uppercase',
  },
  reqPillIcon: { marginLeft: s(4) },
  reqMeta: { ...font(9, '500', { color: palette.slate500 }), marginTop: s(2) },
  reqNote: {
    ...font(9, '600', { color: palette.slate700, lineHeight: 1.4 }),
    marginTop: s(4),
  },
  reqWithdraw: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(7),
    paddingVertical: s(4),
    paddingHorizontal: s(9),
    borderRadius: radius.full,
    borderWidth: s(1),
    borderColor: palette.redSoft,
  },
  reqWithdrawText: {
    ...font(9, '800', { color: palette.red }),
    marginLeft: s(4),
  },

  pressed: { opacity: 0.8 },
});
