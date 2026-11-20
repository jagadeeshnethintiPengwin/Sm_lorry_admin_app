import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';

import { Avatar, Card, Icon } from '@components/index';
import { useFocusedInterval } from '@hooks/useFocusedInterval';
import { staffService, type SignInCode } from '@services/staff.service';
import { palette } from '@theme/colors';
import { font, typography } from '@theme/fonts';
import { radius } from '@theme/radius';
import { fs, s } from '@theme/metrics';
import {
  CODES_REFRESH_MS,
  anyLive,
  codeA11yLabel,
  digitSpacing,
  metaLine,
  noCodeLabel,
  pillFor,
  statusAt,
  viaLabel,
} from '@utils/signInCodes';

import { initialsOf } from './helpers';

/**
 * SIGN-IN CODES — each admin's latest sign-in code, on Admins & access.
 *
 * The code texted to an admin's phone, for the web panel's second step or the
 * admin app's sign-in, is shown here while it is still waiting to be typed —
 * so when the text is slow or never comes, a colleague (or the admin's own
 * other signed-in device) can read it out. Once the code has been entered, or
 * has run out, the digits are gone: the server stops sending them.
 *
 * The same card as the web panel's Admins page. It asks again every few
 * seconds while the screen is in view and the app is in front — and at once
 * on coming back to either — so a code asked for a moment ago appears without
 * a pull. Codes come from the last day only.
 */

/** Full-access admins only — the API refuses the codes to anyone else. */
export const SignInCodes: React.FC<{
  role: string | null | undefined;
  /** Bumped by the screen's pull-to-refresh, which asks again at once. */
  refreshKey?: number;
  /** Opens the Sign-in codes screen — customers', drivers' and admins' codes. */
  onOpenAll?: () => void;
}> = ({ role, refreshKey = 0, onOpenAll }) =>
  role === 'OWNER' ? (
    <SignInCodesCard refreshKey={refreshKey} onOpenAll={onOpenAll} />
  ) : null;

const SignInCodesCard: React.FC<{
  refreshKey: number;
  onOpenAll?: () => void;
}> = ({ refreshKey, onOpenAll }) => {
  const [codes, setCodes] = useState<SignInCode[] | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  // A reply after the screen has gone must not set state on it, and a slow
  // reply is not asked for again on top of itself.
  const alive = useRef(true);
  const busy = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    if (busy.current) {
      return;
    }
    busy.current = true;
    try {
      const list = await staffService.codes();
      if (alive.current) {
        setCodes(list);
        setError('');
        setNow(Date.now());
      }
    } catch (caught) {
      if (alive.current) {
        setError(
          caught instanceof Error && caught.message
            ? caught.message
            : 'Could not load the sign-in codes',
        );
      }
    } finally {
      busy.current = false;
    }
  }, []);

  // At once whenever the screen comes into view (the first time included),
  // then every few seconds while it stays in view with the app in front.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useFocusedInterval(load, CODES_REFRESH_MS);

  // Pull-to-refresh on the screen.
  useEffect(() => {
    if (refreshKey > 0) {
      load();
    }
  }, [refreshKey, load]);

  // The countdown ticks only while a code is live and the screen is in view.
  const focused = useIsFocused();
  const ticking = focused && codes !== null && anyLive(codes, now);
  useEffect(() => {
    if (!ticking) {
      return;
    }
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [ticking]);

  return (
    <Card padding={12} marginBottom={12}>
      <View style={styles.eyebrowRow}>
        <Icon name="key-round" size={11} color={palette.red} />
        <Text style={styles.eyebrow}>SIGN-IN CODES</Text>
        {/* The web card's link to the Sign-in codes page. */}
        {onOpenAll ? (
          <Pressable
            onPress={onOpenAll}
            accessibilityRole="link"
            hitSlop={s(6)}
            style={({ pressed }) => [styles.allLink, pressed && styles.pressed]}
          >
            <Text style={styles.allLinkText}>
              Customers’ &amp; drivers’ codes →
            </Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.intro}>
        The code just texted to each admin’s phone, for the web panel or the
        admin app. Read a live code only to the admin you know is signing in —
        once it’s entered, it disappears.
      </Text>

      {error ? (
        <View style={styles.errorBox} accessibilityRole="alert">
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : codes === null ? (
        <Text style={styles.muted}>Loading sign-in codes…</Text>
      ) : codes.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.muted}>
            No admin has asked for a sign-in code in the last 24 hours.
          </Text>
        </View>
      ) : (
        codes.map((item, index) => (
          <CodeRow
            key={item.userId}
            item={item}
            now={now}
            first={index === 0}
          />
        ))
      )}
    </Card>
  );
};

