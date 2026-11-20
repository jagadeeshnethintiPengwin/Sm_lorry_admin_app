/**
 * Review Booking before the booking has been read.
 *
 * Every field on the screen falls back to a dash and the status to PENDING,
 * so it used to draw an invented pending booking — "#—", with Reject live in
 * the footer — while the request was out, and the same after it failed. It
 * now says it is loading, or that the booking could not be loaded with a way
 * to try again, and offers no decision until there is a booking to decide.
 */
const mockGet = jest.fn();
const mockApprove = jest.fn();
const mockAvailable = jest.fn(() => Promise.resolve([] as unknown[]));
const mockDrivers = jest.fn(() => Promise.resolve([] as unknown[]));
const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn(), dispatch: jest.fn() }),
  useRoute: () => ({ key: 'review-1', params: { bookingId: 'bk_1' } }),
  CommonActions: { setParams: (params: object) => ({ type: 'SET_PARAMS', payload: { params } }) },
  // `useApi` re-reads on focus; a test has no navigator to focus.
  useFocusEffect: () => undefined,
}));
jest.mock('@services/fleet.service', () => ({
  bookingService: {
    get: (...a: unknown[]) => mockGet(...a),
    approve: (...a: unknown[]) => mockApprove(...a),
  },
  documentService: { downloadUrl: jest.fn() },
  driverService: { get: jest.fn(() => Promise.resolve(null)) },
  vehicleService: {
    available: () => mockAvailable(),
    get: jest.fn(() => Promise.resolve(null)),
  },
}));
jest.mock('@services/bookings.service', () => ({
  bookingsOpsService: { assignableDrivers: () => mockDrivers() },
}));
jest.mock('@utils/openExternalUrl', () => ({ openExternalUrl: jest.fn() }));
jest.mock('react-native-linear-gradient', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  return ({ children }: { children?: unknown }) => ReactLib.createElement(RN.View, null, children);
});
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/bookings/BookingActivity', () => ({ BookingActivity: () => null }));
jest.mock('@components/bookings/BookingChangeHistory', () => ({ BookingChangeHistory: () => null }));
jest.mock('@components/bookings/BookingDocuments', () => ({ BookingDocuments: () => null }));
jest.mock('@components/bookings/RejectBookingSheet', () => ({ RejectBookingSheet: () => null }));
/* The approve confirmation, as a stand-in that carries its props. */
jest.mock('@components/bookings/ApproveAssignDialog', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    ApproveAssignDialog: (props: Record<string, unknown>) =>
      props.visible ? ReactLib.createElement(RN.View, { testID: 'approve-dialog', ...props }) : null,
  };
});
/*
 * Plain stand-ins: the containers pass their children through, a button is a
 * pressable with its label, the list state says which state it is in — and
 * every other component draws nothing, so what is tested is the screen.
 */
