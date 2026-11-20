import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  AppHeader,
  Content,
  HighlightText,
  Icon,
  ListSearchBar,
  Screen,
  TrackChip,
} from '@components/index';
import type { IconName } from '@components/common/Icon';
import { searchService } from '@services/search.service';
import { useListSearch } from '@hooks/useListSearch';
import {
  SEARCH_MIN_LENGTH,
  groupHits,
  searchTarget,
  type SearchGroup,
  type SearchHit,
} from '@utils/searchTarget';
import { SEARCH_HINT, hitTrackId, noMatchTitle } from '@utils/searchMatch';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';

/**
 * Search — the web panel's top-bar search, as a screen of its own.
 *
 * One box that finds a lorry by its plate (the last four digits will do), a
 * driver or customer by name or number, a trip or booking by its reference,
 * or a document by name — the thing an operator has in hand when a call comes
 * in, without first deciding which list it lives in. Results open the record
 * itself, not the list it is in; see `searchTarget` for how. A result whose
 * lorry is on a live trip also carries a Track, straight to it on the map, and
 * the keyboard's Search opens the top result.
 */
const GROUP_ICON: Record<SearchGroup, IconName> = {
  Vehicles: 'truck',
  Drivers: 'user-cog',
  Customers: 'building-2',
  Trips: 'navigation',
  Bookings: 'clipboard-check',
  Documents: 'file-text',
};

/** What the server answered, and for which term — the term its rows are marked with. */
type Answer = { term: string; hits: SearchHit[]; failure: string | null };

/** The first result of the first group — what the keyboard's Search opens. */
const topHit = (hits: readonly SearchHit[]): SearchHit | null =>
  groupHits(hits)[0]?.hits[0] ?? null;

