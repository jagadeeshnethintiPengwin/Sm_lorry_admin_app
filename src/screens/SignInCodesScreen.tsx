import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  useFocusEffect,
  useIsFocused,
  useNavigation,
} from '@react-navigation/native';

import {
  AppHeader,
  Avatar,
  Card,
  Content,
  Icon,
  Screen,
} from '@components/index';
import { FilterChips } from '@components/fleet/FilterChips';
import { useApi } from '@hooks/useApi';
import { useDebounced } from '@hooks/useDebounced';
import { useFocusedInterval } from '@hooks/useFocusedInterval';
import { authService } from '@services/auth.service';
import {
  signInCodesService,
  type SentCode,
} from '@services/signInCodes.service';
import { useAppSelector } from '@store/index';
import { palette } from '@theme/colors';
import { font, typography } from '@theme/fonts';
import { radius } from '@theme/radius';
import { fs, s } from '@theme/metrics';
import { codeA11yLabel, digitSpacing } from '@utils/signInCodes';
import {
  AUDIENCE_FILTERS,
  BOARD_REFRESH_MS,
  LIVE_ROW_BG,
  NOT_OWNER_TEXT,
  REVEAL_FALLBACK,
  SEARCH_DEBOUNCE_MS,
  SEARCH_MAX_LENGTH,
  TWO_STEP_BADGE,
  UNAVAILABLE_TEXT,
  WARNING_AMBER,
  codeRow,
  codesQuery,
  emptyText,
  hasLive,
  isCodesUnavailable,
  type AudienceFilter,
  type Badge,
  type CodeRowModel,
} from '@utils/signInCodesBoard';

/**
 * Sign-in codes — what was texted to whom, for when the text never arrives.
 * The web panel's Sign-in codes page (`/sign-in-codes`).
 *
 * A customer or driver rings: "the OTP isn't coming". The office finds their
 * number here, checks the newest code is still live, and reads it out. The
 * list never carries digits; "Show code" fetches one live code and the server
 * records who showed it, so every admin sees "Shown by Ravi at 10:31 am" and a
 * caller is not helped twice by two people. Only the newest code to a number
 * can be shown, and only while it can still be used; for anything else the
 * caller asks the app for a new one.
 *
 * Asks again every few seconds while the screen is in view and the app is in
 * front — and at once on coming back to either — so a code the caller asked
 * for a moment ago appears without a pull. Full-access admins only.
 */
export const SignInCodesScreen: React.FC = () => {
  const navigation = useNavigation();

  /*
   * Who is looking — for the full-access check and "Shown by you".
   *
   * Asked of the server as well as redux, as Admins & access does: the store
   * only holds a profile from the moment of sign-in.
   */
  const cached = useAppSelector(state => state.auth.profile);
  const account = useApi(() => authService.getProfile(), []);
  const role = account.data?.role ?? cached?.role ?? null;
  const myName = account.data?.name ?? cached?.name ?? null;

  let body: React.ReactNode;
  if (role === 'OWNER') {
    body = <Board myName={myName} />;
  } else {
    // Nothing to say until the server has said who this is.
    const text = role
      ? NOT_OWNER_TEXT
      : account.loading
        ? null
        : account.error ?? NOT_OWNER_TEXT;
    body = (
      <Content padding={12} safeBottom>
        {text ? (
          <Card padding={12}>
            <Text style={styles.noteText}>{text}</Text>
          </Card>
        ) : null}
      </Content>
    );
  }

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Sign-in codes"
        showBack
        onBackPress={navigation.goBack}
      />
      {body}
    </Screen>
  );
};

