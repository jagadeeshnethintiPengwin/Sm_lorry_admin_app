import React, { memo } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Callout } from '@components/common/Callout';
import { Icon } from '@components/common/Icon';
import { alpha, palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  PICKUP_DOC_TYPES,
  PICKUP_PHOTO_LIMIT,
  type PickupDocKind,
  type PickupDocType,
  type StagedKind,
  type StagedPhoto,
} from './helpers';

/**
 * Pickup documents — the e-way bill, way bill and invoice, photographed in
 * Start Pickup and filed on the trip when the pickup is confirmed.
 *
 * Each paper takes several photos, one per page, and shows them as a row of
 * thumbnails that can be taken back before anything is sent. What the driver
 * or the customer already filed is counted beside it rather than shown, so the
 * office can tell at a glance whether a paper is still missing.
 */
export type PickupDocumentsProps = {
  /** Every staged photo in the step; each paper draws its own. */
  staged: readonly StagedPhoto[];
  onFile: Record<StagedKind, number>;
  /** What the last pick left out, under the paper it was for. */
  notice: { kind: StagedKind; text: string } | null;
  busy: boolean;
  onAdd: (kind: PickupDocKind) => void;
  onRemove: (id: string) => void;
};

const Thumb: React.FC<{
  photo: StagedPhoto;
  label: string;
  busy: boolean;
  onRemove: (id: string) => void;
}> = ({ photo, label, busy, onRemove }) => {
  const failed = photo.status === 'failed';
  // Filed or on its way — no longer the operator's to take back.
  const removable =
    !busy && photo.status !== 'uploading' && photo.status !== 'done';
  return (
    <View style={[styles.thumb, failed ? styles.thumbFailed : null]}>
      {/* The local file, so it draws at once and cannot 401. Labelled on the
          image, not the tile: an accessible tile would hide its remove
          button from VoiceOver. */}
      <Image
        source={{ uri: photo.file.uri }}
        style={styles.thumbImage}
        resizeMethod="resize"
        accessible
        accessibilityLabel={failed ? `${label}, failed to upload` : label}
      />
      {photo.status === 'uploading' ? (
        <View style={styles.thumbVeil}>
          <ActivityIndicator size="small" color={palette.white} />
        </View>
      ) : null}
      {photo.status === 'done' ? (
        <View style={styles.thumbDone}>
          <Icon name="check" size={10} color={palette.white} />
        </View>
      ) : null}
      {failed ? (
        <View style={styles.thumbFailTag}>
          <Text style={styles.thumbFailText}>FAILED</Text>
        </View>
      ) : null}
      {removable ? (
        <Pressable
          onPress={() => onRemove(photo.id)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${label}`}
          style={styles.thumbRemove}
        >
          <Icon name="x" size={11} color={palette.white} />
        </Pressable>
      ) : null}
    </View>
  );
};

const DocBlock: React.FC<{
  type: PickupDocType;
  photos: readonly StagedPhoto[];
  onFile: number;
  notice: string;
  canAdd: boolean;
  busy: boolean;
  onAdd: (kind: PickupDocKind) => void;
  onRemove: (id: string) => void;
}> = ({ type, photos, onFile, notice, canAdd, busy, onAdd, onRemove }) => {
  const failed = photos.some(p => p.status === 'failed');
  return (
    <View
      style={[
        styles.block,
        failed ? styles.blockFailed : photos.length ? styles.blockReady : null,
      ]}
    >
      <View style={styles.head}>
        <Icon name={type.icon} size={15} color={palette.navy} />
        <Text style={styles.label} numberOfLines={1}>
          {type.label}
        </Text>
        <Pressable
          onPress={() => onAdd(type.kind)}
          disabled={!canAdd}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Add ${type.label} photos`}
          accessibilityState={{ disabled: !canAdd }}
          style={({ pressed }) => [
            styles.add,
            pressed && styles.pressed,
            !canAdd && styles.addDisabled,
          ]}
        >
          <Icon name="plus" size={12} color={palette.navy} />
          <Text style={styles.addText}>Add photos</Text>
        </Pressable>
      </View>
      <Text style={styles.help}>{type.help}</Text>

      {onFile > 0 ? (
        <View style={styles.onFile}>
          <Icon name="check-circle-2" size={12} color={palette.green} />
          <Text style={styles.onFileText}>{onFile} already on file</Text>
        </View>
      ) : null}

      {photos.length ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.strip}
          contentContainerStyle={styles.stripContent}
        >
          {photos.map((photo, i) => (
            <Thumb
              key={photo.id}
              photo={photo}
              label={`${type.label} photo ${i + 1}`}
              busy={busy}
              onRemove={onRemove}
            />
          ))}
        </ScrollView>
      ) : null}

      {notice ? (
        <Callout
          icon="alert-circle"
          iconSize={14}
          text={notice}
          paddingVertical={7}
          paddingHorizontal={9}
          style={styles.notice}
        />
      ) : null}
    </View>
  );
};

