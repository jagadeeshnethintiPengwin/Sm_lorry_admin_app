import React, { memo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { alpha, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * The foot of a paged list: "Showing 30 of 134", and the next page.
 *
 * The next page loads by itself as the reader nears the end; the button is
 * there for when that did not fire (a short list on a tall phone never
 * scrolls) and so the list says plainly that there is more rather than
 * looking complete.
 */
export type LoadMoreFooterProps = {
  caption: string;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
};

const LoadMoreFooterComponent: React.FC<LoadMoreFooterProps> = ({
  caption,
  hasMore,
  loadingMore,
  onLoadMore,
}) => {
  if (!caption && !hasMore) {
    return null;
  }
  return (
    <View style={styles.wrap}>
      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
      {hasMore ? (
        loadingMore ? (
          <ActivityIndicator size="small" color={palette.navy} style={styles.spinner} />
        ) : (
          <Pressable
            onPress={onLoadMore}
            accessibilityRole="button"
            accessibilityLabel="Load more"
            style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          >
            <Text style={styles.buttonText}>Load more</Text>
          </Pressable>
        )
      ) : null}
    </View>
  );
};

export const LoadMoreFooter = memo(LoadMoreFooterComponent);
LoadMoreFooter.displayName = 'LoadMoreFooter';

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingTop: s(4), paddingBottom: s(10) },
  caption: font(9, '700', { color: palette.slate500 }),
  spinner: { marginTop: s(8) },
  button: {
    marginTop: s(8),
    paddingVertical: s(7),
    paddingHorizontal: s(18),
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: alpha.navy20,
    backgroundColor: palette.white,
  },
  pressed: { opacity: 0.75 },
  buttonText: font(10, '800', { color: palette.navy }),
});