export const SearchScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  // The same 300 ms as every list's box: typing a plate is one request, not eight.
  const { query, setQuery, term, settling } = useListSearch();
  const [answer, setAnswer] = useState<Answer | null>(null);
  /** The term a request is out for, while it is out. */
  const [asking, setAsking] = useState<string | null>(null);
  /**
   * The term the keyboard's Search was pressed on before its results came —
   * opened once they do, provided they answer that same term.
   */
  const submitted = useRef<string | null>(null);
  /**
   * Bumped by Try again, to ask the server the same term once more — a
   * failure used to leave nothing to do but retype the term.
   */
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(n => n + 1), []);

  useEffect(() => {
    if (term.length < SEARCH_MIN_LENGTH) {
      setAnswer(null);
      setAsking(null);
      return;
    }
    /* A reply for a term since moved on from is dropped, never shown. */
    let current = true;
    setAsking(term);
    searchService
      .find(term)
      .then(found => {
        if (current) {
          setAnswer({ term, hits: found, failure: null });
        }
      })
      .catch((error: unknown) => {
        if (current) {
          setAnswer({
            term,
            hits: [],
            failure:
              error instanceof Error ? error.message : 'Search is not answering.',
          });
        }
      })
      .finally(() => {
        if (current) {
          setAsking(null);
        }
      });
    return () => {
      current = false;
    };
  }, [term, attempt]);

  const typed = query.trim();
  const tooShort = typed.length < SEARCH_MIN_LENGTH;
  /** Typing has not settled, or the server has not answered yet. */
  const busy = !tooShort && (settling || asking !== null);

  const groups = useMemo(
    () => (!tooShort && answer ? groupHits(answer.hits) : []),
    [tooShort, answer],
  );
  /** The term the rows on screen answer — what their marks are drawn from. */
  const marked = answer?.term ?? '';

  const open = useCallback(
    (hit: SearchHit) => {
      const target = searchTarget(hit);
      if (!target) {
        return;
      }
      /* One case per screen, so each keeps its own parameters — no cast. */
      switch (target.screen) {
        case 'VehicleDetails':
          navigation.navigate('VehicleDetails', target.params);
          break;
        case 'DriverDetails':
          navigation.navigate('DriverDetails', target.params);
          break;
        case 'CustomerDetails':
          navigation.navigate('CustomerDetails', target.params);
          break;
        case 'TripDetails':
          navigation.navigate('TripDetails', target.params);
          break;
        case 'BookingReview':
          navigation.navigate('BookingReview', target.params);
          break;
        case 'DocumentDetails':
          navigation.navigate('DocumentDetails', target.params);
          break;
      }
    },
    [navigation],
  );

  const track = useCallback(
    (tripId: string) => navigation.navigate('LiveTripTrack', { tripId }),
    [navigation],
  );

  const openTop = useCallback(
    (hits: readonly SearchHit[]) => {
      const top = topHit(hits);
      if (top) {
        open(top);
      }
    },
    [open],
  );

  /*
   * The keyboard's Search opens the top result. Pressed before the results
   * for what is typed have come, it waits for them — and lets go if the text
   * changes first, so it never opens a result for something else.
   */
  const onSubmit = useCallback(() => {
    if (tooShort) {
      return;
    }
    if (answer && answer.term === typed) {
      submitted.current = null;
      openTop(answer.hits);
      return;
    }
    submitted.current = typed;
  }, [tooShort, answer, typed, openTop]);

  useEffect(() => {
    const wanted = submitted.current;
    if (wanted === null || !answer || answer.term !== wanted) {
      return;
    }
    submitted.current = null;
    openTop(answer.hits);
  }, [answer, openTop]);

  const onChangeText = useCallback(
    (text: string) => {
      if (submitted.current !== null && text.trim() !== submitted.current) {
        submitted.current = null;
      }
      setQuery(text);
    },
    [setQuery],
  );

  const failure = !tooShort ? answer?.failure ?? null : null;
  const noMatch =
    !tooShort &&
    !busy &&
    answer !== null &&
    answer.term === typed &&
    !answer.failure &&
    groups.length === 0;

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Search"
        subtitle="Vehicles, trips, bookings, drivers, customers"
        showBack
        onBackPress={navigation.goBack}
      />

      <ListSearchBar
        value={query}
        onChangeText={onChangeText}
        placeholder="Search vehicle no. (last 4 digits), trip, booking, driver, customer…"
        busy={busy}
        accessibilityLabel="Search everything"
        onSubmitEditing={onSubmit}
        autoFocus
      />

      <Content padding={12} safeBottom keyboardShouldPersistTaps="handled">
        {tooShort ? (
          <View style={styles.hintBox}>
            <Icon name="search" size={22} color={palette.slate300} />
            <Text style={styles.hint}>
              Type at least {SEARCH_MIN_LENGTH} characters — “6165”, “AP31”,
              “Ramesh”, “98480”, “SMT104”.
            </Text>
          </View>
        ) : failure ? (
          <View style={styles.hintBox}>
            <Icon name="alert-circle" size={22} color={palette.red} />
            <Text style={styles.hint}>{failure}</Text>
            {!busy ? (
              <Pressable
                onPress={retry}
                accessibilityRole="button"
                accessibilityLabel="Search again"
                style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
              >
                <Text style={styles.retryText}>TRY AGAIN</Text>
              </Pressable>
            ) : null}
          </View>
        ) : noMatch ? (
          <View style={styles.hintBox}>
            <Icon name="package-search" size={22} color={palette.slate300} />
            <Text style={styles.noMatch}>{noMatchTitle('result', typed)}</Text>
            <Text style={styles.hint}>{SEARCH_HINT}</Text>
          </View>
        ) : null}

        {groups.map((section, sectionIndex) => (
          <View key={section.group} style={sectionIndex > 0 && styles.groupGap}>
            <Text style={styles.groupLabel}>
              {section.group.toUpperCase()} · {section.hits.length}
            </Text>
            <View style={styles.group}>
              {section.hits.map((hit, index) => {
                const leads = searchTarget(hit) !== null;
                const trackId = hitTrackId(hit);
                return (
                  <Pressable
                    key={hit.id}
                    onPress={() => open(hit)}
                    disabled={!leads}
                    accessibilityRole="button"
                    accessibilityLabel={`${hit.title}. ${hit.subtitle}`}
                    style={({ pressed }) => [
                      styles.row,
                      index < section.hits.length - 1 && styles.rowDivide,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.rowIcon}>
                      <Icon
                        name={GROUP_ICON[section.group]}
                        size={14}
                        color={palette.navy}
                      />
                    </View>
                    <View style={styles.rowBody}>
                      <HighlightText
                        text={hit.title}
                        query={marked}
                        style={styles.rowTitle}
                        numberOfLines={1}
                      />
                      <HighlightText
                        text={hit.subtitle}
                        query={marked}
                        style={styles.rowSub}
                        numberOfLines={1}
                      />
                    </View>
                    {/* Straight to the lorry on the map, while its trip is live. */}
                    {trackId ? (
                      <TrackChip
                        onPress={() => track(trackId)}
                        accessibilityLabel={`Track ${
                          hit.live?.registration || hit.live?.reference || hit.title
                        } live`}
                        style={leads ? styles.trackChip : undefined}
                      />
                    ) : null}
                    {leads ? (
                      <Icon
                        name="chevron-right"
                        size={16}
                        color={palette.slate400}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </Content>
    </Screen>
  );
};

const styles = StyleSheet.create({
  hintBox: { alignItems: 'center', paddingVertical: s(28) },
  hint: {
    ...font(10, '600', { color: palette.slate500, lineHeight: 1.45 }),
    textAlign: 'center',
    marginTop: s(8),
    paddingHorizontal: s(20),
  },
  retry: {
    marginTop: s(12),
    paddingVertical: s(8),
    paddingHorizontal: s(14),
    borderRadius: radius.md,
    borderWidth: s(1.5),
    borderColor: palette.navy,
  },
  retryText: font(9, '800', { color: palette.navy, letterSpacing: 1 }),
  noMatch: {
    ...font(11, '800', { color: palette.navy }),
    textAlign: 'center',
    marginTop: s(8),
    paddingHorizontal: s(20),
  },

  groupGap: { marginTop: s(14) },
  groupLabel: {
    ...font(9, '800', { color: palette.red, letterSpacing: 1 }),
    marginBottom: s(6),
  },
  group: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    backgroundColor: palette.white,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(10),
    paddingHorizontal: s(11),
  },
  rowDivide: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.divider,
  },
  rowIcon: {
    width: s(30),
    height: s(30),
    borderRadius: radius.md,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(10),
  },
  rowBody: { flex: 1, minWidth: 0, marginRight: s(8) },
  rowTitle: font(11, '800', { color: palette.navy }),
  rowSub: {
    ...font(9, '500', { color: palette.slate500 }),
    marginTop: s(1),
  },
  trackChip: { marginRight: s(8) },
  pressed: { opacity: 0.7 },
});
