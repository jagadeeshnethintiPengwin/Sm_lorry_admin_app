/**
 * Reports — the financial-year picker never shows one year's figures under
 * another year's name:
 *
 *   - picking a year hides the last year's figures until the new answer
 *     lands, with the picker already on the year asked for;
 *   - a year that fails to load shows the error, not the previous year's
 *     figures beneath it;
 *   - no headline tiles (₹0 revenue, 0 trips) are drawn before there is an
 *     answer, and a thin answer with no `kpis` does not crash the screen.
 */
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockFinancialYear = jest.fn();
const mockTripsPerMonth = jest.fn();
const mockTopCustomers = jest.fn();
const mockSelect: { props: Record<string, any> | null } = { props: null };

jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return {
    useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@services/report.service', () => ({
  reportService: {
    financialYear: (...a: unknown[]) => mockFinancialYear(...a),
    tripsPerMonth: (...a: unknown[]) => mockTripsPerMonth(...a),
    topCustomers: (...a: unknown[]) => mockTopCustomers(...a),
  },
}));
jest.mock('@services/reportExport.service', () => ({ exportAllReports: jest.fn() }));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  const Pass = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  return {
    AppHeader: ({ title, subtitle }: { title: string; subtitle?: string }) =>
      h(RN.Text, null, `${title} / ${subtitle ?? ''}`),
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityRole: 'button' }, h(RN.Text, null, label)),
    Card: Pass,
    Content: Pass,
    Screen: Pass,
    Icon: () => null,
    ListState: ({ loading, error }: { loading?: boolean; error?: string | null }) =>
      loading ? h(RN.Text, null, 'LOADING') : error ? h(RN.Text, null, `Could not load: ${error}`) : null,
    Select: (props: Record<string, any>) => {
      mockSelect.props = props;
      return h(RN.Text, null, `FY ${props.value}`);
    },
  };
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { ReportsScreen } from '../src/screens/ReportsScreen';

const FYS = [
  { startYear: 2026, label: 'FY 2026-27' },
  { startYear: 2025, label: 'FY 2025-26' },
];
const year = (startYear: number, revenue: number) => ({
  fy: { startYear, label: `FY ${startYear}-${String(startYear + 1).slice(2)}`, from: '', to: '' },
  availableFYs: FYS,
  kpis: {
    totalRevenue: revenue,
    totalExpenses: 0,
    netProfit: revenue,
    marginPct: 100,
    tripsCompleted: 3,
    tripsCancelled: 0,
    totalTrips: 3,
    bookings: 3,
    activeCustomers: 2,
    avgFare: 0,
    totalDistanceKm: 0,
  },
  months: [],
  topCustomers: [],
  expenseByCategory: [],
});

const textOf = (node: ReactTestInstance): string =>
  node.children.map(child => (typeof child === 'string' ? child : textOf(child))).join('');
const screenText = (root: ReactTestInstance) =>
  root
    .findAll(node => node.type === Text)
    .map(textOf)
    .join(' | ');

async function renderScreen() {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<ReportsScreen />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
}

beforeEach(() => {
  [mockNavigate, mockGoBack, mockFinancialYear, mockTripsPerMonth, mockTopCustomers].forEach(fn =>
    fn.mockReset(),
  );
  mockSelect.props = null;
  mockTripsPerMonth.mockResolvedValue([]);
  mockTopCustomers.mockResolvedValue([]);
});

describe('Reports — the financial year', () => {
  it('hides the last year’s figures while another year loads', async () => {
    mockFinancialYear.mockResolvedValueOnce(year(2026, 450000));
    const root = await renderScreen();
    expect(screenText(root)).toContain('₹4.50L');
    expect(screenText(root)).toContain('FY 2026');

    let answer: (value: unknown) => void = () => undefined;
    mockFinancialYear.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
    await act(async () => {
      mockSelect.props?.onChange('2025');
    });
    expect(mockFinancialYear).toHaveBeenLastCalledWith(2025);
    const pending = screenText(root);
    expect(pending).toContain('LOADING');
    expect(pending).toContain('FY 2025');
    expect(pending).not.toContain('₹4.50L');

    await act(async () => {
      answer(year(2025, 120000));
    });
    const done = screenText(root);
    expect(done).not.toContain('LOADING');
    expect(done).toContain('₹1.20L');
  });

  it('a year that fails shows the error, not the previous year beneath it', async () => {
    mockFinancialYear.mockResolvedValueOnce(year(2026, 450000));
    const root = await renderScreen();
    mockFinancialYear.mockRejectedValueOnce(new Error('Network Error'));
    await act(async () => {
      mockSelect.props?.onChange('2025');
    });
    const text = screenText(root);
    expect(text).toContain('Could not load: Network Error');
    expect(text).not.toContain('₹4.50L');
    // The picker keeps its years, so another can be chosen.
    expect(mockSelect.props?.options).toHaveLength(2);
  });

  it('draws no ₹0 tiles before an answer, and survives one with no kpis', async () => {
    mockFinancialYear.mockRejectedValueOnce(new Error('Timed out'));
    const failed = await renderScreen();
    expect(screenText(failed)).not.toContain('REVENUE');

    mockFinancialYear.mockResolvedValueOnce({ fy: { startYear: 2026, label: 'FY 2026-27' } });
    const thin = await renderScreen();
    expect(screenText(thin)).toContain('REVENUE');
    expect(screenText(thin)).toContain('₹0');
  });
});
