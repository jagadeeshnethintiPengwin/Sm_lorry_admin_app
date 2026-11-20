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
const mockRejectSheet: { props: Record<string, any> | null } = { props: null };
const mockTripHistory = jest.fn();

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
  recordService: { tripHistory: (...a: unknown[]) => mockTripHistory(...a) },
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
// The GPS signals panel has its own test (`gpsSignalsPanel.test.tsx`).
jest.mock('@components/fleet/GpsSignalsPanel', () => ({ DriverGpsSignals: () => null }));
// So is the app-status card (`driverAppStatus.test.tsx`) — and its poll timer
// would otherwise outlive the run and hold Jest open.
jest.mock('@components/fleet/DriverAppStatus', () => ({ DriverAppCard: () => null }));
jest.mock('@components/fleet/RecordPanel', () => ({ MetricGrid: () => null, RecordLink: () => null }));
jest.mock('@components/fleet/RejectReasonSheet', () => ({
  RejectReasonSheet: (props: Record<string, any>) => {
    mockRejectSheet.props = props;
    return null;
  },
}));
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
    ListState: ({
      loading,
      error,
      onRetry,
    }: {
      loading?: boolean;
      error?: string | null;
      onRetry?: () => void;
    }) =>
      loading
        ? h(RN.Text, null, 'LOADING')
        : error
          ? h(
              RN.Pressable,
              { onPress: onRetry, accessibilityRole: 'button' },
              h(RN.Text, null, `Could not load: ${error}`),
            )
          : null,
    PaperList: Nothing,
    RadialGlow: Nothing,
    // The availability options' labels, so their wording can be read.
    Select: ({ options }: { options: Array<{ label: string; value: string }> }) =>
      h(RN.View, null, options.map(o => h(RN.Text, { key: o.value }, `OPTION ${o.label}`))),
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
  [mockNavigate, mockGoBack, mockGetDriver, mockLive, mockTripHistory].forEach(fn => fn.mockReset());
  mockTripHistory.mockResolvedValue({ items: [], meta: {} });
  mockSheet.props = null;
  mockRejectSheet.props = null;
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

describe('Driver profile — loading and the live trip', () => {
  it('a failed read says so with a retry, instead of drawing an empty profile', async () => {
    mockGetDriver.mockRejectedValue(new Error('Network Error'));
    mockLive.mockResolvedValue([]);
    let renderer: TestRenderer.ReactTestRenderer | null = null;
    await act(async () => {
      renderer = TestRenderer.create(<DriverDetailsScreen />);
    });
    const root = (renderer as unknown as TestRenderer.ReactTestRenderer).root;
    expect(screenText(root)).toContain('Could not load: Network Error');
    expect(buttons(root, 'Edit Driver Profile')).toHaveLength(0);
    expect(screenText(root)).not.toContain('No number on file');

    mockGetDriver.mockResolvedValue({ ...DRIVER, liveTrip: null });
    const retry = root.find(
      node =>
        node.props.accessibilityRole === 'button' &&
        node.findAll(child => child.type === Text && textOf(child).startsWith('Could not load')).length > 0 &&
        typeof node.props.onPress === 'function',
    );
    await act(async () => {
      retry.props.onPress();
    });
    expect(screenText(root)).toContain('Ramesh Kumar');
    expect(buttons(root, 'Edit Driver Profile')).toHaveLength(1);
  });

  it('a driver with no lorry is never matched to a live trip that has no plate', async () => {
    mockGetDriver.mockResolvedValue({ ...DRIVER, vehicle: null, liveTrip: null });
    mockLive.mockResolvedValue([
      { tripId: 't9', reference: 'SMT009', route: 'Vizag → Hyderabad' },
    ]);
    let renderer: TestRenderer.ReactTestRenderer | null = null;
    await act(async () => {
      renderer = TestRenderer.create(<DriverDetailsScreen />);
    });
    const text = screenText((renderer as unknown as TestRenderer.ReactTestRenderer).root);
    expect(text).toContain('Not on a trip right now');
    expect(text).not.toContain('SMT009');
  });

  it('names the in-trip availability "On Trip", as the web panel does', async () => {
    const root = await renderScreen({ ...DRIVER, status: 'ON_TRIP', liveTrip: null });
    const text = screenText(root);
    expect(text).toContain('OPTION On Trip');
    expect(text).not.toContain('In Trip');
  });
});

