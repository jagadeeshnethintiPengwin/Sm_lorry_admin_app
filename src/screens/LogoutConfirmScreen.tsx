import React, { useCallback, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { BottomSheet, Button, Icon, type IconName } from '@components/index';
import { useAppDispatch, useAppSelector } from '@store/index';
import { logout } from '@store/slices/auth.slice';
import { gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import { shadows } from '@theme/shadows';
import type { RootStackParamList } from '@navigation/types';
import { authService } from '@services/auth.service';
import { reportService } from '@services/report.service';
import { useApi } from '@hooks/useApi';

/**
 * Screen 27 — Logout Confirm.
 *
 * A sheet over the real menu (the route is a transparent modal, so the screen
 * behind shows through the dim): a red emblem with a soft halo, the question,
 * who is signed in here, what is still open — as two tiles,
 * not a sentence — how to get back in, then a full-width Log out with "Stay
 * signed in" beneath it, the order a thumb reaches them.
 */
export const LogoutConfirmScreen: React.FC = () => {
  const navigation = useNavigation();
  /* The root stack, not this sheet's — `Auth` lives one level up. */
  const rootNavigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const dispatch = useAppDispatch();
  /*
   * Whoever is about to be signed out.
   *
   * Asked of the server as well as redux, as Admins & access does: nothing
   * restores `auth.profile` on a later launch, so on most launches it is null
   * and the sheet named nobody — "This account · Signed in", with no line on
   * how to sign back in.
   */
  const cached = useAppSelector(state => state.auth.profile);
  const account = useApi(() => authService.getProfile(), []);
  const profile = account.data ?? cached;

  /*
   * What is still open, for the warning below.
   *
   * The same summary the dashboard is built from, so the two screens cannot
   * disagree about how much work is outstanding. It is allowed to fail
   * silently — a sign-out sheet must not be blocked by a report call, and the
   * warning simply is not drawn if the counts never arrive.
   */
  const summary = useApi(() => reportService.dashboard(), []);
  const pending = Number(summary.data?.pendingBookings ?? 0);
  const running = Number(summary.data?.activeTrips ?? 0);

  const [busy, setBusy] = useState(false);

  /**
   * Signs out, and actually leaves.
   *
   * This dispatched the thunk and stopped there. The token was cleared and the
   * navigator — a plain stack with a fixed `initialRouteName`, not one that
   * watches `isAuthenticated` — never moved, so the operator was left sitting
   * on the confirmation sheet inside the signed-in stack. Every screen behind
   * it was now unauthenticated, so going back showed a dashboard whose every
   * request 401s.
   *
   * `reset` rather than `navigate`: the whole signed-in stack has to go, or the
   * back gesture walks straight into it.
   *
   * The reset runs whatever the request did. `authService.logout` already
   * swallows a failed call and clears the token regardless — a server that
   * cannot be reached must not be able to keep someone signed in on a device
   * they are trying to hand over.
   */
  const confirm = useCallback(async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      await dispatch(logout()).unwrap();
    } catch {
      // Already handled in the service; the reset below is what matters.
    } finally {
      /*
       * Cleared before leaving.
       *
       * It never was, which did not show while both buttons stayed live —
       * and the moment they were disabled on `busy`, one press killed them
       * both for good. If the reset below ever fails to unmount this screen,
       * the sheet has to be usable again rather than frozen.
       */
      setBusy(false);
      /*
       * Straight to the sign-in screen, not to `Auth`'s own entry point.
       *
       * The auth stack starts on `Splash`, whose job is to decide where a
       * *returning* user belongs — so resetting to `Auth` sent a person who
       * had just signed out through a loading screen that re-checks the
       * session it has this moment destroyed. Naming `Login` skips a step
       * that can only reach one conclusion.
       */
      rootNavigation.reset({
        index: 0,
        routes: [{ name: 'Auth', params: { screen: 'Login' } }],
      });
    }
  }, [busy, dispatch, rootNavigation]);

  const signInWith = profile?.email || profile?.mobile || null;

  return (
    <View style={styles.root}>
      <BottomSheet
        visible
        onClose={busy ? () => undefined : navigation.goBack}
        dismissOnBackdropPress={!busy}
        paddingTop={12}
        paddingHorizontal={18}
        paddingBottom={12}
      >
        {/* Emblem — a red disc inside a soft halo */}
        <View style={styles.hero}>
          <View style={styles.halo}>
            <LinearGradient
              colors={gradients.red as unknown as string[]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.emblem}
            >
              <Icon name="log-out" size={24} color={palette.white} />
            </LinearGradient>
          </View>
          <Text style={styles.title}>Log out of SMT Admin?</Text>
          <Text style={styles.body}>
            You&apos;ll stop getting live alerts on this device. Trips, drivers
            and customers carry on as normal.
          </Text>
        </View>

        {/* Who is signed in here */}
        <View style={styles.account}>
          <LinearGradient
            colors={gradients.navyHero as unknown as string[]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.avatar}
          >
            <Text style={styles.avatarText}>
              {initialsOf(profile?.name ?? '')}
            </Text>
          </LinearGradient>
          <View style={styles.accountBody}>
            <View style={styles.accountTop}>
              <Text style={styles.accountName} numberOfLines={1}>
                {profile?.name || 'This account'}
              </Text>
              {/*
                "Admin" for everyone: there are no roles, every admin has full
                access, so the chip says what the account is — not "Owner".
              */}
              <View style={styles.roleChip}>
                <Icon name="shield-check" size={10} color={palette.goldText} />
                <Text style={[styles.roleText, styles.roleGap]}>Admin</Text>
              </View>
            </View>
            <Text style={styles.accountMeta} numberOfLines={1}>
              {[profile?.mobile, profile?.email].filter(Boolean).join(' · ') ||
                'Signed in'}
            </Text>
          </View>
          <View style={styles.deviceChip}>
            <Icon name="smartphone" size={11} color={palette.navy} />
            <Text style={styles.deviceText}>
              This {Platform.OS === 'ios' ? 'iPhone' : 'phone'}
            </Text>
          </View>
        </View>

        {/*
          What is still open, counted rather than asserted — the same summary
          the dashboard uses. Not drawn while unknown or zero: a warning about
          nothing is worse than no warning.
        */}
        {pending > 0 || running > 0 ? (
          <View style={styles.progress}>
            <Text style={styles.kicker}>STILL IN PROGRESS</Text>
            <View style={styles.tiles}>
              {pending > 0 ? (
                <StatTile
                  icon="clipboard-list"
                  value={pending}
                  label={pending === 1 ? 'Booking to approve' : 'Bookings to approve'}
                  tone="gold"
                />
              ) : null}
              {pending > 0 && running > 0 ? <View style={styles.tileGap} /> : null}
              {running > 0 ? (
                <StatTile
                  icon="truck"
                  value={running}
                  label={running === 1 ? 'Trip on the road' : 'Trips on the road'}
                  tone="navy"
                />
              ) : null}
            </View>
          </View>
        ) : null}

        {/* How to get back in — the sign-in this app actually uses. */}
        {signInWith ? (
          <View style={styles.hint}>
            <Icon name="shield-check" size={13} color={palette.green} />
            <Text style={styles.hintText}>
              Sign back in any time with{' '}
              <Text style={styles.hintStrong}>{signInWith}</Text>.
            </Text>
          </View>
        ) : null}

        <Button
          label={busy ? 'Logging out…' : 'Log out'}
          variant="red"
          icon="log-out"
          iconSize={15}
          padding={14}
          fontSize={13}
          gap={6}
          /*
           * Says what it is doing, and cannot be pressed twice: a button that
           * looked idle while the request ran invited a second press.
           */
          loading={busy}
          disabled={busy}
          onPress={confirm}
          style={styles.primary}
        />
        <Button
          label="Stay signed in"
          variant="ghost"
          padding={12}
          fontSize={12}
          /*
           * Closed off once the sign-out is under way — cancelling mid-request
           * left a signed-in-looking screen whose every call was about to fail.
           */
          disabled={busy}
          onPress={navigation.goBack}
        />
      </BottomSheet>
    </View>
  );
};

