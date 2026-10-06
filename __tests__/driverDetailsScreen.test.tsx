/**
 * The driver profile's Block / Unblock, in place of Delete — as the web panel
 * runs it: Block only off a trip (the API's `liveTrip` when it sends one, the
 * ON_TRIP status before that) and simply absent on one, with no note; Unblock
 * always, and a blocked driver shows a BLOCKED badge and a red banner.
 */
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockGetDriver = jest.fn();
const mockLive = jest.fn();
const mockSheet: { props: Record<string, any> | null } = { props: null };

jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return {
    useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
    useRoute: () => ({ params: { driverId: 'd1' } }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
jest.mock('react-native-linear-gradient', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return ({ children }: { children?: unknown }) => ReactLib.createElement(RN.View, null, children);
});
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@services/fleet.service', () => ({
  driverService: {
    get: (...a: unknown[]) => mockGetDriver(...a),
  },
  tripService: { live: (...a: unknown[]) => mockLive(...a) },
  vehicleService: { get: jest.fn().mockResolvedValue(null) },
}));
jest.mock('@services/fleetRecords.service', () => ({
  recordService: { tripHistory: jest.fn().mockResolvedValue({ items: [], meta: {} }) },
  expenseService: { ledger: jest.fn().mockResolvedValue({ total: 0 }) },
}));
jest.mock('@utils/mediaUrl', () => ({ isImageDoc: () => true }));
jest.mock('@utils/openExternalUrl', () => ({ openExternalUrl: jest.fn() }));
jest.mock('@components/accounts/BlockAccountSheet', () => ({
  BlockAccountSheet: (props: Record<string, any>) => {
    mockSheet.props = props;
    return null;
  },
}));
jest.mock('@components/fleet/LastLocationCard', () => ({ LastLocationCard: () => null }));
jest.mock('@components/fleet/RecordPanel', () => ({ MetricGrid: () => null, RecordLink: () => null }));
jest.mock('@components/fleet/RejectReasonSheet', () => ({ RejectReasonSheet: () => null }));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  const Pass = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  const Nothing = () => null;
  return {
    AppHeader: ({ title }: { title: string }) => h(RN.Text, null, title),
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityRole: 'button' }, h(RN.Text, null, label)),
    Card: Pass,
    Content: Pass,
    Screen: Pass,
    ConfirmDialog: Nothing,
    DocumentDates: Nothing,
    DocumentDatesSheet: Nothing,
    DocumentFileButton: Nothing,
    DocumentNotice: Nothing,
    DocumentUploadSheet: Nothing,
    DriverGeoMap: Nothing,
    Icon: Nothing,
    IconWell: Nothing,
    ImageViewerModal: Nothing,
    PaperList: Nothing,
    RadialGlow: Nothing,
    Select: Nothing,
    Toast: ({ message }: { message: string | null }) =>
      message ? h(RN.Text, null, `TOAST: ${message}`) : null,
  };
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { DriverDetailsScreen } from '../src/screens/DriverDetailsScreen';

const DRIVER = {
  id: 'd1',
  status: 'ONLINE',
  user: { name: 'Ramesh Kumar', mobile: '9876543210', active: true },
  documents: [],
};

const textOf = (node: ReactTestInstance): string =>
  node.children.map(child => (typeof child === 'string' ? child : textOf(child))).join('');
const screenText = (root: ReactTestInstance) =>
  root
    .findAll(node => node.type === Text)
    .map(textOf)
    .join(' | ');
const buttons = (root: ReactTestInstance, label: string) =>
  root.findAll(
    node =>
      node.props.accessibilityRole === 'button' &&
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.type === Text && textOf(child) === label).length > 0,
  );

async function renderScreen(driver: Record<string, unknown>) {
  mockGetDriver.mockResolvedValue(driver);
  mockLive.mockResolvedValue([]);
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<DriverDetailsScreen />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
}

beforeEach(() => {
  [mockNavigate, mockGoBack, mockGetDriver, mockLive].forEach(fn => fn.mockReset());
  mockSheet.props = null;
});

describe('Driver Block / Unblock', () => {
  it('offers Block, not Delete, for a driver off a trip', async () => {
    const root = await renderScreen({ ...DRIVER, liveTrip: null });
    expect(buttons(root, 'Block Driver')).toHaveLength(1);
    expect(buttons(root, 'Delete Driver')).toHaveLength(0);
    expect(screenText(root)).not.toContain('BLOCKED');
  });

  it('hides Block while the API says the driver is on a trip — no note, as on the web', async () => {
    const root = await renderScreen({
      ...DRIVER,
      status: 'ON_TRIP',
      liveTrip: { id: 't1', reference: 'SMT166' },
    });
    expect(buttons(root, 'Block Driver')).toHaveLength(0);
    expect(buttons(root, 'Unblock Driver')).toHaveLength(0);
    expect(screenText(root)).not.toContain('Block returns');
  });

  it('takes the API’s word over the status flag', async () => {
    const root = await renderScreen({ ...DRIVER, status: 'ON_TRIP', liveTrip: null });
    expect(buttons(root, 'Block Driver')).toHaveLength(1);
  });

  it('falls back to the ON_TRIP status when the API sends no liveTrip', async () => {
    const root = await renderScreen({ ...DRIVER, status: 'ON_TRIP' });
    expect(buttons(root, 'Block Driver')).toHaveLength(0);
    expect(screenText(root)).not.toContain('Block returns');
  });

  it('always offers Unblock, with the badge and banner, even on a trip', async () => {
    const root = await renderScreen({
      ...DRIVER,
      status: 'ON_TRIP',
      user: { ...DRIVER.user, active: false },
      liveTrip: { id: 't1', reference: 'SMT166' },
    });
    const text = screenText(root);
    expect(text).toContain('BLOCKED');
    expect(text).toContain('Blocked — Ramesh Kumar is signed out of the driver app');
    expect(buttons(root, 'Unblock Driver')).toHaveLength(1);
    expect(buttons(root, 'Unblock')).toHaveLength(1);
    expect(buttons(root, 'Block Driver')).toHaveLength(0);
  });

  it('Block opens the sheet; once done the profile is re-read and the office told', async () => {
    const root = await renderScreen({ ...DRIVER, liveTrip: null });
    await act(async () => {
      buttons(root, 'Block Driver')[0].props.onPress();
    });
    expect(mockSheet.props).toMatchObject({
      owner: 'driver',
      accountId: 'd1',
      name: 'Ramesh Kumar',
      blocked: false,
    });
    const reads = mockGetDriver.mock.calls.length;
    mockGetDriver.mockResolvedValue({
      ...DRIVER,
      status: 'OFFLINE',
      user: { ...DRIVER.user, active: false },
      liveTrip: null,
    });
    await act(async () => {
      mockSheet.props?.onDone({ id: 'd1' }, true);
    });
    expect(mockGetDriver.mock.calls.length).toBe(reads + 1);
    const text = screenText(root);
    expect(text).toContain('TOAST: Ramesh Kumar is blocked — signed out of the driver app.');
    expect(text).toContain('BLOCKED');
    expect(buttons(root, 'Unblock Driver')).toHaveLength(1);
  });
});
