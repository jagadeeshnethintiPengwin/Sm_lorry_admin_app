import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@components/modals/BottomSheet';
import { Button } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import { IconWell } from '@components/common/IconWell';
import { Input } from '@components/inputs/Input';
import { customerAccessService } from '@services/accountAccess.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  DELETE_WORD,
  REMOVED_SUMMARY,
  deleteConfirmed,
  deletionView,
  keptSummary,
  type CustomerDeletionPreview,
} from '@utils/accountAccess';

/**
 * Deleting a customer — the web panel's dialog on the phone.
 *
 * It first reads what deleting would do (`GET customers/:id/deletion`), and
 * says it before anything is removed:
 *
 *   refused  — what stops it (amber, one line each) and only Close;
 *   erase    — never booked: the account and its login are erased outright;
 *   keep     — the person goes (login, contact name, e-mail, photo — their
 *              number is freed), the records stay (bookings, trips, payments
 *              and invoices — GST law).
 *
 * "This cannot be undone", and Delete customer only lights once DELETE is
 * typed. The API applies the same rules, so the sheet never promises what the
 * server refuses — and if it refuses anyway, its words stay on the sheet.
 */
export type DeleteCustomerSheetProps = {
  visible: boolean;
  customerId: string;
  /** Named until the preview names it itself. */
  company: string;
  /** Already blocked — then "block instead" is not suggested. */
  blocked: boolean;
  onClose: () => void;
  /** Deleted; the screen leaves the profile. */
  onDeleted: (company: string) => void;
};

const DeleteCustomerSheetComponent: React.FC<DeleteCustomerSheetProps> = ({
  visible,
  customerId,
  company,
  blocked,
  onClose,
  onDeleted,
}) => {
  const [preview, setPreview] = useState<CustomerDeletionPreview | null>(null);
  const [checkFailure, setCheckFailure] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /** Only the latest check may answer — an earlier opening's reply is dropped. */
  const ask = useRef(0);

  useEffect(() => {
    if (!visible) {
      return;
    }
    ask.current += 1;
    const mine = ask.current;
    setPreview(null);
    setCheckFailure(null);
    setTyped('');
    setFailure(null);
    customerAccessService
      .deletion(customerId)
      .then(result => {
        if (ask.current === mine) {
          setPreview(result);
        }
      })
      .catch((error: unknown) => {
        if (ask.current === mine) {
          setCheckFailure(
            error instanceof Error && error.message
              ? error.message
              : 'Could not check this account. Try again.',
          );
        }
      });
    return () => {
      // A closed sheet's late reply changes nothing.
      ask.current += 1;
    };
  }, [visible, customerId]);

  const view = deletionView(preview, checkFailure !== null);
  const name = preview?.company || company || 'This customer';
  const ready = deleteConfirmed(typed);

  const close = useCallback(() => {
    if (!busy) {
      onClose();
    }
  }, [busy, onClose]);

  const confirm = useCallback(async () => {
    if (busy || !preview?.canDelete || !deleteConfirmed(typed)) {
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await customerAccessService.remove(customerId);
      setBusy(false);
      onDeleted(name);
    } catch (error) {
      setFailure(
        error instanceof Error && error.message
          ? error.message
          : 'Could not delete the customer. Try again.',
      );
      setBusy(false);
    }
  }, [busy, customerId, name, onDeleted, preview, typed]);

  const canDelete = view === 'erase' || view === 'keep';

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      dismissOnBackdropPress={!busy}
      paddingTop={12}
      paddingBottom={12}
      scrollable
    >
      <View style={styles.head}>
        <IconWell
          icon={view === 'refused' ? 'alert-triangle' : 'trash-2'}
          size={36}
          iconSize={17}
          backgroundColor={view === 'refused' ? palette.goldTint : palette.redTint}
          color={view === 'refused' ? palette.goldDark : palette.red}
          borderRadius={radius.lg}
        />
        <Text style={styles.title} numberOfLines={1}>
          Delete customer?
        </Text>
      </View>

      {checkFailure ? (
        <View style={styles.failure} accessibilityLiveRegion="polite">
          <Icon name="alert-circle" size={12} color={palette.red} />
          <Text style={styles.failureText}>{checkFailure}</Text>
        </View>
      ) : null}

      {view === 'loading' ? (
        <View style={styles.checking}>
          <ActivityIndicator size="small" color={palette.navy} />
          <Text style={styles.checkingText}>
            Checking what deleting this account would do…
          </Text>
        </View>
      ) : null}

      {view === 'refused' && preview ? (
        <>
          <Text style={styles.leadStrong}>{`${name} can’t be deleted yet.`}</Text>
          {preview.blockers.map(reason => (
            <View key={reason} style={styles.blocker}>
              <Text style={styles.blockerText}>{reason}</Text>
            </View>
          ))}
          {!blocked ? (
            <Text style={styles.muted}>
              To stop them booking meanwhile, block the account instead.
            </Text>
          ) : null}
        </>
      ) : null}

      {view === 'erase' ? (
        <Text style={styles.lead}>
          <Text style={styles.strong}>{name}</Text> has never booked. The account
          and its customer-app login are{' '}
          <Text style={styles.strong}>permanently erased</Text>.
        </Text>
      ) : null}

      {view === 'keep' && preview ? (
        <>
          <Text style={styles.lead}>
            <Text style={styles.strong}>{name}</Text> is removed from your
            customers and signed out of the app for good.
          </Text>
          <View style={styles.columns}>
            <View style={[styles.column, styles.removed, styles.columnSpacer]}>
              <Text style={[styles.columnHead, styles.removedHead]}>REMOVED</Text>
              <Text style={styles.columnText}>{REMOVED_SUMMARY}</Text>
            </View>
            <View style={[styles.column, styles.kept]}>
              <Text style={[styles.columnHead, styles.keptHead]}>KEPT</Text>
              <Text style={styles.columnText}>{keptSummary(preview)}</Text>
            </View>
          </View>
        </>
      ) : null}

      {canDelete ? (
        <>
          <Text style={styles.undone}>This cannot be undone.</Text>
          <Input
            label={`Type ${DELETE_WORD} to confirm`}
            value={typed}
            onChangeText={text => {
              setTyped(text);
              setFailure(null);
            }}
            placeholder={DELETE_WORD}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!busy}
            marginBottom={0}
            returnKeyType="done"
            onSubmitEditing={confirm}
            accessibilityLabel={`Type ${DELETE_WORD} to confirm`}
          />
        </>
      ) : null}

      {failure ? (
        <View style={styles.failure} accessibilityLiveRegion="polite">
          <Icon name="alert-circle" size={12} color={palette.red} />
          <Text style={styles.failureText}>{failure}</Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        <Button
          label={view === 'refused' || view === 'failed' ? 'Close' : 'Keep customer'}
          variant="outline"
          flex={1}
          padding={10}
          fontSize={12}
          borderColor={palette.border}
          disabled={busy}
          onPress={close}
          style={canDelete ? styles.btnGap : null}
        />
        {canDelete ? (
          <Button
            label={busy ? 'Deleting…' : 'Delete customer'}
            variant="red"
            icon="trash-2"
            iconSize={14}
            flex={1.4}
            padding={10}
            fontSize={12}
            gap={5}
            loading={busy}
            disabled={busy || !ready}
            onPress={confirm}
          />
        ) : null}
      </View>
    </BottomSheet>
  );
};