/** Extra room after the third digit, in design px — see `digitSpacing`. */
const GROUP_GAP = 7;
/** The even tracking on every digit (the web's `tracking-wider`). */
const TRACKING = 1;

/** One admin: avatar, name, mobile and when it was sent, the pill, the code. */
const CodeRow: React.FC<{ item: SignInCode; now: number; first: boolean }> =
  memo(({ item, now, first }) => {
    const status = statusAt(item, now);
    const live = status === 'live';
    const pill = pillFor(item, status, now);
    // Digits only while the code can still be typed — never once it is
    // entered or dead, whatever an older server may still send.
    const code = live ? item.code : null;
    const via = viaLabel(item.via);
    const spacing = code
      ? digitSpacing(code.length, s(GROUP_GAP), Platform.OS)
      : [];

    return (
      <View
        style={[
          styles.row,
          first ? null : styles.rowGap,
          live ? styles.rowLive : null,
        ]}
      >
        <Avatar initials={initialsOf(item.name)} size={36} fontSize={11} />
        <View style={styles.rowBody}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {item.name}
            </Text>
            {via ? (
              <View style={styles.viaTag}>
                <Text style={styles.viaText}>{via}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.meta} numberOfLines={1}>
            {metaLine(item, status, now)}
          </Text>
          <View style={[styles.pill, { backgroundColor: pill.bg }]}>
            <Text style={[styles.pillText, { color: pill.fg }]}>
              {pill.text}
            </Text>
          </View>
        </View>

        {code ? (
          <View style={styles.codeBox}>
            {/*
              The app has no clipboard module, so a live code is selectable —
              hold it for the system's Copy. The text is the bare six digits
              (the gap is spacing, not a space), so it pastes whole.
            */}
            <Text
              selectable
              style={[styles.code, styles.codeLive]}
              accessibilityLabel={codeA11yLabel(code)}
              accessibilityHint={`Hold to copy ${item.name}'s code`}
            >
              {code.split('').map((digit, index) => (
                <Text
                  // Digits repeat, so their place is what identifies them.
                  key={index}
                  style={{ letterSpacing: s(TRACKING) + spacing[index] }}
                >
                  {digit}
                </Text>
              ))}
            </Text>
            <Text style={styles.copyHint}>Hold to copy</Text>
          </View>
        ) : (
          <Text style={styles.notKept}>{noCodeLabel(status)}</Text>
        )}
      </View>
    );
  });
CodeRow.displayName = 'CodeRow';

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

const styles = StyleSheet.create({
  eyebrowRow: { flexDirection: 'row', alignItems: 'center' },
  eyebrow: {
    ...typography.sectionLabel,
    color: palette.red,
    marginLeft: s(5),
  },
  intro: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(4),
    marginBottom: s(10),
  },
  allLink: { marginLeft: 'auto', paddingLeft: s(8) },
  allLinkText: font(9, '800', { color: palette.navy }),
  pressed: { opacity: 0.7 },

  muted: font(9, '600', { color: palette.slate500 }),
  emptyBox: {
    paddingVertical: s(10),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.surfaceAlt,
  },
  errorBox: {
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.redTint,
  },
  errorText: font(9, '700', { color: palette.redDark }),

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: s(10),
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  rowGap: { marginTop: s(8) },
  rowLive: { borderColor: '#86efac', backgroundColor: '#f0fdf4' },
  rowBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  /*
   * Shrinks so a long name ellipsizes beside its SMS / EMAIL tag. Without it
   * `numberOfLines` had no width to cut at, and the name pushed the tag off
   * the end of the row on a narrow phone.
   */
  name: { ...font(12, '800', { color: palette.navy }), flexShrink: 1 },
  meta: {
    ...font(9, '600', { color: palette.slate500 }),
    marginTop: s(1),
  },
  pill: {
    alignSelf: 'flex-start',
    marginTop: s(4),
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
  },
  pillText: font(8, '800'),

  codeBox: { alignItems: 'flex-end', marginLeft: s(8), flexShrink: 0 },
  code: {
    fontFamily: MONO,
    fontSize: fs(17),
    fontWeight: '700',
  },
  codeLive: { color: palette.navy },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  viaTag: {
    flexShrink: 0,
    marginLeft: s(5),
    paddingHorizontal: s(5),
    paddingVertical: s(1),
    borderRadius: s(8),
    backgroundColor: '#f1f5f9',
  },
  viaText: font(8, '800', { color: '#475569' }),
  copyHint: {
    ...font(8, '600', { color: palette.slate400 }),
    marginTop: s(2),
  },
  notKept: {
    ...font(9, '600', { color: palette.slate400 }),
    marginLeft: s(8),
    flexShrink: 0,
  },
});
