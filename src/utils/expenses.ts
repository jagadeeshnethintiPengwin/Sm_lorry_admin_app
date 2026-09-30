import { amountOf } from './money';

/**
 * The running-cost ledgers a lorry and a driver carry — what the web panel's
 * Expenses tabs write through `POST vehicles|drivers/:id/expenses`.
 *
 * The categories are the panel's own, spelled as the API stores them (it
 * upper-cases whatever it is sent), so a cost booked from the phone lands in
 * the same bucket as one booked at the desk and the per-category totals agree.
 */

export type ExpenseOwner = 'vehicle' | 'driver';

/** A lorry's costs: what it burns, what it is charged, what it needs. */
export const VEHICLE_EXPENSE_CATEGORIES: readonly string[] = [
  'FUEL',
  'TOLL',
  'MAINTENANCE',
  'INSURANCE',
  'FINE',
  'OTHER',
];

/** A driver's: what the office hands them for a run, and what they paid out. */
export const DRIVER_EXPENSE_CATEGORIES: readonly string[] = [
  'ALLOWANCE',
  'ADVANCE',
  'FUEL',
  'FOOD',
  'TOLL',
  'FINE',
  'OTHER',
];

export const categoriesFor = (owner: ExpenseOwner): readonly string[] =>
  owner === 'vehicle' ? VEHICLE_EXPENSE_CATEGORIES : DRIVER_EXPENSE_CATEGORIES;

/** `MAINTENANCE` → `Maintenance`, the way the panel's picker reads. */
export const categoryLabel = (category: string): string => {
  const raw = String(category ?? '').trim();
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase() : 'Other';
};

/** One cost as the ledger returns it — `amount` is a fixed-point string. */
export type Expense = {
  id: string;
  category: string;
  amount: string | number;
  note: string | null;
  spentAt: string;
};

export type ExpenseLedger = {
  items: Expense[];
  total: number;
  count: number;
  byCategory: Record<string, number>;
};

/** What the form holds while a cost is typed in. */
export type ExpenseForm = {
  category: string;
  amount: string;
  /** `YYYY-MM-DD`, the day the money was spent. */
  spentAt: string;
  note: string;
};

/** Exactly what `CreateVehicleExpenseDto` / `CreateDriverExpenseDto` declare. */
export type NewExpense = {
  category: string;
  amount: number;
  spentAt: string;
  note?: string;
};

export type ExpenseErrors = Partial<Record<keyof ExpenseForm, string>>;

/** The ceiling the DTO enforces (`@Max(100_000_000)`). */
export const EXPENSE_MAX = 100_000_000;
/** The note's ceiling (`@Length(1, 160)`). */
export const EXPENSE_NOTE_MAX = 160;

export const emptyExpenseForm = (owner: ExpenseOwner, today: string): ExpenseForm => ({
  category: categoriesFor(owner)[0],
  amount: '',
  spentAt: today,
  note: '',
});

/**
 * Checks the form against the DTO's rules and builds the body to send.
 *
 * The API is strict (`forbidNonWhitelisted`, and `@IsOptional` does not skip
 * an empty string), so the note is left out entirely when it is blank rather
 * than sent as `''`, which `@Length(1, 160)` would refuse. A spend dated in
 * the future is refused here too: nobody books tomorrow's diesel, and a typo
 * in the year would otherwise sit at the top of the ledger for months.
 */
export function expenseBody(
  form: ExpenseForm,
  today: string,
): { body?: NewExpense; errors: ExpenseErrors } {
  const errors: ExpenseErrors = {};
  const category = form.category.trim().toUpperCase();
  if (category.length < 2 || category.length > 30) {
    errors.category = 'Choose a category.';
  }

  const typed = form.amount.replace(/[,\s₹]/g, '');
  const amount = Number(typed);
  if (!typed || !Number.isFinite(amount) || amount <= 0) {
    errors.amount = 'Enter an amount above zero.';
  } else if (amount > EXPENSE_MAX) {
    errors.amount = 'That amount is too large.';
  } else if (!/^\d+(\.\d{1,2})?$/.test(typed)) {
    errors.amount = 'Use rupees and at most two decimal places.';
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.spentAt)) {
    errors.spentAt = 'Choose the date it was spent.';
  } else if (form.spentAt > today) {
    errors.spentAt = 'The date cannot be in the future.';
  }

  const note = form.note.trim();
  if (note.length > EXPENSE_NOTE_MAX) {
    errors.note = `Keep the note under ${EXPENSE_NOTE_MAX} characters.`;
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }
  return {
    errors,
    body: {
      category,
      amount,
      spentAt: form.spentAt,
      ...(note ? { note } : {}),
    },
  };
}

/** The per-category totals, biggest first — the chips over the ledger. */
export function categoryBreakdown(
  byCategory: Record<string, number> | null | undefined,
): Array<{ category: string; label: string; amount: number }> {
  return Object.entries(byCategory ?? {})
    .map(([category, amount]) => ({
      category,
      label: categoryLabel(category),
      amount: amountOf(amount),
    }))
    .sort((a, b) => b.amount - a.amount);
}

/** A ledger that is never null, for a screen that has not heard back yet. */
export const EMPTY_LEDGER: ExpenseLedger = {
  items: [],
  total: 0,
  count: 0,
  byCategory: {},
};
