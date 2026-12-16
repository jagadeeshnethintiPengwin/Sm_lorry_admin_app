import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { CommonActions, useNavigation, useRoute } from '@react-navigation/native';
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
  FleetPapers,
  Footer,
  Icon,
  IconWell,
  ListState,
  PaperList,
  RadialGlow,
  Screen,
  Select,
  TRACKING_HELP,
  TRACKING_LABEL,
  TRACKING_SOURCES,
  TrackingSourcePicker,
  TrackingEditChip,
  TrackingSourceSheet,
  Toast,
  canChangeTracking,
  HaltAlertsPicker,
  haltBody,
  useFleetHaltMinutes,
  type HaltChoice,
  asTrackingSource,
  bookedForOf,
} from '@components/index';
import { alpha, gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import {
  bookingService,
  documentService,
  driverService,
  vehicleService,
  type TrackingSource,
} from '@services/fleet.service';
import { openExternalUrl } from '@utils/openExternalUrl';
import { distanceOf, formatPlanned, type DistanceSource } from '@utils/distance';
import { driverPapers } from '@utils/fleetPapers';
import { useApi } from '@hooks/useApi';
import { BookingActivity } from '@components/bookings/BookingActivity';
import { BookingChangeHistory } from '@components/bookings/BookingChangeHistory';
import { BookingDocuments } from '@components/bookings/BookingDocuments';
import { RejectBookingSheet } from '@components/bookings/RejectBookingSheet';
import { ApproveAssignDialog } from '@components/bookings/ApproveAssignDialog';
import type { TripDocumentRow } from '@utils/tripDocuments';
import { bookingsOpsService } from '@services/bookings.service';
import { isOffDutyRefusal, poolLabel } from '@utils/driverPool';
import {
  BLOCKED_DRIVERS_NOTE,
  BLOCKED_VEHICLES_NOTE,
  DOCS_NOT_APPROVED,
  blockedPickMessage,
  driverDocsBlocked,
  eligibleFirst,
  vehicleDocsBlocked,
  withHeldBackLorries,
} from '@utils/assignEligibility';
import type { ConfirmTone } from '@components/modals/ConfirmDialog';
import type { IconName } from '@components/common/Icon';

/** A pending decision or outcome, shown by the dialog at the foot of the screen. */
type Dialog = {
  tone: ConfirmTone;
  icon: IconName;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
};

/**
 * Screen 17 — Review Booking.
 *
 *   navy hero (#ST-2026-8842, blinking PENDING chip, route, meta strip) ·
 *   CUSTOMER card (the full record, call / WhatsApp, Full details) · LOCATIONS (loading / unloading + receiver) · PACKAGE 2×2 ·
 *   attached documents pair · ASSIGN VEHICLE and ASSIGN DRIVER selects, each
 *   with the confirmed best-match card and its papers (Issued · Valid till,
 *   expired / expiring / not approved called out) · Reject / Approve &
 *   Dispatch footer
 */
/*
 * The assign lists were three hardcoded lorries and three hardcoded people,
 * whose values (`AP39TR4522`, `manoj`) were registration plates and first
 * names — not ids. Approving could never have worked against the API, which
 * takes a `vehicleId` and a `driverId`.
 */

/** `2026-09-01T…` -> `01 Sep 2026`, and anything unparseable -> `—`. */
function formatDate(iso?: unknown): string {
  if (typeof iso !== 'string' || !iso) {
    return '—';
  }
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) {
    return '—';
  }
  return when.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * `Submitted 5 min ago` — the web hero's third fact, so an approver sees how
 * long the customer has been waiting. Nothing for an unreadable time.
 */
export function submittedAgo(iso: unknown, now: number = Date.now()): string | null {
  const at = typeof iso === 'string' ? new Date(iso).getTime() : NaN;
  if (!Number.isFinite(at)) {
    return null;
  }
  const minutes = Math.max(0, Math.round((now - at) / 60000));
  if (minutes < 1) {
    return 'Submitted just now';
  }
  if (minutes < 60) {
    return `Submitted ${minutes} min ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `Submitted ${hours} h ago`;
  }
  const days = Math.round(hours / 24);
  return `Submitted ${days} ${days === 1 ? 'day' : 'days'} ago`;
}

/**
 * How the hero chip reads for each booking state.
 *
 * The chip was a fixed gold "PENDING" on every booking — right for the one
 * this screen usually opens, wrong the moment an already-approved or rejected
 * booking is viewed. Colours are chosen to read on the navy hero.
 */
const STATUS_CHIP: Record<
  string,
  { label: string; tint: string; text: string; blink: boolean }
> = {
  PENDING: { label: 'PENDING', tint: 'rgba(245,166,35,0.20)', text: palette.gold, blink: true },
  APPROVED: { label: 'APPROVED', tint: 'rgba(22,163,74,0.20)', text: '#4ade80', blink: false },
  COMPLETED: { label: 'COMPLETED', tint: 'rgba(22,163,74,0.20)', text: '#4ade80', blink: false },
  REJECTED: { label: 'REJECTED', tint: 'rgba(220,38,38,0.22)', text: '#fca5a5', blink: false },
  CANCELLED: { label: 'CANCELLED', tint: 'rgba(255,255,255,0.14)', text: palette.white, blink: false },
};

export const BookingReviewScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'BookingReview'>>();
  const { bookingId, saved } = route.params;

  const [vehicle, setVehicle] = useState('');
  const [driver, setDriver] = useState('');
  /*
   * Both feeds by default, as on the web panel: the driver's phone and the
   * lorry's box each report and the map shows whichever spoke last, so a dead
   * phone or a box out of coverage never leaves a load unseen.
   */
  const [trackingSource, setTrackingSource] = useState<TrackingSource>('DRIVER');
  // Idle-halt alerts for the trip, as the web panel asks at approval: on by
  // default, at the fleet's own threshold until the office changes it.
  const fleetHaltMinutes = useFleetHaltMinutes();
  const [halt, setHalt] = useState<HaltChoice>({ enabled: true, minutes: '' });
  const [busy, setBusy] = useState(false);

  /*
   * The dialog is state rather than an imperative call.
   *
   * `Alert.alert` fires and forgets, which is why it cannot be styled and why
   * a screen using it has no say in what the dialog looks like while a request
   * is in flight. Holding the decision here lets the same surface show the
   * question, then the spinner, then the result.
   */
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);

  /*
   * The booking being reviewed.
   *
   * The screen took a `bookingId` and never fetched it — the documents pair
   * below was a hardcoded "E-way Bill · 234 KB" and "Invoice · 1.1 MB", shown
   * on every booking whether or not either had ever been attached.
   */
  const booking = useApi(() => bookingService.get(bookingId), [bookingId], {
    cacheKey: 'booking',
  });

  // The vehicle type the customer booked. The assign list is narrowed to it so
  // a Mini Truck booking cannot be given a Bolero or a 22 ft trailer; "Show all
  // types" lifts the filter for the case where nothing of that type is free.
  const requestedType = String(booking.data?.vehicleType ?? '').trim();
  const [showAllTypes, setShowAllTypes] = useState(false);

  /*
   * Only what can actually take the job — and, by default, only of the booked
   * type.
   *
   * `/vehicles/available` and `/drivers/available` exclude anything in
   * maintenance or off duty, and — since the double-booking fix — anything
   * already carrying a load. Those are the same refusals `approve` makes, so
   * every option shown here can actually be chosen. Passing the booking's type
   * narrows the vehicles to that size server-side, matched tolerantly across
   * the "Feet"/"Ft" spellings.
   */
  const free = useApi(
    () =>
      vehicleService.available(
        showAllTypes ? undefined : requestedType || undefined,
      ),
    [requestedType, showAllTypes],
  );
  /*
   * And the lorries the free list leaves out only because their papers are not
   * cleared — so they are seen, labelled "documents not approved" and refused,
   * instead of missing without a word (see `withHeldBackLorries`).
   */
  // 100 is the most one page may ask for — the server refuses more.
  const parked = useApi(
    () => vehicleService.list({ status: 'AVAILABLE', limit: 100 }),
    [],
  );
  const fleet = useMemo(
    () => ({
      ...free,
      refetch: () => {
        parked.refetch();
        return free.refetch();
      },
      data: free.data
        ? withHeldBackLorries(
            free.data,
            parked.data ?? [],
            showAllTypes ? undefined : requestedType || undefined,
          )
        : free.data,
    }),
    [free, parked, requestedType, showAllTypes],
  );
  /*
   * Free drivers, then the off-duty ones, tagged — the web panel lists both,
   * and approving an off-duty one sends `assignOffDuty` because the office
   * chose them knowingly. `/drivers/available` alone hid every signed-off
   * driver, so an evening dispatch found nobody to send.
   */
  const roster = useApi(() => bookingsOpsService.assignableDrivers(), []);

  const [openingDoc, setOpeningDoc] = useState<string | null>(null);

  /**
   * Opens one, through a signed link.
   *
   * The eye beside each document was an `Icon`, not a control — it could not
   * be pressed at all, so an approver could see that an e-way bill existed and
   * had no way to read it before deciding.
   */
  const viewDocument = useCallback(async (id: string) => {
    setOpeningDoc(id);
    try {
      await openExternalUrl(await documentService.downloadUrl(id));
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

  /*
   * Each candidate carries its papers into the picker — the truck's RC / INS /
   * FIT / PUC, the driver's licence — with their Issued · Valid till dates, so
   * a lapsed policy is seen before the lorry is chosen, not after.
   */
  /*
   * A lorry or driver whose papers the office has not cleared cannot be
   * assigned — `approve` refuses them. The web greys such options out with
   * "— documents not approved" (`AssignPanel.tsx:413-439,487-519`); this
   * picker cannot grey a row, so they carry the same words, sit below
   * everything that can be chosen, and tapping one is refused here with the
   * reason (see `pickVehicle` / `pickDriver`) rather than by the server after
   * Approve.
   */
  const vehicleOptions = useMemo(() => {
    // The office only needs the plate, the type and whether the lorry is free
    // to pick one — not its paper validity dates. A lorry whose documents
    // aren't approved still can't be assigned, so that is said in the status
    // slot ("documents not approved") instead of a full certificate list.
    return eligibleFirst(fleet.data ?? [], vehicleDocsBlocked).map(row => ({
      value: String(row.id),
      label: [
        row.registration,
        row.type && `(${row.type})`,
        vehicleDocsBlocked(row)
          ? `— ${DOCS_NOT_APPROVED}`
          : row.status === 'IN_TRIP'
            ? '— In Trip'
            : '— Available',
      ]
        .filter(Boolean)
        .join(' '),
    }));
  }, [fleet.data]);

  const driverOptions = useMemo(() => {
    const now = new Date();
    return eligibleFirst(roster.data ?? [], driverDocsBlocked).map(row => {
      const user = (row.user ?? {}) as { name?: string };
      const name = user.name ?? 'Driver';
      return {
        value: String(row.id),
        label: driverDocsBlocked(row)
          ? `${name} — ${DOCS_NOT_APPROVED}`
          : poolLabel(name, row),
        detail: <PaperList papers={driverPapers(row, now)} />,
      };
    });
  }, [roster.data]);

  const anyVehicleBlocked = useMemo(
    () => (fleet.data ?? []).some(vehicleDocsBlocked),
    [fleet.data],
  );
  const anyDriverBlocked = useMemo(
    () => (roster.data ?? []).some(driverDocsBlocked),
    [roster.data],
  );
  /* Why the last tap on a blocked option did nothing — under its picker. */
  const [refusedPick, setRefusedPick] = useState<{
    of: 'vehicle' | 'driver';
    message: string;
  } | null>(null);

  const pickVehicle = useCallback(
    (id: string) => {
      const row = (fleet.data ?? []).find(v => String(v.id) === id);
      if (row && vehicleDocsBlocked(row)) {
        setRefusedPick({
          of: 'vehicle',
          message: blockedPickMessage(String(row.registration ?? ''), 'vehicle'),
        });
        return;
      }
      setRefusedPick(null);
      setVehicle(id);
    },
    [fleet.data],
  );
  const pickDriver = useCallback(
    (id: string) => {
      const row = (roster.data ?? []).find(d => String(d.id) === id);
      if (row && driverDocsBlocked(row)) {
        setRefusedPick({
          of: 'driver',
          message: blockedPickMessage(
            String((row.user as { name?: string } | undefined)?.name ?? ''),
            'driver',
          ),
        });
        return;
      }
      setRefusedPick(null);
      setDriver(id);
    },
    [roster.data],
  );

  /*
   * A pick that is no longer on the list once it is read again — taken by
   * another dispatcher, or its papers pulled — is dropped, so Approve can
   * never send a lorry or a driver the screen no longer shows.
   */
  useEffect(() => {
    if (vehicle && fleet.data && !fleet.data.some(v => String(v.id) === vehicle)) {
      setVehicle('');
    }
  }, [fleet.data, vehicle]);
  useEffect(() => {
    if (driver && roster.data && !roster.data.some(d => String(d.id) === driver)) {
      setDriver('');
    }
  }, [roster.data, driver]);

  /*
   * What is actually selected above, for the confirmation card below it.
   *
   * That card showed `AP 39 TR 4522 · 17 Ft · 9 Ton · Available now` with a
   * gold tick, and `Manoj K · Online · 42 trips · AP 05 CH 9912` beneath the
   * driver picker — fixed text with a checkmark on it, sitting directly under
   * a real dropdown. A dispatcher reading top to bottom would take it as the
   * assignment being confirmed, approve, and send a different lorry than the
   * one on screen. It now echoes the selection, and shows nothing until one
   * has been made.
   */
  const chosenVehicle = useMemo(
    () => (fleet.data ?? []).find(row => String(row.id) === vehicle) ?? null,
    [fleet.data, vehicle],
  );
  const chosenDriver = useMemo(
    () => (roster.data ?? []).find(row => String(row.id) === driver) ?? null,
    [roster.data, driver],
  );

  const chosenDriverName =
    (chosenDriver?.user as { name?: string } | undefined)?.name ?? 'Driver';
  const chosenDriverInitials =
    chosenDriverName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase() ?? '')
      .join('') || '—';

  /*
   * The customer on the booking this screen is reviewing — every Customer
   * column plus `user { name, mobile }`, which the card below reads in full.
   */
  const customer = (booking.data as Record<string, any> | null)?.customer;

  /**
   * Reports the outcome, then returns to the list *on the bucket it moved to*.
   *
   * `goBack` alone landed the operator on Pending, where the booking they had
   * just approved is correctly absent — so a successful approval looked like
   * nothing had happened. Naming the tab puts the result on screen.
   */
  const finish = useCallback(
    (title: string, message: string, tab: 'approved' | 'rejected') => {
      setDialog({
        tone: 'success',
        icon: 'check-circle-2',
        title,
        message,
        confirmLabel: 'Done',
        onConfirm: () => {
          setDialog(null);
          navigation.navigate('Tabs', { screen: 'Bookings', params: { tab } });
        },
      });
    },
    [navigation],
  );

  /*
   * Approve & Assign asks first — the web panel's confirmation
   * (`AssignPanel.tsx:697-802`). It used to post on the first tap, creating
   * the trip and notifying the driver with no last look at which lorry and
   * which driver were about to go. `confirming` opens the card; a refusal
   * stays on it (`confirmError`), and so does the outcome (`approvedNote`).
   */
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [approvedNote, setApprovedNote] = useState<string | null>(null);
  /*
   * The driver signed off between this screen loading and Approve: the
   * server refuses, and the office may still choose them — knowingly, which
   * is what `assignOffDuty` says. The card then carries the off-duty warning
   * and the next press sends it.
   */
  const [offDutyOverride, setOffDutyOverride] = useState(false);
  const sendOffDuty = offDutyOverride || Boolean(chosenDriver?.offDuty);

  const askApprove = useCallback(() => {
    if (!vehicle || !driver) {
      setDialog({
        tone: 'gold',
        icon: 'user-cog',
        title: 'Assign first',
        message: 'Choose both a vehicle and a driver before approving.',
        confirmLabel: 'Got it',
        onConfirm: closeDialog,
      });
      return;
    }
    setConfirmError(null);
    setApprovedNote(null);
    setOffDutyOverride(false);
    setConfirming(true);
  }, [closeDialog, driver, vehicle]);

  const approve = useCallback(async () => {
    if (!vehicle || !driver || busy) {
      return;
    }
    setBusy(true);
    setConfirmError(null);
    try {
      await bookingService.approve(bookingId, {
        vehicleId: vehicle,
        driverId: driver,
        ...(sendOffDuty ? { assignOffDuty: true } : {}),
        trackingSource,
        ...haltBody(halt, fleetHaltMinutes),
      });
      setApprovedNote(
        `The trip has been raised with ${String(
          chosenVehicle?.registration ?? 'the lorry',
        )} and ${chosenDriverName}, and the driver notified.${
          sendOffDuty
            ? ' They stay offline, and untracked, until they go online to start it.'
            : ''
        }`,
      );
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : 'Could not approve';
      if (isOffDutyRefusal(detail) && !sendOffDuty) {
        setOffDutyOverride(true);
        setConfirmError(`${detail}\n\nApprove again to assign them anyway.`);
        return;
      }
      /*
       * Refused — most often the lorry or the driver was taken (or is still
       * held by a trip awaiting approval) since the lists were read. Both
       * are read again on any refusal, as the web does: the lists are a
       * snapshot, and a pick no longer on them is dropped, so the next
       * choice is made from what is free now.
       */
      fleet.refetch();
      roster.refetch();
      setConfirmError(
        /already on trip|held|assigned/i.test(detail)
          ? `${detail}. The lists have been refreshed — pick another and try again.`
          : detail,
      );
    } finally {
      setBusy(false);
    }
  }, [bookingId, busy, chosenDriverName, chosenVehicle, driver, fleet, fleetHaltMinutes, halt, roster, sendOffDuty, trackingSource, vehicle]);

  /* Done on the outcome: the list, on the bucket the booking moved to. */
  const finishApproved = useCallback(() => {
    setConfirming(false);
    setApprovedNote(null);
    navigation.navigate('Tabs', { screen: 'Bookings', params: { tab: 'approved' } });
  }, [navigation]);

  /*
   * Rejecting asks for the reason the customer is sent (3–300 characters) —
   * it used to send "Rejected by the office" behind a yes/no, so nobody was
   * ever told why. The sheet does the call; this reports where it landed.
   */
  const [rejecting, setRejecting] = useState(false);
  const reject = useCallback(() => setRejecting(true), []);
  const onRejected = useCallback(() => {
    setRejecting(false);
    finish('Booking rejected', 'The customer has been told why.', 'rejected');
  }, [finish]);

  /*
   * The booking's own details, for the hero, locations and package grid — every
   * one of which was fixed text before ("#ST-2026-8842", Kompally → Vijayawada,
   * "Steel Pipes / 12.5 Ton / 25 Bundles"), shown on every booking regardless
   * of what was actually booked. All of it has been on the record since the
   * screen was written; it simply was not read.
   */
  const b = (booking.data ?? {}) as Record<string, any>;
  const reference = b.reference ? `#${b.reference}` : '#—';
  const status = String(b.status ?? 'PENDING').toUpperCase();
  const chip = STATUS_CHIP[status] ?? STATUS_CHIP.PENDING;
  const pickupPlace: string = b.pickupPlace || '—';
  const dropPlace: string = b.dropPlace || '—';
  /*
   * The road distance is worked out when the booking is approved and kept on
   * its trip; the booking's own `distanceKm` is never filled in, so it is not
   * read. Until then the hero leaves it out and Locations says when it comes.
   */
  const planned = distanceOf(b.trip as DistanceSource | null | undefined);
  const roadKm =
    planned.plannedKm !== null
      ? formatPlanned(planned)
      : status === 'PENDING'
        ? 'Measured when approved'
        : '—';
  const heroMeta = [
    planned.plannedKm !== null ? roadKm : null,
    b.vehicleType || null,
    b.pickupAt
      ? `${formatDate(b.pickupAt)}${b.timeSlot ? `, ${b.timeSlot}` : ''}`
      : null,
    // How long the customer has waited — the web hero's "Submitted …".
    submittedAgo(b.createdAt),
  ].filter(Boolean) as string[];
  /*
   * The web's PACKAGE DETAILS, field for field — the vehicle asked for and
   * the pickup day sit here too, so the grid reads whole without the hero.
   */
  const packageCells = [
    { label: 'MATERIAL', value: b.material || '—' },
    { label: 'WEIGHT', value: b.weightTons ? `${b.weightTons} Ton` : '—' },
    { label: 'UNITS', value: b.units ? String(b.units) : '—' },
    { label: 'PACKAGE TYPE', value: b.packageType || '—' },
    { label: 'VEHICLE REQUESTED', value: b.vehicleType || '—' },
    { label: 'PICKUP DATE', value: formatDate(b.pickupAt) },
    { label: 'EXPECTED DELIVERY', value: formatDate(b.expectedAt) },
    { label: 'TIME SLOT', value: b.timeSlot || '—' },
  ];
  /*
   * The customer's special instructions. They were never drawn here — only
   * inside Edit Booking — so an approver on the phone dispatched without
   * seeing "fragile, top-load only" or "call before arriving". Shown under
   * the package grid as the web does, and only when there are any: an empty
   * heading reads as a note the operator has missed.
   */
  const notes = typeof b.notes === 'string' ? b.notes.trim() : '';

  /*
   * A booking is only assignable while it is pending. Once it is approved it
   * has a trip, and the pickers give way to what was actually assigned — the
   * screen was showing "Assign vehicle / Assign driver" on a booking that had
   * a lorry and a driver on the road, inviting a second dispatch of a job
   * already out. `trip` carries both, joined by the API.
   */
  const isPending = status === 'PENDING';
  const trip = (b.trip ?? null) as Record<string, any> | null;
  const assignedVehicle = (trip?.vehicle ?? null) as Record<string, any> | null;
  const assignedDriver = (trip?.driver ?? null) as Record<string, any> | null;

  /*
   * The assigned pair's papers, read from their own records.
   *
   * The booking joins the vehicle's columns and only the driver's Aadhaar and
   * PAN numbers — no dates — so the licence and the truck's papers come from
   * `/drivers/:id` and `/vehicles/:id`. Nothing is asked while the booking is
   * still pending: there is no pair yet.
   */
  const assignedVehicleId = assignedVehicle?.id ? String(assignedVehicle.id) : '';
  const assignedDriverId = assignedDriver?.id ? String(assignedDriver.id) : '';
  const assignedVehicleRecord = useApi(
    () =>
      assignedVehicleId
        ? vehicleService.get(assignedVehicleId)
        : Promise.resolve(null),
    [assignedVehicleId],
  );
  const assignedDriverRecord = useApi(
    () =>
      assignedDriverId
        ? driverService.get(assignedDriverId)
        : Promise.resolve(null),
    [assignedDriverId],
  );
  /*
   * How the trip is followed; the column is never empty (it defaults to BOTH).
   *
   * Switchable while the trip is on the road, through the same sheet Trip
   * Details uses. `savedTracking` holds the new value between Save and the
   * booking's re-read, so the card never shows the old feed under a note
   * naming the new one; any fresh read is the truth again.
   */
  const [trackingSheet, setTrackingSheet] = useState(false);
  const [savedTracking, setSavedTracking] = useState<TrackingSource | null>(
    null,
  );
  const [trackingNote, setTrackingNote] = useState('');
  const canEditTracking = canChangeTracking(trip);
  const tripTracking =
    savedTracking ?? asTrackingSource(trip?.trackingSource);
  const tripTrackingIcon =
    TRACKING_SOURCES.find(option => option.value === tripTracking)?.icon ??
    'layers';

  useEffect(() => {
    setSavedTracking(null);
  }, [booking.data]);

  // A confirmation, not a record — the trip's timeline keeps that.
  useEffect(() => {
    if (!trackingNote) {
      return;
    }
    const timer = setTimeout(() => setTrackingNote(''), 6000);
    return () => clearTimeout(timer);
  }, [trackingNote]);

  const refetchBooking = booking.refetch;

  /*
   * The booking's own papers, managed in place — Add, Replace, Rename, Change
   * type, Delete — through the same section and sheet as Trip Details. After
   * a change the booking is read again and the toast says what happened.
   */
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  /*
   * Edit Booking's confirmation, handed back on this route — "Booking #SMB214
   * updated — Weight. The customer and driver have been told." — said in the
   * toast for seven seconds, as the web panel's notice is, then taken off the
   * route so the same words can come back after the next save.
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
  const onDocumentsChanged = useCallback(
    (message: string) => {
      setToast(message);
      refetchBooking();
    },
    [refetchBooking],
  );
  const viewBookingDocument = useCallback(
    (doc: TripDocumentRow) => viewDocument(doc.id),
    [viewDocument],
  );
  /** The trip the booking became — where the driver's own papers are. */
  const openTrip = useCallback(
    (tripId: string) => navigation.navigate('TripDetails', { tripId }),
    [navigation],
  );

  /*
   * Correcting the booking — any field, at any stage — on its own screen.
   * Coming back re-reads this one as it regains focus (`useApi`), so the
   * details, the assign list's vehicle type and the change history below all
   * show the save.
   */
  const editBooking = useCallback(
    () => navigation.navigate('EditBooking', { bookingId }),
    [navigation, bookingId],
  );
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
      refetchBooking();
    },
    [refetchBooking],
  );
  const assignedDriverName: string =
    (assignedDriver?.user as { name?: string } | undefined)?.name ?? 'Driver';
  const assignedDriverMobile: string =
    (assignedDriver?.user as { mobile?: string } | undefined)?.mobile ?? '';
  const assignedDriverInitials =
    assignedDriverName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase() ?? '')
      .join('') || '—';
  const callAssignedDriver = () => {
    if (assignedDriverMobile) {
      Linking.openURL(`tel:${assignedDriverMobile}`).catch(() => undefined);
    }
  };

  /*
   * Pull down to read the booking again — and, while it is pending, who is
   * free: the assign lists are a snapshot another dispatcher can overtake.
   */
  const refreshAll = () => {
    refetchBooking();
    if (isPending) {
      fleet.refetch();
      roster.refetch();
    }
  };

  /*
   * Nothing to review until the booking has been read.
   *
   * Every field below falls back to a dash and the status to PENDING, so
   * while the request was out — or after it failed — the screen drew an
   * invented pending booking, "#—" with Reject live in the footer, and a
   * failure looked like a booking with nothing on it. The web panel shows
   * "Loading…" and "Could not open this booking" instead; so does this.
   * (A retry with nothing on screen is a load in `useApi`, so it spins.)
   */
  if (!booking.data) {
    return (
      <Screen backgroundColor={palette.white}>
        <AppHeader
          title="Review Booking"
          subtitle={reference}
          showBack
          onBackPress={navigation.goBack}
        />
        <Content>
          <ListState
            loading={booking.loading}
            error={booking.error}
            what="the booking"
            onRetry={refetchBooking}
          />
        </Content>
      </Screen>
    );
  }

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Review Booking"
        subtitle={reference}
        showBack
        onBackPress={navigation.goBack}
      />

      <Content
        refreshControl={
          <RefreshControl
            refreshing={booking.refreshing}
            onRefresh={refreshAll}
            tintColor={palette.navy}
          />
        }
      >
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
              <Text style={styles.heroRef}>{reference}</Text>
              <View
                style={[
                  styles.heroChip,
                  { backgroundColor: chip.tint, borderColor: chip.tint },
                ]}
              >
                {chip.blink ? <BlinkDot color={chip.text} size={5} /> : null}
                <Text
                  style={[
                    styles.heroChipText,
                    { color: chip.text },
                    chip.blink ? styles.heroChipTextAfterDot : null,
                  ]}
                >
                  {chip.label}
                </Text>
              </View>
            </View>

            <View style={styles.heroRoute}>
              <Text style={[styles.heroCity, styles.heroCityFrom]} numberOfLines={1}>
                {pickupPlace}
              </Text>
              <Icon name="arrow-right" size={14} color={palette.gold} />
              <Text style={[styles.heroCity, styles.heroCityTo]} numberOfLines={1}>
                {dropPlace}
              </Text>
            </View>

            {heroMeta.length ? (
              <View style={styles.heroMeta}>
                {heroMeta.map((part, i) => (
                  // By position: two parts can read alike (a type and a slot).
                  <React.Fragment key={`${i}-${part}`}>
                    {i > 0 ? (
                      <Text style={styles.heroMetaDivider}>|</Text>
                    ) : null}
                    <Text style={styles.heroMetaText} numberOfLines={1}>
                      {part}
                    </Text>
                  </React.Fragment>
                ))}
              </View>
            ) : null}
          </View>
        </LinearGradient>

        {/*
          The customer on this booking, not a fixed one — and the whole
          record, so an approver can check the KYC, the GSTIN and the address
          before dispatching, and reach the shipper, without leaving the
          booking.

          This card read `SS · Sri Sai Traders · Rajesh Kumar · 28 trips ·
          98% on-time` on every booking in the system — a company, a contact
          and two statistics, none of them belonging to the shipment being
          reviewed.
        */}
        <CustomerCard
          customer={customer}
          sender={{
            name: (booking.data as Record<string, any> | null)?.senderName,
            phone: (booking.data as Record<string, any> | null)?.senderPhone,
          }}
          bookedFor={bookedForOf(b)}
          style={styles.sectionGap}
        />

        {/* Locations */}
        <Text style={[styles.section, styles.sectionGap]}>LOCATIONS</Text>
        <Card padding={11}>
          <View style={styles.locRow}>
            <IconWell
              icon="warehouse"
              size={26}
              iconSize={14}
              backgroundColor={palette.navyTint}
              color={palette.navy}
              borderRadius={radius.md}
              style={styles.locIcon}
            />
            <View style={styles.locBody}>
              <Text style={styles.locLabel}>LOADING AREA</Text>
              <Text style={styles.locName}>{pickupPlace}</Text>
              <Text style={styles.locAddress}>{b.pickupAddress || '—'}</Text>
            </View>
          </View>

          <View style={[styles.locRow, styles.locRowGap]}>
            <IconWell
              icon="flag"
              size={26}
              iconSize={14}
              backgroundColor={palette.redTint}
              color={palette.red}
              borderRadius={radius.md}
              style={styles.locIcon}
            />
            <View style={styles.locBody}>
              <Text style={styles.locLabel}>UNLOADING AREA</Text>
              <Text style={styles.locName}>{dropPlace}</Text>
              <Text style={styles.locAddress}>{b.dropAddress || '—'}</Text>
              {/* Whom the load is handed to at the drop — what an approver
                  checks before dispatch, and the number the driver will ring. */}
              <ContactPersonRow
                label="RECEIVER"
                name={b.receiverName}
                phone={b.receiverPhone}
                emptyText="No receiver named on the booking"
                style={styles.receiverGap}
              />
            </View>
          </View>

          <View style={styles.locDistance}>
            <Text style={styles.locLabel}>ROAD DISTANCE</Text>
            <Text style={styles.locDistanceValue}>{roadKm}</Text>
          </View>
        </Card>

        {/* Package */}
        <Text style={[styles.section, styles.sectionGap]}>PACKAGE</Text>
        <Card padding={12}>
          <View style={styles.pkgGrid}>
            {packageCells.map((item, index) => (
              <View
                key={item.label}
                style={[styles.pkgCell, index % 2 === 0 && styles.pkgCellLeft]}
              >
                <Text style={styles.pkgLabel}>{item.label}</Text>
                <Text style={styles.pkgValue}>{item.value}</Text>
              </View>
            ))}
          </View>
          {notes ? (
            <View style={styles.notes}>
              <Text style={styles.pkgLabel}>SPECIAL INSTRUCTIONS</Text>
              <Text style={styles.notesText}>{notes}</Text>
            </View>
          ) : null}
        </Card>

        {/* Correct anything above — the route, the load, the schedule, the
            contacts — at any stage; the customer and driver are told. */}
        <Button
          label="Edit booking details"
          variant="outline"
          icon="pencil"
          iconSize={13}
          padding={10}
          fontSize={11.5}
          gap={6}
          borderColor={palette.border}
          accessibilityHint="Change the route, vehicle type, cargo, schedule, contacts or instructions"
          onPress={editBooking}
          style={styles.editBtn}
        />

        {/* The booking's own papers, each manageable; said plainly when
            there are none, since a missing e-way bill is a reason to hold. */}
        {booking.data ? (
          <View style={styles.docSection}>
            <BookingDocuments
              bookingId={bookingId}
              reference={b.reference ? String(b.reference) : undefined}
              documents={b.documents}
              trip={b.trip}
              openingId={openingDoc}
              onView={viewBookingDocument}
              onChanged={onDocumentsChanged}
              onOpenTrip={openTrip}
            />
          </View>
        ) : null}

        {isPending ? (
        <>
        {/* Assign vehicle */}
        <Text style={styles.section}>ASSIGN VEHICLE</Text>
        <Card padding={11}>
          <Select
            label="Vehicle"
            searchable
            searchPlaceholder="Search registration or type"
            options={vehicleOptions}
            value={vehicle}
            onChange={pickVehicle}
            placeholder={
              fleet.loading
                ? 'Loading vehicles…'
                : vehicleOptions.length
                  ? 'Select a vehicle'
                  : !showAllTypes && requestedType
                    ? `No ${requestedType} free`
                    : 'No vehicle is free right now'
            }
            marginBottom={requestedType ? 6 : 10}
          />

          {requestedType ? (
            <Pressable
              onPress={() => {
                // Widening (or re-narrowing) can drop the chosen lorry from the
                // list, so clear the selection when the filter flips.
                setShowAllTypes(v => !v);
                setVehicle('');
                setRefusedPick(null);
              }}
              accessibilityRole="button"
              accessibilityLabel={
                showAllTypes
                  ? `Show only ${requestedType}`
                  : 'Show all vehicle types'
              }
              style={styles.typeToggle}
            >
              <Text style={styles.typeToggleText}>
                {showAllTypes
                  ? `Showing all types · only ${requestedType}`
                  : `Showing ${requestedType} only · show all types`}
              </Text>
            </Pressable>
          ) : null}

          {refusedPick?.of === 'vehicle' ? (
            <Text style={styles.pickRefused} accessibilityLiveRegion="polite">
              {refusedPick.message}
            </Text>
          ) : anyVehicleBlocked ? (
            <Text style={styles.pickNote}>{BLOCKED_VEHICLES_NOTE}</Text>
          ) : null}

          {chosenVehicle ? (
            <View style={styles.matchGold}>
              <IconWell
                icon="truck"
                size={38}
                iconSize={20}
                backgroundColor={palette.white}
                color={palette.gold}
                borderRadius={radius.lg}
              />
              <View style={styles.matchBody}>
                <Text style={styles.matchTitle} numberOfLines={1}>
                  {String(chosenVehicle.registration ?? '—')}
                </Text>
                <Text style={styles.matchMetaGold}>
                  {[
                    chosenVehicle.type,
                    chosenVehicle.capacity,
                    chosenVehicle.status === 'IN_TRIP'
                      ? 'In trip'
                      : 'Available now',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              <Icon name="check" size={16} color={palette.gold} />
            </View>
          ) : null}

          {/* The chosen lorry's papers. Approval is refused while any is
              unapproved (the server's rule, its sentence shown if it says
              no); an expired or expiring one is called out here first. */}
          {chosenVehicle ? (
            <FleetPapers
              of="vehicle"
              record={chosenVehicle}
              chip="issues"
              alerts
              reviewBlocks
              style={styles.matchPapers}
            />
          ) : null}
        </Card>

        {/* Assign driver */}
        <Text style={[styles.section, styles.sectionGap]}>ASSIGN DRIVER</Text>
        <Card padding={11}>
          <Select
            label="Driver"
            searchable
            searchPlaceholder="Search name"
            options={driverOptions}
            value={driver}
            onChange={pickDriver}
            placeholder={
              roster.loading
                ? 'Loading drivers…'
                : driverOptions.length
                  ? 'Select a driver'
                  : 'No driver is on duty right now'
            }
            marginBottom={10}
          />

          {refusedPick?.of === 'driver' ? (
            <Text style={styles.pickRefused} accessibilityLiveRegion="polite">
              {refusedPick.message}
            </Text>
          ) : anyDriverBlocked ? (
            <Text style={styles.pickNote}>{BLOCKED_DRIVERS_NOTE}</Text>
          ) : null}

          {chosenDriver ? (
            <View style={styles.matchNavy}>
              <View>
                <View style={styles.driverAvatar}>
                  <Text style={styles.driverInitials}>
                    {chosenDriverInitials}
                  </Text>
                </View>
                <View style={styles.presence} />
              </View>

              <View style={styles.matchBody}>
                <Text style={styles.matchTitle} numberOfLines={1}>
                  {chosenDriverName}
                </Text>
                <View style={styles.driverMetaRow}>
                  <View style={styles.onlineDot} />
                  <Text style={[styles.matchMeta, styles.driverMetaText]}>
                    {[
                      String(chosenDriver.status ?? '').replace(/_/g, ' '),
                      Number(chosenDriver.totalTrips ?? 0) > 0
                        ? `${chosenDriver.totalTrips} trips`
                        : null,
                      (chosenDriver.vehicle as { registration?: string } | null)
                        ?.registration,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
              </View>

              <Icon name="check" size={16} color={palette.gold} />
            </View>
          ) : null}

          {chosenDriver ? (
            <FleetPapers
              of="driver"
              record={chosenDriver}
              alerts
              reviewBlocks
              style={styles.matchPapers}
            />
          ) : null}
        </Card>

        {/*
          Where the trip's live position will come from — the web panel's
          LIVE TRACKING card, sent with the approval as `trackingSource`.
        */}
        {/* Idle-halt alerts — the web panel's HALT ALERTS card, sent with
            the approval as `haltEnabled` / `haltMinutes`. */}
        <Text style={[styles.section, styles.sectionGap]}>HALT ALERTS</Text>
        <Card padding={11} marginBottom={0}>
          <HaltAlertsPicker
            value={{
              ...halt,
              minutes: halt.minutes || String(fleetHaltMinutes),
            }}
            onChange={setHalt}
            fleetMinutes={fleetHaltMinutes}
            disabled={busy}
          />
        </Card>

        <Text style={[styles.section, styles.sectionGap]}>LIVE TRACKING</Text>
        <Card padding={11} marginBottom={0}>
          <TrackingSourcePicker
            value={trackingSource}
            onChange={setTrackingSource}
            disabled={busy}
          />
        </Card>
        </>
        ) : (
        <>
        {/* Assigned once the booking is approved — read-only, not a picker. */}
        <Text style={styles.section}>ASSIGNED VEHICLE &amp; DRIVER</Text>
        <Card padding={11} marginBottom={trip ? 10 : 0}>
          {assignedVehicle ? (
            <View style={styles.matchGold}>
              <IconWell
                icon="truck"
                size={38}
                iconSize={20}
                backgroundColor={palette.white}
                color={palette.gold}
                borderRadius={radius.lg}
              />
              <View style={styles.matchBody}>
                <Text style={styles.matchTitle} numberOfLines={1}>
                  {String(assignedVehicle.registration ?? '—')}
                </Text>
                <Text style={styles.matchMetaGold}>
                  {[
                    assignedVehicle.type,
                    assignedVehicle.capacity,
                    [assignedVehicle.make, assignedVehicle.model]
                      .filter(Boolean)
                      .join(' '),
                  ]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </Text>
              </View>
              <Icon name="check" size={16} color={palette.gold} />
            </View>
          ) : null}
          {assignedVehicle && assignedVehicleRecord.data ? (
            <FleetPapers
              of="vehicle"
              record={assignedVehicleRecord.data}
              chip="issues"
              alerts
              style={styles.matchPapers}
            />
          ) : null}

          {assignedDriver ? (
            <View
              style={[
                styles.matchNavy,
                assignedVehicle ? { marginTop: s(10) } : null,
              ]}
            >
              <View>
                <View style={styles.driverAvatar}>
                  <Text style={styles.driverInitials}>
                    {assignedDriverInitials}
                  </Text>
                </View>
                <View style={styles.presence} />
              </View>

              <View style={styles.matchBody}>
                <Text style={styles.matchTitle} numberOfLines={1}>
                  {assignedDriverName}
                </Text>
                <Text style={styles.matchMeta} numberOfLines={1}>
                  {assignedDriverMobile || 'No number on file'}
                </Text>
              </View>

              <Pressable
                onPress={callAssignedDriver}
                disabled={!assignedDriverMobile}
                accessibilityRole="button"
                accessibilityLabel={
                  assignedDriverMobile
                    ? `Call ${assignedDriverName}`
                    : 'No number on file'
                }
                style={({ pressed }) => [
                  styles.callBtn,
                  !assignedDriverMobile && styles.callBtnOff,
                  pressed && styles.pressed,
                ]}
              >
                <Icon name="phone" size={14} color={palette.navy} />
              </Pressable>
            </View>
          ) : null}
          {assignedDriver && assignedDriverRecord.data ? (
            <FleetPapers
              of="driver"
              record={assignedDriverRecord.data}
              alerts
              style={styles.matchPapers}
            />
          ) : null}

          {!assignedVehicle && !assignedDriver ? (
            <View style={styles.docEmpty}>
              <Icon name="truck" size={14} color={palette.slate400} />
              <Text style={styles.docEmptyText}>
                {status === 'REJECTED' || status === 'CANCELLED'
                  ? `This booking was ${status.toLowerCase()} — no lorry was assigned.`
                  : 'No lorry or driver has been assigned yet.'}
              </Text>
            </View>
          ) : null}
        </Card>

        {/* How the trip is followed — the choice made when it was approved,
            with Edit while the trip is still on the road. */}
        {trip ? (
          <>
            <Text style={[styles.section, styles.sectionGap]}>LIVE TRACKING</Text>
            <Card padding={11} marginBottom={0}>
              <View style={styles.trackRow}>
                <IconWell
                  icon={tripTrackingIcon}
                  size={32}
                  iconSize={16}
                  backgroundColor={palette.navy}
                  color={palette.gold}
                  borderRadius={8}
                  style={styles.trackIcon}
                />
                <View style={styles.trackBody}>
                  <Text style={styles.matchTitle} numberOfLines={1}>
                    {TRACKING_LABEL[tripTracking]}
                  </Text>
                  <Text style={styles.trackHelp}>
                    {TRACKING_HELP[tripTracking]}
                  </Text>
                </View>
                {canEditTracking ? (
                  <TrackingEditChip
                    onPress={() => setTrackingSheet(true)}
                    style={styles.trackEdit}
                  />
                ) : null}
              </View>
              {trackingNote ? (
                <View style={styles.trackNote}>
                  <Icon name="check-circle-2" size={12} color={palette.green} />
                  <Text style={styles.trackNoteText}>{trackingNote}</Text>
                </View>
              ) : null}
              {/* And whether stops raise alerts on it — chosen with it. */}
              <View style={[styles.trackRow, styles.haltReadRow]}>
                <IconWell
                  icon="bell-ring"
                  size={32}
                  iconSize={16}
                  backgroundColor={
                    trip.haltEnabled === false ? palette.slate300 : palette.navyTint
                  }
                  color={trip.haltEnabled === false ? palette.slate500 : palette.navy}
                  borderRadius={8}
                  style={styles.trackIcon}
                />
                <View style={styles.trackBody}>
                  <Text style={styles.matchTitle} numberOfLines={1}>
                    {trip.haltEnabled === false
                      ? 'Idle-halt alerts · Off'
                      : `Idle-halt alerts · On${
                          trip.haltMinutes ? ` · after ${trip.haltMinutes} min` : ''
                        }`}
                  </Text>
                  <Text style={styles.trackHelp}>
                    {trip.haltEnabled === false
                      ? 'No stop alerts on this trip.'
                      : trip.haltMinutes
                        ? 'A stop longer than this warns the office, driver and customer.'
                        : 'Uses the fleet default from Settings.'}
                  </Text>
                </View>
              </View>
            </Card>
          </>
        ) : null}
        </>
        )}

        {/* Every edit made to the booking since it was placed, and by whom. */}
        {booking.data ? (
          <BookingChangeHistory bookingId={bookingId} style={styles.sectionGap} />
        ) : null}

        {/* Why it was turned down, the trip's papers, and its whole story. */}
        {booking.data ? (
          <BookingActivity booking={booking.data as Record<string, unknown>} />
        ) : null}
      </Content>

      {/* What the last document change did — above the footer, never over it. */}
      <Toast
        message={toast}
        onHide={hideToast}
        safeBottom={!isPending && !trip}
        duration={toast && toast === savedToast ? 7000 : undefined}
      />

      {isPending ? (
        <Footer row>
          <Button
            label="Reject"
            variant="outline"
            icon="x"
            iconSize={12}
            flex={1}
            padding={10}
            fontSize={11}
            gap={4}
            color={palette.red}
            borderColor={palette.redSoft}
            disabled={busy}
            onPress={reject}
          />
          {/* The web panel's words for this action — it assigns the lorry
              and driver and raises the trip. */}
          <Button
            label={busy ? 'Working…' : 'Approve & Assign'}
            variant="gold"
            icon="check-circle-2"
            flex={1.8}
            padding={10}
            fontSize={10.5}
            gap={4}
            loading={busy}
            // Nothing to approve with until both are chosen; the API requires
            // a vehicleId and a driverId and refuses the request without them.
            disabled={busy || !vehicle || !driver}
            onPress={askApprove}
          />
        </Footer>
      ) : trip ? (
        /* Approved — the action is to go and watch the trip, not re-approve it. */
        <Footer>
          <Button
            label="View Trip"
            variant="gold"
            icon="truck"
            iconSize={14}
            padding={12}
            fontSize={12}
            gap={6}
            onPress={() =>
              navigation.navigate('TripDetails', { tripId: String(trip.id) })
            }
          />
        </Footer>
      ) : null}

      <ApproveAssignDialog
        visible={confirming}
        reference={String(b.reference ?? '')}
        route={`${pickupPlace} → ${dropPlace}`}
        vehicle={
          chosenVehicle
            ? {
                registration: String(chosenVehicle.registration ?? '—'),
                type: chosenVehicle.type ? String(chosenVehicle.type) : null,
              }
            : null
        }
        driver={
          chosenDriver
            ? {
                name: chosenDriverName,
                mobile: (chosenDriver.user as { mobile?: string } | undefined)
                  ?.mobile,
                offDuty: sendOffDuty,
              }
            : null
        }
        busy={busy}
        error={confirmError}
        done={approvedNote}
        onConfirm={approve}
        onCancel={() => setConfirming(false)}
        onDone={finishApproved}
      />

      <RejectBookingSheet
        visible={rejecting}
        bookingId={bookingId}
        reference={reference}
        customerName={
          (customer?.company as string | undefined) ||
          (customer?.contactName as string | undefined)
        }
        onClose={() => setRejecting(false)}
        onRejected={onRejected}
      />

      <ConfirmDialog
        visible={dialog !== null}
        tone={dialog?.tone}
        icon={dialog?.icon}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        confirmLabel={dialog?.confirmLabel}
        cancelLabel={dialog?.cancelLabel}
        busy={busy}
        onConfirm={() => dialog?.onConfirm()}
        onCancel={closeDialog}
      />

      {/* Change tracking — opened by the Edit on the LIVE TRACKING card. */}
      {trip ? (
        <TrackingSourceSheet
          visible={trackingSheet}
          tripId={String(trip.id)}
          current={tripTracking}
          onClose={() => setTrackingSheet(false)}
          onSaved={onTrackingSaved}
        />
      ) : null}
    </Screen>
  );
};

const styles = StyleSheet.create({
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
  heroRef: font(14, '800', { color: palette.white }),
  heroChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(10),
    backgroundColor: alpha.gold20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.gold40,
    borderRadius: s(20),
  },
  heroChipText: font(8, '800', { color: palette.gold, letterSpacing: 1 }),
  heroChipTextAfterDot: { marginLeft: s(5) },
  heroRoute: { flexDirection: 'row', alignItems: 'center' },
  heroCity: { ...font(13, '800', { color: palette.white }), flexShrink: 1 },
  // Either side of the arrow, which (an `Icon`) cannot carry a margin itself.
  heroCityFrom: { marginRight: s(8) },
  heroCityTo: { marginLeft: s(8) },
  heroMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(4),
  },
  heroMetaText: {
    ...font(10, '700', { color: palette.white }),
    opacity: 0.85,
    flexShrink: 1,
  },
  // A divider only ever sits between two parts, so it carries both spaces.
  heroMetaDivider: {
    ...font(10, '700', { color: palette.white }),
    opacity: 0.4,
    marginHorizontal: s(10),
  },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(14) },
  haltReadRow: {
    marginTop: s(10),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  typeToggle: { alignSelf: 'flex-start', paddingVertical: s(4), marginBottom: s(6) },
  /* Why a blocked lorry or driver cannot be chosen — the web's grey note. */
  pickNote: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginBottom: s(8),
  },
  pickRefused: {
    ...font(9, '700', { color: palette.red, lineHeight: 1.4 }),
    marginBottom: s(8),
  },
  /* Special instructions — under the package grid, a rule above them. */
  notes: {
    marginTop: s(10),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  notesText: {
    ...font(11, '700', { color: palette.navy, lineHeight: 1.4 }),
    marginTop: s(3),
  },
  typeToggleText: font(9, '800', { color: palette.red }),

  callBtnOff: { opacity: 0.45 },
  callBtn: {
    width: s(32),
    height: s(32),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },

  locRow: { flexDirection: 'row', alignItems: 'flex-start' },
  locIcon: { marginRight: s(9) },
  locRowGap: { marginTop: s(10) },
  locBody: { flex: 1, minWidth: 0 },
  locLabel: font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),
  locName: {
    ...font(11, '800', { color: palette.navy }),
    marginTop: s(1),
  },
  locAddress: {
    ...font(9, '400', { color: palette.slate500 }),
    marginTop: s(1),
  },
  receiverGap: { marginTop: s(8) },
  locDistance: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(10),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  locDistanceValue: {
    ...font(10, '800', { color: palette.navy }),
    flexShrink: 1,
    marginLeft: s(10),
    textAlign: 'right',
  },

  /*
   * Two cells to a row: the left one carries the space between the pair, and
   * every cell the space below it, with the grid pulled up by the same amount
   * so the last row sits where it did.
   */
  pkgGrid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: s(-10) },
  pkgCell: { width: '46%', marginBottom: s(10) },
  pkgCellLeft: { marginRight: s(10) },
  pkgLabel: font(8, '800', { color: palette.slate500 }),
  pkgValue: {
    ...font(11, '800', { color: palette.navy }),
    marginTop: s(2),
  },

  // Under the package card, which keeps 10 below it, before the papers.
  editBtn: { marginTop: s(2) },
  // The section brings its own top margin; this is the room below it.
  docSection: { marginBottom: s(12) },
  docEmpty: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(12),
    marginBottom: s(12),
    padding: s(11),
    backgroundColor: palette.surfaceAlt,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  docEmptyText: {
    ...font(9, '600', { color: palette.slate500 }),
    flex: 1,
    marginLeft: s(8),
  },

  matchGold: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.goldTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.goldSoft,
    borderRadius: radius.lg,
    padding: s(10),
  },
  matchNavy: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.navyTint,
    borderRadius: radius.lg,
    padding: s(10),
  },
  // Always between a leading well/avatar and a trailing tick or call button.
  matchBody: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  matchTitle: font(11, '800', { color: palette.navy }),
  matchMeta: font(9, '400', { color: palette.slate500 }),
  // The papers under a chosen or assigned lorry / driver.
  matchPapers: { marginTop: s(8), paddingHorizontal: s(2) },
  matchMetaGold: font(9, '700', { color: palette.goldText }),

  driverAvatar: {
    width: s(36),
    height: s(36),
    borderRadius: radius.full,
    backgroundColor: palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverInitials: font(12, '800', { color: palette.white }),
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
  driverMetaRow: { flexDirection: 'row', alignItems: 'center' },
  driverMetaText: { marginLeft: s(3), flexShrink: 1 },

  trackRow: { flexDirection: 'row', alignItems: 'center' },
  trackIcon: { marginRight: s(10) },
  trackBody: { flex: 1, minWidth: 0 },
  trackHelp: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(2),
  },
  trackEdit: { marginLeft: s(10) },
  // What Save just did, in green, until it clears a few seconds later.
  trackNote: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(8),
    paddingVertical: s(6),
    paddingHorizontal: s(9),
    backgroundColor: palette.greenTint,
    borderRadius: radius.md,
  },
  trackNoteText: {
    ...font(9, '700', { color: palette.green }),
    flex: 1,
    marginLeft: s(6),
  },
  onlineDot: {
    width: s(5),
    height: s(5),
    borderRadius: radius.full,
    backgroundColor: palette.green,
  },

  pressed: { opacity: 0.8 },
});
