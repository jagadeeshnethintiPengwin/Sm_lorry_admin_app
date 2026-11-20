import React, { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
// The New-Architecture-safe wrapper — see Gradient.tsx for why not the raw lib.
import { Gradient as LinearGradient } from '@components/common/Gradient';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  Content,
  Icon,
  IconWell,
  RadialGlow,
  Screen,
  TwinkleDot,
} from '@components/index';
import { useTopInset } from '@hooks/useTopInset';
import { useApi } from '@hooks/useApi';
import { useAppSelector } from '@store/index';
import { authService } from '@services/auth.service';
import { reportService } from '@services/report.service';
import { gradients, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { shadows } from '@theme/shadows';
import { s } from '@theme/metrics';
import type { IconName } from '@components/common/Icon';
import type { RootStackParamList } from '@navigation/types';

/**
 * Screen 25 — Menu / More.
 *
 *   navy admin hero (gold ring avatar, ADMIN shield chip, gold + red
 *   blooms) · business stats overlapping by -24px · MANAGEMENT rows ·
 *   ACCOUNT & SETTINGS rows (Security carries a 2FA pill) · red Logout ·
 *   version chip
 */
type MenuRow = {
  id: string;
  title: string;
  meta: string;
  icon: IconName;
  bg: string;
  color: string;
  pill?: string;
  /** Destructive: the title takes the row's red rather than navy. */
  danger?: boolean;
  go: () => void;
};

export const MenuScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const topInset = useTopInset();

  /* Who is signed in, and the same fleet counts the dashboard is built from —
     everything on this screen used to be invented (42 vehicles, 124 customers,
     "+91 98980 XXXXX"). */
  /*
   * Asked of the server as well as redux, as Admins & access does: the store
   * only holds a profile from the moment of sign-in and nothing restores it on
   * a later launch, so on most launches `auth.profile` is null — and the hero
   * read "Admin · No number on file" for whoever was signed in.
   */
  const cached = useAppSelector(state => state.auth.profile);
  const me = useApi(() => authService.getProfile(), [], { cacheKey: 'profile' });
  const profile = me.data ?? cached;
  const summary = useApi(() => reportService.dashboard(), [], { cacheKey: 'dashboard' });
  const d = summary.data;

  const name = profile?.name || 'Admin';
  const mobile = profile?.mobile ?? '';
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase() ?? '')
      .join('') || 'AD';
  /*
   * "ADMIN" for everyone. There are no roles — every admin has full access —
   * so the chip no longer reads "FLEET OWNER" or a role name; the API's
   * `role` (now `OWNER` on every admin) is deliberately not shown.
   */
  const roleLabel = 'ADMIN';

  const management: MenuRow[] = [
    {
      id: 'vehicles',
      title: 'Vehicles',
      // `?.` on the nested counts: an older API build answered without them,
      // and one missing object took the whole Menu tab down with it.
      meta: d
        ? `${d.totalVehicles ?? 0} fleet · ${d.fleet?.available ?? 0} available`
        : 'View the fleet',
      icon: 'truck',
      bg: palette.navyTint,
      color: palette.navy,
      go: () => navigation.navigate('Tabs', { screen: 'Vehicles' }),
    },
    {
      // Live Tracking — the web sidebar's entry and its three views.
      id: 'live-tracking',
      title: 'Live Tracking',
      meta: 'Trips on the road · GPS units · replay',
      icon: 'map-pin',
      bg: palette.redTint,
      color: palette.red,
      go: () => navigation.navigate('LiveFleetMap'),
    },
    {
      id: 'drivers',
      title: 'Drivers',
      meta: d
        ? `${d.totalDrivers ?? 0} drivers · ${d.drivers?.online ?? 0} online`
        : 'View the roster',
      icon: 'user-cog',
      bg: palette.goldTint,
      color: palette.gold,
      go: () => navigation.navigate('Tabs', { screen: 'Drivers' }),
    },
    {
      id: 'customers',
      title: 'Customers',
      meta: d
        ? `${d.totalCustomers ?? 0} ${d.totalCustomers === 1 ? 'account' : 'accounts'}`
        : 'View customers',
      icon: 'users',
      bg: palette.redTint,
      color: palette.red,
      go: () => navigation.navigate('Customers'),
    },
    {
      // Section 07 — Trip Management. The mock's menu omits it, but every
      // other management section has a first-class entry here and trips were
      // otherwise only reachable through "See all" links on the dashboard.
      id: 'trips',
      title: 'Trips',
      meta: d
        ? `${d.activeTrips ?? 0} in transit · ${d.completedTrips ?? 0} completed`
        : 'View trips',
      // The admin icon set has no `route`; `navigation` is the closest match
      // and is already the app's tracking glyph.
      icon: 'navigation',
      bg: palette.goldTint,
      color: palette.gold,
      go: () => navigation.navigate('Trips'),
    },
    {
      id: 'vehicle-types',
      title: 'Vehicle Types',
      // The catalogue a customer picks from — selecting a type here is what
      // puts it in front of them, so it belongs where the office can reach it.
      meta: 'What customers can book',
      icon: 'truck',
      bg: palette.navyTint,
      color: palette.navy,
      go: () => navigation.navigate('VehicleTypes'),
    },
    {
      id: 'vehicle-requests',
      title: 'Vehicle Requests',
      // The queue a customer files into when the lorry they need is not in the
      // catalogue. It had no way in on this app at all.
      meta: 'Customer asks for a lorry',
      icon: 'package-search',
      bg: palette.goldTint,
      color: palette.gold,
      go: () => navigation.navigate('VehicleRequests'),
    },
    {
      id: 'documents',
      title: 'Documents',
      // No count in the dashboard summary, so a description rather than an
      // invented "4,322 files · 32 GB".
      meta: 'Trip & vehicle paperwork',
      icon: 'folder-archive',
      bg: palette.navyTint,
      color: palette.navy,
      go: () => navigation.navigate('Documents'),
    },
    {
      id: 'reports',
      title: 'Reports',
      meta: 'Financial year · trips · revenue',
      icon: 'layout-dashboard',
      bg: palette.redTint,
      color: palette.red,
      go: () => navigation.navigate('Reports'),
    },
  ];

  /*
   * The GSTIN lives on the company, which only `GET /owner/profile` carries
   * (`company`). This used to read `profile.gstin` — a field neither the
   * sign-in profile nor the server's profile has — so the row never showed
   * the number even when Business Details had one on file.
   */
  const gstin = me.data?.company?.gstin?.trim() || undefined;

  const account: MenuRow[] = [
    {
      id: 'business',
      title: 'Business Details',
      // The real GSTIN when it is on file, rather than the fixed label.
      meta: gstin ? `GSTIN ${gstin}` : 'Company profile & GSTIN',
      icon: 'building-2',
      bg: palette.navyTint,
      color: palette.navy,
      go: () => navigation.navigate('BusinessDetails'),
    },
    {
      // The admin roster. Every admin has full access, so every admin can
      // add, edit and remove the others from here.
      id: 'staff',
      title: 'Admins & access',
      // Not "and as what": there are no roles to sign in as — every admin
      // has full access. The roster's own subtitle says it plainly.
      meta: 'Who can sign in to the web panel and app',
      icon: 'shield-user',
      bg: palette.goldTint,
      color: palette.gold,
      go: () => navigation.navigate('Staff'),
    },
    {
      // The web sidebar's entry after Admins: the codes texted to customers,
      // drivers and admins, for reading one to a caller whose text never came.
      id: 'sign-in-codes',
      title: 'Sign-in codes',
      meta: 'Read a caller their live code',
      icon: 'key-round',
      bg: palette.navyTint,
      color: palette.navy,
      go: () => navigation.navigate('SignInCodes'),
    },
    /*
     * The web panel's Settings, as far as a phone should take them: the
     * Operations section (booking defaults, idle halt, trip rules) with the
     * alert channels, two-step sign-in with the review and test numbers and
     * the session rules, the integrations' health and tests, and the sign-in
     * code log. Integration keys stay in the panel — desk work.
     */
    {
      id: 'operations',
      title: 'Operations',
      meta: 'Booking defaults · idle halt · trip rules · alerts',
      icon: 'clock',
      bg: palette.goldTint,
      color: palette.gold,
      go: () => navigation.navigate('OperationsSettings'),
    },
    {
      id: 'sign-in-security',
      title: 'Sign-in security',
      meta: 'Two-step sign-in · review & test numbers · sessions',
      icon: 'shield-check',
      bg: palette.navyTint,
      color: palette.navy,
      go: () => navigation.navigate('SecuritySettings'),
    },
    {
      id: 'integrations',
      title: 'Integrations',
      meta: 'Maps, push, SMS, email · status & tests',
      icon: 'plug',
      bg: palette.goldTint,
      color: palette.gold,
      go: () => navigation.navigate('Integrations'),
    },
    {
      id: 'sms-log',
      // Not "Sign-in codes" — that is the row after Admins & access.
      title: 'SMS delivery log',
      meta: 'Recent OTPs and delivery failures',
      icon: 'message-square-text',
      bg: palette.navyTint,
      color: palette.navy,
      go: () => navigation.navigate('SmsLog'),
    },
    {
      id: 'password',
      title: 'Change password',
      // Email and password, then the 6-digit code — this is the one part of
      // that an admin controls themselves. It was the whole "Security" row,
      // which read as if it held the office's sign-in settings.
      meta: 'Your own sign-in password',
      icon: 'key-round',
      bg: palette.goldTint,
      color: palette.gold,
      go: () => navigation.navigate('ChangePassword'),
    },
    /*
     * "Support & Help" is gone. It pressed to nothing — `go` was a no-op —
     * and there is no one for this app to hand the office to: the office *is*
     * SMT support, and the numbers the other apps show are the office's own.
     * A row that promises help and does nothing is worse than no row.
     */
    {
      // Last in the group, directly above Logout — the App Store and Play both
      // require the account to be deletable from inside the app.
      id: 'delete-account',
      title: 'Delete account',
      meta: 'Permanently delete your account',
      icon: 'trash-2',
      bg: palette.redTint,
      color: palette.red,
      danger: true,
      go: () => navigation.navigate('DeleteAccount'),
    },
  ];

  const logout = useCallback(
    () => navigation.navigate('LogoutConfirm'),
    [navigation],
  );

  const renderGroup = (rows: MenuRow[]) => (
    <View style={styles.group}>
      {rows.map((row, index) => (
        <Pressable
          key={row.id}
          onPress={row.go}
          accessibilityRole="button"
          accessibilityLabel={`${row.title}. ${row.meta}`}
          style={({ pressed }) => [
            styles.row,
            index < rows.length - 1 && styles.rowDivide,
            pressed && styles.pressed,
          ]}
        >
          <IconWell
            icon={row.icon}
            size={26}
            iconSize={14}
            backgroundColor={row.bg}
            color={row.color}
            borderRadius={radius.md}
          />
          <View style={styles.rowBody}>
            <Text
              style={[styles.rowTitle, row.danger && styles.rowTitleDanger]}
              numberOfLines={1}
            >
              {row.title}
            </Text>
            <Text style={styles.rowMeta} numberOfLines={1}>
              {row.meta}
            </Text>
          </View>

          {row.pill ? (
            <View style={styles.pill}>
              <Text style={styles.pillText}>{row.pill}</Text>
            </View>
          ) : (
            <Icon name="chevron-right" size={16} color={palette.slate400} />
          )}
        </Pressable>
      ))}
    </View>
  );

  return (
    <Screen backgroundColor={palette.white}>
      {/*
       * No header bar.
       *
       * Menu is a tab root, so the back chevron had nothing to pop — it called
       * `goBack` on a stack with one screen in it — and the title only repeated
       * the tab that had just been pressed. Both gone, which gives the owner
       * card the top of the screen.
       *
       * `Screen` does not inset the top, so the hero now carries the status-bar
       * inset itself; without it the gradient would run under the clock.
       */}
      <Content padding={0} safeBottom>
        {/* Signed-in admin hero */}
        <LinearGradient
          colors={[palette.navy, palette.navyMid, palette.navyDark]}
          locations={[0, 0.6, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.hero, { paddingTop: topInset + s(12) }]}
        >
          <RadialGlow
            size={140}
            color={palette.gold}
            opacity={0.28}
            top={-40}
            right={-40}
          />
          <RadialGlow
            size={130}
            color={palette.red}
            opacity={0.22}
            bottom={-40}
            left={-30}
          />
          <TwinkleDot size={4} color={palette.gold} style={styles.heroTwinkle} />

          <View style={styles.heroRow}>
            <View style={styles.avatarWrap}>
              <LinearGradient
                colors={gradients.gold as unknown as string[]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.avatarRing}
              />
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{initials}</Text>
              </View>
            </View>

            <View style={styles.heroBody}>
              <Text style={styles.heroName} numberOfLines={1}>
                {name}
              </Text>
              <Text style={styles.heroPhone}>
                {mobile || 'No number on file'}
              </Text>
              <View style={styles.crownChip}>
                <Icon name="shield-check" size={10} color={palette.navy} />
                <Text style={styles.crownText}>{roleLabel}</Text>
              </View>
            </View>
          </View>
        </LinearGradient>

        {/* Business stats overlap */}
        <View style={styles.statsWrap}>
          <View style={styles.statsCard}>
            <View style={[styles.stat, styles.statDivider]}>
              <Text style={styles.statValue}>{d ? d.totalVehicles ?? 0 : '—'}</Text>
              <Text style={styles.statLabel}>VEHICLES</Text>
            </View>
            <View style={[styles.stat, styles.statDivider]}>
              <Text style={styles.statValue}>{d ? d.totalDrivers ?? 0 : '—'}</Text>
              <Text style={styles.statLabel}>DRIVERS</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{d ? d.totalCustomers ?? 0 : '—'}</Text>
              <Text style={styles.statLabel}>CUSTOMERS</Text>
            </View>
          </View>
        </View>

        {/* Management */}
        <View style={styles.block}>
          <Text style={styles.section}>MANAGEMENT</Text>
          {renderGroup(management)}
        </View>

        {/* Account */}
        <View style={styles.block}>
          <Text style={styles.section}>ACCOUNT &amp; SETTINGS</Text>
          {renderGroup(account)}
        </View>

        {/* Logout */}
        <View style={styles.block}>
          <Pressable
            onPress={logout}
            accessibilityRole="button"
            accessibilityLabel="Logout"
            style={({ pressed }) => [styles.logout, pressed && styles.pressed]}
          >
            <Icon name="log-out" size={16} color={palette.red} />
            <Text style={styles.logoutText}>Logout</Text>
          </Pressable>
        </View>

        {/*
          * Version.
          *
          * Text only. The pill used to lead with the full SMT wordmark shrunk
          * into a 34×14 box — a 3200×978 artwork drawn about ten points tall,
          * which reads as a blank patch — so the label sat visibly right of
          * the pill's centre. The brand is on the line beneath.
          *
          * The number is fixed: the app exposes no version at runtime, and the
          * native projects disagree (iOS 1.0, Android 0.0.1).
          */}
        <View style={styles.version}>
          <View style={styles.versionChip}>
            <Text style={styles.versionText}>Admin App v1.0.0</Text>
          </View>
          <Text style={styles.copyright}>
            SMT SIMHADRI TRANSPORT © 2026
          </Text>
        </View>
      </Content>
    </Screen>
  );
};