jest.mock('@components/index', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const h = ReactLib.createElement;
  const Wrap = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  const named: Record<string, unknown> = {
    Screen: Wrap,
    Content: Wrap,
    Card: Wrap,
    Footer: Wrap,
    Select: (props: Record<string, unknown>) =>
      h(RN.View, { testID: `select-${String(props.label)}`, ...props }),
    ListState: ({ loading, error, onRetry }: { loading?: boolean; error?: string | null; onRetry?: () => void }) =>
      h(
        RN.View,
        { testID: 'list-state', onRetry },
        loading ? h(RN.Text, null, 'loading') : error ? h(RN.Text, null, `error: ${error}`) : null,
      ),
    Button: ({ label, onPress, disabled }: { label: string; onPress?: () => void; disabled?: boolean }) =>
      h(RN.Pressable, { onPress, disabled, accessibilityRole: 'button' }, h(RN.Text, null, label)),
    TRACKING_HELP: {},
    TRACKING_LABEL: {},
    TRACKING_SOURCES: [],
    canChangeTracking: () => false,
    haltBody: () => ({}),
    useFleetHaltMinutes: () => 30,
    asTrackingSource: () => 'BOTH',
    bookedForOf: () => null,
  };
  return new Proxy(named, {
    get: (target, name: string) => (name in target ? target[name] : () => null),
  });
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { BookingReviewScreen } from '../src/screens/BookingReviewScreen';

const textOf = (node: ReactTestInstance) => ([] as unknown[]).concat(node.props.children).join('');
const texts = (root: ReactTestInstance) => root.findAll(node => node.type === Text).map(textOf);

const render = async () => {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<BookingReviewScreen />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
};

beforeEach(() => {
  mockGet.mockReset();
});

describe('BookingReviewScreen', () => {
  it('says it is loading, with no decision on offer, until the booking is read', async () => {
    mockGet.mockReturnValue(new Promise(() => undefined));
    const root = await render();
    expect(texts(root)).toContain('loading');
    expect(texts(root)).not.toContain('Reject');
    expect(texts(root)).not.toContain('Approve & Assign');
  });

  it('says the booking could not be loaded, and tries again', async () => {
    mockGet.mockRejectedValueOnce(new Error('Network down'));
    const root = await render();
    expect(texts(root)).toContain('error: Network down');
    expect(texts(root)).not.toContain('Reject');

    mockGet.mockResolvedValueOnce({ id: 'bk_1', reference: 'SMB214', status: 'PENDING' });
    await act(async () => {
      root.findByProps({ testID: 'list-state' }).props.onRetry();
    });
    expect(mockGet).toHaveBeenCalledTimes(2);
    // The booking now, with its decision.
    expect(texts(root)).toContain('#SMB214');
    expect(texts(root)).toContain('Reject');
    expect(texts(root)).toContain('Approve & Assign');
  });
});

const PENDING = {
  id: 'bk_1',
  reference: 'SMB214',
  status: 'PENDING',
  pickupPlace: 'Rajahmundry',
  dropPlace: 'Hyderabad',
  vehicleType: '17 Feet Truck',
  pickupAt: '2026-10-12T04:30:00.000Z',
  notes: 'Crane available at pickup. Call 30 min before arrival.',
  createdAt: '2026-10-10T05:00:00.000Z',
};
const LORRY = { id: 'v1', registration: 'TS07FH9530', type: '17 Ft Truck', status: 'AVAILABLE', documents: [] };
const BLOCKED_LORRY = {
  id: 'v2',
  registration: 'AP16AX3375',
  type: '17 Ft Truck',
  status: 'AVAILABLE',
  documents: [{ kind: 'INS', reviewStatus: 'PENDING' }],
};
const OFF_DUTY = {
  id: 'd1',
  status: 'OFFLINE',
  offDuty: true,
  user: { name: 'Prasad Varma', mobile: '9000000106' },
  documents: [{ kind: 'DL', reviewStatus: 'APPROVED' }, { kind: 'PAN', reviewStatus: 'PENDING' }],
};
const BLOCKED_DRIVER = {
  id: 'd2',
  status: 'OFFLINE',
  offDuty: true,
  user: { name: 'Suman Kumar', mobile: '9000000107' },
  documents: [{ kind: 'DL', reviewStatus: 'PENDING' }],
};

const select = (root: ReactTestInstance, label: string) =>
  root.findByProps({ testID: `select-${label}` });
const press = async (root: ReactTestInstance, label: string) => {
  const matches = root.findAll(
    n =>
      typeof n.props.onPress === 'function' &&
      n.findAll(c => c.type === Text && textOf(c) === label).length > 0,
  );
  const button = matches[matches.length - 1];
  await act(async () => {
    button.props.onPress();
  });
};

describe('BookingReviewScreen — the decision', () => {
  beforeEach(() => {
    mockApprove.mockReset();
    mockNavigate.mockReset();
    mockAvailable.mockResolvedValue([BLOCKED_LORRY, LORRY]);
    mockDrivers.mockResolvedValue([BLOCKED_DRIVER, OFF_DUTY]);
    mockGet.mockResolvedValue(PENDING);
  });

  it("shows the customer's special instructions, and the web's package fields", async () => {
    const root = await render();
    expect(texts(root)).toContain('SPECIAL INSTRUCTIONS');
    expect(texts(root)).toContain(PENDING.notes);
    expect(texts(root)).toContain('VEHICLE REQUESTED');
    expect(texts(root)).toContain('PICKUP DATE');
  });

  it('draws no instructions heading for a booking without any', async () => {
    mockGet.mockResolvedValue({ ...PENDING, notes: '  ' });
    const root = await render();
    expect(texts(root)).not.toContain('SPECIAL INSTRUCTIONS');
  });

  it('marks lorries and drivers whose papers are not approved, last, and refuses them', async () => {
    const root = await render();
    const vehicles = select(root, 'Vehicle').props.options as Array<{ label: string; value: string }>;
    expect(vehicles.map(o => o.value)).toEqual(['v1', 'v2']);
    expect(vehicles[1].label).toBe('AP16AX3375 (17 Ft Truck) — documents not approved');
    const drivers = select(root, 'Driver').props.options as Array<{ label: string; value: string }>;
    expect(drivers.map(o => o.label)).toEqual([
      'Prasad Varma — off duty',
      'Suman Kumar — documents not approved',
    ]);

    await act(async () => {
      select(root, 'Driver').props.onChange('d2');
    });
    expect(select(root, 'Driver').props.value).toBe('');
    expect(
      texts(root).some(t => t.startsWith('Suman Kumar can’t be assigned')),
    ).toBe(true);

    await act(async () => {
      select(root, 'Vehicle').props.onChange('v2');
    });
    expect(select(root, 'Vehicle').props.value).toBe('');
  });

  it('asks before approving, with the pair and the off-duty warning, then approves', async () => {
    mockApprove.mockResolvedValue({ trip: { id: 't1' } });
    const root = await render();
    await act(async () => {
      select(root, 'Vehicle').props.onChange('v1');
      select(root, 'Driver').props.onChange('d1');
    });
    await press(root, 'Approve & Assign');
    // Nothing sent on the first tap — the confirmation is up instead.
    expect(mockApprove).not.toHaveBeenCalled();
    const dialog = root.findByProps({ testID: 'approve-dialog' });
    expect(dialog.props.reference).toBe('SMB214');
    expect(dialog.props.vehicle).toEqual({ registration: 'TS07FH9530', type: '17 Ft Truck' });
    expect(dialog.props.driver).toEqual({ name: 'Prasad Varma', mobile: '9000000106', offDuty: true });

    await act(async () => {
      await dialog.props.onConfirm();
    });
    expect(mockApprove).toHaveBeenCalledWith(
      'bk_1',
      expect.objectContaining({ vehicleId: 'v1', driverId: 'd1', assignOffDuty: true, trackingSource: 'BOTH' }),
    );
    const done = root.findByProps({ testID: 'approve-dialog' });
    expect(String(done.props.done)).toContain('untracked, until they go online');

    await act(async () => {
      done.props.onDone();
    });
    expect(mockNavigate).toHaveBeenCalledWith('Tabs', { screen: 'Bookings', params: { tab: 'approved' } });
  });

  it('shows a refusal on the card and reads the lists again', async () => {
    mockApprove.mockRejectedValue(new Error('TS07FH9530 is held by trip SMT4, awaiting approval'));
    const root = await render();
    await act(async () => {
      select(root, 'Vehicle').props.onChange('v1');
      select(root, 'Driver').props.onChange('d1');
    });
    await press(root, 'Approve & Assign');
    const before = mockAvailable.mock.calls.length;
    await act(async () => {
      await root.findByProps({ testID: 'approve-dialog' }).props.onConfirm();
    });
    expect(String(root.findByProps({ testID: 'approve-dialog' }).props.error)).toContain('held by trip SMT4');
    expect(mockAvailable.mock.calls.length).toBeGreaterThan(before);
  });

  it('offers to assign a driver who signed off since the list was read', async () => {
    const online = { ...OFF_DUTY, status: 'ONLINE', offDuty: false };
    mockDrivers.mockResolvedValue([online]);
    mockApprove
      .mockRejectedValueOnce(new Error('Prasad Varma has signed off. Assign anyway to call them back on duty.'))
      .mockResolvedValueOnce({ trip: { id: 't1' } });
    const root = await render();
    await act(async () => {
      select(root, 'Vehicle').props.onChange('v1');
      select(root, 'Driver').props.onChange('d1');
    });
    await press(root, 'Approve & Assign');
    await act(async () => {
      await root.findByProps({ testID: 'approve-dialog' }).props.onConfirm();
    });
    const dialog = root.findByProps({ testID: 'approve-dialog' });
    expect(dialog.props.driver.offDuty).toBe(true);
    await act(async () => {
      await dialog.props.onConfirm();
    });
    expect(mockApprove).toHaveBeenLastCalledWith('bk_1', expect.objectContaining({ assignOffDuty: true }));
  });
});
