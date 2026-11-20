/**
 * Expenses — a ledger that failed to load is an error, not an empty ledger.
 * The card and "No expenses yet" used to draw under the error, claiming ₹0.
 */
const mockLedger = jest.fn();

jest.mock('@services/fleetRecords.service', () => ({
  expenseService: {
    ledger: (...a: unknown[]) => mockLedger(...a),
    add: jest.fn(),
  },
}));
jest.mock('@components/fleet/ExpenseSheet', () => ({ ExpenseSheet: () => null }));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
  useRoute: () => ({ params: { owner: 'vehicle', id: 'v1', label: 'AP31XX1234' } }),
}));
jest.mock('@hooks/useApi', () => {
  const ReactLib = require('react');
  return {
    useApi: (fetcher: () => Promise<unknown>, deps: unknown[]) => {
      const [state, setState] = ReactLib.useState({ data: null, loading: true, error: null });
      ReactLib.useEffect(() => {
        let live = true;
        fetcher().then(
          (data: unknown) => live && setState({ data, loading: false, error: null }),
          (e: Error) => live && setState({ data: null, loading: false, error: e.message }),
        );
        return () => {
          live = false;
        };
      }, deps);
      return { ...state, refreshing: false, refetch: jest.fn() };
    },
  };
});
jest.mock('@components/index', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const Pass = ({ children }: { children?: unknown }) =>
    ReactLib.createElement(RN.View, null, children);
  const Nothing = () => null;
  return {
    AppHeader: Nothing,
    Button: Nothing,
    Card: Pass,
    Content: Pass,
    Footer: Pass,
    IconWell: Nothing,
    // Says which state it was asked to draw, so the test can read it.
    ListState: ({ error }: { error?: string | null }) =>
      error ? ReactLib.createElement(RN.Text, null, `ERROR:${error}`) : null,
    Screen: Pass,
    Toast: Nothing,
  };
});

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { FleetExpensesScreen } from '../src/screens/FleetExpensesScreen';

const render = async () => {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<FleetExpensesScreen />);
  });
  await act(async () => {
    await Promise.resolve();
  });
  return JSON.stringify(root.toJSON());
};

it('shows the failure alone, without an empty ₹0 ledger under it', async () => {
  mockLedger.mockRejectedValue(new Error('Network Error'));
  const text = await render();
  expect(text).toContain('ERROR:Network Error');
  expect(text).not.toContain('No expenses yet');
  expect(text).not.toContain('TOTAL SPENT');
});

it('draws the ledger once it has loaded', async () => {
  mockLedger.mockResolvedValue({ items: [], total: 0, count: 0, byCategory: {} });
  const text = await render();
  expect(text).toContain('TOTAL SPENT');
  expect(text).toContain('No expenses yet');
});

it('survives a ledger reply without its list', async () => {
  mockLedger.mockResolvedValue({ total: 1200 });
  const text = await render();
  expect(text).toContain('TOTAL SPENT');
  expect(text).toContain('No expenses yet');
});
