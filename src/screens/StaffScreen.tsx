import React, { useCallback, useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Button,
  Callout,
  Card,
  Content,
  HeroCard,
  Icon,
  ListState,
  Screen,
  SectionLabel,
} from '@components/index';
import type { IconName } from '@components/common/Icon';
import { useApi } from '@hooks/useApi';
import { useAppSelector, useAppDispatch } from '@store/index';
import { sessionCleared } from '@store/slices/auth.slice';
import { authService, clearLocalSession } from '@services/auth.service';
import { staffService, type StaffRow } from '@services/staff.service';
import type { RootStackParamList } from '@navigation/types';
import { alpha, palette } from '@theme/colors';
import { font, typography } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

import {
  ADMIN_LABEL,
  formatMobile,
  lastSignIn,
  memberStatus,
  rosterSummary,
  sortRoster,
} from './staff/helpers';
import { MemberSheet } from './staff/MemberSheet';
import { SignInCodes } from './staff/SignInCodes';
import { AdminChip, MemberStatusChip, StaffAvatar } from './staff/ui';

/**
 * Admins & access — who can sign into the web panel and this app.
 *
 *   SIGN-IN CODES card (each admin's latest code, `SignInCodes`) · navy
 *   hero (how many can sign in · admins / with access / removed ·
 *   Add admin + My password) · "needs a password" nudge · TEAM cards: avatar
 *   with a status dot, name + YOU, Admin and status chips, email, mobile,
 *   last sign-in
 *
 * There are no roles: every admin has full access and any admin can manage
 * the others, so every card opens `MemberSheet` — edit, set a new password,
 * remove access or give it back — for whoever is signed in. The one thing
 * nobody can do is remove their own access; the sheet leaves that out of
 * your own card, and the server refuses it anyway.
 */
