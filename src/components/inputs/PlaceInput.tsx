import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { ViewInstance } from 'react-native';

import { Input, type InputProps } from './Input';
import { Icon } from '../common/Icon';
import { ScrollRevealContext } from '../common/ScreenContainer';
import {
  placesService,
  type PlaceDetail,
  type PlaceSuggestion,
} from '@services/places.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * An address field that suggests as you type — the app's half of the same
 * autocomplete the web panel's booking form uses.
 *
 * A couple of letters bring back Google's matches (through the API, so the
 * mapping key never reaches the handset), and choosing one fills the address
 * and the latitude/longitude the live map needs. It degrades to the plain
 * `Input` it wraps: no suggestions, and the operator types the name by hand.
 *
 * The list is rendered inline beneath the field rather than floated over it —
 * an absolute dropdown gets clipped by the card it sits in, and pushing the
 * next field down for a moment is the reliable behaviour on a phone.
 */
type Props = Omit<InputProps, 'value' | 'onChangeText'> & {
  value: string;
  /** Free typing — the caller should drop any address/coordinates it held. */
  onChangeText: (place: string) => void;
  /** A suggestion was chosen — its full address and coordinates. */
  onSelect: (detail: PlaceDetail) => void;
};

/** A per-choice token so Google bills one lookup, not one per keystroke. */
function newSession(): string {
  return `${Date.now()}${Math.floor(Math.random() * 1e8)}`.slice(0, 32);
}

export const PlaceInput: React.FC<Props> = ({
  value,
  onChangeText,
  onSelect,
  marginBottom = 0,
  ...rest
}) => {
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const session = useRef(newSession());
  /*
   * The last text the operator typed — the only text that is searched, as on
   * the web panel's field.
   *
   * A value the form sets itself is not a question: Edit Booking opens with
   * the booking's places filled in, a recent-place chip writes its name in,
   * and Edit Locations swaps a picked suggestion's name for its town. Searching
   * those dropped the list open over a field nobody was typing in.
   */
  const typed = useRef<string | null>(null);

  /*
   * The suggestions are drawn under the field, and Android scrolls a focused
   * field only until it clears the keyboard — so the list landed behind the
   * keyboard and the footer, and nobody saw it (a place typed but never picked
   * then saved without coordinates). When a list opens, the form's `Content`
   * scrolls this field to the top of the view, leaving the room beneath it
   * for the suggestions.
   */
  const reveal = useContext(ScrollRevealContext);
  // `ViewInstance`, not `View`: as of 0.87 `View` in type position is the component.
  const fieldRef = useRef<ViewInstance>(null);
  useEffect(() => {
    if (open && suggestions.length > 0) {
      reveal?.(fieldRef.current);
    }
  }, [open, suggestions.length, reveal]);

  // Debounced lookup — every state change inside the deferred timer, never as
  // the effect runs. A value set from outside closes the list instead.
  useEffect(() => {
    const asked = value === typed.current;
    const q = value.trim();
    let cancelled = false;
    const timer = setTimeout(
      () => {
        if (cancelled) {
          return;
        }
        if (!asked || q.length < 2) {
          setSuggestions([]);
          setOpen(false);
          setLoading(false);
          return;
        }
        setLoading(true);
        // `search` swallows its own failures (returns []), so this cannot reject.
        placesService.search(q, session.current).then(results => {
          if (cancelled) {
            return;
          }
          setSuggestions(results);
          setOpen(results.length > 0);
          setLoading(false);
        });
      },
      asked ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [value]);

  const type = useCallback(
    (text: string) => {
      typed.current = text;
      onChangeText(text);
    },
    [onChangeText],
  );

  const pick = async (suggestion: PlaceSuggestion) => {
    // Echoing the name back is the form's doing, not a new search.
    typed.current = null;
    onChangeText(suggestion.primary);
    setOpen(false);
    setSuggestions([]);
    const detail = await placesService.details(suggestion.id, session.current);
    // A fresh token for the next address — the one just spent is closed.
    session.current = newSession();
    if (detail) {
      onSelect(detail);
    }
  };

  return (
    <View ref={fieldRef} style={{ marginBottom }}>
      <Input
        value={value}
        onChangeText={type}
        marginBottom={0}
        autoCapitalize="words"
        autoCorrect={false}
        {...rest}
      />

      {loading && value.trim().length >= 2 ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={palette.gold} />
          <Text style={styles.loadingText}>Searching…</Text>
        </View>
      ) : null}

      {open && suggestions.length > 0 ? (
        <View style={styles.list}>
          {suggestions.map((sug, i) => (
            <Pressable
              key={sug.id}
              onPress={() => pick(sug)}
              style={({ pressed }) => [
                styles.row,
                i < suggestions.length - 1 && styles.rowDivider,
                pressed && styles.rowPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={sug.label}
            >
              <Icon name="map-pin" size={13} color={palette.gold} />
              <View style={styles.rowBody}>
                <Text style={styles.primary} numberOfLines={1}>
                  {sug.primary}
                </Text>
                {sug.secondary ? (
                  <Text style={styles.secondary} numberOfLines={1}>
                    {sug.secondary}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(6),
  },
  loadingText: { ...font(9, '600', { color: palette.slate500 }), marginLeft: s(6) },
  list: {
    marginTop: s(6),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    borderRadius: radius.lg,
    backgroundColor: palette.white,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: s(9),
    paddingHorizontal: s(11),
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.divider,
  },
  rowPressed: { backgroundColor: palette.surfaceAlt },
  rowBody: { flex: 1, minWidth: 0, marginLeft: s(8) },
  primary: font(11, '800', { color: palette.navy }),
  secondary: {
    ...font(9, '400', { color: palette.slate500 }),
    marginTop: s(1),
  },
});
