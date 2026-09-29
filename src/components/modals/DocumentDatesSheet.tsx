import React, { memo, useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import { IconWell } from '@components/common/IconWell';
import { ValidityChip } from '@components/common/DocumentDates';
import { DateField } from '@components/inputs/DateField';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  carriesExpiry,
  checkDocumentDates,
  dayAfter,
  toDateInput,
  validity,
  type DateErrors,
  type DateLike,
} from '@utils/documentDates';

/**
 * Record or correct the dates printed on one paper — "Issued On" and, for a
 * paper that runs out, "Valid Till".
 *
 * The driver profile's way in: a driver's papers have no upload screen of
 * their own in this app (the vehicle's go through Upload Document), and the
 * office only needs to copy two dates off a scan it has just looked at, not
 * re-file the scan. Saving only the dates never sends a paper back to
 * PENDING — the server resets the review only when the number or the scan
 * changes.
 *
 * Mounted with a `key` of the paper it edits, so opening another always starts
 * from that paper's dates rather than the last one's leftovers.
 */
export type DocumentDatesSheetProps = {
  /** `Driving License` — what the header names. */
  title: string;
  kind: string;
  issuedAt?: DateLike;
  expiresAt?: DateLike;
  onClose: () => void;
  /**
   * Writes the dates (`YYYY-MM-DD`, each only when set). Throws on refusal;
   * the error's message is shown exactly as the server wrote it.
   */
  onSave: (dates: { issuedAt?: string; expiresAt?: string }) => Promise<void>;
};

const DocumentDatesSheetComponent: React.FC<DocumentDatesSheetProps> = ({
  title,
  kind,
  issuedAt,
  expiresAt,
  onClose,
  onSave,
}) => {
  const expiring = carriesExpiry(kind);
  const [issued, setIssued] = useState(() => toDateInput(issuedAt));
  const [expires, setExpires] = useState(() => toDateInput(expiresAt));
  const [errors, setErrors] = useState<DateErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Computed once per mount: the pickers only need "today" to the day.
  const today = useMemo(() => new Date(), []);
  const earliestExpiry = issued ? new Date(dayAfter(issued)) : undefined;

  /* A request in flight cannot be walked away from half-way. */
  const close = useCallback(() => {
    if (!saving) {
      onClose();
    }
  }, [onClose, saving]);

  const save = useCallback(async () => {
    if (saving) {
      return;
    }
    const found: DateErrors = checkDocumentDates({
      issuedAt: issued,
      expiresAt: expiring ? expires : undefined,
    });
    if (expiring && !expires) {
      found.expiresAt = 'Choose the expiry date printed on the document.';
    }
    if (!expiring && !issued) {
      found.issuedAt = 'Choose the issue date printed on the document.';
    }
    setErrors(found);
    setFailure(null);
    if (found.issuedAt || found.expiresAt) {
      return;
    }

    setSaving(true);
    try {
      await onSave({
        ...(issued ? { issuedAt: issued } : {}),
        ...(expiring && expires ? { expiresAt: expires } : {}),
      });
      onClose();
    } catch (error) {
      setFailure(
        error instanceof Error && error.message
          ? error.message
          : 'The dates could not be saved. Try again.',
      );
    } finally {
      setSaving(false);
    }
  }, [expires, expiring, issued, onClose, onSave, saving]);

  // What the chip on the profile will say once saved — read as they pick.
  const preview = expiring && expires ? validity(expires, kind) : null;

  return (
    <BottomSheet
      visible
      onClose={close}
      dismissOnBackdropPress={!saving}
      paddingTop={12}
      paddingBottom={12}
    >
      <View style={styles.head}>
        <IconWell
          icon="calendar-days"
          size={36}
          iconSize={17}
          backgroundColor={palette.goldTint}
          color={palette.gold}
          borderRadius={radius.lg}
        />
        <View style={styles.headBody}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.sub}>
            Enter the dates exactly as printed on the document.
          </Text>
        </View>
      </View>

      <View style={styles.row}>
        <View style={[styles.col, expiring ? styles.colGap : null]}>
          <DateField
            label="Issued On"
            required={!expiring}
            value={issued}
            onChange={iso => {
              setIssued(iso);
              setErrors(prev => ({ ...prev, issuedAt: undefined, expiresAt: undefined }));
            }}
            maximumDate={today}
            error={errors.issuedAt}
          />
        </View>
        {expiring ? (
          <View style={styles.col}>
            <DateField
              label="Valid Till"
              required
              value={expires}
              onChange={iso => {
                setExpires(iso);
                setErrors(prev => ({ ...prev, expiresAt: undefined }));
              }}
              minimumDate={earliestExpiry}
              error={errors.expiresAt}
            />
          </View>
        ) : null}
      </View>

      {preview ? (
        <View style={styles.preview}>
          <Text style={styles.previewLabel}>ON SAVE</Text>
          <ValidityChip validity={preview} />
        </View>
      ) : null}

      {failure ? (
        <View style={styles.failure} accessibilityLiveRegion="polite">
          <Icon name="alert-circle" size={12} color={palette.red} />
          <Text style={styles.failureText}>{failure}</Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        <Button
          label="Cancel"
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={saving}
          onPress={close}
          style={styles.cancel}
        />
        <Button
          label={saving ? 'Saving…' : 'Save dates'}
          variant="gold"
          icon="check-circle-2"
          iconSize={14}
          flex={1.6}
          padding={10}
          fontSize={12}
          loading={saving}
          disabled={saving}
          onPress={save}
        />
      </View>
    </BottomSheet>
  );
};

export const DocumentDatesSheet = memo(DocumentDatesSheetComponent);
DocumentDatesSheet.displayName = 'DocumentDatesSheet';

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: s(14) },
  headBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  title: font(14, '800', { color: palette.navy }),
  sub: {
    ...font(9, '500', { color: palette.slate500 }),
    marginTop: s(1),
  },

  row: { flexDirection: 'row', alignItems: 'flex-start' },
  col: { flex: 1, minWidth: 0 },
  colGap: { marginRight: s(10) },

  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(10),
  },
  previewLabel: {
    ...font(8, '800', { color: palette.slate400, letterSpacing: 0.8 }),
    marginRight: s(8),
  },

  failure: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    backgroundColor: palette.redTint,
    borderRadius: radius.md,
  },
  failureText: {
    ...font(9, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },

  actions: { flexDirection: 'row', marginTop: s(14) },
  cancel: { marginRight: s(8) },
});