export const StaffScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const dispatch = useAppDispatch();

  const roster = useApi(() => staffService.list(), [], { cacheKey: 'staff-roster' });
  const { refetch: refetchRoster } = roster;

  /*
   * Who is looking — for "You", and for keeping "Remove access" off your own
   * card.
   *
   * Asked of the server as well as redux, as Notifications does: the store
   * only holds a profile from the moment of sign-in, and nothing restores it
   * on a later launch, so on most launches `auth.profile` is null.
   */
  const cached = useAppSelector(state => state.auth.profile);
  const account = useApi(() => authService.getProfile(), [], { cacheKey: 'profile' });
  const { refetch: refetchAccount } = account;
  const myId = account.data?.id ?? cached?.id ?? null;
  /* Only a full-access (`OWNER`) admin is shown the sign-in codes. */
  const myRole = account.data?.role ?? cached?.role ?? null;

  const rows = useMemo(
    () => sortRoster(roster.data ?? [], myId),
    [roster.data, myId],
  );
  const loaded = roster.data !== null;
  const summary = useMemo(() => rosterSummary(rows), [rows]);

  const [selected, setSelected] = useState<StaffRow | null>(null);

  /* Bumped by a pull, which asks the sign-in codes card again too. */
  const [codesRefresh, setCodesRefresh] = useState(0);

  const refresh = useCallback(() => {
    refetchRoster();
    refetchAccount();
    setCodesRefresh(current => current + 1);
  }, [refetchAccount, refetchRoster]);

  const addAdmin = useCallback(
    () => navigation.navigate('StaffForm'),
    [navigation],
  );
  const myPassword = useCallback(
    () => navigation.navigate('ChangePassword'),
    [navigation],
  );
  /* The card's "Customers' & drivers' codes →" — the Sign-in codes screen. */
  const openAllCodes = useCallback(
    () => navigation.navigate('SignInCodes'),
    [navigation],
  );

  const closeSheet = useCallback(() => setSelected(null), []);

  /**
   * You deleted your own account. The server has already revoked every token,
   * so a `/auth/logout` would only 401 — clear the local session and leave for
   * the sign-in screen, the same way account deletion does.
   */
  const onSelfDeleted = useCallback(async () => {
    setSelected(null);
    await clearLocalSession();
    dispatch(sessionCleared());
    navigation.reset({
      index: 0,
      routes: [{ name: 'Auth', params: { screen: 'Login' } }],
    });
  }, [dispatch, navigation]);
  /* Both leave the sheet for a screen, so the sheet goes first. */
  const editMember = useCallback(
    (member: StaffRow) => {
      setSelected(null);
      navigation.navigate('StaffForm', { member });
    },
    [navigation],
  );
  const ownPassword = useCallback(() => {
    setSelected(null);
    navigation.navigate('ChangePassword');
  }, [navigation]);

  const count = (value: number) => (loaded ? String(value) : '—');

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Admins & access"
        subtitle={
          loaded ? summary.line : 'Who can sign in to the web panel and app'
        }
        showBack
        onBackPress={navigation.goBack}
        rightIcon="key-round"
        onRightPress={myPassword}
        rightAccessibilityLabel="Change my password"
      />

      <Content
        safeBottom
        refreshControl={
          <RefreshControl
            refreshing={roster.refreshing}
            onRefresh={refresh}
            tintColor={palette.navy}
            colors={[palette.navy]}
          />
        }
      >
        {/* Each admin's latest sign-in code — where "X is signing in" lands. */}
        <SignInCodes
          role={myRole}
          refreshKey={codesRefresh}
          onOpenAll={openAllCodes}
        />

        {/* Hero */}
        <HeroCard
          padding={14}
          glows={[
            {
              size: 150,
              color: palette.gold,
              opacity: 0.26,
              top: -50,
              right: -40,
            },
            {
              size: 120,
              color: palette.red,
              opacity: 0.16,
              bottom: -50,
              left: -30,
            },
          ]}
        >
          <View style={styles.heroTop}>
            <View style={styles.heroIcon}>
              <Icon name="shield-user" size={20} color={palette.gold} />
            </View>
            <View style={styles.heroBody}>
              <Text style={styles.heroEyebrow}>WHO CAN SIGN IN</Text>
              <Text style={styles.heroTitle}>
                {loaded
                  ? `${summary.active} ${
                      summary.active === 1 ? 'admin' : 'admins'
                    } with access`
                  : 'Your admin team'}
              </Text>
              <Text style={styles.heroSub}>
                Every admin has full access · a password, then a 6-digit code
              </Text>
            </View>
          </View>

          <View style={styles.stats}>
            <HeroStat value={count(summary.total)} label="ADMINS" />
            <HeroStat value={count(summary.active)} label="WITH ACCESS" />
            <HeroStat value={count(summary.removed)} label="REMOVED" last />
          </View>

          <View style={styles.heroActions}>
            <Button
              label="Add admin"
              variant="gold"
              icon="user-plus"
              iconSize={14}
              padding={10}
              fontSize={12}
              flex={1.4}
              onPress={addAdmin}
              style={styles.heroActionGap}
            />
            <Button
              label="My password"
              variant="outline"
              icon="key-round"
              iconSize={13}
              padding={10}
              fontSize={11}
              flex={1}
              color={palette.white}
              backgroundColor={alpha.white10}
              borderColor={alpha.white25}
              onPress={myPassword}
            />
          </View>
        </HeroCard>

        {/* Accounts nobody can use yet — any admin can fix them. */}
        {summary.needPassword > 0 ? (
          <Callout
            icon="key-round"
            iconSize={14}
            marginBottom={12}
            text={`${summary.needPassword} ${
              summary.needPassword === 1 ? 'admin cannot' : 'admins cannot'
            } sign in yet. Tap the card and choose Set new password.`}
          />
        ) : null}

        <SectionLabel
          right={
            loaded ? (
              <Text style={styles.sectionCount}>
                {rows.length} {rows.length === 1 ? 'ACCOUNT' : 'ACCOUNTS'}
              </Text>
            ) : undefined
          }
        >
          TEAM
        </SectionLabel>

        <ListState
          loading={roster.loading}
          error={roster.error}
          empty={loaded && rows.length === 0}
          what="admins"
          emptyIcon="users"
          onRetry={refresh}
        />

        {rows.map(row => (
          <MemberCard
            key={row.id}
            row={row}
            isMe={row.id === myId}
            onPress={setSelected}
          />
        ))}
      </Content>

      <MemberSheet
        key={selected?.id ?? 'none'}
        member={selected}
        isSelf={selected !== null && selected.id === myId}
        onClose={closeSheet}
        onEdit={editMember}
        onOwnPassword={ownPassword}
        onChanged={refetchRoster}
        onSelfDeleted={onSelfDeleted}
      />
    </Screen>
  );
};

/** One of the three counts across the hero, divided by a hairline. */
const HeroStat: React.FC<{ value: string; label: string; last?: boolean }> = ({
  value,
  label,
  last = false,
}) => (
  <View style={[styles.stat, last ? null : styles.statDivider]}>
    <Text style={styles.statValue}>{value}</Text>
    <Text style={styles.statLabel}>{label}</Text>
  </View>
);

/** A line of contact detail on a card: a small glyph, then the value. */
const Detail: React.FC<{ icon: IconName; text: string; muted?: boolean }> = ({
  icon,
  text,
  muted = false,
}) => (
  <View style={styles.detail}>
    <Icon name={icon} size={11} color={palette.slate400} />
    <Text
      style={[styles.detailText, muted ? styles.detailMuted : null]}
      numberOfLines={1}
    >
      {text}
    </Text>
  </View>
);

