import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useNavigation, useRoute } from '@react-navigation/native';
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
  type AdminDocument,
  type TrackingSource,
} from '@services/fleet.service';
import { openExternalUrl } from '@utils/openExternalUrl';
import { isImageDoc, resolveMediaUrl } from '@utils/mediaUrl';
import { distanceOf, formatPlanned, type DistanceSource } from '@utils/distance';
import { driverPapers, vehiclePapers } from '@utils/fleetPapers';
import { useApi } from '@hooks/useApi';
import { BookingActivity } from '@components/bookings/BookingActivity';
import { RejectBookingSheet } from '@components/bookings/RejectBookingSheet';
import { bookingsOpsService } from '@services/bookings.service';
import { poolLabel } from '@utils/driverPool';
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

/**
 * How each kind of paperwork is labelled and coloured.
 *
 * Keyed by the API's `kind`, so a document is drawn as what it actually is.
 * The screen used to hardcode exactly two cards — an e-way bill and an
 * invoice — regardless of what had been filed, which meant a booking carrying
 * a lorry receipt showed neither it nor the truth about the other two.
 */
const DOC_STYLE: Record<
  string,
  { label: string; icon: IconName; bg: string; color: string }
> = {
  EWAY: { label: 'E-way Bill', icon: 'scroll-text', bg: palette.navyTint, color: palette.navy },
  INVOICE: { label: 'Invoice', icon: 'receipt', bg: palette.goldTint, color: palette.gold },
  WAYBILL: { label: 'Waybill', icon: 'file-text', bg: palette.navyTint, color: palette.navy },
  LR: { label: 'Lorry Receipt', icon: 'file-check', bg: palette.goldTint, color: palette.gold },
  POD: { label: 'Proof of Delivery', icon: 'package-check', bg: palette.redTint, color: palette.red },
  OTHER: { label: 'Document', icon: 'file-text', bg: palette.navyTint, color: palette.navy },
};

