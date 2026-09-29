import React, { memo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { Icon } from './Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * "Upload" on a paper with no scan, "Replace" on one that has one.
 *
 * The same pill on the driver and the vehicle profile, under the paper's name,
 * so the office always finds the file action in the same place. A missing scan
 * is the gold call to action; replacing one on file is the quieter outline —
 * it is the less common thing to do, and it sends an approved paper back to
 * review.
 */
export type DocumentFileButtonProps = {
  hasFile: boolean;
  onPress: () => void;
  /** Names the paper for screen readers — `Driving License (back)`. */
  paperName: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

const DocumentFileButtonComponent: React.FC<DocumentFileButtonProps> = ({
  hasFile,
  onPress,
  paperName,
  disabled = false,
  style,
}) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
    accessibilityRole="button"
    accessibilityLabel={`${hasFile ? 'Replace' : 'Upload'} ${paperName}`}
    accessibilityHint={
      hasFile
        ? 'Take a photo or choose a file to replace the scan on file'
        : 'Take a photo or choose a file to upload'
    }
    accessibilityState={{ disabled }}
    style={({ pressed }) => [
      styles.pill,
      hasFile ? styles.replace : styles.upload,
      disabled && styles.disabled,
      pressed && styles.pressed,
      style,
    ]}
  >
    <Icon
      name={hasFile ? 'refresh-cw' : 'upload'}
      size={11}
      color={palette.navy}
      strokeWidth={2.4}
    />
    <Text style={styles.label}>{hasFile ? 'Replace' : 'Upload'}</Text>
  </Pressable>
);

export const DocumentFileButton = memo(DocumentFileButtonComponent);
DocumentFileButton.displayName = 'DocumentFileButton';

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: s(6),
    paddingHorizontal: s(11),
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  upload: { backgroundColor: palette.gold, borderColor: palette.goldDark },
  replace: { backgroundColor: palette.white, borderColor: palette.slate300 },
  label: {
    ...font(10, '800', { color: palette.navy }),
    marginLeft: s(5),
  },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
});