/**
 * One admin. Opens the sheet for whoever is signed in; a removed account is
 * drawn quieter so the live team reads first.
 */
const MemberCard: React.FC<{
  row: StaffRow;
  isMe: boolean;
  onPress: (row: StaffRow) => void;
}> = ({ row, isMe, onPress }) => {
  const status = memberStatus(row);
  const seen = lastSignIn(row.lastLoginAt);
  return (
    <Card
      padding={12}
      onPress={() => onPress(row)}
      accessibilityLabel={`${row.name}${
        isMe ? ' (you)' : ''
      }, ${ADMIN_LABEL}, ${status.label}. ${seen}. Manage access`}
      style={[
        isMe ? styles.cardMine : null,
        status.key === 'removed' ? styles.cardRemoved : null,
      ]}
    >
      <View style={styles.cardTop}>
        <StaffAvatar name={row.name} status={status.key} />
        <View style={styles.cardBody}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {row.name}
            </Text>
            {isMe ? (
              <View style={styles.you}>
                <Text style={styles.youText}>YOU</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.chips}>
            <AdminChip />
            <View style={styles.chipGap} />
            <MemberStatusChip status={status.key} label={status.label} />
          </View>
        </View>
        <View style={styles.more}>
          <Icon name="ellipsis-vertical" size={16} color={palette.slate400} />
        </View>
      </View>

      <View style={styles.details}>
        <Detail
          icon="mail"
          text={row.email ?? 'No email on file'}
          muted={!row.email}
        />
        <Detail icon="phone" text={formatMobile(row.mobile)} />
      </View>

      <View style={styles.cardFoot}>
        <Icon name="clock" size={10} color={palette.slate400} />
        <Text style={styles.seen} numberOfLines={1}>
          {seen}
        </Text>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  /* Hero */
  heroTop: { flexDirection: 'row', alignItems: 'center' },
  heroIcon: {
    width: s(42),
    height: s(42),
    borderRadius: radius.lg,
    backgroundColor: alpha.gold18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.gold40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBody: { flex: 1, minWidth: 0, marginLeft: s(12) },
  heroEyebrow: { ...typography.heroEyebrow, color: palette.gold },
  heroTitle: {
    ...font(15, '800', { color: palette.white, letterSpacing: -0.2 }),
    marginTop: s(2),
  },
  heroSub: {
    ...font(9, '500', { color: palette.white }),
    opacity: 0.72,
    marginTop: s(2),
  },

  stats: {
    flexDirection: 'row',
    marginTop: s(14),
    paddingVertical: s(10),
    borderRadius: radius.lg,
    backgroundColor: alpha.white08,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.white15,
  },
  stat: { flex: 1, alignItems: 'center' },
  statDivider: {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: alpha.white20,
  },
  statValue: font(16, '800', { color: palette.white, lineHeight: 1.1 }),
  statLabel: {
    ...font(7, '800', { color: palette.white, letterSpacing: 0.8 }),
    opacity: 0.7,
    marginTop: s(3),
  },

  heroActions: { flexDirection: 'row', marginTop: s(12) },
  heroActionGap: { marginRight: s(8) },

  sectionCount: font(8, '800', { color: palette.slate500, letterSpacing: 0.8 }),

  /* Member card */
  cardMine: { borderWidth: s(1.5), borderColor: palette.goldSoft },
  cardRemoved: { opacity: 0.72 },
  cardTop: { flexDirection: 'row', alignItems: 'center' },
  cardBody: { flex: 1, minWidth: 0, marginLeft: s(11) },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  name: { ...font(12, '800', { color: palette.navy }), flexShrink: 1 },
  you: {
    marginLeft: s(6),
    paddingVertical: s(1.5),
    paddingHorizontal: s(6),
    borderRadius: radius.full,
    backgroundColor: palette.navy,
  },
  youText: font(7, '800', { color: palette.gold, letterSpacing: 0.8 }),
  chips: { flexDirection: 'row', alignItems: 'center', marginTop: s(5) },
  chipGap: { width: s(5) },
  more: {
    width: s(28),
    height: s(28),
    borderRadius: radius.full,
    backgroundColor: palette.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: s(8),
  },

  details: {
    marginTop: s(10),
    paddingTop: s(9),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.divider,
  },
  detail: { flexDirection: 'row', alignItems: 'center', marginBottom: s(4) },
  detailText: {
    ...font(10, '600', { color: palette.slate700 }),
    flex: 1,
    marginLeft: s(7),
  },
  detailMuted: { color: palette.slate400 },

  cardFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: s(4),
    paddingVertical: s(3),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
    backgroundColor: palette.surfaceAlt,
  },
  seen: {
    ...font(8, '700', { color: palette.slate500 }),
    marginLeft: s(4),
  },
});