const Board: React.FC<{ myName: string | null }> = ({ myName }) => {
  const [search, setSearch] = useState('');
  // Typing settles for a moment before the list is asked again.
  const query = useDebounced(search.trim(), SEARCH_DEBOUNCE_MS);
  const [audience, setAudience] = useState<AudienceFilter>('all');
  const [codes, setCodes] = useState<SentCode[] | null>(null);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  /* Digits this admin has fetched, by code id — gone when hidden or dead. */
  const [shown, setShown] = useState<Record<string, string>>({});
  const [revealing, setRevealing] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);

  // A reply after the screen has gone must not set state on it.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /*
   * Only the newest request's answer is drawn, so a slow reply for the old
   * search cannot land over the new one. A poll is not sent on top of one
   * already asking the same thing; `force` (a pull, after a reveal) always
   * asks, and its answer supersedes the one in flight.
   */
  const latest = useRef(0);
  const inflight = useRef<string | null>(null);

  const load = useCallback(
    async (force = false) => {
      const params = codesQuery(query, audience);
      const key = JSON.stringify(params);
      if (!force && inflight.current === key) {
        return;
      }
      const seq = ++latest.current;
      inflight.current = key;
      try {
        const list = await signInCodesService.list(params);
        if (alive.current && seq === latest.current) {
          setCodes(list);
          setError('');
          setUnavailable(false);
          setNow(Date.now());
        }
      } catch (caught) {
        if (alive.current && seq === latest.current) {
          if (isCodesUnavailable(caught)) {
            setUnavailable(true);
            setError('');
          } else {
            setError(
              caught instanceof Error && caught.message
                ? caught.message
                : 'Could not load the sign-in codes',
            );
          }
        }
      } finally {
        if (seq === latest.current) {
          inflight.current = null;
        }
      }
    },
    [query, audience],
  );

  // At once whenever the screen comes into view (the first time included) or
  // the search or chip changes, then every few seconds while it stays in view
  // with the app in front.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useFocusedInterval(load, BOARD_REFRESH_MS);

  // The countdown ticks only while a code is live and the screen is in view.
  const focused = useIsFocused();
  const ticking = focused && codes !== null && hasLive(codes, now);
  useEffect(() => {
    if (!ticking) {
      return;
    }
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [ticking]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load(true);
    if (alive.current) {
      setRefreshing(false);
    }
  }, [load]);

  const reveal = useCallback(
    async (id: string) => {
      setRevealing(id);
      setRowError(current => ({ ...current, [id]: '' }));
      try {
        const result = await signInCodesService.reveal(id);
        if (alive.current) {
          setShown(current => ({ ...current, [id]: result.code }));
        }
      } catch (caught) {
        if (alive.current) {
          setRowError(current => ({
            ...current,
            [id]:
              caught instanceof Error && caught.message
                ? caught.message
                : REVEAL_FALLBACK,
          }));
        }
      } finally {
        if (alive.current) {
          setRevealing(null);
        }
        // "Shown by you" — or a newer code, or one that just ran out.
        load(true);
      }
    },
    [load],
  );

  const hide = useCallback(
    (id: string) =>
      setShown(current => {
        const next = { ...current };
        delete next[id];
        return next;
      }),
    [],
  );

  return (
    <Content
      padding={12}
      safeBottom
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <Card padding={12}>
        <View style={styles.eyebrowRow}>
          <Icon name="key-round" size={11} color={palette.red} />
          <Text style={styles.eyebrow}>CODES SENT IN THE LAST 24 HOURS</Text>
        </View>
        <Text style={styles.intro}>
          When someone’s text doesn’t arrive, find their number and read them
          the live code — only to the person on that number. Every code shown
          is recorded with your name.
        </Text>

        <View style={styles.search}>
          <Icon name="search" size={16} color={palette.slate400} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Phone number, name or company"
            placeholderTextColor={palette.slate400}
            style={styles.searchInput}
            accessibilityLabel="Search sign-in codes"
            autoCorrect={false}
            autoCapitalize="none"
            maxLength={SEARCH_MAX_LENGTH}
            returnKeyType="search"
          />
          {search ? (
            <Pressable
              onPress={() => setSearch('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={s(6)}
            >
              <Icon name="x" size={14} color={palette.slate400} />
            </Pressable>
          ) : null}
        </View>

        <FilterChips
          chips={AUDIENCE_FILTERS}
          value={audience}
          onChange={setAudience}
          label="Who the code was for"
          style={styles.chips}
        />

        {unavailable ? (
          <View style={styles.emptyBox}>
            <Text style={styles.muted}>{UNAVAILABLE_TEXT}</Text>
          </View>
        ) : error ? (
          <View style={styles.errorBox} accessibilityRole="alert">
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : codes === null ? (
          <Text style={styles.muted}>Loading sign-in codes…</Text>
        ) : codes.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.muted}>{emptyText(query, audience)}</Text>
          </View>
        ) : (
          <View style={styles.list}>
            {codes.map((code, index) => (
              <CodeRow
                key={code.id}
                model={codeRow(code, { now, myName, shown })}
                first={index === 0}
                revealing={revealing === code.id}
                error={rowError[code.id]}
                onShow={reveal}
                onHide={hide}
              />
            ))}
          </View>
        )}
      </Card>
    </Content>
  );
};

