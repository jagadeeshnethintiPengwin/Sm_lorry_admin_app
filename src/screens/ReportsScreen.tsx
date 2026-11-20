import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Button,
  Card,
  Content,
  Icon,
  ListState,
  Screen,
  Select,
} from '@components/index';
import type { IconName } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { reportService, type FinancialYear } from '@services/report.service';
import { exportAllReports } from '@services/reportExport.service';
import { useApi } from '@hooks/useApi';
import {
  kmLabel,
  monthBars,
  rankedWidths,
  rupeesFull,
  rupeesShort,
  volumeBars,
} from '@utils/financialYear';
import { VISIBLE_REPORT_DEFS } from './reportDefs';

/**
 * Reports — the web panel's `/reports`, laid out for a phone.
 *
 *   financial-year picker · six headline figures · monthly revenue vs
 *   expenses · where the money went · profit & loss by month · top customers
 *   by revenue · six-month trip volume · top customers by trips · the four
 *   report tables, and all four in one workbook
 *
 * Everything above the tables is one answer — `GET /reports/financial-year` —
 * which this screen used to read for four numbers and throw the rest away. The
 * trip volume and the trip ranking are the two small reads the web's Trip
 * Volume panel makes.
 */

const GREEN = palette.green;
const VIOLET = '#7c3aed';

