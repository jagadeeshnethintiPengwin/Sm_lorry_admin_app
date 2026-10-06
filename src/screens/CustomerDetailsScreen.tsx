import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Button,
  Card,
  Content,
  Icon,
  IconWell,
  ListState,
  RadialGlow,
  Screen,
  Toast,
  Toggle,
} from '@components/index';
import { BlockAccountSheet } from '@components/accounts/BlockAccountSheet';
import { DeleteCustomerSheet } from '@components/accounts/DeleteCustomerSheet';
import { alpha, gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';
import { customerService } from '@services/fleet.service';
import { customerRecordService } from '@services/fleetRecords.service';
import { customerAccessService } from '@services/accountAccess.service';
import { useApi } from '@hooks/useApi';
import { MetricGrid, RecordLink, type Metric } from '@components/fleet/RecordPanel';
import { ShipmentRow } from '@components/fleet/ShipmentRow';
import { statsOf } from '@utils/customerRecords';
import { rupees, rupeesShort } from '@utils/money';
import {
  blockDoneMessage,
  blockedBanner,
  customerAccessView,
  invoicesOn,
  isBlocked,
} from '@utils/accountAccess';

/**
 * Screen 14 — Customer Profile.
 *
 *   navy hero (gold-ringed square initials tile, GST VERIFIED · ACTIVE chip) ·
 *   stats card overlapping by -24px · CONTACT PERSON card with a dashed
 *   divider and MOBILE / EMAIL pair · BUSINESS card with GSTIN row ·
 *   SHIPMENTS — total / completed / active / pending / billed, the latest five
 *   with their fares, and ways into every shipment and the Bills & Photos ·
 *   Edit / New Booking footer
 */

export const CustomerDetailsScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route =
    useRoute<RouteProp<RootStackParamList, 'CustomerDetails'>>();
  const { customerId } = route.params;

  /*
   * The customer this screen was opened for.
   *
   * It never read `customerId` at all — the route has carried one since the
   * screen was written and nothing looked at it — so every customer in the
   * roster opened as `Rajesh Kumar`, GST VERIFIED, with a fixed number on the
   * call button. An operator checking who they were about to ring was reading
   * somebody else's record.
   */
  const { data, loading, error, refetch } = useApi(
    () => customerService.get(customerId),
    [customerId],
  );

  /*
   * What the server answered last — a block, an unblock and the invoice switch
   * each return the customer — laid over the read until the next read
   * replaces it. The invoice switch also writes here first, optimistically.
   */
  const [answered, setAnswered] = useState<Record<string, any> | null>(null);
  useEffect(() => setAnswered(null), [data]);

  const customer = (answered ?? data ?? null) as Record<string, any> | null;

  /*
   * This customer's shipments — the web profile's Shipments tab and its
   * analytics strip.
   *
   * `customers/:id/bookings` carries what each booking was billed and the
   * trip it became, which the generic bookings list the card used before did
   * not; `/stats` splits them into completed, active and pending the way the
   * panel counts them; `/wallet` says how many bills and photos they hold.
   */
  const recent = useApi(
    () => customerRecordService.shipments(customerId),
    [customerId],
  );
  const stats = useApi(() => customerRecordService.stats(customerId), [customerId]);
  const wallet = useApi(() => customerRecordService.wallet(customerId), [customerId]);
  const shipments = recent.data?.items ?? [];
  const totalBilled = recent.data?.totalBilled ?? 0;
  const company: string = customer?.company || customer?.user?.name || '—';
  const contactName: string =
    customer?.contactName || customer?.user?.name || '';
  const mobile: string = customer?.user?.mobile ?? '';
  const email: string = customer?.email || customer?.user?.email || '';
  const gstin: string = customer?.gstin ?? '';
  const verified: boolean = Boolean(customer?.verified);
  const address: string =
    [customer?.addressLine, customer?.city, customer?.state]
      .filter(Boolean)
      .join(', ') || 'No address on file';
  const tripCount: number = Number(customer?._count?.bookings ?? 0);

  const initials = company
    .split(/\s+/)
    .slice(0, 2)
    .map((word: string) => word[0] ?? '')
    .join('')
    .toUpperCase();

  /**
   * Rings this customer.
   *
   * Dialled a fixed seed number before, so the office rang one person whoever
   * they had opened.
   */
  const call = useCallback(() => {
    if (!mobile) {
      return;
    }
    Linking.openURL(`tel:${mobile}`).catch(() => undefined);
  }, [mobile]);

  const openShipments = useCallback(
    () =>
      navigation.navigate('CustomerShipments', {
        customerId,
        company: String(customer?.company ?? 'Customer'),
      }),
    [customer?.company, customerId, navigation],
  );
  const openWallet = useCallback(
    () =>
      navigation.navigate('CustomerWallet', {
        customerId,
        company: String(customer?.company ?? 'Customer'),
      }),
    [customer?.company, customerId, navigation],
  );

  const figures = statsOf(stats.data, Number(customer?._count?.bookings ?? 0));
  const walletCount =
    Number(wallet.data?.totals?.bills ?? 0) + Number(wallet.data?.totals?.photos ?? 0);
  const metrics = useMemo<Metric[]>(
    () => [
      { label: 'Total', value: String(figures.totalShipments), icon: 'package-search', onPress: openShipments },
      { label: 'Completed', value: String(figures.completedShipments), icon: 'check-circle-2', color: palette.green, onPress: openShipments },
      { label: 'Active', value: String(figures.activeShipments), icon: 'activity', color: palette.gold, onPress: openShipments },
      { label: 'Pending', value: String(figures.pendingShipments), icon: 'clock', onPress: openShipments },
      { label: 'Billed', value: rupeesShort(totalBilled), icon: 'credit-card', color: palette.green, onPress: openShipments },
      { label: 'Bills & Photos', value: String(walletCount), icon: 'image', onPress: openWallet },
    ],
    [figures, openShipments, openWallet, totalBilled, walletCount],
  );

  /** Editing reuses the Add Customer form in edit mode — prefilled from the id. */
  const editCustomer = useCallback(
    () => navigation.navigate('AddCustomer', { customerId }),
    [navigation, customerId],
  );

  /** Bookings are raised from the Bookings tab, same as the dashboard action. */
  const newBooking = useCallback(
    () => navigation.navigate('Tabs', { screen: 'Bookings' }),
    [navigation],
  );

  /*
   * The office's KYC verdict. A customer who signed up in the app arrives
   * unverified, and a trip cannot be assigned to their booking until this is
   * set — the same gate the web panel enforces, driven from here on the phone.
   */
  const [verifying, setVerifying] = useState(false);
  const verifyAccount = useCallback(
    async (next: boolean) => {
      setVerifying(true);
      try {
        await customerService.verify(customerId, next);
        await refetch();
      } finally {
        setVerifying(false);
      }
    },
    [customerId, refetch],
  );

  const [toast, setToast] = useState<{
    message: string;
    tone: 'success' | 'error';
  } | null>(null);
  const hideToast = useCallback(() => setToast(null), []);

  /*
   * Blocking, not deleting: the office stops a customer without losing their
   * bookings, trips and bills — and can let them back in exactly as they were.
   * Block and Delete stand aside while a trip of theirs is running (the
   * customer confirms each delivery, so either mid-trip would strand the trip,
   * the lorry and the driver — the API refuses both too); Unblock never does.
   */
  const blocked = isBlocked(customer);
  const access = customerAccessView(blocked, stats.data);
  const [blockOpen, setBlockOpen] = useState(false);
  const openBlock = useCallback(() => setBlockOpen(true), []);
  const closeBlock = useCallback(() => setBlockOpen(false), []);
  const refetchStats = stats.refetch;
  const blockDone = useCallback(
    (updated: Record<string, unknown> | null, nowBlocked: boolean) => {
      setBlockOpen(false);
      const base = customer ?? {};
      const fresh = (updated ?? {}) as Record<string, any>;
      // The answer is the customer; `active` is set either way, so the badge
      // and the banner follow even if an older server leaves `user` out.
      setAnswered({
        ...base,
        ...fresh,
        user: { ...(base.user ?? {}), ...(fresh.user ?? {}), active: !nowBlocked },
      });
      setToast({ message: blockDoneMessage('customer', company, nowBlocked), tone: 'success' });
      refetch();
      refetchStats();
    },
    [company, customer, refetch, refetchStats],
  );

  /*
   * Deleting: the sheet first reads what deleting would do — erase an account
   * that never booked, or remove the person and keep their records — and
   * anything stopping it, then asks for DELETE to be typed. Once deleted, the
   * profile is gone, so the office lands back on the customers list.
   */
  const [deleteOpen, setDeleteOpen] = useState(false);
  const openDelete = useCallback(() => setDeleteOpen(true), []);
  const closeDelete = useCallback(() => setDeleteOpen(false), []);
  const customerDeleted = useCallback(() => {
    setDeleteOpen(false);
    navigation.popTo('Customers');
  }, [navigation]);

  /*
   * Invoices on or off in the customer's app — for a cash customer, or one
   * billed outside the app. Flipped in place (it is a switch, not a form), and
   * put back, with the reason, if the API refuses. The office's own invoice is
   * never affected.
   */
  const invoices = invoicesOn(customer);
  const [invoiceBusy, setInvoiceBusy] = useState(false);
  const toggleInvoices = useCallback(async () => {
    if (!customer || invoiceBusy) {
      return;
    }
    const before = customer;
    const next = !invoicesOn(before);
    setInvoiceBusy(true);
    setAnswered({ ...before, invoicesEnabled: next });
    try {
      const updated = (await customerAccessService.setInvoices(customerId, next)) as
        | Record<string, any>
        | null
        | undefined;
      setAnswered({
        ...before,
        ...(updated ?? {}),
        user: { ...(before.user ?? {}), ...(updated?.user ?? {}) },
        invoicesEnabled:
          typeof updated?.invoicesEnabled === 'boolean' ? updated.invoicesEnabled : next,
      });
    } catch (failure) {
      setAnswered(before);
      setToast({
        message:
          failure instanceof Error && failure.message
            ? failure.message
            : 'Could not change the invoice setting.',
        tone: 'error',
      });
    } finally {
      setInvoiceBusy(false);
    }
  }, [customer, customerId, invoiceBusy]);

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Customer Profile"
        showBack
        onBackPress={navigation.goBack}
      />

      <Content padding={0}>
        <ListState
          loading={loading}
          error={error}
          empty={!loading && !error && !customer}
          what="customer"
          emptyIcon="users"
          emptyHint="This customer could not be found."
          onRetry={refetch}
        />

        {/* Customer hero */}
        <LinearGradient
          colors={[palette.navy, palette.navyMid, palette.navyDark]}
          locations={[0, 0.6, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <RadialGlow
            size={140}
            color={palette.gold}
            opacity={0.28}
            top={-40}
            right={-40}
          />

          <View style={styles.heroRow}>
            <View style={styles.logoWrap}>
              <LinearGradient
                colors={gradients.gold as unknown as string[]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.logoRing}
              />
              <View style={styles.logo}>
                <Text style={styles.logoText}>{initials}</Text>
              </View>
            </View>

            <View style={styles.heroBody}>
              <Text style={styles.heroName} numberOfLines={1}>
                {company}
              </Text>
              <Text style={styles.heroPlace} numberOfLines={1}>
                {[customer?.city, customer?.state].filter(Boolean).join(', ') ||
                  '—'}
              </Text>
              <View style={styles.chipRow}>
                <View style={styles.verifiedChip}>
                  <Icon name="badge-check" size={10} color={palette.navy} />
                  {/*
                    Claimed on every customer before, verified or not — and a
                    GST status is exactly what an operator would rely on when
                    deciding whether to raise a tax invoice.
                  */}
                  <Text style={styles.verifiedText}>
                    {verified ? 'GST VERIFIED' : 'NOT VERIFIED'}
                  </Text>
                </View>
                {/* Signed out and kept out — said where the name is. */}
                {blocked ? (
                  <View style={[styles.heroChip, styles.blockedChip]}>
                    <Icon name="ban" size={10} color={palette.white} />
                    <Text style={styles.heroChipText}>BLOCKED</Text>
                  </View>
                ) : null}
                {!invoices ? (
                  <View style={[styles.heroChip, styles.invoicesOffChip]}>
                    <Icon name="file-x-2" size={10} color={palette.white} />
                    <Text style={styles.heroChipText}>INVOICES OFF</Text>
                  </View>
                ) : null}
              </View>
            </View>
          </View>
        </LinearGradient>

        {/* Stats overlap */}
        <View style={styles.statsWrap}>
          <View style={styles.statsCard}>
            <View style={[styles.stat, styles.statDivider]}>
              {/*
                Counted from the record, not asserted.
                
                The three figures here read `28 trips · 98% on-time · 2y` on
                every customer. Two of them have nothing behind them at all —
                the API records no punctuality figure — so they are gone rather
                than invented; a shipper told they are a two-year client with
                98% on-time service has been told something nobody measured.
              */}
              <Text style={styles.statValue}>{tripCount}</Text>
              <Text style={styles.statLabel}>BOOKINGS</Text>
            </View>
            <View style={[styles.stat, styles.statDivider]}>
              <Text style={styles.statValueGold}>
                {verified ? 'YES' : 'NO'}
              </Text>
              <Text style={styles.statLabel}>GST</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statValue}>
                {customer?.since
                  ? new Date(customer.since as string).getFullYear()
                  : '—'}
              </Text>
              <Text style={styles.statLabel}>SINCE</Text>
            </View>
          </View>
        </View>

        {/* Blocked — what it means, and the way back. */}
        {blocked ? (
          <View style={styles.block}>
            <View style={styles.blockedBanner} accessibilityLiveRegion="polite">
              <View style={styles.blockedRow}>
                <Icon name="ban" size={15} color={palette.redDark} />
                <Text style={styles.blockedText}>
                  {blockedBanner('customer', company)}
                </Text>
              </View>
              <Button
                label="Unblock"
                variant="outline"
                icon="shield-check"
                iconSize={13}
                padding={8}
                fontSize={11}
                gap={5}
                color={palette.green}
                borderColor={palette.green}
                accessibilityLabel={`Unblock ${company}`}
                onPress={openBlock}
                style={styles.bannerBtn}
              />
            </View>
          </View>
        ) : null}

        {/* Contact person */}
        <View style={styles.block}>
          <Text style={styles.section}>CONTACT PERSON</Text>
          <Card padding={11} marginBottom={0}>
            <View style={styles.contactRow}>
              <LinearGradient
                colors={gradients.navyHero as unknown as string[]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.contactAvatar}
              >
                <Text style={styles.contactInitials}>
                  {(contactName || company)
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((word: string) => word[0] ?? '')
                    .join('')
                    .toUpperCase()}
                </Text>
              </LinearGradient>

              <View style={styles.contactBody}>
                <Text style={styles.contactName} numberOfLines={1}>
                  {contactName || '—'}
                </Text>
                {/* No invented job title — the API does not record one. */}
                <Text style={styles.contactRole}>
                  {/* The API sends `COMPANY`; compared case-blind so an
                      older lowercase value still reads right. */}
                  {String(customer?.businessType ?? '').toUpperCase() === 'COMPANY'
                    ? 'Business account'
                    : 'Individual'}
                </Text>
              </View>

              <Pressable
                onPress={call}
                accessibilityRole="button"
                accessibilityLabel={
                  mobile ? `Call ${contactName || company}` : 'No number on file'
                }
                style={({ pressed }) => [styles.callBtn, pressed && styles.pressed]}
              >
                <Icon name="phone" size={14} color={palette.navy} />
              </Pressable>
            </View>

            <View style={styles.dashedRow}>
              <View style={[styles.pairCell, styles.pairCellFirst]}>
                <Text style={styles.pairLabel}>MOBILE</Text>
                <Text style={styles.pairValue}>{mobile || '—'}</Text>
              </View>
              <View style={styles.pairCell}>
                <Text style={styles.pairLabel}>EMAIL</Text>
                <Text style={styles.pairValue} numberOfLines={1}>
                  {email || '—'}
                </Text>
              </View>
            </View>
          </Card>
        </View>

        {/* Business */}
        <View style={styles.block}>
          <Text style={styles.section}>BUSINESS</Text>
          <Card padding={11} marginBottom={0}>
            <View style={styles.bizRow}>
              <IconWell
                icon="building-2"
                size={26}
                iconSize={14}
                backgroundColor={palette.goldTint}
                color={palette.gold}
                borderRadius={radius.md}
              />
              <View style={styles.bizBody}>
                <Text style={styles.bizName} numberOfLines={1}>
                  {company}
                </Text>
                <Text style={styles.bizAddress}>{address}</Text>
              </View>
            </View>

            <View style={styles.gstRow}>
              <Text style={styles.gstLabel}>TOTAL BILLED</Text>
              <Text style={styles.gstValue}>{rupees(totalBilled)}</Text>
            </View>

            <View style={styles.gstRow}>
              <Text style={styles.gstLabel}>GSTIN</Text>
              {/* A GSTIN nobody supplied is not a GSTIN. */}
              <Text style={styles.gstValue}>{gstin || 'Not provided'}</Text>
              {verified && gstin ? (
                <View style={[styles.pillGold, styles.gstPill]}>
                  <Text style={styles.pillGoldText}>VERIFIED</Text>
                </View>
              ) : null}
            </View>
          </Card>
        </View>

        {/* Account — whether the customer's app offers their invoices. */}
        {customer ? (
          <View style={styles.block}>
            <Text style={styles.section}>ACCOUNT</Text>
            <Card padding={11} marginBottom={0}>
              <View style={styles.switchRow}>
                <IconWell
                  icon="file-text"
                  size={26}
                  iconSize={14}
                  backgroundColor={palette.navyTint}
                  color={palette.navy}
                  borderRadius={radius.md}
                />
                <View style={styles.switchBody}>
                  <Text style={styles.switchTitle}>Invoice</Text>
                  <Text style={styles.switchSub}>
                    {invoices
                      ? 'The customer can download their invoices in the app — switch off to hide them'
                      : 'Invoices are hidden from this customer — switch on to give them back'}
                  </Text>
                </View>
                <Text
                  style={[styles.switchState, invoices ? styles.switchOn : styles.switchOff]}
                >
                  {invoices ? 'ON' : 'OFF'}
                </Text>
                <Toggle
                  value={invoices}
                  disabled={invoiceBusy}
                  onValueChange={toggleInvoices}
                  accessibilityLabel="Invoices in the customer app"
                />
              </View>
            </Card>
          </View>
        ) : null}

        {/* Shipments — the tally, the latest five with their fares, and the
            ways into all of them and into the bills and photos. */}
        <View style={styles.block}>
          <Text style={styles.section}>SHIPMENTS</Text>
          <MetricGrid metrics={metrics} />
        </View>

        <View style={styles.block}>
          <View style={styles.sectionRow}>
            <Text style={styles.sectionFlat}>
              LATEST{shipments.length ? ` · ${Math.min(5, shipments.length)} of ${shipments.length}` : ''}
            </Text>
            {shipments.length > 0 ? (
              <Pressable
                onPress={openShipments}
                accessibilityRole="button"
                accessibilityLabel="See all shipments"
              >
                <Text style={styles.seeAll}>See all →</Text>
              </Pressable>
            ) : null}
          </View>

          {recent.loading ? (
            <Card padding={12}>
              <Text style={styles.emptyTrips}>Loading shipments…</Text>
            </Card>
          ) : !shipments.length ? (
            <Card padding={12}>
              <Text style={styles.emptyTrips}>
                This customer has not booked a shipment yet.
              </Text>
            </Card>
          ) : (
            <Card padding={0} clip marginBottom={0}>
              {shipments.slice(0, 5).map((shipment, index) => (
                <ShipmentRow
                  key={shipment.id}
                  shipment={shipment}
                  divider={index > 0}
                  onPress={() =>
                    shipment.trip
                      ? navigation.navigate('TripDetails', { tripId: shipment.trip.id })
                      : navigation.navigate('BookingReview', { bookingId: shipment.id })
                  }
                />
              ))}
            </Card>
          )}

          <Card padding={0} clip marginBottom={0} style={styles.records}>
            <RecordLink
              icon="package-search"
              title="All shipments"
              subtitle="Every booking, its fare and the trip it became"
              value={rupeesShort(totalBilled)}
              onPress={openShipments}
              divider
            />
            <RecordLink
              icon="image"
              title="Bills & Photos"
              subtitle="Invoices they uploaded, and their delivery photos"
              value={String(walletCount)}
              tint={palette.goldTint}
              color={palette.gold}
              onPress={openWallet}
            />
          </Card>
        </View>

        {!verified ? (
          <View style={styles.verifyBlock}>
            <View style={styles.verifyBanner}>
              <Icon name="alert-triangle" size={16} color="#8a5a00" />
              <Text style={styles.verifyBannerText}>
                Unverified account — signed up from the app. Check the GST and
                address, then verify it so trips can be assigned to their
                bookings.
              </Text>
            </View>
            <Button
              label={verifying ? 'Verifying…' : 'Verify account'}
              variant="gold"
              icon="shield-check"
              loading={verifying}
              disabled={verifying}
              onPress={() => verifyAccount(true)}
            />
          </View>
        ) : null}

        <View style={styles.actions}>
          <Button
            label="Edit"
            variant="outline"
            icon="edit-3"
            flex={1}
            style={styles.btnGap}
            onPress={editCustomer}
          />
          <Button
            label="New Booking"
            variant="gold"
            icon="plus-circle"
            flex={1.3}
            onPress={newBooking}
          />
        </View>

        {/* Secondary actions — revoke a verified account's KYC, block or
            unblock the account, or delete it, the same as the web panel.
            Block and Delete stand aside while a trip of theirs is running;
            Unblock is always there. */}
        {customer && (verified || access.blockAction || access.showDelete) ? (
          <View style={styles.secondaryActions}>
            {verified ? (
              <Button
                label={verifying ? 'Working…' : 'Un-verify'}
                variant="outline"
                icon="shield-off"
                flex={1}
                style={access.blockAction || access.showDelete ? styles.btnGap : null}
                loading={verifying}
                disabled={verifying}
                onPress={() => verifyAccount(false)}
              />
            ) : null}
            {access.blockAction ? (
              <Button
                label={access.blockAction === 'unblock' ? 'Unblock' : 'Block'}
                variant="outline"
                icon={access.blockAction === 'unblock' ? 'shield-check' : 'ban'}
                color={access.blockAction === 'unblock' ? palette.green : palette.red}
                borderColor={access.blockAction === 'unblock' ? palette.green : palette.redSoft}
                flex={1}
                style={access.showDelete ? styles.btnGap : null}
                accessibilityHint={
                  access.blockAction === 'unblock'
                    ? 'Let this customer sign in and book again'
                    : 'Stop this customer signing in or booking — nothing is deleted'
                }
                onPress={openBlock}
              />
            ) : null}
            {access.showDelete ? (
              <Button
                label="Delete"
                variant="outline"
                icon="trash-2"
                color={palette.red}
                borderColor={palette.redSoft}
                flex={1}
                accessibilityHint="Shows exactly what happens before anything is removed"
                onPress={openDelete}
              />
            ) : null}
          </View>
        ) : null}
        {customer && access.liveNote ? (
          <View style={styles.liveNote}>
            <Icon name="truck" size={12} color={palette.slate500} />
            <Text style={styles.liveNoteText}>{access.liveNote}</Text>
          </View>
        ) : null}
        <View style={styles.endSpace} />
      </Content>

      {/* What the last account change did, or why it did not happen. */}
      <Toast
        message={toast?.message ?? null}
        tone={toast?.tone}
        onHide={hideToast}
        safeBottom
      />

      {/* Mounted per opening, so each starts clean and never shows the other
          state's words while it closes. */}
      {blockOpen && customer ? (
        <BlockAccountSheet
          visible
          owner="customer"
          accountId={customerId}
          name={company}
          blocked={blocked}
          onClose={closeBlock}
          onDone={blockDone}
        />
      ) : null}

      {deleteOpen ? (
        <DeleteCustomerSheet
          visible
          customerId={customerId}
          company={company}
          blocked={blocked}
          onClose={closeDelete}
          onDeleted={customerDeleted}
        />
      ) : null}
    </Screen>
  );
};

