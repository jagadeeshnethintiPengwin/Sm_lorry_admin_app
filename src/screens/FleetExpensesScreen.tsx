import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';

import {
  AppHeader,
  Button,
  Card,
  Content,
  Footer,
  IconWell,
  ListState,
  Screen,
  Toast,
} from '@components/index';
import { ExpenseSheet } from '@components/fleet/ExpenseSheet';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { useApi } from '@hooks/useApi';
import { expenseService } from '@services/fleetRecords.service';
import {
  categoryBreakdown,
  categoryLabel,
  EMPTY_LEDGER,
  type ExpenseLedger,
  type NewExpense,
} from '@utils/expenses';
import { rupees } from '@utils/money';
import { formatDate } from '@utils/documentDates';

/**
 * A lorry's or a driver's running-cost ledger — the web profile's Expenses
 * tab.
 *
 *   TOTAL SPENT card (sum, entry count, a chip per category, biggest first) ·
 *   the entries, newest first (category, note · date, amount) ·
 *   gold "Add expense" footer opening the sheet
 *
 * One screen for both owners: the endpoints mirror each other, and only the
 * categories differ (a lorry's fuel and repairs, a driver's allowances and
 * advances), which the sheet reads from the owner.
 */
type Rt = RouteProp<RootStackParamList, 'FleetExpenses'>;

export const FleetExpensesScreen: React.FC = () => {
  const navigation = useNavigation();
  const { params } = useRoute<Rt>();
  const { owner, id, label } = params;

  const { data, loading, refreshing, error, refetch } = useApi<ExpenseLedger>(
    () => expenseService.ledger(owner, id),
    [owner, id],
  );
  /*
   * The ledger the add call answered with, when newer than the read. The POST
   * returns the whole ledger again, so the screen redraws from the server's
   * own totals without a second request.
   */
  const [fresh, setFresh] = useState<ExpenseLedger | null>(null);
  // A later read (the quiet one on coming back) is newer still.
  useEffect(() => {
    setFresh(null);
  }, [data]);
  const ledger = fresh ?? data ?? EMPTY_LEDGER;
  // Read defensively — a reply without the list must not crash on `.length`.
  const items = ledger.items ?? [];
  const entryCount = Number(ledger.count ?? items.length);
  /*
   * Something to draw: a ledger read, or the one an add answered with.
   *
   * The card and the list were drawn whenever loading had stopped — so a
   * ledger that failed to load showed "Could not load the expenses" directly
   * above "₹0 · No expenses yet", the empty ledger contradicting the error.
   */
  const hasLedger = fresh !== null || data !== null || (!loading && !error);

  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const breakdown = useMemo(() => categoryBreakdown(ledger.byCategory), [ledger]);

  const submit = useCallback(
    async (body: NewExpense) => {
      const next = await expenseService.add(owner, id, body);
      setFresh(next);
      setToast(`${categoryLabel(body.category)} · ${rupees(body.amount)} added.`);
    },
    [id, owner],
  );

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Expenses"
        subtitle={label}
        showBack
        onBackPress={navigation.goBack}
      />

      <Content
        padding={12}
        safeBottom
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refetch} />}
      >
        <ListState
          loading={loading && !fresh}
          error={fresh ? null : error}
          empty={false}
          what="the expenses"
          onRetry={refetch}
        />

        {hasLedger ? (
          <>
            <Card padding={12}>
              <Text style={styles.kicker}>TOTAL SPENT</Text>
              <Text style={styles.total}>{rupees(ledger.total)}</Text>
              <Text style={styles.count}>
                {entryCount} {entryCount === 1 ? 'entry' : 'entries'} ·{' '}
                {owner === 'vehicle' ? 'booked against this lorry' : 'booked against this driver'}
              </Text>
              {breakdown.length > 0 ? (
                <View style={styles.chips}>
                  {breakdown.map(b => (
                    <View key={b.category} style={styles.chip}>
                      <Text style={styles.chipText}>
                        {b.label} · {rupees(b.amount)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </Card>

            {items.length === 0 ? (
              <Card padding={16}>
                <View style={styles.empty}>
                  <IconWell
                    icon="receipt"
                    size={36}
                    iconSize={17}
                    backgroundColor={palette.navyTint}
                    color={palette.slate400}
                    borderRadius={radius.lg}
                  />
                  <Text style={styles.emptyTitle}>No expenses yet</Text>
                  <Text style={styles.emptyText}>
                    {owner === 'vehicle'
                      ? 'Add fuel, tolls and maintenance to build this lorry’s running cost.'
                      : 'Add allowances, advances and trip costs to build this driver’s ledger.'}
                  </Text>
                </View>
              </Card>
            ) : (
              <Card padding={0} clip>
                {items.map((entry, index) => (
                  <View
                    key={entry.id}
                    style={[styles.entry, index > 0 && styles.entryDivider]}
                  >
                    <IconWell
                      icon="receipt"
                      size={30}
                      iconSize={14}
                      backgroundColor={palette.navyTint}
                      color={palette.navy}
                      borderRadius={radius.md}
                    />
                    <View style={styles.entryBody}>
                      <Text style={styles.entryTitle}>{categoryLabel(entry.category)}</Text>
                      <Text style={styles.entrySub} numberOfLines={2}>
                        {[entry.note, formatDate(entry.spentAt)].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    <Text style={styles.entryAmount}>{rupees(entry.amount)}</Text>
                  </View>
                ))}
              </Card>
            )}
          </>
        ) : null}
      </Content>

      <Toast message={toast} onHide={() => setToast(null)} />

      <Footer>
        <Button
          label="Add expense"
          variant="gold"
          icon="plus"
          padding={12}
          fontSize={12}
          onPress={() => setAdding(true)}
        />
      </Footer>

      {adding ? (
        <ExpenseSheet
          owner={owner}
          subject={label}
          onClose={() => setAdding(false)}
          onSubmit={submit}
        />
      ) : null}
    </Screen>
  );
};

const styles = StyleSheet.create({
  kicker: font(8.5, '800', { color: palette.slate500, letterSpacing: 0.8 }),
  total: { ...font(22, '800', { color: palette.navy }), marginTop: s(3) },
  count: { ...font(9, '600', { color: palette.slate500 }), marginTop: s(2) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: s(10) },
  chip: {
    marginRight: s(6),
    marginBottom: s(6),
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: radius.pill,
    backgroundColor: palette.navyTint,
  },
  chipText: font(9, '700', { color: palette.navy }),
  empty: { alignItems: 'center' },
  emptyTitle: { ...font(11, '800', { color: palette.navy }), marginTop: s(8) },
  emptyText: {
    ...font(9.5, '500', { color: palette.slate500, lineHeight: 1.45 }),
    marginTop: s(3),
    textAlign: 'center',
  },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
  },
  entryDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  entryBody: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  entryTitle: font(11, '800', { color: palette.navy }),
  entrySub: { ...font(9, '500', { color: palette.slate500 }), marginTop: s(1) },
  entryAmount: font(11.5, '800', { color: palette.navy }),
});
