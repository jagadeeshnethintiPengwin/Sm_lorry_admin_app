/**
 * The expense ledgers: the categories per owner, the form checked against the
 * DTO before it is sent (no blank note, no future date, no zero), the
 * per-category chips, and the rupee formats the record screens share.
 */
import {
  DRIVER_EXPENSE_CATEGORIES,
  VEHICLE_EXPENSE_CATEGORIES,
  categoriesFor,
  categoryBreakdown,
  categoryLabel,
  emptyExpenseForm,
  expenseBody,
} from '../src/utils/expenses';
import { amountOf, rupees, rupeesShort } from '../src/utils/money';

const TODAY = '2026-09-30';

describe('categories', () => {
  it('follow the owner, as the web panel’s pickers do', () => {
    expect(categoriesFor('vehicle')).toBe(VEHICLE_EXPENSE_CATEGORIES);
    expect(categoriesFor('driver')).toBe(DRIVER_EXPENSE_CATEGORIES);
    expect(VEHICLE_EXPENSE_CATEGORIES).toContain('MAINTENANCE');
    expect(DRIVER_EXPENSE_CATEGORIES).toContain('ADVANCE');
  });

  it('read as words', () => {
    expect(categoryLabel('MAINTENANCE')).toBe('Maintenance');
    expect(categoryLabel('')).toBe('Other');
  });
});

describe('expenseBody', () => {
  const form = { ...emptyExpenseForm('vehicle', TODAY), amount: '4,500', note: '  ' };

  it('builds exactly the DTO’s fields, leaving a blank note out', () => {
    const { body, errors } = expenseBody(form, TODAY);
    expect(errors).toEqual({});
    expect(body).toEqual({ category: 'FUEL', amount: 4500, spentAt: TODAY });
    expect(body).not.toHaveProperty('note');
  });

  it('keeps a real note, trimmed', () => {
    const { body } = expenseBody({ ...form, note: ' Diesel at Anakapalle ' }, TODAY);
    expect(body?.note).toBe('Diesel at Anakapalle');
  });

  it('refuses a zero, a word, or three decimal places', () => {
    expect(expenseBody({ ...form, amount: '0' }, TODAY).errors.amount).toBeTruthy();
    expect(expenseBody({ ...form, amount: 'abc' }, TODAY).errors.amount).toBeTruthy();
    expect(expenseBody({ ...form, amount: '12.345' }, TODAY).errors.amount).toBeTruthy();
    expect(expenseBody({ ...form, amount: '12.50' }, TODAY).body?.amount).toBe(12.5);
  });

  it('refuses a missing or future date', () => {
    expect(expenseBody({ ...form, spentAt: '' }, TODAY).errors.spentAt).toBeTruthy();
    expect(expenseBody({ ...form, spentAt: '2026-10-01' }, TODAY).errors.spentAt).toBe(
      'The date cannot be in the future.',
    );
    expect(expenseBody({ ...form, spentAt: '2026-09-29' }, TODAY).body).toBeDefined();
  });

  it('refuses an over-long note and a missing category', () => {
    expect(expenseBody({ ...form, note: 'x'.repeat(161) }, TODAY).errors.note).toBeTruthy();
    expect(expenseBody({ ...form, category: '' }, TODAY).errors.category).toBeTruthy();
  });
});

describe('categoryBreakdown', () => {
  it('lists each category biggest first', () => {
    expect(categoryBreakdown({ TOLL: 800, FUEL: '4500.00' as unknown as number })).toEqual([
      { category: 'FUEL', label: 'Fuel', amount: 4500 },
      { category: 'TOLL', label: 'Toll', amount: 800 },
    ]);
    expect(categoryBreakdown(null)).toEqual([]);
  });
});

describe('money', () => {
  it('groups the Indian way, in whole rupees', () => {
    expect(rupees(125000)).toBe('₹1,25,000');
    expect(rupees('4500.40')).toBe('₹4,500');
    expect(rupees(null)).toBe('₹0');
  });

  it('shortens for a metric cell', () => {
    expect(rupeesShort(125000)).toBe('₹1.3L');
    expect(rupeesShort(4500)).toBe('₹4.5K');
    expect(rupeesShort(320)).toBe('₹320');
    expect(amountOf('x')).toBe(0);
  });
});