const styles = StyleSheet.create({
  hero: {
    paddingTop: s(18),
    paddingHorizontal: s(14),
    paddingBottom: s(40),
    overflow: 'hidden',
  },
  heroRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
  },
  logoWrap: {
    width: s(66),
    height: s(66),
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
  },
  logoRing: { ...StyleSheet.absoluteFill, borderRadius: radius.xl },
  logo: {
    width: s(60),
    height: s(60),
    borderRadius: radius.xl,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: font(20, '800', { color: palette.navy }),
  heroBody: { flex: 1, minWidth: 0 },
  heroName: font(14, '800', { color: palette.white, lineHeight: 1.15 }),
  heroPlace: {
    ...font(9, '400', { color: palette.white }),
    opacity: 0.75,
    marginTop: s(1),
  },
  // The hero's chips — verified, blocked, invoices off — wrapping if need be.
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  verifiedChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(5),
    marginRight: s(5),
    paddingVertical: s(2),
    paddingHorizontal: s(8),
    backgroundColor: palette.gold,
    borderRadius: radius.pill,
  },
  verifiedText: {
    ...font(8, '800', { color: palette.navy, letterSpacing: 0.5 }),
    marginLeft: s(3),
  },
  heroChip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(5),
    marginRight: s(5),
    paddingVertical: s(2),
    paddingHorizontal: s(8),
    borderRadius: radius.pill,
  },
  blockedChip: { backgroundColor: palette.red },
  invoicesOffChip: { backgroundColor: alpha.white15 },
  heroChipText: {
    ...font(8, '800', { color: palette.white, letterSpacing: 0.5 }),
    marginLeft: s(3),
  },

  statsWrap: { paddingHorizontal: s(12), marginTop: s(-24) },
  statsCard: {
    flexDirection: 'row',
    backgroundColor: palette.white,
    borderRadius: radius.xl,
    paddingVertical: s(12),
    paddingHorizontal: s(10),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    ...shadows.elevatedCard,
  },
  stat: { flex: 1, alignItems: 'center' },
  statDivider: {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: palette.divider,
  },
  statValue: font(15, '800', { color: palette.navy }),
  statValueGold: font(15, '800', { color: palette.gold }),
  statLabel: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    marginTop: s(3),
  },

  block: { paddingTop: s(14), paddingHorizontal: s(12) },
  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  sectionFlat: font(9, '800', { color: palette.red, letterSpacing: 1 }),
  sectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(8),
  },
  seeAll: font(9, '800', { color: palette.navy }),

  contactRow: { flexDirection: 'row', alignItems: 'center' },
  contactAvatar: {
    width: s(36),
    height: s(36),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactInitials: font(12, '800', { color: palette.white }),
  // Both sides of the gap live here, so the gradient avatar takes no margin.
  contactBody: { flex: 1, marginHorizontal: s(10) },
  contactName: font(11, '800', { color: palette.navy }),
  contactRole: font(9, '400', { color: palette.slate500 }),
  callBtn: {
    width: s(32),
    height: s(32),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dashedRow: {
    flexDirection: 'row',
    marginTop: s(10),
    paddingTop: s(10),
    borderTopWidth: s(1),
    borderTopColor: palette.gray200,
    borderStyle: 'dashed',
  },
  pairCell: { flex: 1 },
  pairCellFirst: { marginRight: s(8) },
  pairLabel: font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),
  pairValue: {
    ...font(10, '800', { color: palette.navy }),
    marginTop: s(2),
  },

  bizRow: { flexDirection: 'row' },
  bizBody: { flex: 1, marginLeft: s(10) },
  bizName: font(10, '800', { color: palette.navy }),
  bizAddress: {
    ...font(9, '400', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(1),
  },
  gstRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(8),
    paddingTop: s(8),
    borderTopWidth: s(1),
    borderTopColor: palette.gray200,
    borderStyle: 'dashed',
  },
  gstLabel: {
    ...font(8, '800', { color: palette.slate500 }),
    marginRight: s(8),
  },
  gstValue: {
    ...font(10, '800', { color: palette.navy, letterSpacing: 0.5 }),
    flex: 1,
  },
  gstPill: { marginLeft: s(8) },

  records: { marginTop: s(8) },
  emptyTrips: font(11, '600', { color: palette.slate500 }),
  pillGold: {
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    backgroundColor: palette.goldSoft,
    borderRadius: radius.sm,
  },
  pillGoldText: font(8, '800', { color: palette.goldText }),

  verifyBlock: {
    paddingTop: s(14),
    paddingHorizontal: s(12),
  },
  verifyBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: s(10),
    padding: s(11),
    borderRadius: radius.md,
    backgroundColor: '#fff7e0',
  },
  verifyBannerText: {
    ...font(11, '600', { color: '#8a5a00', lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(8),
  },
  actions: {
    flexDirection: 'row',
    paddingTop: s(14),
    paddingHorizontal: s(12),
    paddingBottom: s(10),
  },
  secondaryActions: {
    flexDirection: 'row',
    paddingHorizontal: s(12),
    paddingBottom: s(10),
  },
  // "Block and delete return once their trip is complete" — muted, small.
  liveNote: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: s(14),
    paddingBottom: s(4),
  },
  liveNoteText: {
    ...font(9.5, '700', { color: palette.slate500, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },
  endSpace: { height: s(10) },

  blockedBanner: {
    padding: s(11),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.redSoft,
  },
  blockedRow: { flexDirection: 'row', alignItems: 'flex-start' },
  blockedText: {
    ...font(10.5, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(8),
  },
  bannerBtn: { marginTop: s(9), backgroundColor: palette.white },

  switchRow: { flexDirection: 'row', alignItems: 'center' },
  switchBody: { flex: 1, minWidth: 0, marginHorizontal: s(10) },
  switchTitle: font(11, '800', { color: palette.navy }),
  switchSub: {
    ...font(9, '500', { color: palette.slate500, lineHeight: 1.35 }),
    marginTop: s(1),
  },
  switchState: { ...font(9, '800', { letterSpacing: 0.5 }), marginRight: s(8) },
  switchOn: { color: palette.green },
  switchOff: { color: palette.slate500 },
  /** The row gap, on every button but the last. */
  btnGap: { marginRight: s(8) },

  pressed: { opacity: 0.8 },
});