describe('Driver profile — parity with the web profile', () => {
  it('finds the current trip in the driver’s own trips, even in another lorry', async () => {
    mockGetDriver.mockResolvedValue({
      ...DRIVER,
      status: 'ON_TRIP',
      vehicle: { id: 'v1', registration: 'AP39TA4521' },
      liveTrip: { id: 't9', reference: 'SMT9' },
    });
    // The board's row for the trip carries the other lorry's plate.
    mockLive.mockResolvedValue([
      { tripId: 't9', reference: 'SMT9', registration: 'TS08UC7310', route: 'Vizag → Hyderabad' },
    ]);
    mockTripHistory.mockImplementation((_owner: string, _id: string, query: { status?: string }) =>
      Promise.resolve(
        query.status === 'IN_TRANSIT'
          ? { items: [{ id: 't9', reference: 'SMT9', status: 'IN_TRANSIT', createdAt: '' }], meta: {} }
          : { items: [], meta: {} },
      ),
    );
    let renderer: TestRenderer.ReactTestRenderer | null = null;
    await act(async () => {
      renderer = TestRenderer.create(<DriverDetailsScreen />);
    });
    const root = (renderer as unknown as TestRenderer.ReactTestRenderer).root;
    expect(mockTripHistory).toHaveBeenCalledWith('driver', 'd1', {
      page: 1,
      limit: 5,
      status: 'IN_TRANSIT',
    });
    const text = screenText(root);
    expect(text).toContain('SMT9');
    expect(text).not.toContain('Not on a trip right now');
  });

  it('offers "Reject instead" on an approved KYC paper, and opens the sheet to overturn it', async () => {
    const root = await renderScreen({
      ...DRIVER,
      liveTrip: null,
      documents: [
        {
          id: 'dl1',
          kind: 'DL',
          number: 'AP0420100012345',
          fileUrl: '/uploads/dl.jpg',
          expiresAt: '2030-01-14T00:00:00.000Z',
          reviewStatus: 'APPROVED',
        },
      ],
    });
    const revoke = root.findAll(
      node =>
        typeof node.props.onPress === 'function' &&
        typeof node.props.accessibilityLabel === 'string' &&
        node.props.accessibilityLabel.endsWith(' instead'),
    );
    expect(revoke.length).toBeGreaterThan(0);
    await act(async () => {
      revoke[0].props.onPress();
    });
    expect(mockRejectSheet.props).toMatchObject({ revoking: true, blocker: null });
  });

  it('a pending paper has its own Reject, not "Reject instead"', async () => {
    const root = await renderScreen({
      ...DRIVER,
      liveTrip: null,
      documents: [
        {
          id: 'dl1',
          kind: 'DL',
          fileUrl: '/uploads/dl.jpg',
          expiresAt: '2030-01-14T00:00:00.000Z',
          reviewStatus: 'PENDING',
        },
      ],
    });
    const labels = root
      .findAll(node => typeof node.props.onPress === 'function' && typeof node.props.accessibilityLabel === 'string')
      .map(node => node.props.accessibilityLabel as string);
    expect(labels.some(label => label.endsWith(' instead'))).toBe(false);
    expect(labels.some(label => label.startsWith('Reject '))).toBe(true);
  });

  /*
   * The header's count is `totalTrips`, which rises only when the office
   * approves a completion — so it is labelled COMPLETED, not TRIPS (it read
   * "0 TRIPS" beside RECORDS "Total 1" for a driver on his first run).
   */
  it('labels the header count as completed trips', async () => {
    const root = await renderScreen({ ...DRIVER, liveTrip: null, totalTrips: 2 });
    expect(screenText(root)).toContain('COMPLETED');
    expect(screenText(root)).not.toContain(' TRIPS |');
  });

  /*
   * "Approve all" counts only what the server will approve: pending, in date,
   * with a scan or a number. A placeholder with nothing on file is left out of
   * the count and named in the gate note (the server's skippedEmpty rule).
   */
  it('leaves papers with nothing on file out of Approve all, and says so', async () => {
    const root = await renderScreen({
      ...DRIVER,
      liveTrip: null,
      documents: [
        { id: 'dl1', kind: 'DL', fileUrl: '/uploads/dl.jpg', expiresAt: '2030-01-14T00:00:00.000Z', reviewStatus: 'PENDING' },
        { id: 'aa1', kind: 'AADHAAR', fileUrl: null, number: null, reviewStatus: 'PENDING' },
        { id: 'pp1', kind: 'PAN', fileUrl: null, number: 'ABCPM0171K', reviewStatus: 'REJECTED' },
      ],
    });
    const text = screenText(root);
    expect(text).toContain('Approve all (1)');
    expect(text).toContain('1 has nothing on file yet — upload the scan or enter the number first.');
  });
});
