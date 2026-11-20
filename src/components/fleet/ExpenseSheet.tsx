import React, { memo, useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BottomSheet } from '@components/modals/BottomSheet';
import { Button, Chip } from '@components/buttons/Button';
import { Icon } from '@components/common/Icon';
import { IconWell } from '@components/common/IconWell';
import { FieldError, FieldLabel, Input } from '@components/inputs/Input';
import { DateField } from '@components/inputs/DateField';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';
import {
  EXPENSE_NOTE_MAX,
  categoriesFor,
  categoryLabel,
  emptyExpenseForm,
  expenseBody,
  type ExpenseErrors,
  type ExpenseForm,
  type ExpenseOwner,
  type NewExpense,
} from '@utils/expenses';
import { todayInput } from '@utils/trail';

/**
 * Book a cost against a lorry or a driver — the web panel's "Add expense"
 * dialog, as a sheet.
 *
 * The categories follow the owner: a lorry's fuel, tolls and repairs; a
 * driver's allowances and advances. They are chips rather than a dropdown —
 * six or seven words fit on two lines, and a dropdown here would open a second
 * modal over the sheet's own. The form is checked against the DTO before
 * it is sent (see `expenseBody`), and a refusal the server still makes is
 * shown as the server wrote it. Mounted only while open, so every opening
 * starts from a blank form dated today.
 */
export type ExpenseSheetProps = {
  owner: ExpenseOwner;
  /** `AP31XX1234` / `Ramesh Kumar` — whose ledger this lands in. */
  subject: string;
  onClose: () => void;
  /** Sends the body; throws on refusal. */
  onSubmit: (body: NewExpense) => Promise<void>;
};

const ExpenseSheetComponent: React.FC<ExpenseSheetProps> = ({
  owner,
  subject,
  onClose,
  onSubmit,
}) => {
  const today = useMemo(() => todayInput(), []);
  const [form, setForm] = useState<ExpenseForm>(() => emptyExpenseForm(owner, today));
  const [errors, setErrors] = useState<ExpenseErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const categories = useMemo(() => categoriesFor(owner), [owner]);

  const set = useCallback(
    <K extends keyof ExpenseForm>(key: K) =>
      (value: ExpenseForm[K]) => {
        setForm(prev => ({ ...prev, [key]: value }));
        setErrors(prev => ({ ...prev, [key]: undefined }));
      },
    [],
  );

  const close = useCallback(() => {
    if (!saving) {
      onClose();
    }
  }, [onClose, saving]);

  const save = useCallback(async () => {
    if (saving) {
      return;
    }
    const { body, errors: found } = expenseBody(form, today);
    setErrors(found);
    setFailure(null);
    if (!body) {
      return;
    }
    setSaving(true);
    try {
      await onSubmit(body);
      onClose();
    } catch (error) {
      setFailure(
        error instanceof Error && error.message
          ? error.message
          : 'The expense could not be saved. Try again.',
      );
    } finally {
      setSaving(false);
    }
  }, [form, onClose, onSubmit, saving, today]);

  /*
   * `scrollable`: two lines of category chips, Amount and Date, and the note.
   * Lifted whole above the keyboard, the heading and chips went off the top
   * of a small phone with no way back to them while typing — the scrolling
   * body keeps the field being typed into in view and the rest a scroll away.
   */
  return (
    <BottomSheet
      visible
      onClose={close}
      dismissOnBackdropPress={!saving}
      paddingTop={12}
      paddingBottom={12}
      scrollable
    >
      <View style={styles.head}>
        <IconWell
          icon="receipt"
          size={36}
          iconSize={17}
          backgroundColor={palette.goldTint}
          color={palette.gold}
          borderRadius={radius.lg}
        />
        <View style={styles.headBody}>
          <Text style={styles.title}>Add expense</Text>
          <Text style={styles.sub} numberOfLines={1}>
            {subject} · booked against this {owner === 'vehicle' ? 'lorry' : 'driver'}
          </Text>
        </View>
      </View>

      <FieldLabel required>Category</FieldLabel>
      <View style={styles.chips}>
        {categories.map(category => (
          <Chip
            key={category}
            label={categoryLabel(category)}
            selected={form.category === category}
            onPress={() => set('category')(category)}
            style={styles.chip}
          />
        ))}
      </View>
      <FieldError>{errors.category}</FieldError>

      <View style={styles.row}>
        <View style={[styles.col, styles.colGap]}>
          <Input
            label="Amount (₹)"
            required
            value={form.amount}
            onChangeText={set('amount')}
            placeholder="4500"
            keyboardType="decimal-pad"
            marginBottom={10}
            error={errors.amount}
            accessibilityLabel="Amount in rupees"
          />
        </View>
        <View style={styles.col}>
          <DateField
            label="Date"
            required
            value={form.spentAt}
            onChange={set('spentAt')}
            maximumDate={new Date()}
            marginBottom={10}
            error={errors.spentAt}
          />
        </View>
      </View>

      <Input
        label="Note"
        labelNote="(optional)"
        value={form.note}
        onChangeText={set('note')}
        placeholder={owner === 'vehicle' ? 'e.g. Diesel at Anakapalle' : 'e.g. Trip allowance to Vizag'}
        maxLength={EXPENSE_NOTE_MAX}
        marginBottom={0}
        error={errors.note}
      />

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
          label={saving ? 'Saving…' : 'Add expense'}
          variant="gold"
          icon="plus"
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

export const ExpenseSheet = memo(ExpenseSheetComponent);
ExpenseSheet.displayName = 'ExpenseSheet';

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: s(14) },
  headBody: { flex: 1, minWidth: 0, marginLeft: s(10) },
  title: font(14, '800', { color: palette.navy }),
  sub: { ...font(9, '500', { color: palette.slate500 }), marginTop: s(1) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: s(2) },
  chip: { marginRight: s(6), marginBottom: s(6) },
  row: { flexDirection: 'row', alignItems: 'flex-start', marginTop: s(6) },
  col: { flex: 1, minWidth: 0 },
  colGap: { marginRight: s(10) },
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
