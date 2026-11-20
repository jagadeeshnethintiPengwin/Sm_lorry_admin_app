import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Button,
  Content,
  Footer,
  Icon,
  ListState,
  Screen,
} from '@components/index';
import { useAppSelector } from '@store/index';
import { authService } from '@services/auth.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { IconName } from '@components/common/Icon';
import { notificationService } from '@services/fleet.service';
import { alertsService } from '@services/alerts.service';
import { onLiveNotification } from '@services/realtime';
import { useApi } from '@hooks/useApi';
import { useFocusedInterval } from '@hooks/useFocusedInterval';
import { notificationTarget } from '@utils/notificationTarget';
import { followNotificationTarget } from '@navigation/navigationRef';
import {
  alertAction,
  type OpenDeviation,
  type OpenReplacement,
} from '@utils/alertOffers';
import {
  FEED_TABS,
  categoryOf,
  feedCounts,
  filterFeed,
  type FeedTab,
} from '@utils/notificationFeed';
import { resolveMediaUrl } from '@utils/mediaUrl';
import type { RootStackParamList } from '@navigation/types';

/**
 * Screen 5 — Notifications.
 *
 * TODAY / YESTERDAY groups. Each row is one of four tones from the mock:
 *   gold  — new booking (gold tint, gold left rail, Reject / Review & Assign)
 *   navy  — trip assigned (navy tint, navy left rail)
 *   plain — informational (white, hairline border)
 *   red   — driver offline (red tint, red left rail, Call Driver)
 */
type Tone = 'gold' | 'navy' | 'plain' | 'red';

type Item = {
  id: string;
  title: string;
  body: string;
  time: string;
  icon: IconName;
  tone: Tone;
  unread?: boolean;
  /**
   * Where this notification leads, as the server wrote it — `/bookings/SMB186`.
   *
   * Two booleans used to sit here instead, `bookingActions` and `callAction`,
   * which drew a Reject / Review & Assign pair and a red Call Driver button.
   * Neither was ever set on any row, so the buttons never rendered — and the
   * call one dialled a fixed seed number rather than any driver. The rows had
   * no press handler of their own either, so the whole screen was inert: an
   * owner tapping "Booking Received" got nothing.
   */
  link?: string;
  /** A picture the notification carries, shown below the message, or absent. */
  imageUrl?: string | null;
  /** The server's category — what the filter tabs split on. */
  category: string;
};

/**
 * The decision a row asks for, when it asks for one — see `alertOffers`.
 *
 * Only the off-route alert and the replacement request carry one. It is a
 * button on the row rather than something found later on the trip screen,
 * because both are a lorry at the roadside waiting on the office.
 */
type RowAction = {
  label: string;
  icon: IconName;
  tone: 'red' | 'gold';
  onPress: () => void;
};

/**
 * A notification as the API sends it, turned into the row this screen draws.
 *
 * Replaces two literal lists — TODAY and YESTERDAY — under a header that
 * always claimed twelve unread, whatever had actually been read.
 */
const ICON_FOR: Record<string, IconName> = {
  BOOKINGS: 'package-plus',
  TRIPS: 'truck',
  DRIVERS: 'user-check',
  DELIVERY: 'package-check',
  GPS: 'wifi-off',
  WALLET: 'credit-card',
  SYSTEM: 'bell-ring',
};

