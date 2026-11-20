/**
 * Revenue & Payments for one trip: the figures and both lists from the
 * finance read, the web panel's words, and no crash on an answer that leaves
 * a list out or a row without its date or category.
 */
const mockFinance = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
  useRoute: () => ({ params: { tripId: 't1', reference: 'SMT181' } }),
}));
jest.mock('@services/fleet.service', () => ({
  tripService: {
    finance: (...a: unknown[]) => mockFinance(...a),
    addPayment: jest.fn(),
    addExpense: jest.fn(),
  },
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
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/index', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const Pass = ({ children }: { children?: unknown }) =>
    ReactLib.createElement(RN.View, null, children);
  const named: Record<string, unknown> = {
    __esModule: true,
    Screen: Pass,
    Content: Pass,
    Card: Pass,
  };
  const nothing = () => null;
  return new Proxy(named, {
    get: (target, key: string) => (key in target ? target[key] : nothing),
  });
});

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { TripFinanceScreen } from '../src/screens/TripFinanceScreen';

const render = async () => {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<TripFinanceScreen />);
  });
  await act(async () => {
    await Promise.resolve();
  });
  return JSON.stringify(root.toJSON());
};

beforeEach(() => mockFinance.mockReset());

it('lists the payments and expenses under the web panel’s headings', async () => {
  mockFinance.mockResolvedValue({
    revenue: 20000,
    gst: 0,
    received: 5000,
    balance: 15000,
    expenses: 3200,
    net: 16800,
    paymentMethod: null,
    payments: {
      items: [
        { id: 'p1', mode: 'UPI', amount: '5000', reference: 'UTR42', note: null, paidAt: '2026-10-05' },
      ],
      total: 5000,
      count: 1,
      byMode: { UPI: 5000 },
    },
    costs: {
      items: [
        { id: 'e1', category: 'FUEL', amount: '3200', note: 'Diesel', spentAt: '2026-10-05' },
      ],
      total: 3200,
      count: 1,
      byCategory: { FUEL: 3200 },
    },
  });
  const text = await render();
  expect(text).toContain('BALANCE DUE');
  expect(text).toContain('UTR42');
  expect(text).toContain('Diesel');
});

it('draws an answer with no lists, and rows with no date or category, without crashing', async () => {
  mockFinance.mockResolvedValue({
    revenue: 20000,
    received: 0,
    payments: { items: [{ id: 'p1', mode: 'CASH', amount: '100', paidAt: null }] },
    costs: { items: [{ id: 'e1', category: null, amount: '50', spentAt: 'not a date' }] },
  });
  const text = await render();
  expect(text).not.toContain('Invalid Date');
  expect(text).toContain('PAYMENTS RECEIVED · ');

  mockFinance.mockResolvedValue({ revenue: 0 });
  const bare = await render();
  expect(bare).toContain('No payments recorded yet.');
  expect(bare).toContain('No expenses recorded yet — add diesel, oil, toll and the rest.');
});
