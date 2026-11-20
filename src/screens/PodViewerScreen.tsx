import React, { useCallback, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';

import {
  AppHeader,
  Button,
  Card,
  Content,
  Footer,
  Icon,
  ListState,
  PulseGlow,
  RadialGlow,
  RouteView,
  Screen,
  TwinkleDot,
} from '@components/index';
import { gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { documentService, tripService } from '@services/fleet.service';
import { exportTripPod } from '@services/tripReport.service';
import { resolveMediaUrl } from '@utils/mediaUrl';
import { distanceOf, formatPlanned } from '@utils/distance';
import { tripStatusLabel } from '@utils/tripPhase';
import { tripDocIsPdf } from '@utils/tripDocuments';
import { useApi } from '@hooks/useApi';

/**
 * Screen 23 — Proof of Delivery.
 *
 *   navy "Delivered Successfully" hero with confetti twinkles and a pulsing
 *   gold check · DISTANCE / DURATION / STATUS mini stats · ROUTE ·
 *   DELIVERY PHOTOS · 3 tiles · RECEIVED BY with a gold check badge ·
 *   TRIP INFO 2×2
 */
/** "18h 42m", from two timestamps — or nothing, if the trip never started. */
const spanOf = (from?: string | null, to?: string | null): string => {
  if (!from || !to) {
    return '—';
  }
  const mins = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000));
  // An unreadable stamp drew "NaNm".
  if (!Number.isFinite(mins)) {
    return '—';
  }
  const h = Math.floor(mins / 60);
  return h ? `${h}h ${mins % 60}m` : `${mins}m`;
};

