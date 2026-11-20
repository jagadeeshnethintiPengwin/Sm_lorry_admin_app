import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  PulseGlow,
  BlinkDot,
  Card,
  Content,
  Icon,
  RadialGlow,
  RouteView,
  Screen,
  TwinkleDot,
} from '@components/index';
import { useTopInset } from '@hooks/useTopInset';
import { useApi } from '@hooks/useApi';
import { useAppSelector } from '@store/index';
import { authService } from '@services/auth.service';
import { onLiveNotification } from '@services/realtime';
import { reportService } from '@services/report.service';
import { alertsService, type FeedNotification } from '@services/alerts.service';
import {
  dashboardService,
  type PendingBooking,
} from '@services/dashboard.service';
import { useFocusedInterval } from '@hooks/useFocusedInterval';
import { bucketOf, signalOf, toneOf } from '@utils/liveFleet';
import { notificationTarget } from '@utils/notificationTarget';
import { followNotificationTarget } from '@navigation/navigationRef';
import { autoPick } from '@utils/assignEligibility';
import { ApproveAssignDialog } from '@components/bookings/ApproveAssignDialog';
import { categoryOf } from '@utils/notificationFeed';
import {
  bookingService,
  driverService,
  notificationService,
  tripService,
  vehicleService,
  type AdminDriver,
  type AdminVehicle,
  type LiveTrip,
} from '@services/fleet.service';
import type { DashboardSummary, TripsPerDay } from '@services/report.service';
import { distanceOf, kmProgress } from '@utils/distance';
import { istDayOf } from '@utils/dayTrail';
import { alpha, gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { IconName } from '@components/common/Icon';
import type { RootStackParamList } from '@navigation/types';

/**
 * Screen 4 — Dashboard.
 *
 *   premium navy header (avatar ring, Namaste, bell + 12 badge) ·
 *   FLEET STATUS · LIVE tri-stat card · gold "7 bookings awaiting approval" ·
 *   4-cell stat grid · ACTIVE TRIPS navy card with progress rail ·
 *   QUICK ACTIONS 4-up · THIS WEEK bar chart
 *
 * The header uses `padding:52px 14px 32px`. The mock pulls the content up over
 * it with `margin-top:-24px` so the first card laps onto the navy; that is not
 * done here — the card is spaced below the header instead, which keeps the two
 * readable as separate surfaces. Any offset belongs on the first child rather
 * than the ScrollView, which would corrupt content-height measurement.
 */
type StatTarget = 'vehicles' | 'drivers' | 'customers' | 'trips';

type Stat = {
  label: string;
  value: string;
  note: string;
  icon: IconName;
  bg: string;
  color: string;
  /** The screen this cell opens when tapped. */
  target: StatTarget;
};

/**
 * The four stat cells, built from `GET /reports/dashboard`.
 *
 * These were literals — 42 vehicles, 38 drivers, 124 customers, 1,284
 * delivered, with notes like "+3 this month" and "98% on-time". They came from
 * the design mock, so every owner saw the same fleet whatever they actually
 * owned, and nothing ever moved. The notes that cannot be derived from the
 * summary are gone rather than invented: a made-up "98% on-time" under a real
 * delivered count is worse than no note at all.
 */
function statsOf(summary: DashboardSummary | null): Stat[] {
  /*
   * A count the server left out — or sent as null — is a dash, never a
   * crash: `null.toLocaleString` threw here and took the whole dashboard
   * down with it, counters, alerts and quick actions alike.
   */
  const show = (n?: number | null) =>
    n === undefined || n === null || !Number.isFinite(Number(n))
      ? '—'
      : Number(n).toLocaleString('en-IN');
  return [
    {
      label: 'FLEET',
      value: show(summary?.totalVehicles),
      note: summary?.fleet ? `${summary.fleet.available ?? 0} available now` : '',
      icon: 'truck',
      bg: palette.navyTint,
      color: palette.navy,
      target: 'vehicles',
    },
    {
      label: 'DRIVERS',
      value: show(summary?.totalDrivers),
      note: summary?.drivers ? `${summary.drivers.online ?? 0} online now` : '',
      icon: 'user-cog',
      bg: palette.goldTint,
      color: palette.gold,
      target: 'drivers',
    },
    {
      label: 'CUSTOMERS',
      value: show(summary?.totalCustomers),
      note: '',
      icon: 'users',
      bg: palette.redTint,
      color: palette.red,
      target: 'customers',
    },
    {
      label: 'DELIVERED',
      value: show(summary?.completedTrips),
      note: summary ? `${summary.activeTrips ?? 0} running now` : '',
      icon: 'check-circle-2',
      bg: palette.navyTint,
      color: palette.navy,
      target: 'trips',
    },
  ];
}

type QuickAction = {
  lines: [string, string];
  icon: IconName;
  bg: string;
  color: string;
  route: keyof RootStackParamList;
};

/*
 * Named as the web panel names the same two places: its "New Booking" button
 * and its "Live Tracking" section (which this app's own screen is titled too).
 */
const QUICK_ACTIONS: QuickAction[] = [
  {
    lines: ['New', 'Booking'],
    icon: 'plus-circle',
    bg: palette.navyTint,
    color: palette.navy,
    route: 'NewBooking',
  },
  {
    lines: ['Add', 'Vehicle'],
    icon: 'truck',
    bg: palette.goldTint,
    color: palette.gold,
    route: 'AddVehicle',
  },
  {
    lines: ['Add', 'Driver'],
    icon: 'user-plus',
    bg: palette.redTint,
    color: palette.red,
    route: 'AddDriver',
  },
  {
    lines: ['Live', 'Tracking'],
    icon: 'map-pin',
    bg: palette.navyTint,
    color: palette.navy,
    // Live Tracking — the web dashboard's "Open Live Map".
    route: 'LiveFleetMap',
  },
];

const DAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/**
 * The THIS WEEK bars, scaled from `GET /reports/trips-per-day`.
 *
 * The heights were seven fixed percentages, so the chart drew the same shape
 * for ever — a busy Saturday every week regardless of what was delivered.
 * Heights are now relative to the busiest day in the range, which is what makes
 * a bar chart readable; a week with no trips draws flat rather than pretending.
 */
function weekOf(series: TripsPerDay[]): Array<{
  day: string;
  height: number;
  today: boolean;
}> {
  /*
   * Today in India, as the server keys its buckets.
   *
   * `toISOString()` is the UTC date, which is still yesterday until 05:30
   * IST — so for the first five and a half hours of every day the navy
   * "today" bar sat on yesterday's column. The bucket's own `YYYY-MM-DD` is
   * read as a UTC midnight, so its weekday is taken in UTC too.
   */
  const today = istDayOf(new Date().toISOString()) ?? '';
  const totalOf = (d: TripsPerDay) =>
    (Number(d.completed) || 0) + (Number(d.active) || 0);
  const peak = Math.max(1, ...series.map(totalOf));

  return series.map(day => {
    const total = totalOf(day);
    return {
      day: DAY_INITIALS[new Date(day.date).getUTCDay()] ?? '',
      // A day with work always shows something; only a genuine zero is flat.
      height: total ? Math.max(8, Math.round((total / peak) * 100)) : 0,
      today: day.date === today,
    };
  });
}

/** Icon and colour per notification category — the web dashboard's. */
const ALERT_TONE: Record<
  ReturnType<typeof categoryOf>,
  { icon: IconName; fg: string; bg: string }
> = {
  BOOKINGS: { icon: 'package-plus', fg: palette.gold, bg: palette.goldTint },
  TRIPS: { icon: 'check-circle-2', fg: palette.navy, bg: palette.navyTint },
  DRIVERS: { icon: 'wifi-off', fg: palette.red, bg: palette.redTint },
  DELIVERY: { icon: 'package-check', fg: palette.gold, bg: palette.goldTint },
  GPS: { icon: 'map-pin', fg: palette.red, bg: palette.redTint },
  WALLET: { icon: 'credit-card', fg: palette.navy, bg: palette.navyTint },
  SYSTEM: { icon: 'bell-ring', fg: palette.navy, bg: palette.navyTint },
};

/** `21 Sep`, or nothing for a missing or unreadable date (never "Invalid Date"). */
function shortDay(iso: string | null | undefined): string {
  const when = iso ? new Date(iso) : null;
  return when && !Number.isNaN(when.getTime())
    ? when.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
    : '';
}

/** `just now`, `12m`, `3h`, `21 Sep` — short enough for the row's end. */
function agoShort(iso: string): string {
  const when = new Date(iso).getTime();
  if (Number.isNaN(when)) {
    return '';
  }
  const minutes = Math.max(0, Math.round((Date.now() - when) / 60000));
  if (minutes < 1) {
    return 'now';
  }
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours}h`;
  }
  return new Date(iso).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
  });
}

/** A driver row's name, from its user, as the pickers read it. */
function driverNameOf(driver: AdminDriver): string {
  return (driver.user as { name?: string } | undefined)?.name ?? 'the driver';
}

export const DashboardScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const topInset = useTopInset();

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [series, setSeries] = useState<TripsPerDay[]>([]);
  const [live, setLive] = useState<LiveTrip[]>([]);
  const [unread, setUnread] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  /** The newest few bookings still waiting on a decision — the web's table. */
  const [pending, setPending] = useState<PendingBooking[] | null>(null);
  /** The newest notifications — the web dashboard's RECENT ALERTS. */
  const [alerts, setAlerts] = useState<FeedNotification[] | null>(null);
  /*
   * Why the alerts could not be read, when they could not.
   *
   * A failed read used to land as an empty list, which the card drew as
   * "Nothing to report." — an all-clear the office had not been given. The
   * web panel's card says the error instead; so does this one.
   */
  const [alertsError, setAlertsError] = useState<string | null>(null);
  /** Pull-to-refresh's own spinner — the failure banner promises the gesture. */
  const [pulling, setPulling] = useState(false);

  /*
   * Who is signed in, for the greeting — it read "Admin (Owner)" / "SMT
   * Simhadri Transport" / "AD" to everyone. Name and initials come from the
   * session in redux (instant); the company name from `/owner/profile`.
   */
  const account = useAppSelector(state => state.auth.profile);
  const owner = useApi(() => authService.getProfile(), [], { cacheKey: 'profile' });
  const greetName = account?.name ?? 'Admin';
  const greetInitials =
    greetName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase() ?? '')
      .join('') || 'AD';
  const greetOrg =
    (owner.data as { company?: { name?: string } } | null)?.company?.name ?? '';

  /**
   * Re-read on every visit.
   *
   * A dashboard is the one screen where stale numbers are actively misleading —
   * an owner glances at it to decide something. `useFocusEffect` rather than a
   * mount-only effect, so coming back from approving a booking shows the new
   * pending count rather than the one from when the app started.
   */
  const load = useCallback(async () => {
    setFailure(null);
    try {
      const [counts, perDay, board, unreadNow] = await Promise.all([
        reportService.dashboard(),
        reportService.tripsPerDay(),
        /*
         * The trip the card actually shows.
         *
         * It used to be a literal — #TR-2026-8836, Vizag → Hyderabad, Ramesh K,
         * 128/620 KM — with the tap wired to that same reference, so every
         * office saw one invented lorry and opening it led to a trip that was
         * not the one running. `/trips/live` is the same board the fleet map
         * reads.
         */
        tripService.live(),
        /*
         * The bell's badge. It was the literal `12`, on every device and every
         * account, and it never moved — including for an office with nothing
         * unread, which is the one state the badge exists to distinguish.
         */
        notificationService.unreadCount(),
      ]);
      setSummary(counts);
      setSeries(perDay);
      setLive(board);
      setUnread(unreadNow);
    } catch (error) {
      setFailure(
        (error as Error).message ||
          'Could not reach the server. Pull down to try again.',
      );
    }
  }, []);

  /*
   * The two lists under the counters, read beside them but not with them.
   *
   * They are extra detail: a failure here costs its own card an empty state,
   * never the counters above it their numbers — so neither joins the
   * `Promise.all` whose failure blanks the dashboard.
   */
  const loadLists = useCallback(() => {
    dashboardService
      .pendingBookings(3)
      .then(setPending)
      .catch(() => setPending(current => current ?? []));
    alertsService
      .recent(4)
      .then(rows => {
        setAlerts(rows);
        setAlertsError(null);
      })
      .catch((error: unknown) => {
        // Rows already on screen stay; only a card with nothing says why.
        setAlerts(current => current ?? []);
        setAlertsError(
          error instanceof Error && error.message
            ? error.message
            : 'Could not load the alerts.',
        );
      });
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      loadLists();
    }, [load, loadLists]),
  );

  /*
   * Pull down to read everything again.
   *
   * The failure banner below has always said "Pull down to try again", but
   * the scroll view had no refresh control — the gesture did nothing, and
   * the only way back was the small Retry or leaving the screen.
   */
  const refresh = useCallback(async () => {
    setPulling(true);
    loadLists();
    try {
      await load();
    } finally {
      setPulling(false);
    }
  }, [load, loadLists]);

  /*
   * LIVE TRACKING and the ACTIVE TRIP card, kept moving while the dashboard
   * is looked at.
   *
   * It was read on focus only, so a dashboard left open on a desk showed the
   * kilometres from when it was opened, however far the lorry had gone. Every
   * fifteen seconds while this screen is focused and the app is in front —
   * the web dashboard's live card and the tracking screens' pace, so the
   * three never disagree about who is reporting — and not at all with the
   * phone in a pocket.
   */
  useFocusedInterval(() => {
    tripService
      .live()
      .then(setLive)
      .catch(() => undefined);
  }, 15_000);

  /*
   * The badge moves the moment one arrives, not on the next visit.
   *
   * `load` re-reads the count on focus, which covers coming back to the
   * screen. It does nothing for the dashboard left open on a desk — the case
   * this badge is for. The socket already delivers the notification; counting
   * it here costs one request fewer than re-asking the server.
   */
  useEffect(() => {
    let soon: ReturnType<typeof setTimeout> | undefined;
    const off = onLiveNotification(() => {
      setUnread(current => current + 1);
      /* The alerts card agrees with the banner that just announced it — a
         beat later, so a burst is one read. A new booking moves the list too. */
      clearTimeout(soon);
      soon = setTimeout(loadLists, 600);
    });
    return () => {
      clearTimeout(soon);
      off();
    };
  }, [loadLists]);

  const stats = useMemo(() => statsOf(summary), [summary]);
  /* "1 booking", not "1 bookings" — the card reads as a sentence. */
  const pendingCount = Number(summary?.pendingBookings) || 0;
  const week = useMemo(() => weekOf(series), [series]);

  /*
   * The headline over the bars, which the bars themselves already knew.
   *
   * It read `128 trips` and `+12% vs last` — fixed text above a chart drawn
   * from real data, so on a week with nine trips the card said 128. The total
   * is now summed from the same series the bars come from.
   *
   * There is no `+12%`: `/reports/trips-per-day` returns seven days and
   * nothing before them, so a week-on-week change cannot be computed. How many
   * of the week's trips are still running can be, and is the more useful
   * number to an owner looking at today.
   */
  const weekTotal = useMemo(
    () =>
      series.reduce(
        (sum, day) =>
          sum + (Number(day.completed) || 0) + (Number(day.active) || 0),
        0,
      ),
    [series],
  );
  const weekActive = useMemo(
    () => series.reduce((sum, day) => sum + (Number(day.active) || 0), 0),
    [series],
  );

  const openNotifications = useCallback(
    () => navigation.navigate('Notifications'),
    [navigation],
  );
  /*
   * "N bookings awaiting approval" opens on Pending, not on whichever bucket
   * the Bookings tab was last left on — a tab screen stays mounted, so after
   * a look at Approved the card opened a list of approved bookings.
   */
  const openBookings = useCallback(
    () =>
      navigation.navigate('Tabs', {
        screen: 'Bookings',
        params: { tab: 'pending' },
      }),
    [navigation],
  );
  const openTrips = useCallback(() => navigation.navigate('Trips'), [navigation]);
  const openSearch = useCallback(
    () => navigation.navigate('Search'),
    [navigation],
  );

  /*
   * Lorries on a live trip that have not reported a usable position — the
   * web dashboard's "N not reporting". A GPS unit gone quiet mid-trip is the
   * thing an owner wants to know before a customer asks where their load is.
   */
  const fleetSplit = useMemo(() => {
    const fleet = summary?.fleet;
    // A missing part is none of the fleet, not NaN of it (a NaN `flex`).
    const inTrip = Number(fleet?.inTrip) || 0;
    const available = Number(fleet?.available) || 0;
    const maintenance = Number(fleet?.maintenance) || 0;
    const total = inTrip + available + maintenance;
    if (!fleet || total <= 0) {
      return null;
    }
    const pct = (n: number) => Math.round((n / total) * 100);
    return {
      inTrip: pct(inTrip),
      available: pct(available),
      maintenance: pct(maintenance),
    };
  }, [summary]);

  /*
   * The web dashboard's LIVE TRACKING card in numbers (`LiveFleetCard.tsx`):
   * on the road, and not reporting — every live trip whose feed is not live,
   * which includes one that went quiet but kept its last-known point. This
   * counted only trips with no position at all, so a GPS unit gone silent
   * mid-trip, still drawn grey at its last fix, was never in the number the
   * owner glances at. Moving / stopped split the rest as the live map's
   * filters do.
   */
  const fleetLive = useMemo(() => {
    const now = Date.now();
    let moving = 0;
    let stopped = 0;
    for (const trip of live) {
      if (signalOf(trip) !== 'live') {
        continue;
      }
      const bucket = bucketOf(trip, toneOf(trip, now));
      if (bucket === 'moving') {
        moving += 1;
      } else if (bucket === 'stopped') {
        stopped += 1;
      }
    }
    return {
      onRoad: live.filter(trip => trip.status === 'IN_TRANSIT').length,
      silent: live.filter(trip => signalOf(trip) !== 'live').length,
      moving,
      stopped,
    };
  }, [live]);
  const silent = fleetLive.silent;
  const openLiveMap = useCallback(
    () => navigation.navigate('LiveFleetMap'),
    [navigation],
  );

  /*
   * One-tap Accept — the web dashboard's (`PendingBookings.tsx:45-126`).
   *
   * It takes a free lorry of the booked type that has its own free driver,
   * both with their papers approved (`autoPick`), from the server's free
   * lists. Where the web then posts at once, the phone shows the pair on the
   * same confirmation Review Booking uses, so a choice nobody made by hand is
   * still one somebody looked at before the driver is notified. With no such
   * pair the choice is the office's, so it opens Review & Assign — as the web
   * does.
   */
  const [accepting, setAccepting] = useState<{
    booking: PendingBooking;
    vehicle: AdminVehicle;
    driver: AdminDriver;
  } | null>(null);
  const [findingFor, setFindingFor] = useState<string | null>(null);
  const [acceptBusy, setAcceptBusy] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<string | null>(null);

  const accept = useCallback(
    async (booking: PendingBooking) => {
      if (findingFor) {
        return;
      }
      setFindingFor(booking.id);
      try {
        // The server's free lists — they already leave out anyone held by a
        // live trip or one awaiting approval.
        const [vehicles, drivers] = await Promise.all([
          vehicleService.available(),
          driverService.available(),
        ]);
        const pair = autoPick(
          String(booking.vehicleType ?? ''),
          vehicles,
          drivers,
        );
        if (!pair) {
          navigation.navigate('BookingReview', { bookingId: booking.id });
          return;
        }
        setAcceptError(null);
        setAccepted(null);
        setAccepting({ booking, ...pair });
      } catch {
        // The lists could not be read: the review screen reads them itself.
        navigation.navigate('BookingReview', { bookingId: booking.id });
      } finally {
        setFindingFor(null);
      }
    },
    [findingFor, navigation],
  );

  const confirmAccept = useCallback(async () => {
    if (!accepting || acceptBusy) {
      return;
    }
    setAcceptBusy(true);
    setAcceptError(null);
    try {
      // Only the pair, as the web sends it — the trip takes the defaults.
      await bookingService.approve(accepting.booking.id, {
        vehicleId: String(accepting.vehicle.id),
        driverId: String(accepting.driver.id),
      });
      setAccepted(
        `The trip has been raised with ${String(
          accepting.vehicle.registration ?? 'the lorry',
        )} and ${driverNameOf(accepting.driver)}, and the driver notified.`,
      );
    } catch (error) {
      setAcceptError(
        error instanceof Error && error.message
          ? error.message
          : 'That action failed',
      );
    } finally {
      setAcceptBusy(false);
    }
  }, [acceptBusy, accepting]);

  const closeAccept = useCallback(() => {
    const done = Boolean(accepted);
    setAccepting(null);
    setAccepted(null);
    setAcceptError(null);
    // The card's count and rows, and the fleet, have all moved.
    if (done) {
      load();
      loadLists();
    }
  }, [accepted, load, loadLists]);

  /** A recent alert opens what it is about, and is read on the way. */
  const openAlert = useCallback(
    (alert: FeedNotification) => {
      const target = notificationTarget(alert.link ?? undefined);
      if (!alert.readAt) {
        alertsService.markReadQuietly(alert.id);
        setAlerts(current =>
          current?.map(row =>
            row.id === alert.id
              ? { ...row, readAt: new Date().toISOString() }
              : row,
          ) ?? current,
        );
        setUnread(current => Math.max(0, current - 1));
      }
      /*
       * The shared resolver's own navigation — the push tap's — so a link
       * shape it learns (a bare list, a panel route with `?id=`) opens here
       * too, rather than this card keeping a copy that falls behind.
       */
      if (!target || !followNotificationTarget(target)) {
        /* Nothing this app can show — the feed is the next best place. */
        navigation.navigate('Notifications');
      }
    },
    [navigation],
  );

  // Each stat cell opens its own screen: Fleet → Vehicles, Drivers, Customers,
  // Delivered → Trips. Vehicles and Drivers are tabs; the rest are stack screens.
  const openStat = useCallback(
    (target: StatTarget) => {
      if (target === 'vehicles') {
        navigation.navigate('Tabs', { screen: 'Vehicles' });
      } else if (target === 'drivers') {
        navigation.navigate('Tabs', { screen: 'Drivers' });
      } else if (target === 'customers') {
        navigation.navigate('Customers');
      } else {
        navigation.navigate('Trips');
      }
    },
    [navigation],
  );
  /**
   * The lorry actually on the road, if there is one.
   *
   * `IN_TRANSIT` first, because that is what "active" means on this card; a
   * scheduled trip has not left. The newest fix wins when several are running,
   * so the card shows the one that most recently reported.
   */
  const activeTrip = useMemo(() => {
    const moving = live.filter(t => t.status === 'IN_TRANSIT');
    return (
      [...moving].sort(
        (a, b) =>
          new Date(b.lastPingAt ?? 0).getTime() -
          new Date(a.lastPingAt ?? 0).getTime(),
      )[0] ?? null
    );
  }, [live]);

  /*
   * The row's distance summary as the server worked it out. Its percent is
   * already clamped — 99 until delivered — so a lorry that overshoots its
   * routed distance is not 140% done.
   */
  const activeDist = useMemo(() => distanceOf(activeTrip), [activeTrip]);
  const tripPct = activeDist.percent;

  const openTrip = useCallback(() => {
    if (activeTrip) {
      navigation.navigate('TripDetails', { tripId: activeTrip.tripId });
    }
  }, [activeTrip, navigation]);

  /** Each quick action has its own params, so route them explicitly. */
  const runQuickAction = useCallback(
    (action: QuickAction) => {
      switch (action.route) {
        /*
         * Raising a booking for a customer — the web dashboard's "New
         * Booking". This used to open the bookings list, which is where a
         * booking is reviewed, not where one is made.
         */
        case 'NewBooking':
          navigation.navigate('NewBooking');
          break;
        case 'AddVehicle':
          navigation.navigate('AddVehicle');
          break;
        case 'AddDriver':
          navigation.navigate('AddDriver');
          break;
        default:
          navigation.navigate('LiveFleetMap');
      }
    },
    [navigation],
  );

  return (
    <Screen backgroundColor={palette.screenBg}>
      {/* Premium header */}
      <LinearGradient
        colors={[palette.navy, palette.navyMid, palette.navyDark]}
        locations={[0, 0.55, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: topInset + s(2) }]}
      >
        <RadialGlow
          size={180}
          color={palette.gold}
          opacity={0.22}
          top={-50}
          right={-50}
        />
        <TwinkleDot size={3} color={palette.gold} style={styles.headerTwinkle} />

        <View style={styles.headerRow}>
          <View style={styles.avatarWrap}>
            <LinearGradient
              colors={gradients.gold as unknown as string[]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.avatarRing}
            />
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{greetInitials}</Text>
            </View>
          </View>

          <View style={styles.greetBlock}>
            <Text style={styles.greetSmall}>Namaste,</Text>
            <Text style={styles.greetName} numberOfLines={1}>
              {greetName}
            </Text>
            {greetOrg ? (
              <Text style={styles.greetOrg} numberOfLines={1}>
                {greetOrg}
              </Text>
            ) : null}
          </View>

          {/* The web panel's top-bar search — every record from one box. */}
          <Pressable
            onPress={openSearch}
            accessibilityRole="button"
            accessibilityLabel="Search vehicles, drivers, customers, trips and bookings"
            style={({ pressed }) => [
              styles.bell,
              styles.searchBtn,
              pressed && styles.pressed,
            ]}
          >
            <Icon name="search" size={16} color={palette.white} />
          </Pressable>

          <Pressable
            onPress={openNotifications}
            accessibilityRole="button"
            accessibilityLabel={
              unread
                ? `Notifications, ${unread} unread`
                : 'Notifications, none unread'
            }
            style={({ pressed }) => [styles.bell, pressed && styles.pressed]}
          >
            <Icon name="bell" size={16} color={palette.white} />
            {/*
              Hidden at zero rather than showing a `0`.

              A badge is an exception marker: one that is always present stops
              being read at all, which is how a permanent `12` went unnoticed.
              Past 99 it caps — the exact number stops mattering long before
              then, and three digits break the circle.
            */}
            {unread > 0 ? (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText}>
                  {unread > 99 ? '99+' : unread}
                </Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </LinearGradient>

      <Content
        padding={12}
        contentStyle={styles.contentTop}
        safeBottom
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={refresh}
            tintColor={palette.navy}
          />
        }
      >
        {/*
          * Say when the numbers could not be fetched.
          *
          * Every figure below falls back to an em dash, which on its own reads
          * as "nothing today" rather than "could not ask" — an owner would take
          * an idle fleet at face value.
          */}
        {failure ? (
          <Pressable
            onPress={load}
            accessibilityRole="button"
            accessibilityLabel="Retry loading the dashboard"
            style={styles.failure}
          >
            <Icon name="alert-circle" size={14} color={palette.red} />
            <Text style={styles.failureText}>{failure}</Text>
            <Text style={styles.failureRetry}>Retry</Text>
          </Pressable>
        ) : null}

        {/* Fleet status live card */}
        <View style={styles.fleetCard}>
          <View style={styles.fleetHead}>
            <Text style={styles.fleetLabel}>FLEET STATUS · LIVE</Text>
            <View style={styles.nowChip}>
              <BlinkDot color={palette.gold} size={6} />
              <Text style={styles.nowText}>NOW</Text>
            </View>
          </View>

          {/* Was 18 / 14 / 32, fixed. A card headed "LIVE" is the last place
              that should be showing constants. */}
          <View style={styles.fleetStats}>
            <View style={[styles.fleetStat, styles.fleetStatDivider]}>
              <View style={styles.fleetValueRow}>
                <Icon name="activity" size={12} color={palette.gold} />
                <Text style={styles.fleetValue}>
                  {summary?.fleet?.inTrip ?? '—'}
                </Text>
              </View>
              <Text style={styles.fleetStatLabel}>ACTIVE</Text>
            </View>
            <View style={[styles.fleetStat, styles.fleetStatDivider]}>
              <View style={styles.fleetValueRow}>
                <Icon name="parking-circle" size={12} color={palette.navy} />
                <Text style={styles.fleetValue}>
                  {summary?.fleet?.available ?? '—'}
                </Text>
              </View>
              <Text style={styles.fleetStatLabel}>AVAILABLE</Text>
            </View>
            {/* Maintenance — the web's third fleet meter, missing here. */}
            <View style={[styles.fleetStat, styles.fleetStatDivider]}>
              <View style={styles.fleetValueRow}>
                <Icon name="alert-triangle" size={12} color={palette.red} />
                <Text style={styles.fleetValue}>
                  {summary?.fleet?.maintenance ?? '—'}
                </Text>
              </View>
              <Text style={styles.fleetStatLabel}>MAINT.</Text>
            </View>
            <View style={styles.fleetStat}>
              <View style={styles.fleetValueRow}>
                <Icon name="truck" size={12} color={palette.gold} />
                <Text style={styles.fleetValue}>
                  {summary?.totalVehicles ?? '—'}
                </Text>
              </View>
              <Text style={styles.fleetStatLabel}>TOTAL</Text>
            </View>
          </View>

          {/*
            * The split as one bar — the web's three FLEET STATUS meters, which
            * are shares of what is actually split between the three states
            * (not of the total, which can hold lorries in none of them).
            */}
          {fleetSplit ? (
            <View
              style={styles.split}
              accessible
              accessibilityLabel={`Fleet split: ${fleetSplit.inTrip}% active, ${fleetSplit.available}% available, ${fleetSplit.maintenance}% in maintenance`}
            >
              <View style={[styles.splitPart, styles.splitActive, { flex: fleetSplit.inTrip }]} />
              <View style={[styles.splitPart, styles.splitAvailable, { flex: fleetSplit.available }]} />
              <View style={[styles.splitPart, styles.splitMaint, { flex: fleetSplit.maintenance }]} />
            </View>
          ) : null}

        </View>

        {/* Pending bookings CTA */}
        <Pressable
          onPress={openBookings}
          accessibilityRole="button"
          accessibilityLabel={`${pendingCount} ${pendingCount === 1 ? 'booking' : 'bookings'} awaiting approval`}
          style={({ pressed }) => [pressed && styles.pressed]}
        >
          <LinearGradient
            colors={gradients.gold as unknown as string[]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.cta}
          >
            {/*
              The bloom is gone.

              It was a 90px translucent disc bleeding out of the top-right
              corner, which put a pale ring directly behind the chevron — the
              arrow looked like it had been given a circle nobody asked for.
              The card carries its depth from the gradient and the hairline
              below instead.
            */}
            <View style={styles.ctaRow}>
              <View style={styles.ctaIconWrap}>
                <PulseGlow color={palette.navy} opacity={0.15} duration={1800} />
                <View style={styles.ctaIcon}>
                  <Icon name="clipboard-check" size={16} color={palette.gold} />
                </View>
              </View>

              <View style={styles.ctaBody}>
                {/*
                  The count leads.

                  It was set in the same 12px weight as the words around it, so
                  the one number the operator is looking for had to be read out
                  of a sentence. Sized up and given the line to itself, the card
                  answers "how many" before it is read.
                */}
                <View style={styles.ctaHeadline}>
                  <Text style={styles.ctaCount}>{pendingCount}</Text>
                  <Text style={styles.ctaTitle}>
                    {pendingCount === 1 ? 'booking' : 'bookings'} awaiting approval
                  </Text>
                </View>
                <Text style={styles.ctaMeta}>
                  Tap to review &amp; dispatch drivers
                </Text>
              </View>

              {/* Wrapped: `Icon` takes no style prop of its own. */}
              <View style={styles.ctaChevron}>
                <Icon name="chevron-right" size={20} color={palette.navy} />
              </View>
            </View>
          </LinearGradient>
        </Pressable>

        {/*
          * The bookings behind that count — the web dashboard's PENDING
          * BOOKINGS table, as the three newest rows.
          *
          * A row opens Review & Assign. Accept is the web's one-tap path: a
          * free lorry of the booked type with its own free driver, shown on
          * the approve confirmation before anything is sent — or, with no
          * such pair, Review & Assign to choose by hand.
          */}
        {pending && pending.length > 0 ? (
          <View style={styles.pendingCard}>
            {pending.map((booking, index) => (
              <Pressable
                key={booking.id}
                onPress={() =>
                  navigation.navigate('BookingReview', { bookingId: booking.id })
                }
                accessibilityRole="button"
                accessibilityLabel={`Review booking ${booking.reference} from ${booking.customer?.company ?? 'a customer'}`}
                style={({ pressed }) => [
                  styles.pendingRow,
                  index < pending.length - 1 && styles.pendingDivide,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.pendingBody}>
                  <View style={styles.pendingHead}>
                    <Text style={styles.pendingRef}>#{booking.reference}</Text>
                    <Text style={styles.pendingDate}>
                      {shortDay(booking.pickupAt)}
                    </Text>
                  </View>
                  <Text style={styles.pendingCustomer} numberOfLines={1}>
                    {booking.customer?.company ?? 'Customer'}
                    {booking.vehicleType ? ` · ${booking.vehicleType}` : ''}
                  </Text>
                  <Text style={styles.pendingRoute} numberOfLines={1}>
                    {booking.pickupPlace || '—'} → {booking.dropPlace || '—'}
                  </Text>
                </View>
                <View style={styles.reviewChip}>
                  <Text style={styles.reviewChipText}>Review</Text>
                </View>
                <Pressable
                  onPress={() => accept(booking)}
                  disabled={findingFor !== null}
                  accessibilityRole="button"
                  accessibilityLabel={`Accept booking ${booking.reference}`}
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.acceptChip,
                    findingFor !== null && findingFor !== booking.id && styles.dim,
                    pressed && styles.pressed,
                  ]}
                >
                  <Icon name="check" size={11} color={palette.navy} />
                  <Text style={styles.acceptChipText}>
                    {findingFor === booking.id ? 'Finding…' : 'Accept'}
                  </Text>
                </Pressable>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* 4-cell stats */}
        <View style={styles.grid}>
          {stats.map(stat => (
            <Card
              key={stat.label}
              padding={11}
              marginBottom={8}
              style={styles.gridCell}
              onPress={() => openStat(stat.target)}
              accessibilityLabel={`${stat.label}: ${stat.value}. Open`}
            >
              <View style={styles.statHead}>
                <View style={[styles.statTile, { backgroundColor: stat.bg }]}>
                  <Icon name={stat.icon} size={16} color={stat.color} />
                </View>
                <Text style={styles.statLabel}>{stat.label}</Text>
              </View>
              <Text style={styles.statValue}>{stat.value}</Text>
              <Text style={styles.statNote}>{stat.note}</Text>
            </Card>
          ))}
        </View>

        {/*
          * LIVE TRACKING — the web dashboard's live card, as a summary: how
          * many are on the road and how many are not reporting, the moving /
          * stopped split, and the way into the full map. Not a map of its
          * own: the live map is one tap away and a second one inside a
          * scrolling dashboard is a heavy thing to keep refreshed on a phone.
          */}
        <View style={styles.sectionRow}>
          <Text style={[styles.sectionLabel, styles.sectionLabelFlush]}>
            LIVE TRACKING
          </Text>
          <Pressable
            onPress={openLiveMap}
            accessibilityRole="button"
            accessibilityLabel="Open the live map"
          >
            <Text style={styles.seeAll}>Open Live Map →</Text>
          </Pressable>
        </View>
        <Pressable
          onPress={openLiveMap}
          accessibilityRole="button"
          accessibilityLabel={`Fleet on the road: ${fleetLive.onRoad} active${
            silent ? `, ${silent} not reporting` : ''
          }. Open the live map`}
          style={({ pressed }) => [styles.liveCard, pressed && styles.pressed]}
        >
          <View style={styles.liveHead}>
            <Icon name="map-pin" size={13} color={palette.navy} />
            <Text style={styles.liveTitle} numberOfLines={1}>
              Fleet on the road · {fleetLive.onRoad} active
            </Text>
            {silent > 0 ? (
              <Text style={styles.liveSilent} numberOfLines={1}>
                {silent} not reporting
              </Text>
            ) : null}
          </View>
          <View style={styles.liveChips}>
            <View style={[styles.liveChip, styles.liveChipGap]}>
              <View style={[styles.liveDot, { backgroundColor: palette.gold }]} />
              <Text style={styles.liveChipText}>On route · {fleetLive.moving}</Text>
            </View>
            <View style={[styles.liveChip, styles.liveChipGap]}>
              <View style={[styles.liveDot, { backgroundColor: palette.red }]} />
              <Text style={styles.liveChipText}>At stop · {fleetLive.stopped}</Text>
            </View>
            <View style={styles.liveChip}>
              <View style={[styles.liveDot, { backgroundColor: palette.slate400 }]} />
              <Text style={styles.liveChipText}>No signal · {silent}</Text>
            </View>
          </View>
        </Pressable>

        {/* Active trip */}
        <View style={styles.sectionRow}>
          <Text style={styles.sectionLabel}>
            ACTIVE TRIPS · {summary?.activeTrips ?? 0}
          </Text>
          <Pressable
            onPress={openTrips}
            accessibilityRole="button"
            accessibilityLabel="See all trips"
          >
            <Text style={styles.seeAll}>See all →</Text>
          </Pressable>
        </View>

        {activeTrip ? (
          <Pressable
            onPress={openTrip}
            accessibilityRole="button"
            accessibilityLabel={`Trip ${activeTrip.reference}, ${activeTrip.route}, in transit`}
            style={({ pressed }) => [pressed && styles.pressed]}
          >
            <LinearGradient
              colors={gradients.navyHero as unknown as string[]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.tripCard}
            >
              <RadialGlow
                size={110}
                color={palette.gold}
                opacity={0.3}
                top={-25}
                right={-25}
              />

              <View style={styles.tripBody}>
                <View style={styles.tripHead}>
                  <View style={styles.tripStatus}>
                    <BlinkDot color={palette.gold} size={6} />
                    <Text style={styles.tripStatusText}>IN TRANSIT</Text>
                  </View>
                  <Text style={styles.tripRef}>#{activeTrip.reference}</Text>
                </View>

                {/*
                  * The leg as a labelled column, not two halves of one row.
                  *
                  * Side by side, each end had half the card and both were
                  * clipped to a single line — and two places in the same
                  * district differ at the end of the name, which is exactly
                  * what the ellipsis ate. The addresses come from the live
                  * board now (it sends the ends as their own fields rather
                  * than one string with an arrow in it), so the card names the
                  * door when the booking carries one.
                  */}
                <RouteView
                  pickup={
                    activeTrip.pickupAddress ||
                    activeTrip.pickupPlace ||
                    (activeTrip.route ?? '').split('→')[0]?.trim() ||
                    '—'
                  }
                  drop={
                    activeTrip.dropAddress ||
                    activeTrip.dropPlace ||
                    (activeTrip.route ?? '').split('→')[1]?.trim() ||
                    '—'
                  }
                  tone="onDark"
                  compact
                  pickupGap={6}
                  style={styles.tripRoute}
                />

                <View style={styles.tripMeta}>
                  <Text style={styles.tripMetaText} numberOfLines={1}>
                    {activeTrip.driver ?? '—'}
                  </Text>
                  <Text style={styles.tripMetaDivider}>|</Text>
                  <Text style={styles.tripMetaText} numberOfLines={1}>
                    {activeTrip.registration ?? '—'}
                  </Text>
                </View>

                <View style={styles.tripProgressBlock}>
                  <View style={styles.tripProgressHead}>
                    <Text style={styles.tripProgressText}>
                      {activeDist.plannedKm === null && activeDist.coveredKm === 0
                        ? 'Distance not recorded'
                        : kmProgress(activeDist)}
                    </Text>
                    <Text style={styles.tripProgressPct}>{tripPct}%</Text>
                  </View>
                  <View style={styles.tripTrack}>
                    <LinearGradient
                      colors={[palette.gold, palette.red]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={[styles.tripFill, { width: `${tripPct}%` }]}
                    />
                  </View>
                </View>
              </View>
            </LinearGradient>
          </Pressable>
        ) : (
          /*
           * Nothing on the road is an ordinary state for a fleet — an empty
           * yard at 6am is not an error. Said plainly rather than drawn as an
           * invented lorry that cannot be opened.
           */
          <View style={styles.tripEmpty}>
            <Icon name="truck" size={16} color={palette.slate400} />
            <Text style={styles.tripEmptyText}>
              No trip is on the road right now.
            </Text>
          </View>
        )}

        {/*
          * RECENT ALERTS — the web dashboard's panel: the four newest
          * notifications, refreshed the moment one is pushed. The bell above
          * says how many; this says what, without leaving the dashboard.
          */}
        <View style={[styles.sectionRow, styles.alertsGap]}>
          <Text style={[styles.sectionLabel, styles.sectionLabelFlush]}>
            RECENT ALERTS
          </Text>
          <Pressable
            onPress={openNotifications}
            accessibilityRole="button"
            accessibilityLabel="See all notifications"
          >
            <Text style={styles.seeAll}>View all →</Text>
          </Pressable>
        </View>
        <View style={styles.alertsCard}>
          {alerts === null ? (
            <Text style={styles.alertsEmpty}>Loading…</Text>
          ) : alerts.length === 0 && alertsError ? (
            <Pressable
              onPress={loadLists}
              accessibilityRole="button"
              accessibilityLabel="Retry loading the recent alerts"
              style={({ pressed }) => [styles.alertsFailed, pressed && styles.pressed]}
            >
              <Text style={styles.alertsFailedText}>{alertsError}</Text>
              <Text style={styles.failureRetry}>Retry</Text>
            </Pressable>
          ) : alerts.length === 0 ? (
            <Text style={styles.alertsEmpty}>Nothing to report.</Text>
          ) : (
            alerts.map((alert, index) => {
              const unreadRow = !alert.readAt;
              const tone = ALERT_TONE[categoryOf(alert.category)];
              return (
                <Pressable
                  key={alert.id}
                  onPress={() => openAlert(alert)}
                  accessibilityRole="button"
                  accessibilityLabel={[alert.title, alert.detail]
                    .filter(Boolean)
                    .join('. ')}
                  style={({ pressed }) => [
                    styles.alertRow,
                    index < alerts.length - 1 && styles.pendingDivide,
                    unreadRow && { backgroundColor: tone.bg },
                    pressed && styles.pressed,
                  ]}
                >
                  <View
                    style={[
                      styles.alertRail,
                      unreadRow ? { backgroundColor: tone.fg } : null,
                    ]}
                  />
                  <View style={styles.alertIcon}>
                    <Icon name={tone.icon} size={13} color={tone.fg} />
                  </View>
                  <View style={styles.alertBody}>
                    <Text style={styles.alertTitle} numberOfLines={1}>
                      {alert.title}
                    </Text>
                    <Text style={styles.alertDetail} numberOfLines={1}>
                      {alert.detail}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.alertTime,
                      unreadRow && { color: tone.fg },
                    ]}
                  >
                    {agoShort(alert.createdAt)}
                  </Text>
                </Pressable>
              );
            })
          )}
        </View>

        {/* Quick actions */}
        <Text style={[styles.sectionLabel, styles.sectionGap]}>
          QUICK ACTIONS
        </Text>
        <View style={styles.quickGrid}>
          {QUICK_ACTIONS.map((action, index) => (
            <Pressable
              key={action.lines.join(' ')}
              onPress={() => runQuickAction(action)}
              accessibilityRole="button"
              accessibilityLabel={action.lines.join(' ')}
              style={({ pressed }) => [
                styles.quickCell,
                index < QUICK_ACTIONS.length - 1 && styles.quickCellGap,
                pressed && styles.pressed,
              ]}
            >
              <View style={[styles.quickTile, { backgroundColor: action.bg }]}>
                <Icon name={action.icon} size={16} color={action.color} />
              </View>
              <Text style={styles.quickText}>
                {action.lines[0]}
                {'\n'}
                {action.lines[1]}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Weekly trend */}
        <Card padding={12} marginBottom={0}>
          <View style={styles.trendHead}>
            <View>
              <Text style={styles.trendLabel}>THIS WEEK</Text>
              <Text style={styles.trendValue}>
                {weekTotal} {weekTotal === 1 ? 'trip' : 'trips'}
              </Text>
            </View>
            <Text style={styles.trendDelta}>
              {weekActive ? `${weekActive} running` : 'None running'}
            </Text>
          </View>

          <View style={styles.chart}>
            {week.map((bar, index) => (
              <LinearGradient
                key={`${bar.day}-${index}`}
                colors={
                  bar.today
                    ? (gradients.navyHero as unknown as string[])
                    : (gradients.gold as unknown as string[])
                }
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={[
                  styles.bar,
                  index < week.length - 1 && styles.chartColGap,
                  { height: `${bar.height}%` },
                ]}
              />
            ))}
          </View>

          <View style={styles.chartAxis}>
            {week.map((bar, index) => (
              <Text
                key={`${bar.day}-label-${index}`}
                style={[
                  bar.today ? styles.axisTextToday : styles.axisText,
                  index < week.length - 1 && styles.chartColGap,
                ]}
              >
                {bar.day}
              </Text>
            ))}
          </View>
        </Card>
      </Content>

      <ApproveAssignDialog
        visible={accepting !== null}
        reference={accepting?.booking.reference ?? ''}
        route={
          accepting
            ? `${accepting.booking.pickupPlace || '—'} → ${accepting.booking.dropPlace || '—'}`
            : null
        }
        vehicle={
          accepting
            ? {
                registration: String(accepting.vehicle.registration ?? '—'),
                type: accepting.vehicle.type ? String(accepting.vehicle.type) : null,
              }
            : null
        }
        driver={
          accepting
            ? {
                name: driverNameOf(accepting.driver),
                mobile: (accepting.driver.user as { mobile?: string } | undefined)
                  ?.mobile,
              }
            : null
        }
        picked
        busy={acceptBusy}
        error={acceptError}
        done={accepted}
        onConfirm={confirmAccept}
        onCancel={closeAccept}
        onDone={closeAccept}
      />
    </Screen>
  );
};

const styles = StyleSheet.create({
  /*
   * Was `paddingBottom: 32` under a `paddingTop` of `topInset + 8`.
   *
   * The header holds one row — avatar, greeting, bell — and the fleet card is
   * pulled up into it, so most of that 32 was navy nobody saw: it sat behind
   * the card. Trimming it to 20 takes real height off the top of the screen
   * without touching the overlap, which is the part the design is actually
   * doing. `paddingTop` comes down with it, inline, so the row is not left
   * hanging low in a shorter band.
   */
  header: {
    paddingHorizontal: s(14),
    paddingBottom: s(12),
    overflow: 'hidden',
  },
  headerTwinkle: { position: 'absolute', top: s(56), right: s(120) },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  // 40/36, down from 48/44: the avatar is the tallest thing in the header row,
  // so the band cannot get shorter than it however the padding is trimmed.
  avatarWrap: {
    width: s(40),
    height: s(40),
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
  },
  avatarRing: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.full,
  },
  avatar: {
    width: s(36),
    height: s(36),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: font(12, '800', { color: palette.navy }),
  greetBlock: { flex: 1, minWidth: 0, marginRight: s(12) },
  greetSmall: { ...font(9, '700', { color: palette.white }), opacity: 0.7 },
  greetName: font(14, '800', { color: palette.white, lineHeight: 1.15 }),
  greetOrg: {
    ...font(9, '700', { color: palette.white }),
    opacity: 0.7,
    marginTop: s(1),
  },
  bell: {
    width: s(36),
    height: s(36),
    backgroundColor: alpha.white10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.white15,
    borderRadius: radius.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /*
   * A pill that grows, not a fixed circle.
   *
   * It was a hard 16×16 — enough for the single hardcoded `12`, and not enough
   * for `99+`, which the 2px border trims to about 12px of usable width. A
   * `minWidth` keeps a single digit perfectly round and lets two or three
   * characters widen it instead of clipping.
   */
  bellBadge: {
    position: 'absolute',
    top: s(-3),
    right: s(-3),
    minWidth: s(16),
    paddingHorizontal: s(3),
    height: s(16),
    borderRadius: radius.full,
    backgroundColor: palette.red,
    borderWidth: s(2),
    borderColor: palette.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: font(8, '800', { color: palette.white }),

  /** `.content { margin-top:-24px; padding-top:0 }`. */
  failure: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: s(10),
    marginBottom: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.redTint },
  // Both gaps live on the text: `Icon` takes no style of its own.
  failureText: {
    ...font(9, '700', { lineHeight: 1.3, color: palette.red }),
    flex: 1,
    marginHorizontal: s(8) },
  failureRetry: font(9, '800', { color: palette.navy }),
  /*
   * The gap under the header.
   *
   * The fleet card used to carry this itself as `marginTop: -10`, lapping onto
   * the navy exactly as the mock does. Two problems with putting it on the
   * card: the overlap left no breathing room under the header, and the card is
   * not reliably the first thing here — the failure banner takes its place
   * when the dashboard cannot load, and that rendered flush against the
   * header. Spacing the content region covers whichever child comes first.
   */
  contentTop: { paddingTop: s(12) },

  fleetCard: {
    backgroundColor: palette.white,
    borderRadius: radius.xxl,
    padding: s(12),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    marginBottom: s(12),
    ...shadows.elevatedCard,
  },
  fleetHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(10),
  },
  fleetLabel: font(9, '800', { color: palette.red, letterSpacing: 1 }),
  nowChip: { flexDirection: 'row', alignItems: 'center' },
  nowText: { ...font(9, '800', { color: palette.gold }), marginLeft: s(4) },
  fleetStats: { flexDirection: 'row' },
  fleetStat: { flex: 1, alignItems: 'center', paddingVertical: s(4) },
  fleetStatDivider: {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: palette.divider,
  },
  fleetValueRow: { flexDirection: 'row', alignItems: 'center' },
  fleetValue: {
    ...font(16, '800', { color: palette.navy, lineHeight: 1 }),
    marginLeft: s(3),
  },
  fleetStatLabel: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    marginTop: s(4),
  },

  cta: {
    borderRadius: radius.xl,
    padding: s(13),
    marginBottom: s(12),
    overflow: 'hidden',
    /*
     * A lit top edge.
     *
     * With the bloom removed the gradient had nothing to catch, and a flat
     * gold rectangle reads as cheap. A hairline of white along the border
     * behaves like light landing on the top of the card — the same trick the
     * vehicle cards use — and costs one line rather than another absolutely
     * positioned shape.
     */
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.white30,
    ...shadows.vehicleSelected,
  },
  ctaRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
  },
  ctaIconWrap: {
    width: s(40),
    height: s(40),
    // Defaults to 0 in React Native, so a long headline would squash the disc
    // into an oval rather than wrapping.
    flexShrink: 0,
    marginRight: s(11),
  },
  ctaIcon: {
    position: 'absolute',
    top: s(5),
    left: s(5),
    right: s(5),
    bottom: s(5),
    backgroundColor: palette.navy,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaBody: { flex: 1, minWidth: 0, marginRight: s(11) },
  /* The count and its label share a baseline rather than stacking. */
  ctaHeadline: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  ctaCount: font(19, '800', { color: palette.navy, letterSpacing: -0.3 }),
  ctaTitle: {
    ...font(11, '800', { color: palette.navy }),
    flexShrink: 1,
    marginLeft: s(5),
  },
  ctaMeta: {
    ...font(9, '700', { color: palette.navy }),
    opacity: 0.75,
    marginTop: s(2),
  },
  /* Present, not shouting — the whole card is the target. */
  ctaChevron: { opacity: 0.55, flexShrink: 0 },

  /*
   * Cells carry the 8px spacing as their own right/bottom margins. The
   * negative right margin lets each row's last cell end flush with the content
   * edge (so the flex-grown widths match), and the bottom one takes the last
   * row's margin back out of the 12px below the grid.
   */
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginRight: -s(8),
    marginBottom: s(12) - s(8),
  },
  gridCell: { flexGrow: 1, flexBasis: 0, minWidth: '45%', marginRight: s(8) },
  statHead: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(4),
  },
  statTile: {
    width: s(26),
    height: s(26),
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(6),
  },
  statLabel: font(9, '800', { color: palette.slate500, letterSpacing: 0.4 }),
  statValue: font(19, '800', { color: palette.navy, lineHeight: 1 }),
  statNote: {
    ...font(8, '800', { color: palette.gold }),
    marginTop: s(2),
  },

  sectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(8),
    paddingHorizontal: s(2),
  },
  sectionLabel: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(4) },
  seeAll: font(9, '800', { color: palette.navy }),

  tripCard: {
    borderRadius: radius.xl,
    padding: s(12),
    marginBottom: s(8),
    overflow: 'hidden',
  },
  tripBody: { position: 'relative' },
  tripHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(8),
  },
  tripStatus: { flexDirection: 'row', alignItems: 'center' },
  tripStatusText: {
    ...font(9, '800', { color: palette.gold, letterSpacing: 1 }),
    marginLeft: s(5),
  },
  tripRef: font(10, '800', { color: palette.gold }),
  tripRoute: { marginTop: s(2) },
  tripMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(3),
  },
  /* Driver names and registrations run long too — same rule. */
  tripMetaText: {
    ...font(9, '700', { color: palette.white }),
    opacity: 0.85,
    flexShrink: 1,
    minWidth: 0,
  },
  /* The divider is punctuation: it must never be the thing that shrinks. */
  tripMetaDivider: {
    ...font(9, '700', { color: palette.white }),
    opacity: 0.4,
    flexShrink: 0,
    marginHorizontal: s(8),
  },
  tripProgressBlock: { marginTop: s(8) },
  tripProgressHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: s(3),
  },
  tripProgressText: {
    ...font(8, '800', { color: palette.white }),
    opacity: 0.85,
  },
  tripProgressPct: font(8, '800', { color: palette.gold }),
  tripTrack: {
    height: s(4),
    backgroundColor: alpha.white15,
    borderRadius: radius.xxs,
    overflow: 'hidden',
  },
  tripEmpty: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: s(14),
    backgroundColor: palette.surfaceAlt,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  tripEmptyText: {
    ...font(10, '600', { color: palette.slate500 }),
    marginLeft: s(9),
  },
  tripFill: { height: '100%', width: '21%', borderRadius: radius.xxs },

  searchBtn: { marginRight: s(8) },

  split: {
    flexDirection: 'row',
    height: s(5),
    marginTop: s(8),
    borderRadius: radius.full,
    overflow: 'hidden',
    backgroundColor: palette.divider,
  },
  splitPart: { height: '100%' },
  splitActive: { backgroundColor: palette.gold },
  splitAvailable: { backgroundColor: palette.navy },
  splitMaint: { backgroundColor: palette.red },

  pendingCard: {
    marginBottom: s(10),
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.goldSoft,
    backgroundColor: palette.white,
    overflow: 'hidden',
  },
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
  },
  pendingDivide: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.divider,
  },
  pendingBody: { flex: 1, minWidth: 0, marginRight: s(10) },
  pendingHead: { flexDirection: 'row', justifyContent: 'space-between' },
  pendingRef: font(10, '800', { color: palette.red }),
  pendingDate: font(9, '700', { color: palette.slate500 }),
  pendingCustomer: {
    ...font(10, '800', { color: palette.navy }),
    marginTop: s(1),
  },
  pendingRoute: {
    ...font(9, '500', { color: palette.slate500 }),
    marginTop: s(1),
  },
  reviewChip: {
    paddingVertical: s(5),
    paddingHorizontal: s(10),
    borderRadius: radius.pill,
    backgroundColor: palette.navy,
  },
  reviewChipText: font(9, '800', { color: palette.white }),
  /* The web row's gold Accept, beside Review. */
  acceptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: s(6),
    paddingVertical: s(5),
    paddingHorizontal: s(9),
    borderRadius: radius.pill,
    backgroundColor: palette.gold,
  },
  acceptChipText: { ...font(9, '800', { color: palette.navy }), marginLeft: s(3) },
  dim: { opacity: 0.45 },

  liveCard: {
    marginBottom: s(12),
    padding: s(11),
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  liveHead: { flexDirection: 'row', alignItems: 'center' },
  liveTitle: {
    ...font(11, '800', { color: palette.navy }),
    flexShrink: 1,
    marginLeft: s(6),
  },
  liveSilent: {
    ...font(9, '800', { color: palette.red }),
    marginLeft: 'auto',
    paddingLeft: s(8),
  },
  liveChips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: s(9) },
  liveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(8),
    borderRadius: radius.pill,
    backgroundColor: palette.surfaceAlt,
  },
  liveChipGap: { marginRight: s(6) },
  liveDot: { width: s(7), height: s(7), borderRadius: radius.full },
  liveChipText: { ...font(9, '800', { color: palette.navy }), marginLeft: s(5) },

  alertsGap: { marginTop: s(4) },
  sectionLabelFlush: { marginBottom: 0 },
  alertsCard: {
    marginBottom: s(12),
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
    overflow: 'hidden',
  },
  alertsEmpty: {
    ...font(10, '600', { color: palette.slate500 }),
    textAlign: 'center',
    paddingVertical: s(16),
  },
  /* The web card's red error panel, with the dashboard banner's Retry. */
  alertsFailed: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: s(12),
    backgroundColor: palette.redTint,
  },
  alertsFailedText: {
    ...font(9, '700', { lineHeight: 1.3, color: palette.red }),
    flex: 1,
    marginRight: s(8),
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingRight: s(11),
  },
  alertRail: { width: s(3), alignSelf: 'stretch', marginRight: s(8) },
  alertIcon: {
    width: s(28),
    height: s(28),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(9),
  },
  alertBody: { flex: 1, minWidth: 0, marginRight: s(8) },
  alertTitle: font(10, '800', { color: palette.navy }),
  alertDetail: {
    ...font(9, '500', { color: palette.slate500 }),
    marginTop: s(1),
  },
  alertTime: font(9, '700', { color: palette.slate500 }),

  quickGrid: { flexDirection: 'row', marginBottom: s(12) },
  quickCell: {
    flex: 1,
    backgroundColor: palette.white,
    borderRadius: radius.card,
    paddingVertical: s(9),
    paddingHorizontal: s(5),
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  quickCellGap: { marginRight: s(6) },
  quickTile: {
    width: s(34),
    height: s(34),
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: s(4),
  },
  quickText: {
    ...font(8, '800', { color: palette.navy, lineHeight: 1.2 }),
    textAlign: 'center',
  },

  trendHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(10),
  },
  trendLabel: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(2),
  },
  trendValue: font(14, '800', { color: palette.navy }),
  trendDelta: font(9, '800', { color: palette.gold }),
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: s(60),
  },
  bar: { flex: 1, borderTopLeftRadius: s(3), borderTopRightRadius: s(3) },
  /* The 5px between columns, on every bar and label but the last. */
  chartColGap: { marginRight: s(5) },
  /*
   * The axis must share the bars' column rules, not its own.
   *
   * The bars are `flex: 1` with a 5px right margin on all but the last, so
   * each occupies an equal share of the row. The labels used
   * `justifyContent: 'space-between'` with no flex and no spacing, which lays
   * out seven glyph-width labels edge to edge instead — the first pinned left,
   * the last pinned right, the rest spread evenly. That spacing does not match
   * equal columns, so every label between the ends sat off its bar, drifting
   * further towards the middle.
   *
   * Same margins, and each label `flex: 1` and centred: one label per column,
   * centred on the bar above it.
   */
  chartAxis: {
    flexDirection: 'row',
    marginTop: s(6),
  },
  axisText: {
    ...font(8, '700', { color: palette.slate500 }),
    flex: 1,
    textAlign: 'center',
  },
  /* Today's label picked out, matching the navy bar above it. */
  axisTextToday: {
    ...font(8, '800', { color: palette.navy }),
    flex: 1,
    textAlign: 'center',
  },

  pressed: { opacity: 0.8 },
});
