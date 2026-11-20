/**
 * One report on the phone, as the web report screen shows it
 * (`reports/ReportScreen.tsx`):
 *
 *   - every column of the web table is on the card, under its header — the
 *     Trip report's customer, vehicle and delivery date were hidden;
 *   - the search matches every column, a place on the route included;
 *   - fifteen rows a page, "Showing 1–15 of 20", and Next / Previous — the
 *     whole report used to render at once in one scroll view.
 */
const mockTable = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
  useRoute: () => ({ params: { kind: 'trips', title: 'Trip Report' } }),
  useFocusEffect: () => undefined,
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@services/report.service', () => ({
  reportService: { table: (...a: unknown[]) => mockTable(...a) },
}));
jest.mock('@services/tripReport.service', () => ({
  exportReportTableExcel: jest.fn(),
  exportReportTablePdf: jest.fn(),
  exportTripDocumentByRef: jest.fn(),
}));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  const Pass = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  return {
    ALL_TIME: { preset: 'all' },
    AppHeader: ({ title, subtitle }: { title: string; subtitle?: string }) =>
      h(RN.Text, null, `${title} / ${subtitle ?? ''}`),
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: label }, h(RN.Text, null, label)),
    Card: Pass,
    Content: Pass,
    DateFilter: () => null,
    Footer: Pass,
    Icon: () => null,
    ListState: () => null,
    Screen: Pass,
  };
});

import React from 'react';
import { Text, TextInput } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { ReportViewScreen } from '../src/screens/ReportViewScreen';

const trip = (n: number, drop = 'Hyderabad') => ({
  reference: `SMT${n}`,
  deliveredAt: '2026-10-10T08:00:00.000Z',
  booking: {
    pickupPlace: 'Rajahmundry',
    dropPlace: drop,
    fareEstimate: 1000 * n,
    customer: { company: `Customer ${n}` },
  },
  vehicle: { registration: `AP39TA45${String(n).padStart(2, '0')}` },
  driver: { user: { name: `Driver ${n}` } },
});

async function render(rows: unknown[]) {
  mockTable.mockResolvedValue(rows);
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<ReportViewScreen />);
  });
  await act(async () => {});
  return root;
}
const texts = (root: TestRenderer.ReactTestRenderer) =>
  root.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
const press = async (root: TestRenderer.ReactTestRenderer, label: string) => {
  const target = root.root.findAll(
    node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function',
  )[0];
  await act(async () => {
    target.props.onPress();
  });
};

beforeEach(() => mockTable.mockReset());

it('shows every web column on the card, under its header', async () => {
  const root = await render([trip(1)]);
  const text = texts(root);
  for (const header of ['CUSTOMER', 'VEHICLE', 'ROUTE', 'DRIVER', 'DELIVERED']) {
    expect(text).toContain(header);
  }
  expect(text).toContain('Customer 1');
  expect(text).toContain('AP39TA4501');
  expect(text).toContain('Rajahmundry → Hyderabad');
  expect(text).toContain('10 Oct 2026');
  expect(text).toContain('#SMT1');
  expect(text).toContain('₹1,000');
});

it('pages fifteen at a time, with the web table’s caption', async () => {
  const root = await render(Array.from({ length: 20 }, (_, i) => trip(i + 1)));
  let text = texts(root);
  expect(text).toContain('Showing 1–15 of 20');
  expect(text).toContain('#SMT15');
  expect(text).not.toContain('#SMT16');
  expect(text).toContain('1 / 2');

  await press(root, 'Next page');
  text = texts(root);
  expect(text).toContain('Showing 16–20 of 20');
  expect(text).toContain('#SMT16');
  expect(text).not.toContain('#SMT1');

  await press(root, 'Previous page');
  expect(texts(root)).toContain('Showing 1–15 of 20');
});

it('searches the route’s places too, and back to the first page with the count filtered out', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => trip(i + 1, i % 4 === 0 ? 'Vizag' : 'Hyderabad'));
  const root = await render(rows);
  await press(root, 'Next page');
  const search = root.root.find(
    node => node.type === TextInput && node.props.accessibilityLabel === 'Search Trip Report',
  );
  await act(async () => {
    search.props.onChangeText('vizag');
  });
  const text = texts(root);
  expect(text).toContain('Showing 1–5 of 5 (15 filtered out)');
  expect(text).toContain('#SMT1');
  expect(text).not.toContain('#SMT2');
});