/** How long ago, in the shorthand the rows already used. */
function agoFrom(iso: string): string {
  const when = new Date(iso).getTime();
  if (Number.isNaN(when)) {
    return '';
  }
  const minutes = Math.max(0, Math.round((Date.now() - when) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

type Bucket = 'today' | 'yesterday' | 'earlier';

/** Which day-group a row belongs to, compared at local midnight. */
function bucketOf(iso: string): Bucket {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) {
    return 'earlier';
  }
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  if (when >= midnight) {
    return 'today';
  }
  const yesterday = new Date(midnight);
  yesterday.setDate(yesterday.getDate() - 1);
  return when >= yesterday ? 'yesterday' : 'earlier';
}

function toneOf(category: string): Tone {
  switch (category) {
    case 'BOOKINGS':
    case 'DELIVERY':
      return 'gold';
    case 'DRIVERS':
    case 'GPS':
      return 'red';
    default:
      return 'navy';
  }
}

function toItem(row: Record<string, unknown>): Item & { bucket: Bucket } {
  const category = categoryOf(row.category);
  const unread = !row.readAt;
  const createdAt = String(row.createdAt ?? '');

  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    body: String(row.detail ?? ''),
    time: agoFrom(createdAt),
    icon: ICON_FOR[category] ?? 'bell-ring',
    // Unread earns colour; anything already read settles back to plain, so the
    // list reads as a queue rather than a wall of highlights. The colours are
    // the web feed's: bookings and deliveries gold, a driver or a GPS alarm
    // red, the rest navy — so the same event looks the same on both.
    tone: unread ? toneOf(category) : 'plain',
    unread,
    category,
    link: typeof row.link === 'string' ? row.link : undefined,
    imageUrl: typeof row.imageUrl === 'string' ? row.imageUrl : undefined,
    bucket: bucketOf(createdAt),
  };
}

const TONE = {
  gold: {
    wrap: { backgroundColor: palette.goldTint, borderLeftColor: palette.gold },
    tileBg: palette.white,
    tileColor: palette.gold,
    body: palette.goldText,
    time: palette.goldText,
    timeWeight: '800' as const,
  },
  navy: {
    wrap: { backgroundColor: palette.navyTint, borderLeftColor: palette.navy },
    tileBg: palette.white,
    tileColor: palette.navy,
    body: palette.slate500,
    time: palette.navy,
    timeWeight: '800' as const,
  },
  plain: {
    wrap: { backgroundColor: palette.white },
    tileBg: palette.navyTint,
    tileColor: palette.navy,
    body: palette.slate500,
    time: palette.slate500,
    timeWeight: '700' as const,
  },
  red: {
    wrap: { backgroundColor: palette.redTint, borderLeftColor: palette.red },
    tileBg: palette.white,
    tileColor: palette.red,
    body: palette.redDark,
    time: palette.red,
    timeWeight: '800' as const,
  },
};

const Row: React.FC<{
  item: Item;
  onOpen: (item: Item) => void;
  onMarkRead: (item: Item) => void;
  action: RowAction | null;
}> = ({ item, onOpen, onMarkRead, action }) => {
  const tone = TONE[item.tone];
  const railed = item.tone !== 'plain';

  /*
   * Only rows that lead somewhere are pressable.
   *
   * A notification whose link this app has no screen for — one addressed to a
   * driver or a customer — stays as text rather than becoming a button that
   * does nothing when tapped.
   */
  const target = notificationTarget(item.link);

  const Wrapper = target ? Pressable : View;

  const imageUri = item.imageUrl
    ? resolveMediaUrl(item.imageUrl) ?? item.imageUrl
    : undefined;

  return (
    <Wrapper
      {...(target
        ? {
            onPress: () => onOpen(item),
            accessibilityRole: 'button' as const,
            accessibilityLabel: `${item.title}. ${item.body}`,
          }
        : {})}
      style={[
        styles.row,
        tone.wrap,
        railed ? styles.rowRailed : styles.rowPlain,
      ]}
    >
      <View style={styles.topRow}>
        <View style={[styles.tile, { backgroundColor: tone.tileBg }]}>
          <Icon name={item.icon} size={16} color={tone.tileColor} />
        </View>

        <View style={styles.body}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>{item.title}</Text>
            {item.unread ? <View style={styles.dot} /> : null}
          </View>

          <Text style={[styles.text, { color: tone.body }]}>{item.body}</Text>

          <Text
            style={[
              tone.timeWeight === '800' ? styles.timeBold : styles.timeMedium,
              { color: tone.time },
            ]}
          >
            {item.time}
          </Text>
        </View>

        {/*
          * Mark this one read without opening it — the web feed's tick.
          *
          * Opening a row marks it read too, but a row that leads nowhere this
          * app can show has no open, and before this the only way to clear it
          * was "mark all", which clears everything else with it.
          */}
        {item.unread ? (
          <Pressable
            onPress={() => onMarkRead(item)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Mark "${item.title}" as read`}
            style={({ pressed }) => [styles.readBtn, pressed && styles.pressed]}
          >
            <Icon name="check" size={12} color={palette.navy} />
          </Pressable>
        ) : null}
      </View>

      {/* The attached picture, below the message — as WhatsApp shows one. */}
      {imageUri ? (
        <Image
          source={{ uri: imageUri }}
          style={styles.bigImage}
          resizeMode="cover"
        />
      ) : null}

      {action ? (
        <Pressable
          onPress={action.onPress}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          style={({ pressed }) => [
            styles.action,
            action.tone === 'red' ? styles.actionRed : styles.actionGold,
            pressed && styles.pressed,
          ]}
        >
          <Icon
            name={action.icon}
            size={13}
            color={action.tone === 'red' ? palette.white : palette.navy}
          />
          <Text
            style={
              action.tone === 'red' ? styles.actionTextRed : styles.actionTextGold
            }
          >
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </Wrapper>
  );
};

export const NotificationsScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const { data, loading, refreshing, error, refetch } = useApi(
    () => notificationService.list(),
    [],
  );

  /*
   * Writing a notification is offered to the owner and managers only.
   *
   * `POST /notifications` is restricted to those two roles — a message to every
   * driver in the fleet is not a dispatcher's to send — so the button is hidden
   * for everyone else rather than left to answer 403 after a message has been
   * written. An account whose role is not known yet is treated as not allowed.
   *
   * Asked of the server rather than only of redux: the store holds a profile
   * from the moment of sign-in and nothing restores it afterwards, so on every
   * later launch — which is most of them — `auth.profile` is null and a gate
   * reading only that would hide the button from the owner. The cached value is
   * still preferred while the request is in flight, so the row does not appear
   * a beat late for someone who has just signed in. (The dashboard reads the
   * account the same way, for the same reason.)
   */
  const cachedRole = useAppSelector(state => state.auth.profile?.role);
  const account = useApi(() => authService.getProfile(), []);
  const role = cachedRole ?? account.data?.role;
  const canSend = role === 'OWNER' || role === 'MANAGER';

  /*
   * Ids this screen has marked read and the server has not echoed back yet.
   *
   * A mark is a round trip, and a dot that lingers while it completes reads as
   * a tap that did nothing. Kept as a set of ids rather than one "cleared"
   * flag: a flag stayed on after "mark all", so a notification that arrived
   * later drew as already read.
   */
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(new Set());

  const items = useMemo(
    () =>
      (data ?? []).map(row => {
        const item = toItem(row as Record<string, unknown>);
        return readIds.has(item.id)
          ? { ...item, unread: false, tone: 'plain' as const }
          : item;
      }),
    [data, readIds],
  );

  const unread = items.filter(item => item.unread).length;

  /** Marks one read here at once, then on the server — quietly. */
  const markRead = useCallback((item: Item) => {
    if (!item.unread) {
      return;
    }
    setReadIds(prev => new Set(prev).add(item.id));
    alertsService.markReadQuietly(item.id).then(ok => {
      if (!ok) {
        /* Put the dot back — a read that did not land is still unread. */
        setReadIds(prev => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
      }
    });
  }, []);

  /*
   * The open decisions, keyed by trip — which rows get a button.
   *
   * Read on focus, every 30 s while the screen is up (the web feed's cadence),
   * and a beat after any notification arrives: a dispatcher leaves this screen
   * open, and a breakdown reported ten minutes later must arrive with its
   * button, not as a row nobody can answer. A failed read empties the list,
   * which is the safe side — rows keep their plain tap rather than offering a
   * ruling this cannot vouch for.
   */
  const [deviations, setDeviations] = useState<OpenDeviation[]>([]);
  const [replacements, setReplacements] = useState<OpenReplacement[]>([]);
  const loadOpen = useCallback(() => {
    alertsService
      .openDeviations()
      .then(setDeviations)
      .catch(() => setDeviations([]));
    alertsService
      .openReplacements()
      .then(setReplacements)
      .catch(() => setReplacements([]));
  }, []);

  useFocusEffect(loadOpen);
  useFocusedInterval(loadOpen, 30_000);
  useEffect(() => {
    let soon: ReturnType<typeof setTimeout> | undefined;
    const off = onLiveNotification(() => {
      clearTimeout(soon);
      soon = setTimeout(() => {
        refetch();
        loadOpen();
      }, 600);
    });
    return () => {
      clearTimeout(soon);
      off();
    };
  }, [loadOpen, refetch]);

  /**
   * Opens what the notification is about, and marks it read on the way.
   *
   * The link is a web path, because the same row is read in the browser panel;
   * `notificationTarget` turns it into a screen and its parameters. A row whose
   * link this app has no screen for never becomes pressable in the first place,
   * so the null branch here is belt and braces rather than a live case.
   */
  const open = useCallback(
    (item: Item) => {
      const target = notificationTarget(item.link);
      if (!target) {
        return;
      }
      markRead(item);
      /*
       * The one shared follower, not a switch of our own: the push tap, the
       * banner and the dashboard use it too, so a destination added there
       * (a bare list, a `?id=` panel link, Replay, a document) opens here as
       * well, instead of the row turning tappable and only marking itself read.
       */
      followNotificationTarget(target);
    },
    [markRead],
  );

  /** The row's own decision, if it still has one open — see `alertOffers`. */
  const actionFor = useCallback(
    (item: Item): RowAction | null => {
      const offer = alertAction(
        { title: item.title, link: item.link ?? null },
        deviations,
        replacements,
      );
      if (!offer) {
        return null;
      }
      return {
        label: offer.label,
        icon: offer.kind === 'deviation' ? 'navigation' : 'user-cog',
        tone: offer.tone,
        onPress: () => {
          markRead(item);
          /* One case per screen, so each keeps its own parameters. */
          if (offer.route.screen === 'TripDetails') {
            navigation.navigate('TripDetails', offer.route.params);
          } else {
            navigation.navigate('ReassignTrip', offer.route.params);
          }
        },
      };
    },
    [deviations, replacements, markRead, navigation],
  );

  const [clearing, setClearing] = useState(false);

  /*
   * Marked locally the moment it is pressed, then confirmed.
   *
   * The request is a round trip, and a header that keeps saying "12 unread"
   * while it completes reads as a button that did nothing — so the operator
   * presses it again. Clearing on press and re-reading afterwards means the
   * screen answers immediately and still ends up agreeing with the server.
   */
  const markAllRead = useCallback(async () => {
    if (clearing || unread === 0) {
      return;
    }
    const cleared = items.filter(item => item.unread).map(item => item.id);
    setClearing(true);
    setReadIds(prev => new Set([...prev, ...cleared]));
    try {
      await notificationService.markAllRead();
    } catch {
      /*
       * Put them back. A failed call that left the screen looking cleared
       * would hide notifications the office has not actually seen — and the
       * badge on the dashboard, which re-reads from the server, would disagree
       * with it on the next visit.
       */
      setReadIds(prev => {
        const next = new Set(prev);
        cleared.forEach(id => next.delete(id));
        return next;
      });
    } finally {
      setClearing(false);
      /* Re-read, so `readAt` comes from the server rather than this screen. */
      refetch();
    }
  }, [clearing, items, refetch, unread]);

  /* The web feed's filters: a category tab, and "unread only". */
  const [tab, setTab] = useState<FeedTab>('ALL');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const counts = useMemo(() => feedCounts(items, unreadOnly), [items, unreadOnly]);
  const shown = useMemo(
    () => filterFeed(items, tab, unreadOnly),
    [items, tab, unreadOnly],
  );

  // Only groups with something in them get a heading — an empty "YESTERDAY"
  // above nothing reads as a list that failed to load.
  const groups = useMemo(
    () =>
      (
        [
          ['TODAY', 'today'],
          ['YESTERDAY', 'yesterday'],
          ['EARLIER', 'earlier'],
        ] as Array<[string, Bucket]>
      )
        .map(([heading, bucket]) => ({
          heading,
          rows: shown.filter(item => item.bucket === bucket),
        }))
        .filter(group => group.rows.length > 0),
    [shown],
  );

  const filtered = tab !== 'ALL' || unreadOnly;

  /* A pull asks again for the feed and for the decisions its rows offer. */
  const pullToRefresh = useCallback(() => {
    refetch();
    loadOpen();
  }, [loadOpen, refetch]);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Notifications"
        subtitle={unread > 0 ? `${unread} unread` : 'All caught up'}
        showBack
        onBackPress={navigation.goBack}
        /*
         * Only offered when there is something to clear.
         *
         * A tick that is always there gives no signal, and pressing it on an
         * already-clear feed is a request that changes nothing. It appears
         * with the first unread notification and goes when the last is read.
         */
        rightIcon={unread > 0 ? 'check' : undefined}
        onRightPress={markAllRead}
        rightAccessibilityLabel={`Mark all ${unread} notifications as read`}
      />

      {/*
        * Category tabs with counts, and "unread only" — the web feed's filter
        * strip. Scrolls sideways: six tabs and a toggle do not fit a phone's
        * width at a size a thumb can hit.
        */}
      <View style={styles.filters}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          <Pressable
            onPress={() => setUnreadOnly(value => !value)}
            accessibilityRole="switch"
            accessibilityState={{ checked: unreadOnly }}
            accessibilityLabel="Show unread only"
            style={[styles.chip, unreadOnly && styles.chipUnread]}
          >
            <Icon
              name={unreadOnly ? 'eye-off' : 'eye'}
              size={11}
              color={unreadOnly ? palette.goldText : palette.slate500}
            />
            <Text
              style={[
                styles.chipText,
                styles.chipIconGap,
                unreadOnly && styles.chipTextUnread,
              ]}
            >
              Unread only
            </Text>
          </Pressable>
          {FEED_TABS.map(option => {
            const on = tab === option.key;
            return (
              <Pressable
                key={option.key}
                onPress={() => setTab(option.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${option.label}, ${counts[option.key]}`}
                style={[styles.chip, styles.chipGap, on && styles.chipOn]}
              >
                <Text style={on ? styles.chipTextOn : styles.chipText}>
                  {option.label} ({counts[option.key]})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* The home-indicator inset belongs to whichever of the two is last on
          screen — the footer when there is one, the list when there is not. */}
      {/*
        Pull to refresh, like every other list of server data here — the feed
        was otherwise re-read only on focus or a live push, so a missed socket
        left it stale with no way to ask again.
      */}
      <Content
        padding={12}
        safeBottom={!canSend}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={pullToRefresh}
            tintColor={palette.navy}
            colors={[palette.navy]}
          />
        }
      >
        {/*
          A failed re-read keeps the rows already on screen. The error card
          is for a feed that never loaded — drawn above a full list it read
          as if the notifications below it had failed too.
        */}
        <ListState
          loading={loading}
          error={data ? null : error}
          empty={data !== null && shown.length === 0}
          what="notifications"
          emptyIcon="bell-ring"
          emptyHint={
            filtered && items.length > 0
              ? 'Nothing here with these filters — everything else is above them.'
              : 'You will see bookings, trips and alerts here.'
          }
          onRetry={refetch}
        />

        {groups.map((group, index) => (
          <React.Fragment key={group.heading}>
            <Text style={[styles.group, index > 0 && styles.groupGap]}>
              {group.heading}
            </Text>
            {group.rows.map(item => (
              <Row
                key={item.id}
                item={item}
                onOpen={open}
                onMarkRead={markRead}
                action={actionFor(item)}
              />
            ))}
          </React.Fragment>
        ))}
      </Content>

      {/*
        * The way into the composer — a solid action bar, not a row in the feed.
        *
        * It was first drawn as a gold-tinted card at the top of the list, which
        * is precisely what an unread booking notification looks like here:
        * same tint, same round icon tile, same two lines of text. It read as
        * something that had arrived rather than something to press. The footer
        * is where every other screen in this app puts the one thing you came to
        * do, so the feed is read above it and the action is unmistakable — and
        * "Send a Notification" says what it does without needing a caption.
        */}
      {canSend ? (
        <Footer>
          <Button
            label="Send a Notification"
            variant="gold"
            icon="send"
            padding={12}
            fontSize={13}
            onPress={() => navigation.navigate('SendNotification')}
          />
        </Footer>
      ) : null}
    </Screen>
  );
};

const styles = StyleSheet.create({
  group: {
    ...font(9, '800', { color: palette.slate500, letterSpacing: 1 }),
    marginBottom: s(6),
  },
  groupGap: { marginTop: s(12) },

  row: {
    padding: s(11),
    borderRadius: radius.card,
    marginBottom: s(6),
  },
  topRow: { flexDirection: 'row' },
  bigImage: {
    width: '100%',
    height: s(150),
    borderRadius: radius.md,
    marginTop: s(9),
    backgroundColor: palette.navyTint,
  },
  rowRailed: { borderLeftWidth: s(3) },
  rowPlain: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  tile: {
    width: s(34),
    height: s(34),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(10),
  },
  body: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between' },
  // Wraps beside the unread dot rather than pushing it off the card.
  title: { ...font(11, '800', { color: palette.navy }), flexShrink: 1 },
  dot: {
    width: s(7),
    height: s(7),
    borderRadius: radius.full,
    backgroundColor: palette.red,
    marginTop: s(4),
    marginLeft: s(6),
  },
  text: { ...font(10, '400'), marginTop: s(1) },



  timeBold: { ...font(9, '800'), marginTop: s(5) },
  timeMedium: { ...font(9, '700'), marginTop: s(5) },

  pressed: { opacity: 0.75 },

  readBtn: {
    width: s(24),
    height: s(24),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
    marginLeft: s(8),
  },

  action: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    marginTop: s(9),
    marginLeft: s(44),
    paddingVertical: s(7),
    paddingHorizontal: s(12),
    borderRadius: radius.lg,
  },
  actionRed: { backgroundColor: palette.red },
  actionGold: { backgroundColor: palette.gold },
  actionTextRed: {
    ...font(10, '800', { color: palette.white }),
    marginLeft: s(6),
  },
  actionTextGold: {
    ...font(10, '800', { color: palette.navy }),
    marginLeft: s(6),
  },

  filters: {
    backgroundColor: palette.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  filterRow: { paddingVertical: s(9), paddingHorizontal: s(12) },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(6),
    paddingHorizontal: s(10),
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.gray200,
    backgroundColor: palette.surfaceAlt,
  },
  chipGap: { marginLeft: s(6) },
  chipOn: { backgroundColor: palette.navy, borderColor: palette.navy },
  chipUnread: { backgroundColor: palette.goldTint, borderColor: palette.goldSoft },
  chipIconGap: { marginLeft: s(5) },
  chipText: font(10, '700', { color: palette.slate500 }),
  chipTextOn: font(10, '800', { color: palette.white }),
  chipTextUnread: { color: palette.goldText },
});