const PickupDocumentsComponent: React.FC<PickupDocumentsProps> = ({
  staged,
  onFile,
  notice,
  busy,
  onAdd,
  onRemove,
}) => {
  // Loading photos are staged alongside but do not count against the limit.
  const count = staged.filter(p => p.kind !== 'OTHER').length;
  const full = count >= PICKUP_PHOTO_LIMIT;
  return (
    <View>
      <View style={styles.sectionHead}>
        <Text style={styles.kicker}>PICKUP DOCUMENTS</Text>
        <Text style={[styles.counter, full ? styles.counterFull : null]}>
          {count} / {PICKUP_PHOTO_LIMIT} photos
        </Text>
      </View>
      {full ? (
        <Text style={styles.fullHint}>
          Photo limit reached — remove one to add another.
        </Text>
      ) : null}

      {PICKUP_DOC_TYPES.map(type => (
        <DocBlock
          key={type.kind}
          type={type}
          photos={staged.filter(p => p.kind === type.kind)}
          onFile={onFile[type.kind]}
          notice={notice?.kind === type.kind ? notice.text : ''}
          canAdd={!busy && !full}
          busy={busy}
          onAdd={onAdd}
          onRemove={onRemove}
        />
      ))}
    </View>
  );
};

const THUMB = s(56);

const styles = StyleSheet.create({
  // Heading and counter share a line; the counter never wraps under it.
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(6),
    marginBottom: s(6),
  },
  kicker: {
    ...font(9, '800', { color: palette.navy, letterSpacing: 1 }),
    flexShrink: 1,
  },
  counter: {
    ...font(10, '700', { color: palette.slate500 }),
    marginLeft: s(8),
    flexShrink: 0,
  },
  counterFull: { color: palette.red },
  fullHint: {
    ...font(10, '600', { color: palette.red, lineHeight: 1.4 }),
    marginBottom: s(6),
  },

  block: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: s(10),
    padding: s(10),
    marginBottom: s(8),
  },
  blockReady: { borderColor: palette.green },
  blockFailed: { borderColor: palette.redSoft },
  head: { flexDirection: 'row', alignItems: 'center' },
  // Margins, not `gap`: gap misbehaves on the New Architecture here.
  label: {
    ...font(12, '700', { color: palette.navy }),
    flex: 1,
    minWidth: 0,
    marginHorizontal: s(8),
  },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    paddingVertical: s(5),
    paddingHorizontal: s(9),
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.navy,
    backgroundColor: palette.white,
  },
  addDisabled: { opacity: 0.4 },
  // The Icon takes no style, so the icon-to-label spacing sits on the label.
  addText: { ...font(10, '800', { color: palette.navy }), marginLeft: s(4) },
  pressed: { opacity: 0.7 },
  help: {
    ...font(10, '500', { color: palette.slate500, lineHeight: 1.4 }),
    marginTop: s(6),
  },
  onFile: { flexDirection: 'row', alignItems: 'center', marginTop: s(6) },
  onFileText: {
    ...font(10, '700', { color: palette.green }),
    marginLeft: s(5),
  },

  strip: { marginTop: s(8) },
  stripContent: { paddingRight: s(2) },
  thumb: {
    width: THUMB,
    height: THUMB,
    marginRight: s(8),
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surfaceAlt,
    overflow: 'hidden',
  },
  thumbFailed: { borderWidth: s(2), borderColor: palette.red },
  thumbImage: { width: '100%', height: '100%' },
  thumbVeil: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: alpha.navy25,
  },
  thumbDone: {
    position: 'absolute',
    right: s(3),
    bottom: s(3),
    width: s(16),
    height: s(16),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.green,
  },
  thumbFailTag: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingVertical: s(2),
    alignItems: 'center',
    backgroundColor: alpha.red90,
  },
  thumbFailText: font(7, '800', { color: palette.white, letterSpacing: 0.6 }),
  // Inside the corner, not hanging off it — the strip would clip it.
  thumbRemove: {
    position: 'absolute',
    top: s(3),
    right: s(3),
    width: s(18),
    height: s(18),
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,26,51,0.72)',
  },
  notice: { marginTop: s(8) },
});

export const PickupDocuments = memo(PickupDocumentsComponent);
PickupDocuments.displayName = 'PickupDocuments';