/** Extra room after the third digit, in design px — see `digitSpacing`. */
const GROUP_GAP = 7;
/** The even tracking on every digit (the web's `tracking-wider`). */
const TRACKING = 1;

const BadgeChip: React.FC<{ badge: Badge }> = ({ badge }) => (
  <View style={[styles.badge, { backgroundColor: badge.bg }]}>
    <Text style={[styles.badgeText, { color: badge.fg }]}>{badge.label}</Text>
  </View>
);

/**
 * One number: who it is, what was sent and when, the pill, and what can be
 * done — Show code, the digits, or what to tell the caller.
 */
const CodeRow: React.FC<{
  model: CodeRowModel;
  first: boolean;
  revealing: boolean;
  error: string | undefined;
  onShow: (id: string) => void;
  onHide: (id: string) => void;
}> = ({ model, first, revealing, error, onShow, onHide }) => {
  const { action, pill } = model;

  let side: React.ReactNode;
  if (action.kind === 'digits') {
    const spacing = digitSpacing(action.code.length, s(GROUP_GAP), Platform.OS);
    side = (
      <View style={styles.digitsWrap}>
        <View style={styles.digitsRow}>
          {/*
            The app has no clipboard module, so the code is selectable — hold
            it for the system's Copy. The text is the bare digits (the gap is
            spacing, not a space), so it pastes whole.
          */}
          <Text
            selectable
            style={styles.digits}
            accessibilityLabel={codeA11yLabel(action.code)}
            accessibilityHint={`Hold to copy ${model.who}'s code`}
          >
            {action.code.split('').map((digit, index) => (
              <Text
                // Digits repeat, so their place is what identifies them.
                key={index}
                style={{ letterSpacing: s(TRACKING) + spacing[index] }}
              >
                {digit}
              </Text>
            ))}
          </Text>
          <Pressable
            onPress={() => onHide(model.id)}
            accessibilityRole="button"
            accessibilityLabel="Hide the code"
            hitSlop={s(4)}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <Icon name="eye-off" size={14} color={palette.slate500} />
          </Pressable>
        </View>
        <Text style={styles.copyHint}>Hold to copy</Text>
      </View>
    );
  } else if (action.kind === 'show') {
    side = (
      <Pressable
        onPress={() => onShow(model.id)}
        disabled={revealing}
        accessibilityRole="button"
        accessibilityState={{ disabled: revealing, busy: revealing }}
        accessibilityHint="Shows the code and records that you did"
        style={({ pressed }) => [
          styles.showButton,
          (pressed || revealing) && styles.pressed,
        ]}
      >
        <Icon name="eye" size={14} color={palette.navy} />
        <Text style={styles.showText}>
          {revealing ? 'Showing…' : 'Show code'}
        </Text>
      </Pressable>
    );
  } else {
    side = <Text style={styles.sideNote}>{action.text}</Text>;
  }

  return (
    <View
      style={[
        styles.row,
        first ? null : styles.rowDivide,
        model.live ? styles.rowLive : null,
      ]}
    >
      <View style={styles.rowTop}>
        <Avatar initials={model.initials} size={36} fontSize={11} />
        <View style={styles.rowBody}>
          <View style={styles.nameLine}>
            <Text style={styles.who} numberOfLines={1}>
              {model.who}
            </Text>
            {model.contact ? (
              <Text style={styles.contact} numberOfLines={1}>
                · {model.contact}
              </Text>
            ) : null}
            <BadgeChip badge={model.badge} />
            {model.twoStep ? <BadgeChip badge={TWO_STEP_BADGE} /> : null}
          </View>
          <Text style={styles.meta}>{model.meta}</Text>
          {model.warning ? (
            model.warning.tone === 'amber' ? (
              <View style={styles.warnRow}>
                <Icon name="alert-triangle" size={10} color={WARNING_AMBER} />
                <Text style={styles.warnText}>{model.warning.text}</Text>
              </View>
            ) : (
              <Text style={styles.countText}>{model.warning.text}</Text>
            )
          ) : null}
          {model.shownBy ? (
            <Text style={styles.shownBy}>{model.shownBy}</Text>
          ) : null}
          {error ? <Text style={styles.rowError}>{error}</Text> : null}
        </View>
      </View>

      <View style={styles.rowFoot}>
        <View style={[styles.pill, { backgroundColor: pill.bg }]}>
          <Text style={[styles.pillText, { color: pill.fg }]}>{pill.text}</Text>
        </View>
        <View style={styles.side}>{side}</View>
      </View>
    </View>
  );
};

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });
/** Avatar (36) plus the space after it — the foot lines up under the name. */
const BODY_INDENT = 46;

