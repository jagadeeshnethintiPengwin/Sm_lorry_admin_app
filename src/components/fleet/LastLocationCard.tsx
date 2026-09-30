import React, { memo, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Icon } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { recordService } from '@services/fleetRecords.service';
import { coordsLabel, fixFreshness } from '@utils/locationFreshness';

/**
 * Where the driver's phone last said they were — the place, how long ago, and
 * whether that is still where they are.
 *
 * The map under it drew every fix the same way, so a position sent two days
 * ago looked exactly like one sent a minute ago. The web panel's card names
 * the place, says how old the fix is, and calls anything past half an hour
 * "Not live"; this is that card. No invented place: a fix that will not
 * resolve shows its coordinates, and a driver who has sent none reads
 * "Untracked".
 */
export type LastLocationCardProps = {
  lat: number | null | undefined;
  lng: number | null | undefined;
  at: string | null | undefined;
  onTrip: boolean;
};

const LastLocationCardComponent: React.FC<LastLocationCardProps> = ({
  lat,
  lng,
  at,
  onTrip,
}) => {
  const [place, setPlace] = useState<string | null>(null);
  const [resolved, setResolved] = useState(false);

  /*
   * A clock, so the card ages by itself: a fix that goes stale while the
   * screen is open stops claiming to be live without anyone pulling to
   * refresh. Every half minute is plenty for a half-hour threshold.
   */
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(tick);
  }, []);

  const fresh = fixFreshness(lat, lng, at, now);

  useEffect(() => {
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      return;
    }
    let active = true;
    setResolved(false);
    recordService.reverseGeocode(lat, lng).then(name => {
      if (active) {
        setPlace(name);
        setResolved(true);
      }
    });
    return () => {
      active = false;
    };
  }, [lat, lng]);

  const shown = !fresh.has
    ? 'Untracked'
    : place
      ? place
      : resolved
        ? coordsLabel(lat as number, lng as number)
        : 'Locating…';

  const pin = !fresh.has ? palette.slate300 : fresh.stale ? palette.goldDark : palette.green;

  return (
    <View
      style={[styles.card, fresh.has && fresh.stale && styles.cardStale]}
      accessibilityLabel={`Last known location: ${shown}`}
    >
      <View style={styles.row}>
        <Icon name="map-pin" size={15} color={pin} />
        <View style={styles.body}>
          <Text style={[styles.place, !fresh.has && styles.placeMuted]} numberOfLines={2}>
            {shown}
          </Text>
          {!fresh.has ? (
            <Text style={styles.meta}>
              The phone shares its position while the driver is online.
            </Text>
          ) : fresh.stale ? (
            <Text style={styles.stale}>
              Not live — last reported {fresh.since || 'a while ago'}. The phone has
              not sent a position since.
            </Text>
          ) : (
            <Text style={styles.meta}>
              {[fresh.since, onTrip ? 'on a trip' : 'online'].filter(Boolean).join(' · ')}
            </Text>
          )}
        </View>
        {fresh.has ? (
          <View style={[styles.badge, fresh.stale ? styles.badgeStale : styles.badgeLive]}>
            <Text style={fresh.stale ? styles.badgeStaleText : styles.badgeLiveText}>
              {fresh.stale ? 'NOT LIVE' : 'LIVE'}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
};

export const LastLocationCard = memo(LastLocationCardComponent);
LastLocationCard.displayName = 'LastLocationCard';

const styles = StyleSheet.create({
  card: {
    marginBottom: s(8),
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  cardStale: { backgroundColor: palette.goldTint, borderColor: palette.goldSoft },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  body: { flex: 1, minWidth: 0, marginLeft: s(8), marginRight: s(6) },
  place: font(11.5, '800', { color: palette.navy }),
  placeMuted: { color: palette.slate500 },
  meta: { ...font(9, '600', { color: palette.slate500 }), marginTop: s(2) },
  stale: {
    ...font(9, '700', { color: palette.goldText, lineHeight: 1.4 }),
    marginTop: s(2),
  },
  badge: {
    paddingVertical: s(2),
    paddingHorizontal: s(6),
    borderRadius: radius.sm,
  },
  badgeLive: { backgroundColor: palette.greenTint },
  badgeStale: { backgroundColor: palette.white },
  badgeLiveText: font(7.5, '800', { color: palette.green, letterSpacing: 0.4 }),
  badgeStaleText: font(7.5, '800', { color: palette.goldText, letterSpacing: 0.4 }),
});
