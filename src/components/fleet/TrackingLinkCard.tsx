import React, { memo, useCallback, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '@components/common/Card';
import { Icon } from '@components/common/Icon';
import { Button } from '@components/buttons/Button';
import { Input } from '@components/inputs/Input';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { recordService } from '@services/fleetRecords.service';
import { coordsLabel, fixFreshness } from '@utils/locationFreshness';

/**
 * The lorry's GPS box — where it last reported, and the provider's
 * live-location link the poller reads it from.
 *
 * The app treated a lorry as having no tracker of its own and showed its
 * position only while a trip ran, off the driver's phone. A lorry with a GPS
 * box reports all day, parked or not, and the web panel shows that fix and
 * lets the office paste, change or request the box's link. This card is that
 * section of the panel.
 */

/** The GPS provider's form for requesting a fresh tracking link. */
export const TRACKING_REQUEST_FORM =
  'https://docs.google.com/forms/d/e/1FAIpQLScifgY8YEHiIt6tWcmWiI0YKTEwvXzIpF908vEnsrnjtiAJYQ/viewform';

/** Shorter than any real provider link — the panel's own floor. */
const MIN_URL = 8;

export type TrackingLinkCardProps = {
  vehicleId: string;
  trackingUrl: string | null | undefined;
  lastLat: number | null | undefined;
  lastLng: number | null | undefined;
  lastPingAt: string | null | undefined;
  /** Called after a save, so the screen re-reads the vehicle. */
  onSaved: () => void;
};

const open = (url: string) => {
  Linking.openURL(url).catch(() => undefined);
};

const TrackingLinkCardComponent: React.FC<TrackingLinkCardProps> = ({
  vehicleId,
  trackingUrl,
  lastLat,
  lastLng,
  lastPingAt,
  onSaved,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fix = fixFreshness(lastLat, lastLng, lastPingAt);
  const link = trackingUrl?.trim() || '';

  const save = useCallback(async () => {
    const url = draft.trim();
    if (url.length < MIN_URL) {
      setError('Paste the full link from the GPS provider.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await recordService.setTrackingUrl(vehicleId, url);
      setEditing(false);
      onSaved();
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message
          ? caught.message
          : 'The tracking link could not be saved.',
      );
    } finally {
      setSaving(false);
    }
  }, [draft, onSaved, vehicleId]);

  return (
    <Card padding={11} marginBottom={0}>
      {fix.has ? (
        <Pressable
          onPress={() => open(`https://maps.google.com/?q=${lastLat},${lastLng}`)}
          accessibilityRole="link"
          accessibilityLabel="Open the tracker's last position in Maps"
          style={({ pressed }) => [
            styles.fix,
            fix.stale && styles.fixStale,
            pressed && styles.pressed,
          ]}
        >
          <View style={[styles.dot, fix.stale ? styles.dotStale : styles.dotLive]} />
          <View style={styles.fixBody}>
            <Text style={styles.fixTitle}>
              {fix.stale ? 'Last position' : 'Live position'} ·{' '}
              {coordsLabel(lastLat as number, lastLng as number)}
            </Text>
            <Text style={styles.fixSub}>
              {fix.since ? `Tracker updated ${fix.since}` : 'From the GPS tracker'}
            </Text>
          </View>
          <Icon name="external-link" size={13} color={palette.slate400} />
        </Pressable>
      ) : null}

      {link && !editing ? (
        <>
          <Pressable
            onPress={() => open(link)}
            accessibilityRole="link"
            accessibilityLabel="Open the live-location link"
            style={({ pressed }) => [styles.url, pressed && styles.pressed]}
          >
            <Icon name="map-pin" size={13} color={palette.green} />
            <Text style={styles.urlText} numberOfLines={1}>
              {link}
            </Text>
            <Icon name="external-link" size={13} color={palette.slate400} />
          </Pressable>
          <View style={styles.actions}>
            <Button
              label="Change link"
              variant="outline"
              icon="edit-3"
              iconSize={12}
              flex={1}
              padding={8}
              fontSize={10.5}
              borderColor={palette.border}
              onPress={() => {
                setDraft(link);
                setError(null);
                setEditing(true);
              }}
              style={styles.gap}
            />
            <Button
              label="Request link"
              variant="outline"
              icon="send"
              iconSize={12}
              flex={1}
              padding={8}
              fontSize={10.5}
              borderColor={palette.border}
              onPress={() => open(TRACKING_REQUEST_FORM)}
            />
          </View>
        </>
      ) : (
        <>
          <Text style={styles.hint}>
            {editing
              ? 'Paste the new live-location link for this lorry.'
              : 'No live tracking link on file. Paste one from the GPS provider, or request a new one.'}
          </Text>
          <Input
            value={draft}
            onChangeText={value => {
              setDraft(value);
              setError(null);
            }}
            placeholder="https://api.wheelseye.com/currentLoc?accessToken=…"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            marginBottom={0}
            error={error ?? undefined}
            accessibilityLabel="Tracking link"
          />
          <View style={styles.actions}>
            {editing ? (
              <Button
                label="Cancel"
                variant="outline"
                flex={1}
                padding={8}
                fontSize={10.5}
                borderColor={palette.border}
                disabled={saving}
                onPress={() => {
                  setEditing(false);
                  setError(null);
                }}
                style={styles.gap}
              />
            ) : (
              <Button
                label="Request link"
                variant="outline"
                icon="send"
                iconSize={12}
                flex={1}
                padding={8}
                fontSize={10.5}
                borderColor={palette.border}
                onPress={() => open(TRACKING_REQUEST_FORM)}
                style={styles.gap}
              />
            )}
            <Button
              label={saving ? 'Saving…' : link ? 'Save link' : 'Add link'}
              variant="gold"
              icon="check-circle-2"
              iconSize={12}
              flex={1.3}
              padding={8}
              fontSize={10.5}
              loading={saving}
              disabled={saving || draft.trim().length < MIN_URL}
              onPress={save}
            />
          </View>
        </>
      )}
    </Card>
  );
};

export const TrackingLinkCard = memo(TrackingLinkCardComponent);
TrackingLinkCard.displayName = 'TrackingLinkCard';

const styles = StyleSheet.create({
  pressed: { opacity: 0.75 },
  fix: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(8),
    paddingVertical: s(7),
    paddingHorizontal: s(9),
    borderRadius: radius.md,
    backgroundColor: palette.greenTint,
  },
  fixStale: { backgroundColor: palette.goldTint },
  dot: { width: s(8), height: s(8), borderRadius: radius.full },
  dotLive: { backgroundColor: palette.green },
  dotStale: { backgroundColor: palette.gold },
  fixBody: { flex: 1, minWidth: 0, marginHorizontal: s(8) },
  fixTitle: font(10, '800', { color: palette.navy }),
  fixSub: { ...font(8.5, '600', { color: palette.slate500 }), marginTop: s(1) },
  url: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(7),
    paddingHorizontal: s(9),
    borderRadius: radius.md,
    backgroundColor: palette.surfaceAlt,
  },
  urlText: {
    flex: 1,
    marginHorizontal: s(7),
    ...font(9.5, '600', { color: palette.navy }),
  },
  hint: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginBottom: s(6),
  },
  actions: { flexDirection: 'row', marginTop: s(8) },
  gap: { marginRight: s(8) },
});
