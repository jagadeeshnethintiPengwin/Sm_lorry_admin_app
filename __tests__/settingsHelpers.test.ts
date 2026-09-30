/**
 * Small settings helpers: the idle-halt stepper (held inside the range the GPS
 * poller clamps to), the report figures, the export's sheet names, and the
 * text an owner shares with a new admin.
 */
import {
  HALT_DEFAULT,
  haltLabel,
  haltProblem,
  stepHalt,
  storedHaltMinutes,
} from '../src/utils/haltMinutes';
import {
  monthBars,
  rankedWidths,
  rupeesShort,
  shareOf,
  volumeBars,
} from '../src/utils/financialYear';
import { sheetNames } from '../src/utils/exportAll';
import { handoverMessage } from '../src/utils/staffHandover';

describe('idle halt minutes', () => {
  it('reads what is stored, defaulting and clamping as the poller does', () => {
    expect(storedHaltMinutes(undefined)).toBe(HALT_DEFAULT);
    expect(storedHaltMinutes('45')).toBe(45);
    expect(storedHaltMinutes(1)).toBe(5);
    expect(storedHaltMinutes(999)).toBe(240);
  });

  it('steps in fives inside 5–240', () => {
    expect(stepHalt(30, 1)).toBe(35);
    expect(stepHalt(5, -1)).toBe(5);
    expect(stepHalt(240, 1)).toBe(240);
  });

  it('refuses what the panel refuses', () => {
    expect(haltProblem('')).not.toBeNull();
    expect(haltProblem('4')).toMatch(/between 5 and 240/);
    expect(haltProblem('12.5')).not.toBeNull();
    expect(haltProblem('90')).toBeNull();
  });

  it('reads a duration the way people say it', () => {
    expect(haltLabel(45)).toBe('45 min');
    expect(haltLabel(120)).toBe('2 h');
    expect(haltLabel(90)).toBe('1 h 30 min');
  });
});

describe('report figures', () => {
  it('writes money in lakh and crore', () => {
    expect(rupeesShort(950)).toBe('₹950');
    expect(rupeesShort(45_000)).toBe('₹45.0K');
    expect(rupeesShort(120_000)).toBe('₹1.20L');
    expect(rupeesShort(21_000_000)).toBe('₹2.10Cr');
    expect(rupeesShort(-150_000)).toBe('-₹1.50L');
  });

  it('never divides by zero', () => {
    expect(shareOf(5, 0)).toBe(0);
    expect(shareOf(Number.NaN, 10)).toBe(0);
    expect(shareOf(5, 10)).toBe(50);
  });

  it('draws both bars of every month on one scale', () => {
    const bars = monthBars([
      {
        key: 'a',
        label: 'Apr',
        revenue: 100,
        expenses: 50,
        profit: 50,
        completed: 1,
        cancelled: 0,
      },
      {
        key: 'b',
        label: 'May',
        revenue: 200,
        expenses: 0,
        profit: 200,
        completed: 2,
        cancelled: 0,
      },
    ]);
    expect(bars[0]).toMatchObject({ revenue: 50, expenses: 25 });
    expect(bars[1]).toMatchObject({ revenue: 100, expenses: 0 });
  });

  it('ranks against the biggest entry', () => {
    const rows = rankedWidths([{ v: 10 }, { v: 5 }], r => r.v);
    expect(rows.map(r => r.width)).toEqual([100, 50]);
  });

  it('sums a month’s trips and names the span', () => {
    const { bars, period } = volumeBars([
      { month: '2026-04', label: 'Apr', completed: 2, cancelled: 1, active: 1 },
      { month: '2026-05', label: 'May', completed: 0, cancelled: 0, active: 0 },
    ]);
    expect(bars.map(b => [b.total, b.height])).toEqual([
      [4, 100],
      [0, 0],
    ]);
    expect(period).toBe('Apr – May');
    expect(volumeBars([]).period).toBe('Last 6 months');
  });
});

describe('sheetNames', () => {
  it('cleans, cuts and numbers names Excel would refuse', () => {
    expect(sheetNames(['Trip Report', 'A/B: [x]', 'trip report', ''])).toEqual([
      'Trip Report',
      'A B   x',
      'trip report (2)',
      'Report',
    ]);
    expect(sheetNames(['x'.repeat(40)])[0]).toHaveLength(31);
  });
});

describe('handoverMessage', () => {
  it('carries the name, email, mobile and password to hand over', () => {
    const text = handoverMessage({
      name: 'Lakshmi',
      email: 'lakshmi@smt.in',
      mobile: '+919704563679',
      password: 'Kq7mZ28pXa',
    });
    expect(text).toContain('Welcome to SMT admin, Lakshmi.');
    expect(text).toContain('Email: lakshmi@smt.in');
    expect(text).toContain('Mobile: +91 97045 63679');
    expect(text).toContain('Starting password: Kq7mZ28pXa');
  });

  it('words a reset as one, and leaves out what it does not have', () => {
    const text = handoverMessage({
      name: 'Ravi',
      password: 'x1y2z3w4',
      reset: true,
    });
    expect(text).toContain('has been reset');
    expect(text).toContain('New password: x1y2z3w4');
    expect(text).not.toContain('Email:');
  });
});