export const DeleteCustomerSheet = memo(DeleteCustomerSheetComponent);
DeleteCustomerSheet.displayName = 'DeleteCustomerSheet';

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: s(10) },
  title: {
    ...font(14, '800', { color: palette.navy }),
    flex: 1,
    minWidth: 0,
    marginLeft: s(10),
  },
  checking: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(14),
  },
  checkingText: {
    ...font(10.5, '700', { color: palette.slate500 }),
    flex: 1,
    marginLeft: s(8),
  },
  lead: font(11, '600', { color: palette.navy, lineHeight: 1.45 }),
  leadStrong: font(11, '800', { color: palette.navy, lineHeight: 1.45 }),
  strong: font(11, '800', { color: palette.navy }),
  muted: {
    ...font(10, '500', { color: palette.slate500, lineHeight: 1.45 }),
    marginTop: s(8),
  },
  blocker: {
    marginTop: s(8),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
    backgroundColor: palette.goldTint,
  },
  blockerText: font(10, '700', { color: palette.goldText, lineHeight: 1.4 }),

  columns: { flexDirection: 'row', marginTop: s(10) },
  column: {
    flex: 1,
    minWidth: 0,
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    borderRadius: radius.md,
  },
  columnSpacer: { marginRight: s(8) },
  removed: { backgroundColor: palette.redTint },
  kept: { backgroundColor: palette.greenTint },
  columnHead: font(8, '800', { letterSpacing: 1 }),
  removedHead: { color: palette.red },
  keptHead: { color: palette.green },
  columnText: {
    ...font(9.5, '600', { color: palette.slate700, lineHeight: 1.4 }),
    marginTop: s(4),
  },

  undone: {
    ...font(10.5, '800', { color: palette.redDark }),
    marginTop: s(12),
    marginBottom: s(8),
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
    ...font(9.5, '700', { color: palette.redDark, lineHeight: 1.4 }),
    flex: 1,
    marginLeft: s(6),
  },
  actions: { flexDirection: 'row', marginTop: s(14) },
  btnGap: { marginRight: s(8) },
});