export const PodViewerScreen: React.FC = () => {
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'PodViewer'>>();
  const { tripId } = route.params;

  /*
   * The delivery, and the photographs taken at it.
   *
   * The whole screen was a set of literals: trip #TR-2026-8812, 620 km in
   * 18h 42m, Krishna Industries, received by Anita Sharma, and two tiles
   * that were gradients with an icon on them rather than photographs. The
   * driver app has been uploading real POD photos as trip documents for a
   * while — nothing had ever asked for them.
   *
   * This is the record a payment dispute is settled on, so every figure on it
   * now comes from the trip it belongs to.
   */
  const trip = useApi(() => tripService.get(tripId), [tripId]);
  const record = (trip.data ?? null) as Record<string, any> | null;
  /*
   * Asked for by the trip's own id once it is known. A notification opens this
   * screen with the trip's reference (`/trips/SMT181/pod`), and photos are
   * filed against the id — asking with the reference answered "no photos" on
   * a trip that had four.
   */
  const photoTripId = record?.id ? String(record.id) : '';
  const photos = useApi(
    () =>
      photoTripId
        ? documentService.podPhotos(photoTripId)
        : Promise.resolve([] as Awaited<ReturnType<typeof documentService.podPhotos>>),
    [photoTripId],
  );

  const booking = record?.booking;
  const shots = photos.data ?? [];

  const reference: string = record?.reference ?? '—';
  const deliveredAt: string | null = record?.deliveredAt ?? null;
  // Handed over is delivered: under the three-way close a trip stays
  // IN_TRANSIT with `deliveredAt` set until the customer and the office sign
  // off, and that load has still been delivered.
  const delivered = Boolean(deliveredAt) || record?.status === 'DELIVERED';

  /*
   * The proof of delivery as the PDF the server renders — the same file the
   * web panel's View POD and the trip screen's Delivery Proof hand over:
   * previewed on iOS, saved to Downloads and opened on Android. A refusal is
   * said in the server's own words, under the button.
   */
  const [podOpening, setPodOpening] = useState(false);
  const [podError, setPodError] = useState('');
  const openPodPdf = useCallback(async () => {
    if (!record || podOpening) {
      return;
    }
    setPodOpening(true);
    setPodError('');
    try {
      await exportTripPod(record);
    } catch (failure) {
      setPodError(
        failure instanceof Error && failure.message
          ? failure.message
          : 'The proof of delivery could not be opened. Try again.',
      );
    } finally {
      setPodOpening(false);
    }
  }, [record, podOpening]);

  /*
   * On time against the date the customer was promised.
   *
   * `expectedAt` is nullable — an office booking taken by phone often has no
   * promised slot — and calling a delivery "On time" with nothing to compare
   * it against is the kind of claim that gets quoted back in a dispute.
   */
  const onTime =
    booking?.expectedAt && deliveredAt
      ? new Date(deliveredAt).getTime() <= new Date(booking.expectedAt).getTime()
      : null;

  const metrics = [
    {
      label: 'DISTANCE',
      // The trip's planned road distance, formatted as every screen formats it.
      value: formatPlanned(distanceOf(record)),
      gold: false,
    },
    {
      label: 'DURATION',
      value: spanOf(record?.startedAt, deliveredAt),
      gold: false,
    },
    {
      label: 'STATUS',
      value: onTime === null ? (delivered ? 'Delivered' : '—') : onTime ? 'On time' : 'Late',
      gold: onTime !== false,
    },
  ];

  const tripInfo = [
    {
      label: 'CUSTOMER',
      // The customer's name sits on their user, as on every other screen —
      // an individual customer has no company and read "—" here.
      value:
        booking?.customer?.company ||
        booking?.customer?.user?.name ||
        booking?.customer?.contactName ||
        '—',
    },
    { label: 'DRIVER', value: record?.driver?.user?.name ?? '—' },
    { label: 'VEHICLE', value: record?.vehicle?.registration ?? '—' },
    {
      label: 'MATERIAL',
      value: booking
        ? [booking.material, booking.weightTons ? `${booking.weightTons} T` : null]
            .filter(Boolean)
            .join(' · ')
        : '—',
    },
  ];

  const receiverName: string = record?.receiverName ?? '';
  const receiverPhone: string = record?.receiverPhone ?? '';
  const receiverInitials =
    receiverName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w: string) => w[0]?.toUpperCase() ?? '')
      .join('') || '—';

  // Opened on the same resolved link the tile draws from.
  const openPhoto = useCallback(
    (url: string) => () => {
      Linking.openURL(resolveMediaUrl(url) ?? url).catch(() => undefined);
    },
    [],
  );

  /*
   * Tiles whose image did not draw — a link that expired or a file that will
   * not decode — say so, as the web gallery does, rather than sitting blank.
   */
  const [broken, setBroken] = useState<Record<string, true>>({});
  const markBroken = useCallback(
    (id: string) => () => setBroken(prev => ({ ...prev, [id]: true })),
    [],
  );

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Proof of Delivery"
        subtitle={reference}
        showBack
        onBackPress={navigation.goBack}
      />

      {/* The footer below clears the home indicator once the PDF is offered. */}
      <Content safeBottom={!(record && delivered)}>
        {/* A failed re-read keeps the proof on screen. */}
        <ListState
          loading={trip.loading}
          error={record ? null : trip.error}
          empty={!trip.loading && !trip.error && !record}
          what="proof of delivery"
          emptyIcon="check"
          emptyHint="This trip could not be found."
          onRetry={() => {
            trip.refetch();
            photos.refetch();
          }}
        />

        {record ? (
        <>
        {/* Delivered hero */}
        <LinearGradient
          colors={gradients.navyHero as unknown as string[]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <RadialGlow
            size={130}
            color={palette.gold}
            opacity={0.32}
            top={-30}
            right={-30}
          />

          {/* Confetti */}
          <TwinkleDot size={4} color={palette.gold} style={styles.confetti1} />
          <TwinkleDot
            size={3}
            color={palette.red}
            delay={0.6}
            style={styles.confetti2}
          />
          <TwinkleDot
            size={3}
            color={palette.white}
            delay={1.2}
            style={styles.confetti3}
          />

          <View style={styles.heroBody}>
            <View style={styles.checkWrap}>
              <PulseGlow color={palette.gold} opacity={0.25} duration={2000} />
              <LinearGradient
                colors={gradients.gold as unknown as string[]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.checkDisc}
              >
                <Icon name="check" size={24} color={palette.white} strokeWidth={3} />
              </LinearGradient>
            </View>

            {/*
              The trip's own state.
              
              This declared "Delivered Successfully" on 12 May 2026 at 3:42 PM
              regardless — including for a trip still on the road, which is a
              screen that certifies a delivery that has not happened.
            */}
            <Text style={styles.heroKicker}>TRIP {reference}</Text>
            <Text style={styles.heroTitle}>
              {delivered ? 'Delivered Successfully' : 'Not delivered yet'}
            </Text>
            <Text style={styles.heroMeta}>
              {deliveredAt
                ? new Date(deliveredAt).toLocaleString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })
                : tripStatusLabel(record) || '—'}
            </Text>
          </View>
        </LinearGradient>

        {/* Metrics */}
        <View style={styles.metrics}>
          {metrics.map((metric, index) => (
            <View
              key={metric.label}
              style={[styles.metric, index > 0 && styles.metricGap]}
            >
              <Text style={metric.gold ? styles.metricValueGold : styles.metricValue}>
                {metric.value}
              </Text>
              <Text style={styles.metricLabel}>{metric.label}</Text>
            </View>
          ))}
        </View>

        {/* Route */}
        <Text style={styles.section}>ROUTE</Text>
        <Card padding={11}>
          <RouteView
            pickup={booking?.pickupAddress ?? booking?.pickupPlace ?? '—'}
            drop={booking?.dropAddress ?? booking?.dropPlace ?? '—'}
            pickupLabel="Pickup"
            dropLabel="Drop"
            pickupGap={6}
          />
        </Card>

        {/*
          The photographs the driver took, not two coloured tiles.
          
          This section said "DELIVERY PHOTOS · 3" above two gradient rectangles
          with a package icon and a warehouse icon drawn on them — captioned
          PACKAGE and UNLOADED, as though the load had been photographed. The
          driver app uploads the real ones against the trip; they are fetched
          and shown, and the count is however many there are.
        */}
        <Text style={[styles.section, styles.sectionGap]}>
          DELIVERY PHOTOS{shots.length ? ` · ${shots.length}` : ''}
        </Text>

        {photos.loading ? (
          <Card padding={14}>
            <Text style={styles.noPhotos}>Loading photos…</Text>
          </Card>
        ) : photos.error && !shots.length ? (
          /* A failed read is not "no photos" — on the record a dispute is
             settled on, that difference matters. */
          <Card padding={14}>
            <Pressable
              onPress={photos.refetch}
              accessibilityRole="button"
              accessibilityLabel="Retry loading the delivery photos"
              style={({ pressed }) => [styles.photoRetry, pressed && styles.pressed]}
            >
              <Icon name="alert-circle" size={14} color={palette.red} />
              <Text style={styles.photoRetryText}>
                Could not load the photos. Tap to try again.
              </Text>
            </Pressable>
          </Card>
        ) : !shots.length ? (
          <Card padding={14}>
            <Text style={styles.noPhotos}>
              No delivery photos were uploaded for this trip.
            </Text>
          </Card>
        ) : (
          /*
            Three to a row, as the web gallery lays them out. Each tile was
            `flex: 1` in a wrapping row, which never wraps — a delivery with
            eight photos drew eight slivers on one line.
          */
          <View style={styles.photoGrid}>
            {shots.map(shot => {
              // The proof of delivery may be a scanned PDF; `<Image>` draws
              // nothing for one, so it gets a file tile that opens it.
              const pdf = tripDocIsPdf({ name: shot.name, fileUrl: shot.url });
              return (
                <Pressable
                  key={shot.id}
                  onPress={openPhoto(shot.url)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${shot.name}`}
                  style={({ pressed }) => [
                    styles.photoCell,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.photoWrap}>
                    {pdf || broken[shot.id] ? (
                      <View style={[styles.photo, styles.fileTile]}>
                        <Icon
                          name={pdf ? 'file-text' : 'image'}
                          size={20}
                          color={palette.slate400}
                        />
                        <Text style={styles.fileTileText} numberOfLines={1}>
                          {pdf ? 'PDF' : 'Unavailable'}
                        </Text>
                      </View>
                    ) : (
                      /*
                        A signed link, which is what makes this render at all.

                        `<Image>` sends no Authorization header, and
                        `/uploads/:name` is guarded — the stored `fileUrl`
                        would come back 401 and draw a grey box. `podPhotos`
                        exchanges each one for a link that authorises that
                        single file.
                      */
                      <Image
                        source={{ uri: resolveMediaUrl(shot.url) ?? shot.url }}
                        style={styles.photo}
                        resizeMode="cover"
                        onError={markBroken(shot.id)}
                      />
                    )}
                    <View style={styles.expand}>
                      <Icon name="expand" size={11} color={palette.navy} />
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* Received by */}
        <Text style={styles.section}>RECEIVED BY</Text>
        <Card padding={11}>
          <View style={styles.receiverRow}>
            <View>
              <LinearGradient
                colors={gradients.navyHero as unknown as string[]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.receiverAvatar}
              >
                <Text style={styles.receiverInitials}>{receiverInitials}</Text>
              </LinearGradient>
              <View style={styles.receiverBadge}>
                <Icon name="check" size={9} color={palette.navy} strokeWidth={3} />
              </View>
            </View>

            <View style={styles.receiverBody}>
              <Text style={styles.receiverName}>
                {receiverName || 'Not recorded'}
              </Text>
              <Text style={styles.receiverRole}>
                {receiverPhone || (record?.remarks ?? 'No number taken')}
              </Text>
              {/*
                "Verified receiver" was a badge nothing verified. What the
                driver actually did is take a name at the door, so that is what
                it says now — and only when a name was in fact taken.
              */}
              {receiverName ? (
                <View style={styles.verifiedRow}>
                  <Icon name="badge-check" size={11} color={palette.gold} />
                  <Text style={styles.verifiedText}>
                    Signed for at delivery
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </Card>

        {/* Trip info */}
        <Text style={[styles.section, styles.sectionGap]}>TRIP INFO</Text>
        <Card padding={11} marginBottom={0}>
          <View style={styles.infoGrid}>
            {tripInfo.map((item, index) => (
              <View
                key={item.label}
                style={[styles.infoCell, index % 2 === 0 && styles.infoCellGap]}
              >
                <Text style={styles.infoLabel}>{item.label}</Text>
                <Text style={styles.infoValue}>{item.value}</Text>
              </View>
            ))}
          </View>
        </Card>
        </>
        ) : null}
      </Content>

      {record && delivered ? (
        <Footer>
          {podError ? (
            <Text style={styles.podError} accessibilityRole="alert">
              {podError}
            </Text>
          ) : null}
          <Button
            label={podOpening ? 'Opening…' : 'Open POD PDF'}
            variant="gold"
            icon="file-text"
            iconSize={14}
            padding={11}
            fontSize={12}
            gap={6}
            loading={podOpening}
            disabled={podOpening}
            accessibilityHint="Opens the proof of delivery PDF — photos, receiver and the customer's confirmation"
            onPress={openPodPdf}
          />
        </Footer>
      ) : null}
    </Screen>
  );
};

const styles = StyleSheet.create({
  hero: {
    borderRadius: radius.xl,
    paddingVertical: s(16),
    paddingHorizontal: s(14),
    marginBottom: s(12),
    overflow: 'hidden',
  },
  confetti1: { position: 'absolute', top: s(14), left: s(30) },
  confetti2: { position: 'absolute', top: s(38), right: s(36) },
  confetti3: { position: 'absolute', bottom: s(16), left: s(46) },
  heroBody: { position: 'relative', alignItems: 'center' },
  checkWrap: {
    width: s(60),
    height: s(60),
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: s(10),
  },
  checkDisc: {
    position: 'absolute',
    top: s(6),
    left: s(6),
    right: s(6),
    bottom: s(6),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.goldCheck,
  },
  heroKicker: font(8, '800', { color: palette.gold, letterSpacing: 1.5 }),
  heroTitle: {
    ...font(16, '800', { color: palette.white }),
    marginTop: s(2),
  },
  heroMeta: {
    ...font(9, '400', { color: palette.white }),
    opacity: 0.85,
    marginTop: s(2),
  },

  metrics: { flexDirection: 'row', marginBottom: s(12) },
  metric: {
    flex: 1,
    backgroundColor: palette.white,
    borderRadius: radius.lg,
    paddingVertical: s(10),
    paddingHorizontal: s(6),
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  metricGap: { marginLeft: s(6) },
  metricValue: font(14, '800', { color: palette.navy }),
  metricValueGold: font(12, '800', { color: palette.gold }),
  metricLabel: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    marginTop: s(3),
  },

  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionGap: { marginTop: s(14) },

  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    // The negative margin absorbs the last tile's right padding in each row,
    // so the row ends flush and the space below stays s(10).
    marginRight: -s(8),
    marginBottom: s(10) - s(8),
  },
  noPhotos: font(11, '600', { color: palette.slate500 }),
  photoRetry: { flexDirection: 'row', alignItems: 'center' },
  photoRetryText: {
    ...font(11, '600', { color: palette.slate500 }),
    flex: 1,
    marginLeft: s(8),
  },
  // A third of the row each; the gutter is padding inside the cell, so three
  // always fit and a fourth starts the next row.
  photoCell: { width: '33.333%', paddingRight: s(8), paddingBottom: s(8) },
  photoWrap: { position: 'relative' },
  photo: {
    height: s(88),
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fileTile: {
    backgroundColor: palette.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  fileTileText: {
    ...font(9, '800', { color: palette.slate500 }),
    marginTop: s(4),
  },
  expand: {
    position: 'absolute',
    top: s(5),
    right: s(5),
    width: s(20),
    height: s(20),
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },

  receiverRow: { flexDirection: 'row', alignItems: 'center' },
  receiverAvatar: {
    width: s(38),
    height: s(38),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiverInitials: font(12, '800', { color: palette.white }),
  receiverBadge: {
    position: 'absolute',
    bottom: s(-2),
    right: s(-2),
    width: s(16),
    height: s(16),
    backgroundColor: palette.gold,
    borderWidth: s(2),
    borderColor: palette.white,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiverBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  receiverName: font(11, '800', { color: palette.navy }),
  receiverRole: font(9, '400', { color: palette.slate500 }),
  verifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(2),
  },
  verifiedText: { ...font(9, '800', { color: palette.gold }), marginLeft: s(3) },

  // Negative bottom margin cancels the last row's marginBottom.
  infoGrid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: -s(10) },
  infoCell: { width: '46%', marginBottom: s(10) },
  // Always two 46% cells per row, so only the left one carries the column gap.
  infoCellGap: { marginRight: s(10) },
  infoLabel: font(8, '800', { color: palette.slate500 }),
  infoValue: {
    ...font(10, '800', { color: palette.navy }),
    marginTop: s(2),
  },

  podError: {
    ...font(10, '700', { color: palette.redDark, lineHeight: 1.4 }),
    marginBottom: s(8),
  },

  pressed: { opacity: 0.85 },
});