const styles = StyleSheet.create({
  noteText: font(10, '600', { color: palette.slate500 }),

  eyebrowRow: { flexDirection: 'row', alignItems: 'center' },
  eyebrow: {
    ...typography.sectionLabel,
    color: palette.red,
    marginLeft: s(5),
    flexShrink: 1,
  },
  intro: {
    ...font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(4),
  },

  search: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(10),
    paddingVertical: s(9),
    paddingHorizontal: s(11),
    backgroundColor: palette.screenBg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.lg,
  },
  searchInput: {
    flex: 1,
    padding: 0,
    marginHorizontal: s(8),
    ...font(11, '600', { color: palette.navy }),
  },
  chips: { paddingHorizontal: 0, paddingTop: s(8), marginBottom: s(10) },

  muted: font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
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

  list: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
    overflow: 'hidden',
  },
  row: {
    paddingVertical: s(10),
    paddingHorizontal: s(10),
    backgroundColor: palette.white,
  },
  rowDivide: { borderTopWidth: 1, borderTopColor: palette.border },
  rowLive: { backgroundColor: LIVE_ROW_BG },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start' },
  rowBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  nameLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  who: {
    ...font(11, '800', { color: palette.navy }),
    flexShrink: 1,
    marginRight: s(5),
  },
  contact: {
    ...font(9.5, '600', { color: palette.slate500 }),
    flexShrink: 1,
    marginRight: s(5),
  },
  badge: {
    paddingVertical: s(1),
    paddingHorizontal: s(5),
    borderRadius: radius.full,
    marginRight: s(4),
  },
  badgeText: font(7.5, '800'),
  meta: {
    ...font(9, '600', { color: palette.slate500 }),
    marginTop: s(2),
  },
  warnRow: { flexDirection: 'row', alignItems: 'center', marginTop: s(2) },
  warnText: {
    ...font(8.5, '700', { color: WARNING_AMBER }),
    marginLeft: s(4),
    flexShrink: 1,
  },
  countText: {
    ...font(8.5, '600', { color: palette.slate500 }),
    marginTop: s(2),
  },
  shownBy: {
    ...font(8.5, '600', { color: palette.slate500 }),
    marginTop: s(2),
  },
  rowError: {
    ...font(9, '700', { color: palette.red }),
    marginTop: s(4),
  },

  rowFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(8),
    marginLeft: s(BODY_INDENT),
  },
  pill: {
    flexShrink: 1,
    paddingVertical: s(2),
    paddingHorizontal: s(7),
    borderRadius: radius.full,
  },
  pillText: font(8, '800'),
  side: { flexShrink: 1, alignItems: 'flex-end', marginLeft: s(8) },
  sideNote: {
    ...font(8.5, '600', { color: palette.slate500 }),
    textAlign: 'right',
  },

  showButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(6),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    borderWidth: s(1.5),
    borderColor: palette.navy,
    backgroundColor: palette.white,
  },
  showText: {
    ...font(10, '700', { color: palette.navy }),
    marginLeft: s(5),
  },

  digitsWrap: { alignItems: 'flex-end' },
  digitsRow: { flexDirection: 'row', alignItems: 'center' },
  digits: {
    fontFamily: MONO,
    fontSize: fs(18),
    fontWeight: '800',
    color: palette.navy,
  },
  iconButton: {
    marginLeft: s(6),
    padding: s(5),
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.white,
  },
  copyHint: {
    ...font(8, '600', { color: palette.slate400 }),
    marginTop: s(2),
  },

  pressed: { opacity: 0.7 },
});