const styles = StyleSheet.create({
  // `paddingTop` is applied inline — it carries the status-bar inset now that
  // the gradient runs to the top of the screen.
  hero: {
    paddingHorizontal: s(14),
    paddingBottom: s(40),
    overflow: 'hidden',
  },
  // Pushed down from 14: it used to sit below a header bar, and at the old
  // offset it would now fall behind the status bar and read as a stray dot
  // next to the clock.
  heroTwinkle: { position: 'absolute', top: s(56), right: s(24) },
  heroRow: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarWrap: {
    marginRight: s(12),
    width: s(66),
    height: s(66),
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarRing: { ...StyleSheet.absoluteFill, borderRadius: radius.full },
  avatar: {
    width: s(60),
    height: s(60),
    borderRadius: radius.full,
    backgroundColor: palette.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: font(22, '800', { color: palette.navy }),
  heroBody: { flex: 1, minWidth: 0 },
  heroName: font(15, '800', { color: palette.white, lineHeight: 1.15 }),
  heroPhone: {
    ...font(9, '400', { color: palette.white }),
    opacity: 0.75,
    marginTop: s(1),
  },
  crownChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(6),
    paddingVertical: s(2),
    paddingHorizontal: s(8),
    backgroundColor: palette.gold,
    borderRadius: radius.pill,
  },
  crownText: {
    ...font(8, '800', { color: palette.navy, letterSpacing: 0.5 }),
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
  statValue: font(16, '800', { color: palette.navy, lineHeight: 1 }),
  statLabel: {
    ...font(8, '800', { color: palette.slate500, letterSpacing: 0.5 }),
    marginTop: s(3),
  },

  block: { paddingTop: s(14), paddingHorizontal: s(12) },
  section: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(8),
  },
  group: {
    backgroundColor: palette.white,
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(11),
    paddingHorizontal: s(12),
  },
  rowDivide: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.divider,
  },
  // Between the icon well and the chevron (or pill), so it carries both spaces.
  rowBody: { flex: 1, minWidth: 0, marginHorizontal: s(11) },
  rowTitle: font(11, '800', { color: palette.navy }),
  rowTitleDanger: { color: palette.red },
  rowMeta: {
    ...font(9, '400', { color: palette.slate500 }),
    marginTop: s(1),
  },
  pill: {
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    backgroundColor: palette.goldSoft,
    borderRadius: radius.sm,
  },
  pillText: font(8, '800', { color: palette.goldText }),

  logout: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: s(12),
    backgroundColor: palette.white,
    borderWidth: s(1.5),
    borderColor: palette.redSoft,
    borderRadius: radius.card,
  },
  logoutText: { ...font(12, '800', { color: palette.red }), marginLeft: s(6) },

  version: {
    alignItems: 'center',
    paddingTop: s(14),
    paddingHorizontal: s(12),
    paddingBottom: s(16),
  },
  versionChip: {
    paddingVertical: s(5),
    paddingHorizontal: s(10),
    backgroundColor: palette.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.pill,
  },
  versionText: {
    ...font(9, '800', { color: palette.navy, letterSpacing: 0.3 }),
    textAlign: 'center',
  },
  copyright: {
    ...font(8, '700', { color: palette.slate400, letterSpacing: 0.5 }),
    marginTop: s(6),
  },

  pressed: { opacity: 0.8 },
});
