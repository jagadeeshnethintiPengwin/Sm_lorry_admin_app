import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { AppHeader, Content, Icon, Screen } from '@components/index';
import type { IconName } from '@components/common/Icon';
import { searchService } from '@services/search.service';
import {
  SEARCH_MIN_LENGTH,
  groupHits,
  searchTarget,
  type SearchGroup,
  type SearchHit,
} from '@utils/searchTarget';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import type { RootStackParamList } from '@navigation/types';

/**
 * Search — the web panel's top-bar search, as a screen of its own.
 *
 * One box that finds a lorry by its plate, a driver or customer by name or
 * number, a trip or booking by its reference, or a document by name — the
 * thing an operator has in hand when a call comes in, without first deciding
 * which list it lives in. Results open the record itself, not the list it is
 * in; see `searchTarget` for how.
 */
const GROUP_ICON: Record<SearchGroup, IconName> = {
  Vehicles: 'truck',
  Drivers: 'user-cog',
  Customers: 'building-2',
  Trips: 'navigation',
  Bookings: 'clipboard-check',
  Documents: 'file-text',
};

/** Long enough that typing a plate is one request, not eight. */
const SETTLE_MS = 250;

export const SearchScreen: React.FC = () => {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /** The term the results on screen answer — so a stale reply is dropped. */
  const latest = useRef('');

  useEffect(() => {
    const term = query.trim();
    latest.current = term;
    if (term.length < SEARCH_MIN_LENGTH) {
      setHits([]);
      setSearching(false);
      setFailure(null);
      return;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      searchService
        .find(term)
        .then(found => {
          if (latest.current === term) {
            setHits(found);
            setFailure(null);
          }
        })
        .catch((error: unknown) => {
          if (latest.current === term) {
            setHits([]);
            setFailure(
              error instanceof Error
                ? error.message
                : 'Search is not answering.',
            );
          }
        })
        .finally(() => {
          if (latest.current === term) {
            setSearching(false);
          }
        });
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const groups = useMemo(() => groupHits(hits), [hits]);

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

  const term = query.trim();
  const tooShort = term.length < SEARCH_MIN_LENGTH;

  return (
    <Screen backgroundColor={palette.white}>
      <AppHeader
        title="Search"
        subtitle="Vehicles, drivers, customers, trips, bookings"
        showBack
        onBackPress={navigation.goBack}
      />

      <View style={styles.searchWrap}>
        <View style={styles.search}>
          <Icon name="search" size={16} color={palette.slate400} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Plate, name, mobile or reference"
            placeholderTextColor={palette.slate400}
            style={styles.searchInput}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search everything"
          />
          {searching ? (
            <ActivityIndicator size="small" color={palette.navy} />
          ) : query ? (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Icon name="x" size={14} color={palette.slate500} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <Content padding={12} safeBottom keyboardShouldPersistTaps="handled">
        {tooShort ? (
          <View style={styles.hintBox}>
            <Icon name="search" size={22} color={palette.slate300} />
            <Text style={styles.hint}>
              Type at least {SEARCH_MIN_LENGTH} characters — “AP31”, “Ramesh”,
              “98480”, “SMT104”.
            </Text>
          </View>
        ) : failure ? (
          <View style={styles.hintBox}>
            <Icon name="alert-circle" size={22} color={palette.red} />
            <Text style={styles.hint}>{failure}</Text>
          </View>
        ) : !searching && groups.length === 0 ? (
          <View style={styles.hintBox}>
            <Icon name="package-search" size={22} color={palette.slate300} />
            <Text style={styles.hint}>No matches for “{term}”.</Text>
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
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {hit.title}
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {hit.subtitle}
                      </Text>
                    </View>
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
  searchWrap: {
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    backgroundColor: palette.white,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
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
    marginLeft: s(8),
    marginRight: s(8),
    ...font(12, '600', { color: palette.navy }),
  },

  hintBox: { alignItems: 'center', paddingVertical: s(28) },
  hint: {
    ...font(10, '600', { color: palette.slate500, lineHeight: 1.45 }),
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
  pressed: { opacity: 0.7 },
});