const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map(part => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'A';

/** One open count: an icon, the number, what it counts. */
const StatTile: React.FC<{
  icon: IconName;
  value: number;
  label: string;
  tone: 'gold' | 'navy';
}> = ({ icon, value, label, tone }) => (
  <View style={[styles.tile, tone === 'gold' ? styles.tileGold : styles.tileNavy]}>
    <View style={[styles.tileIcon, tone === 'gold' ? styles.tileIconGold : styles.tileIconNavy]}>
      <Icon name={icon} size={14} color={tone === 'gold' ? palette.goldText : palette.navy} />
    </View>
    <View style={styles.tileBody}>
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={styles.tileLabel} numberOfLines={2}>
        {label}
      </Text>
    </View>
  </View>
);

const styles = StyleSheet.create({
  // Transparent: the route is a transparent modal, so the real menu shows
  // behind the sheet's dim instead of a painted imitation of it.
  root: { flex: 1, backgroundColor: 'transparent' },

  hero: { alignItems: 'center', marginTop: s(2) },
  halo: {
    width: s(78),
    height: s(78),
    borderRadius: radius.full,
    backgroundColor: palette.redTint,
    borderWidth: s(6),
    borderColor: '#fff5f5',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  emblem: {
    width: s(54),
    height: s(54),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...font(17, '800', { color: palette.navy, letterSpacing: -0.2 }),
    marginTop: s(12),
    textAlign: 'center',
  },
  body: {
    ...font(10, '500', { color: palette.slate500, lineHeight: 1.5 }),
    marginTop: s(5),
    paddingHorizontal: s(10),
    textAlign: 'center',
  },

  account: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(16),
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    borderRadius: radius.lg,
    backgroundColor: palette.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  avatar: {
    width: s(38),
    height: s(38),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: s(2),
    borderColor: palette.gold,
  },
  avatarText: font(12, '800', { color: palette.white }),
  accountBody: { flex: 1, minWidth: 0, marginLeft: s(10), marginRight: s(8) },
  accountTop: { flexDirection: 'row', alignItems: 'center' },
  accountName: { ...font(11, '800', { color: palette.navy }), flexShrink: 1 },
  roleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: s(6),
    paddingVertical: s(2),
    paddingHorizontal: s(6),
    borderRadius: radius.full,
    backgroundColor: palette.goldTint,
  },
  roleText: font(7, '800', { color: palette.goldText, letterSpacing: 0.6 }),
  roleGap: { marginLeft: s(3) },
  accountMeta: {
    ...font(8, '500', { color: palette.slate500 }),
    marginTop: s(2),
  },
  deviceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(4),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
  },
  deviceText: {
    ...font(7, '800', { color: palette.navy }),
    marginLeft: s(4),
  },

  progress: { marginTop: s(14) },
  kicker: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 1 }),
    marginBottom: s(6),
  },
  tiles: { flexDirection: 'row' },
  tileGap: { width: s(8) },
  tile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(10),
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tileGold: { backgroundColor: palette.goldTint, borderColor: palette.goldSoft },
  tileNavy: { backgroundColor: palette.navyTint, borderColor: palette.border },
  tileIcon: {
    width: s(28),
    height: s(28),
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileIconGold: { backgroundColor: 'rgba(255,255,255,0.8)' },
  tileIconNavy: { backgroundColor: palette.white },
  tileBody: { flex: 1, minWidth: 0, marginLeft: s(8) },
  tileValue: font(15, '800', { color: palette.navy }),
  tileLabel: {
    ...font(8, '600', { color: palette.slate700, lineHeight: 1.3 }),
    marginTop: s(1),
  },

  hint: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: s(14),
  },
  hintText: {
    ...font(9, '500', { color: palette.slate500 }),
    marginLeft: s(5),
    flexShrink: 1,
  },
  hintStrong: font(9, '800', { color: palette.navy }),

  primary: { marginTop: s(16), marginBottom: s(4) },
});