export const ReportsScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  /** The year on screen — null is "the current one", which the server picks. */
  const [fy, setFy] = useState<number | null>(null);
  /*
   * Each answer carries the year it was asked for, so the screen can tell an
   * answer for the year on the picker from one left over from the last year.
   *
   * A refetch keeps the previous answer on screen until the new one lands, so
   * picking another year used to leave the old year's figures up — under the
   * new year's name in the picker, with no spinner — and, if the read failed,
   * the old year's figures stayed under the error as though they were the new
   * year's.
   */
  const {
    data: answer,
    loading,
    error,
    refreshing,
    refetch,
  } = useApi(
    () =>
      reportService
        .financialYear(fy ?? undefined)
        .then(year => ({ asked: fy, year })),
    [fy],
    { cacheKey: 'report-financial' },
  );
  const data = answer && answer.asked === fy ? answer.year : null;

  /*
   * The picker's years are kept once seen.
   *
   * Each answer lists the years on offer, and a year chosen from the list
   * answers with the same list — but a failed read answers nothing, and a
   * picker that emptied itself on a network blip would strand the operator on
   * the year that failed.
   */
  const [years, setYears] = useState<FinancialYear['availableFYs']>([]);
  useEffect(() => {
    const offered = answer?.year?.availableFYs ?? [];
    setYears(prev => (offered.length >= prev.length ? offered : prev));
  }, [answer]);

  const volume = useApi(() => reportService.tripsPerMonth(), [], {
    cacheKey: 'report-volume',
  });
  const ranking = useApi(() => reportService.topCustomers(), [], {
    cacheKey: 'report-ranking',
  });

  /* Pull to refresh re-reads all three — the year, the volume and the ranking. */
  const refetchVolume = volume.refetch;
  const refetchRanking = ranking.refetch;
  const refreshAll = useCallback(() => {
    refetch();
    refetchVolume();
    refetchRanking();
  }, [refetch, refetchRanking, refetchVolume]);

  const [exporting, setExporting] = useState(false);
  const exportAll = useCallback(async () => {
    if (exporting) {
      return;
    }
    setExporting(true);
    try {
      await exportAllReports();
    } catch (failure) {
      Alert.alert(
        'Could not export the reports',
        failure instanceof Error
          ? failure.message
          : 'The workbook could not be built.',
      );
    } finally {
      setExporting(false);
    }
  }, [exporting]);

  const openReport = useCallback(
    (kind: string, title: string) =>
      navigation.navigate('ReportView', { kind, title }),
    [navigation],
  );

  const kpis = data?.kpis;
  const tiles: Array<{
    icon: IconName;
    label: string;
    value: string;
    sub?: string;
    accent: string;
  }> = [
    {
      icon: 'credit-card',
      label: 'REVENUE',
      value: rupeesShort(kpis?.totalRevenue ?? 0),
      accent: GREEN,
    },
    {
      icon: 'receipt',
      label: 'EXPENSES',
      value: rupeesShort(kpis?.totalExpenses ?? 0),
      accent: palette.red,
    },
    {
      icon: 'activity',
      label: 'NET PROFIT',
      value: rupeesShort(kpis?.netProfit ?? 0),
      sub: kpis ? `${Number(kpis.marginPct) || 0}% margin` : undefined,
      accent: (kpis?.netProfit ?? 0) >= 0 ? palette.navy : palette.red,
    },
    {
      icon: 'package-check',
      label: 'TRIPS DELIVERED',
      value: String(kpis?.tripsCompleted ?? 0),
      sub: kpis ? kmLabel(kpis.totalDistanceKm) : undefined,
      accent: palette.gold,
    },
    {
      icon: 'tag',
      label: 'AVG FARE',
      value: rupeesShort(kpis?.avgFare ?? 0),
      accent: palette.navy,
    },
    {
      icon: 'users',
      label: 'ACTIVE CUSTOMERS',
      value: String(kpis?.activeCustomers ?? 0),
      sub: kpis ? `${Number(kpis.bookings) || 0} bookings` : undefined,
      accent: VIOLET,
    },
  ];

  const months = useMemo(() => data?.months ?? [], [data]);
  const bars = useMemo(() => monthBars(months), [months]);
  const expenses = useMemo(
    () => rankedWidths(data?.expenseByCategory ?? [], e => e.amount),
    [data],
  );
  const earners = useMemo(
    () => rankedWidths(data?.topCustomers ?? [], c => c.revenue),
    [data],
  );
  const trend = useMemo(() => volumeBars(volume.data ?? []), [volume.data]);
  const busiest = useMemo(
    () => rankedWidths(ranking.data ?? [], c => c.trips),
    [ranking.data],
  );

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Reports"
        subtitle={data?.fy?.label ?? 'Financial year'}
        showBack
        onBackPress={navigation.goBack}
      />

      <Content
        padding={12}
        safeBottom
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} />}
      >
        <ListState
          loading={loading && !data}
          error={error}
          empty={false}
          what="reports"
          onRetry={refetch}
        />

        {/* The year — the Indian FY, April to March. */}
        {years.length > 0 ? (
          <Select
            label="Financial year"
            options={years.map(y => ({
              label: y.label,
              value: String(y.startYear),
            }))}
            // The year asked for, while its answer is still on the way.
            value={
              fy !== null
                ? String(fy)
                : data?.fy?.startYear != null
                  ? String(data.fy.startYear)
                  : ''
            }
            onChange={value => setFy(Number(value))}
            marginBottom={12}
          />
        ) : null}

        {/* Headline figures — once there are some. Drawn before, they read
            ₹0 revenue and 0 trips under the spinner and under a failed read,
            as the web's cards never do. */}
        {data ? (
          <View style={styles.tiles}>
            {tiles.map((tile, index) => (
              <View
                key={tile.label}
                style={[styles.tile, index % 2 === 0 && styles.tileLeft]}
              >
                <View style={styles.tileHead}>
                  <View
                    style={[
                      styles.tileIcon,
                      { backgroundColor: `${tile.accent}1a` },
                    ]}
                  >
                    <Icon name={tile.icon} size={13} color={tile.accent} />
                  </View>
                  {tile.sub ? (
                    <Text
                      style={[styles.tileSub, { color: tile.accent }]}
                      numberOfLines={1}
                    >
                      {tile.sub}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.tileValue} numberOfLines={1}>
                  {tile.value}
                </Text>
                <Text style={styles.tileLabel}>{tile.label}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* Monthly revenue vs expenses */}
        {months.length > 0 ? (
          <Card padding={12}>
            <View style={styles.cardHeadRow}>
              <Text style={styles.kicker}>MONTHLY REVENUE VS EXPENSES</Text>
            </View>
            <View style={styles.legend}>
              <View style={[styles.legendDot, { backgroundColor: GREEN }]} />
              <Text style={styles.legendText}>Revenue</Text>
              <View
                style={[
                  styles.legendDot,
                  styles.legendGap,
                  { backgroundColor: palette.red },
                ]}
              />
              <Text style={styles.legendText}>Expenses</Text>
            </View>
            <View style={styles.chart}>
              {bars.map((bar, index) => (
                <View
                  key={bar.key}
                  style={[
                    styles.chartCol,
                    index < bars.length - 1 && styles.chartColGap,
                  ]}
                  accessible
                  accessibilityLabel={`${bar.label}: revenue ${rupeesFull(
                    months[index]?.revenue ?? 0,
                  )}, expenses ${rupeesFull(months[index]?.expenses ?? 0)}`}
                >
                  <View style={styles.pair}>
                    <View
                      style={[
                        styles.pairBar,
                        styles.pairBarGap,
                        { height: `${bar.revenue}%`, backgroundColor: GREEN },
                      ]}
                    />
                    <View
                      style={[
                        styles.pairBar,
                        {
                          height: `${bar.expenses}%`,
                          backgroundColor: palette.red,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.chartLabel} numberOfLines={1}>
                    {String(bar.label ?? '').slice(0, 3)}
                  </Text>
                </View>
              ))}
            </View>
          </Card>
        ) : null}

        {/* Where the money went */}
        {data ? (
          <Card padding={12}>
            <Text style={[styles.kicker, styles.kickerGap]}>
              WHERE MONEY WENT
            </Text>
            {expenses.length === 0 ? (
              <Text style={styles.empty}>No expenses booked this year.</Text>
            ) : (
              <>
                {expenses.map(item => (
                  <Meter
                    key={item.category}
                    label={item.category}
                    value={rupeesFull(item.amount)}
                    width={item.width}
                    color={palette.gold}
                  />
                ))}
                <View style={styles.totalRow}>
                  <Text style={styles.totalText}>Total</Text>
                  <Text style={styles.totalText}>
                    {rupeesFull(kpis?.totalExpenses ?? 0)}
                  </Text>
                </View>
              </>
            )}
          </Card>
        ) : null}

        {/* Profit & loss by month */}
        {months.length > 0 && data ? (
          <Card padding={12}>
            <Text style={[styles.kicker, styles.kickerGap]}>
              PROFIT &amp; LOSS BY MONTH
            </Text>
            <View style={[styles.plRow, styles.plHead]}>
              <Text style={[styles.plMonth, styles.plHeadText]}>Month</Text>
              <Text style={[styles.plCell, styles.plHeadText]}>Revenue</Text>
              <Text style={[styles.plCell, styles.plHeadText]}>Expenses</Text>
              <Text style={[styles.plCell, styles.plHeadText]}>Profit</Text>
              <Text style={[styles.plTrips, styles.plHeadText]}>Trips</Text>
            </View>
            {months.map(m => (
              <View key={m.key} style={styles.plRow}>
                <Text style={styles.plMonth}>{m.label}</Text>
                <Text style={styles.plCell}>{rupeesShort(m.revenue)}</Text>
                <Text style={styles.plCell}>{rupeesShort(m.expenses)}</Text>
                <Text
                  style={[
                    styles.plCell,
                    styles.plStrong,
                    { color: m.profit >= 0 ? GREEN : palette.red },
                  ]}
                >
                  {rupeesShort(m.profit)}
                </Text>
                <Text style={styles.plTrips}>{m.completed}</Text>
              </View>
            ))}
            <View style={[styles.plRow, styles.plFoot]}>
              <Text style={[styles.plMonth, styles.plStrong]}>Total</Text>
              <Text style={[styles.plCell, styles.plStrong]}>
                {rupeesShort(kpis?.totalRevenue ?? 0)}
              </Text>
              <Text style={[styles.plCell, styles.plStrong]}>
                {rupeesShort(kpis?.totalExpenses ?? 0)}
              </Text>
              <Text
                style={[
                  styles.plCell,
                  styles.plStrong,
                  { color: (kpis?.netProfit ?? 0) >= 0 ? GREEN : palette.red },
                ]}
              >
                {rupeesShort(kpis?.netProfit ?? 0)}
              </Text>
              <Text style={[styles.plTrips, styles.plStrong]}>
                {kpis?.tripsCompleted ?? 0}
              </Text>
            </View>
          </Card>
        ) : null}

        {/* Top customers · revenue */}
        {data ? (
          <Card padding={12}>
            <Text style={[styles.kicker, styles.kickerGap]}>
              TOP CUSTOMERS · REVENUE
            </Text>
            {earners.length === 0 ? (
              <Text style={styles.empty}>No revenue booked this year.</Text>
            ) : (
              earners.map(c => (
                <Meter
                  key={c.id}
                  label={c.company || 'Unnamed customer'}
                  value={rupeesFull(c.revenue)}
                  width={c.width}
                  color={palette.navy}
                />
              ))
            )}
          </Card>
        ) : null}

        {/* Monthly trip volume — the last six months, whatever the FY. */}
        <Card padding={12}>
          <Text style={styles.kicker}>MONTHLY TRIP VOLUME</Text>
          <Text style={styles.cardTitle}>{trend.period}</Text>
          {volume.loading && !volume.data ? (
            <View style={styles.volumeSkeleton} />
          ) : volume.error && !volume.data ? (
            // A failed read is not six empty months.
            <Text style={styles.empty}>
              Could not load the trip volume. Pull down to try again.
            </Text>
          ) : (
            <View style={styles.volume}>
              {trend.bars.map((bar, index) => (
                <View
                  key={bar.month}
                  style={[
                    styles.chartCol,
                    index < trend.bars.length - 1 && styles.volumeColGap,
                  ]}
                  accessible
                  accessibilityLabel={`${bar.label}: ${bar.total} trips`}
                >
                  <Text style={styles.volumeCount}>{bar.total}</Text>
                  <View style={styles.volumeTrack}>
                    <View
                      style={[styles.volumeBar, { height: `${bar.height}%` }]}
                    />
                  </View>
                  <Text style={styles.chartLabel}>{bar.label}</Text>
                </View>
              ))}
            </View>
          )}
        </Card>

        {/* Top customers · trips */}
        <Card padding={12}>
          <Text style={[styles.kicker, styles.kickerGap]}>
            TOP CUSTOMERS · TRIPS
          </Text>
          {ranking.loading && !ranking.data ? (
            <View style={styles.volumeSkeletonShort} />
          ) : ranking.error && !ranking.data ? (
            // Not "No customer activity yet" — that is a claim about the book.
            <Text style={styles.empty}>
              Could not load the ranking. Pull down to try again.
            </Text>
          ) : busiest.length === 0 ? (
            <Text style={styles.empty}>No customer activity yet.</Text>
          ) : (
            busiest.map((c, index) => (
              <Meter
                key={c.id}
                label={c.company || 'Unnamed customer'}
                value={String(c.trips)}
                width={c.width}
                color={index === 0 ? palette.gold : palette.navy}
              />
            ))
          )}
        </Card>

        {/* The tables */}
        <View style={styles.sectionRow}>
          <Text style={styles.sectionLabel}>REPORTS</Text>
          <Button
            label={exporting ? 'Building…' : 'Export all'}
            variant="gold"
            icon="download"
            iconSize={12}
            padding={7}
            paddingHorizontal={12}
            fontSize={10}
            gap={5}
            loading={exporting}
            disabled={exporting}
            onPress={exportAll}
            accessibilityLabel="Export every report as one Excel workbook"
          />
        </View>

        {VISIBLE_REPORT_DEFS.map(def => (
          <Card
            key={def.kind}
            padding={12}
            onPress={() => openReport(def.kind, def.title)}
            accessibilityLabel={def.title}
          >
            <View style={styles.reportRow}>
              <View style={styles.reportIcon}>
                <Icon name={def.icon} size={18} color={palette.navy} />
              </View>
              <View style={styles.reportBody}>
                <Text style={styles.reportTitle} numberOfLines={1}>
                  {def.title}
                </Text>
                <Text style={styles.reportBlurb} numberOfLines={2}>
                  {def.blurb}
                </Text>
              </View>
              <Icon name="chevron-right" size={18} color={palette.slate400} />
            </View>
          </Card>
        ))}
      </Content>
    </Screen>
  );
};

/** One labelled bar of a ranked list — a customer, an expense heading. */
const Meter: React.FC<{
  label: string;
  value: string;
  width: number;
  color: string;
}> = ({ label, value, width, color }) => (
  <View style={styles.meter}>
    <View style={styles.meterHead}>
      <Text style={styles.meterLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text style={styles.meterValue}>{value}</Text>
    </View>
    <View style={styles.meterTrack}>
      <View
        style={[
          styles.meterFill,
          { width: `${width}%`, backgroundColor: color },
        ]}
      />
    </View>
  </View>
);

const styles = StyleSheet.create({
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: s(4),
  },
  tile: {
    width: '48.5%',
    padding: s(11),
    marginBottom: s(8),
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  tileLeft: { marginRight: '3%' },
  tileHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(8),
  },
  tileIcon: {
    width: s(26),
    height: s(26),
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileSub: { ...font(8, '800'), flexShrink: 1, marginLeft: s(6) },
  tileValue: font(17, '800', { color: palette.navy }),
  tileLabel: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 0.6 }),
    marginTop: s(2),
  },

  cardHeadRow: { flexDirection: 'row', alignItems: 'center' },
  kicker: font(9, '800', { color: palette.red, letterSpacing: 1 }),
  kickerGap: { marginBottom: s(10) },
  cardTitle: {
    ...font(12, '800', { color: palette.navy }),
    marginTop: s(2),
    marginBottom: s(8),
  },
  empty: {
    ...font(10, '600', { color: palette.slate500 }),
    textAlign: 'center',
    paddingVertical: s(14),
  },

  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(6),
    marginBottom: s(10),
  },
  legendDot: { width: s(8), height: s(8), borderRadius: s(2) },
  legendGap: { marginLeft: s(12) },
  legendText: {
    ...font(9, '700', { color: palette.slate500 }),
    marginLeft: s(5),
  },

  chart: { flexDirection: 'row', height: s(130), alignItems: 'flex-end' },
  chartCol: { flex: 1, height: '100%', alignItems: 'center' },
  chartColGap: { marginRight: s(3) },
  pair: {
    flex: 1,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  pairBar: {
    width: s(6),
    borderTopLeftRadius: s(2),
    borderTopRightRadius: s(2),
  },
  pairBarGap: { marginRight: s(1) },
  chartLabel: {
    ...font(8, '700', { color: palette.slate500 }),
    marginTop: s(4),
  },

  meter: { marginBottom: s(10) },
  meterHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: s(4),
  },
  meterLabel: {
    ...font(10, '800', { color: palette.navy }),
    flex: 1,
    minWidth: 0,
    marginRight: s(8),
  },
  meterValue: font(10, '800', { color: palette.navy }),
  meterTrack: {
    height: s(7),
    borderRadius: radius.full,
    backgroundColor: palette.divider,
    overflow: 'hidden',
  },
  meterFill: { height: '100%', borderRadius: radius.full },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: s(8),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  totalText: font(10, '800', { color: palette.navy }),

  plRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(6),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.divider,
  },
  plHead: { paddingTop: 0 },
  plHeadText: font(8, '800', { color: palette.slate500, letterSpacing: 0.4 }),
  plFoot: {
    borderBottomWidth: 0,
    borderTopWidth: s(1.5),
    borderTopColor: palette.gray200,
  },
  plMonth: { ...font(10, '800', { color: palette.navy }), width: '16%' },
  plCell: {
    ...font(10, '600', { color: palette.slate700 }),
    width: '23%',
    textAlign: 'right',
  },
  plTrips: {
    ...font(10, '600', { color: palette.slate700 }),
    width: '15%',
    textAlign: 'right',
  },
  plStrong: font(10, '800', { color: palette.navy }),

  volume: { flexDirection: 'row', height: s(130), alignItems: 'flex-end' },
  volumeColGap: { marginRight: s(8) },
  volumeCount: {
    ...font(9, '800', { color: palette.navy }),
    marginBottom: s(3),
  },
  volumeTrack: { flex: 1, width: '70%', justifyContent: 'flex-end' },
  volumeBar: {
    width: '100%',
    backgroundColor: palette.gold,
    borderTopLeftRadius: s(4),
    borderTopRightRadius: s(4),
  },
  volumeSkeleton: {
    height: s(130),
    borderRadius: radius.md,
    backgroundColor: palette.surfaceAlt,
  },
  volumeSkeletonShort: {
    height: s(70),
    borderRadius: radius.md,
    backgroundColor: palette.surfaceAlt,
  },

  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(6),
    marginBottom: s(8),
  },
  sectionLabel: font(9, '800', { color: palette.red, letterSpacing: 1 }),

  reportRow: { flexDirection: 'row', alignItems: 'center' },
  reportIcon: {
    width: s(38),
    height: s(38),
    borderRadius: radius.lg,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(11),
  },
  reportBody: { flex: 1, minWidth: 0, marginRight: s(11) },
  reportTitle: font(12, '800', { color: palette.navy }),
  reportBlurb: font(9, '500', { color: palette.slate500 }),
});