/** `12326` -> `12 KB`. Bytes are what the API stores; nobody reads bytes. */
function formatSize(bytes: number): string {
  if (!bytes) {
    return '—';
  }
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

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

/**
 * The paper itself, shown small — a customer's e-way bill or invoice as the
 * actual image rather than a generic file icon. The URL is the signed one the
 * API now returns; if it still fails to load, it falls back to the kind icon so
 * a card is never blank.
 */
const DocThumb: React.FC<{
  fileUrl?: string | null;
  name?: string | null;
  icon: IconName;
  bg: string;
  color: string;
}> = ({ fileUrl, name, icon, bg, color }) => {
  const [broken, setBroken] = useState(false);
  if (fileUrl && !broken && isImageDoc(fileUrl, name)) {
    return (
      <Image
        source={{ uri: resolveMediaUrl(fileUrl) ?? fileUrl }}
        style={styles.docThumb}
        onError={() => setBroken(true)}
        accessibilityLabel="Document preview"
      />
    );
  }
  return (
    <IconWell
      icon={icon}
      size={26}
      iconSize={14}
      backgroundColor={bg}
      color={color}
      borderRadius={radius.md}
    />
  );
};

export const BookingReviewScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'BookingReview'>>();
  const { bookingId } = route.params;

  const [vehicle, setVehicle] = useState('');
  const [driver, setDriver] = useState('');
  /*
   * Both feeds by default, as on the web panel: the driver's phone and the
   * lorry's box each report and the map shows whichever spoke last, so a dead
   * phone or a box out of coverage never leaves a load unseen.
   */
  const [trackingSource, setTrackingSource] = useState<TrackingSource>('BOTH');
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
  const booking = useApi(() => bookingService.get(bookingId), [bookingId]);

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
  const fleet = useApi(
    () =>
      vehicleService.available(
        showAllTypes ? undefined : requestedType || undefined,
      ),
    [requestedType, showAllTypes],
  );
  /*
   * Free drivers, then the off-duty ones, tagged — the web panel lists both,
   * and approving an off-duty one sends `assignOffDuty` because the office
   * chose them knowingly. `/drivers/available` alone hid every signed-off
   * driver, so an evening dispatch found nobody to send.
   */
  const roster = useApi(() => bookingsOpsService.assignableDrivers(), []);

  /**
   * The paperwork actually filed against this shipment.
   *
   * Ordered so the two the office looks for — the e-way bill and the invoice —
   * come first, then everything else in the order it was filed.
   */
  const documents = useMemo(() => {
    const rows = (booking.data?.documents ?? []) as AdminDocument[];
    const rank = (kind: string) =>
      kind === 'EWAY' ? 0 : kind === 'INVOICE' ? 1 : 2;
    return [...rows].sort((a, b) => rank(String(a.kind)) - rank(String(b.kind)));
  }, [booking.data]);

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
  const vehicleOptions = useMemo(() => {
    const now = new Date();
    return (fleet.data ?? []).map(row => ({
      value: String(row.id),
      label: [row.registration, row.type && `(${row.type})`, row.status === 'IN_TRIP' ? '— In Trip' : '— Available']
        .filter(Boolean)
        .join(' '),
      detail: <PaperList papers={vehiclePapers(row, now)} chip="issues" />,
    }));
  }, [fleet.data]);

  const driverOptions = useMemo(() => {
    const now = new Date();
    return (roster.data ?? []).map(row => {
      const user = (row.user ?? {}) as { name?: string };
      return {
        value: String(row.id),
        label: poolLabel(user.name ?? 'Driver', row),
        detail: <PaperList papers={driverPapers(row, now)} />,
      };
    });
  }, [roster.data]);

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

  const approve = useCallback(
    async (assignOffDuty = false) => {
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
      setBusy(true);
      try {
        await bookingService.approve(bookingId, {
          vehicleId: vehicle,
          driverId: driver,
          ...(assignOffDuty || chosenDriver?.offDuty ? { assignOffDuty: true } : {}),
          trackingSource,
          ...haltBody(halt, fleetHaltMinutes),
        });
        finish(
          'Approved & dispatched',
          'The trip has been created and the driver notified.',
          'approved',
        );
      } catch (error) {
        const detail =
          error instanceof Error ? error.message : 'Could not approve';

        /*
         * A driver who went off duty between loading this screen and approving
         * it is a refusal the office is allowed to overrule — but only by
         * saying so, which is exactly what `assignOffDuty` means. Offering the
         * override here beats a dead end that sends them back to reassign.
         */
        /*
         * Taken by someone else while this screen was open.
         *
         * The lists are a snapshot: another dispatcher can assign the same
         * lorry between this screen loading and Approve being pressed, and the
         * server refuses it. Reloading both here means the operator's next
         * choice is made from what is free *now* rather than from the stale
         * list that just failed them.
         */
        if (/already on trip/i.test(detail)) {
          fleet.refetch();
          roster.refetch();
          setDialog({
            tone: 'gold',
            icon: 'truck',
            title: 'Already assigned',
            message: `${detail}.\n\nThe lists have been refreshed — pick another and try again.`,
            confirmLabel: 'Choose another',
            onConfirm: closeDialog,
          });
          return;
        }

        if (/off duty|off-duty/i.test(detail) && !assignOffDuty) {
          setDialog({
            tone: 'gold',
            icon: 'user-check',
            title: 'Driver is off duty',
            message: `${detail}\n\nAssign them anyway?`,
            confirmLabel: 'Assign anyway',
            cancelLabel: 'Cancel',
            onConfirm: () => {
              setDialog(null);
              approve(true);
            },
          });
          return;
        }
        setDialog({
          tone: 'danger',
          icon: 'alert-circle',
          title: 'Could not approve',
          message: detail,
          confirmLabel: 'Close',
          onConfirm: closeDialog,
        });
      } finally {
        setBusy(false);
      }
    },
    [bookingId, chosenDriver, closeDialog, driver, finish, fleet, fleetHaltMinutes, halt, roster, trackingSource, vehicle],
  );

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
  ].filter(Boolean) as string[];
  const packageCells = [
    { label: 'MATERIAL', value: b.material || '—' },
    { label: 'WEIGHT', value: b.weightTons ? `${b.weightTons} Ton` : '—' },
    { label: 'UNITS', value: b.units ? String(b.units) : '—' },
    { label: 'PACKAGE TYPE', value: b.packageType || '—' },
    { label: 'EXPECTED DELIVERY', value: formatDate(b.expectedAt) },
    { label: 'TIME SLOT', value: b.timeSlot || '—' },
  ];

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

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Review Booking"
        subtitle={reference}
        showBack
        onBackPress={navigation.goBack}
      />

      <Content>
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
                  <React.Fragment key={part}>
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
        </Card>

        {/* Documents */}
        {documents.length ? (
          <View style={styles.docGrid}>
            {documents.map((doc, index) => {
              const kind = String(doc.kind ?? 'OTHER');
              const style = DOC_STYLE[kind] ?? DOC_STYLE.OTHER;
              const id = String(doc.id);
              return (
                <Pressable
                  key={id}
                  style={({ pressed }) => [
                    styles.docCard,
                    // Two to a row (each is at least 46% wide), so the left
                    // card of a pair carries the space between them; a lone
                    // last card grows to the full width, as it did with `gap`.
                    index % 2 === 0 && index < documents.length - 1
                      ? styles.docCardLeft
                      : null,
                    pressed ? styles.docCardPressed : null,
                  ]}
                  onPress={() => viewDocument(id)}
                  disabled={openingDoc !== null}
                  accessibilityRole="button"
                  accessibilityLabel={`View ${style.label}`}
                  accessibilityState={{ busy: openingDoc === id }}
                >
                  <DocThumb
                    fileUrl={(doc as { fileUrl?: string | null }).fileUrl}
                    name={(doc as { name?: string | null }).name}
                    icon={style.icon}
                    bg={style.bg}
                    color={style.color}
                  />
                  <View style={styles.docBody}>
                    <Text style={styles.docName} numberOfLines={1}>
                      {style.label}
                    </Text>
                    {/* The real size, not a fixed "234 KB" on every booking. */}
                    <Text style={styles.docSize} numberOfLines={1}>
                      {formatSize(Number(doc.sizeBytes ?? 0))}
                    </Text>
                  </View>
                  {openingDoc === id ? (
                    <ActivityIndicator size="small" color={palette.navy} />
                  ) : (
                    <Icon name="eye" size={14} color={palette.navy} />
                  )}
                </Pressable>
              );
            })}
          </View>
        ) : (
          /*
           * Said plainly rather than drawn as two documents that do not exist.
           * An approver needs to know the e-way bill is missing — that is a
           * reason to hold the booking, not a blank to skip past.
           */
          <View style={styles.docEmpty}>
            <Icon name="file-text" size={14} color={palette.slate400} />
            <Text style={styles.docEmptyText}>
              No documents attached to this booking yet.
            </Text>
          </View>
        )}

        {isPending ? (
        <>
        {/* Assign vehicle */}
        <Text style={styles.section}>ASSIGN VEHICLE</Text>
        <Card padding={11}>
          <Select
            label="Vehicle"
            options={vehicleOptions}
            value={vehicle}
            onChange={setVehicle}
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
            options={driverOptions}
            value={driver}
            onChange={setDriver}
            placeholder={
              roster.loading
                ? 'Loading drivers…'
                : driverOptions.length
                  ? 'Select a driver'
                  : 'No driver is on duty right now'
            }
            marginBottom={10}
          />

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

        {/* Why it was turned down, the trip's papers, and its whole story. */}
        {booking.data ? (
          <BookingActivity booking={booking.data as Record<string, unknown>} />
        ) : null}
      </Content>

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
          <Button
            label={busy ? 'Working…' : 'Approve & Dispatch'}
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
            onPress={() => approve()}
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

  /* Wraps: a booking can carry more than the two the mock drew. */
  /* Each card carries the 8 below it, so the grid keeps 12 - 8 of its own. */
  docGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: s(12),
    marginBottom: s(4),
  },
  docCardLeft: { marginRight: s(8) },
  docCardPressed: { opacity: 0.75 },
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
  docCard: {
    /* `minWidth` so two fit a row and a third wraps rather than crushing. */
    flexGrow: 1,
    minWidth: '46%',
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(8),
    backgroundColor: palette.white,
    borderRadius: radius.lg,
    padding: s(9),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  docBody: { flex: 1, minWidth: 0, marginHorizontal: s(6) },
  docThumb: {
    width: s(26),
    height: s(26),
    borderRadius: radius.md,
    backgroundColor: palette.gray200,
  },
  docName: font(9, '800', { color: palette.navy }),
  docSize: font(8, '400', { color: palette.slate500 }),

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
