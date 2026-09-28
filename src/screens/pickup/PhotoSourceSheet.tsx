import React, { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@components/modals/BottomSheet';
import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import type { IconName } from '@components/common/Icon';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * "Take photo / Choose from gallery" for one pickup paper.
 *
 * A bottom sheet rather than the centred image dialog: it sits under the thumb
 * that tapped Add photos, and the shared sheet already keeps its buttons clear
 * of the gesture bar. Photos only — these papers are photographed page by page,
 * and every one of them lands in a thumbnail row.
 */
export type PhotoSourceSheetProps = {
  visible: boolean;
  /** The paper being added to — `E-way bill`. */
  label: string;
  /** Photos the pickup can still take; nothing is offered at 0. */
  room: number;
  limit: number;
  onClose: () => void;
  onCamera: () => void;
  onGallery: () => void;
};

const Option: React.FC<{
  icon: IconName;
  label: string;
  hint: string;
  disabled: boolean;
  onPress: () => void;
}> = ({ icon, label, hint, disabled, onPress }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    accessibilityRole="button"
    accessibilityLabel={`${label}. ${hint}`}
    accessibilityState={{ disabled }}
    style={({ pressed }) => [
      styles.option,
      pressed && styles.pressed,
      disabled && styles.disabled,
    ]}
  >
    <View style={styles.tile}>
      <Icon name={icon} size={18} color={palette.navy} />
    </View>
    <View style={styles.optionBody}>
      <Text style={styles.optionLabel}>{label}</Text>
      <Text style={styles.optionHint}>{hint}</Text>
    </View>
    <Icon name="chevron-right" size={15} color={palette.slate400} />
  </Pressable>
);

const PhotoSourceSheetComponent: React.FC<PhotoSourceSheetProps> = ({
  visible,
  label,
  room,
  limit,
  onClose,
  onCamera,
  onGallery,
}) => {
  const full = room <= 0;
  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>
        {label ? `Add ${label} photos` : 'Add photos'}
      </Text>
      <Text style={[styles.sub, full ? styles.subFull : null]}>
        {full
          ? 'Photo limit reached — remove one to add another.'
          : `${room} of ${limit} photos left`}
      </Text>

      <Option
        icon="camera"
        label="Take photo"
        hint="One page per photo"
        disabled={full}
        onPress={onCamera}
      />
      <Option
        icon="image"
        label="Choose from gallery"
        hint={room > 1 ? `Select up to ${room} at once` : 'Select one photo'}
        disabled={full}
        onPress={onGallery}
      />

      <Button
        label="Cancel"
        variant="outline"
        padding={10}
        fontSize={12}
        borderColor={palette.border}
        onPress={onClose}
        style={styles.cancel}
      />
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  title: font(15, '800', { color: palette.navy }),
  sub: {
    ...font(10, '600', { color: palette.slate500 }),
    marginTop: s(2),
    marginBottom: s(12),
  },
  subFull: { color: palette.red },
  // Every option is followed by another option or Cancel.
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(8),
    padding: s(11),
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.xl,
  },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.45 },
  tile: {
    width: s(36),
    height: s(36),
    borderRadius: radius.card,
    backgroundColor: palette.navyTint,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  optionBody: { flex: 1, minWidth: 0, marginHorizontal: s(12) },
  optionLabel: font(12, '800', { color: palette.navy }),
  optionHint: {
    ...font(9, '600', { color: palette.slate500 }),
    marginTop: s(2),
  },
  cancel: { marginTop: s(4) },
});

export const PhotoSourceSheet = memo(PhotoSourceSheetComponent);
PhotoSourceSheet.displayName = 'PhotoSourceSheet';
