/**
 * New Trip / New Booking — what happens after Create when the server only
 * half agrees:
 *
 *   - the booking is saved but the vehicle and driver cannot be assigned:
 *     "Later" leaves the form, so a second Create cannot raise the same
 *     booking twice;
 *   - a walk-in customer is added but the booking is refused: Create again
 *     books onto that account rather than adding the customer a second time;
 *   - New Booking's button and refusal say "booking", as the web panel does;
 *   - the assign pickers say "Loading…" / "Could not load…" rather than
 *     "No vehicle free" before the fleet has answered.
 */
const mockGoBack = jest.fn();
const mockReplace = jest.fn();
const mockCreateBooking = jest.fn();
const mockApprove = jest.fn();
const mockCreateCustomer = jest.fn();
const mockAvailable = jest.fn();
const mockTypes = jest.fn();
const mockDrivers = jest.fn();
const mockFleetList = jest.fn();
const mockDialog: { props: Record<string, any> | null } = { props: null };

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack, replace: mockReplace, navigate: jest.fn() }),
  useRoute: () => ({ params: undefined }),
  // `useApi` re-reads on focus; a test has no navigator to focus.
  useFocusEffect: () => undefined,
}));
jest.mock('@services/fleet.service', () => ({
  bookingService: {
    create: (...a: unknown[]) => mockCreateBooking(...a),
    approve: (...a: unknown[]) => mockApprove(...a),
  },
  customerService: { create: (...a: unknown[]) => mockCreateCustomer(...a) },
  vehicleService: {
    available: (...a: unknown[]) => mockAvailable(...a),
    types: (...a: unknown[]) => mockTypes(...a),
    list: (...a: unknown[]) => mockFleetList(...a),
  },
}));
jest.mock('@services/bookings.service', () => ({
  bookingsOpsService: { assignableDrivers: (...a: unknown[]) => mockDrivers(...a) },
}));
jest.mock('@services/api.client', () => ({
  ApiError: class ApiError extends Error {
    status = 0;
  },
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
// The confirmation has its own test (`approveAssignDialog.test.tsx`).
jest.mock('@components/bookings/ApproveAssignDialog', () => ({
  ApproveAssignDialog: (props: Record<string, any>) => {
    mockDialog.props = props;
    return null;
  },
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
/*
 * Plain stand-ins with each component's contract — a labelled text box, a
 * picker holding its value and handler, a button that can be disabled — so
 * what is tested is the screen's own logic.
 */
jest.mock('@components/index', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const h = ReactLib.createElement;
  const Wrap = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  const Field = ({
    label,
    value,
    onChangeText,
    onSelect,
    onAddNew,
  }: {
    label?: string;
    value: string;
    onChangeText: (v: string) => void;
    onSelect?: (row: unknown) => void;
    onAddNew?: (typed: string) => void;
  }) =>
    h(RN.TextInput, {
      accessibilityLabel: label ?? 'Search customer',
      value,
      onChangeText,
      onSelect,
      onAddNew,
    });
  const rec = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, any>) : {});
  return {
    AppHeader: () => null,
    Screen: Wrap,
    Content: Wrap,
    Footer: Wrap,
    Card: Wrap,
    FleetPapers: () => null,
    PaperList: () => null,
    TrackingSourcePicker: () => null,
    HaltAlertsPicker: () => null,
    haltBody: () => ({}),
    useFleetHaltMinutes: () => 30,
    Input: Field,
    PlaceInput: Field,
    CustomerPicker: Field,
    DateField: ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) =>
      h(RN.View, { testID: `date:${label}`, value, onChange }),
    Select: ({
      label,
      value,
      onChange,
      placeholder,
      options,
    }: {
      label: string;
      value: string;
      onChange: (v: string) => void;
      placeholder?: string;
      options?: unknown[];
    }) => h(RN.View, { testID: `select:${label}`, value, onChange, placeholder, options }),
    customerCompany: (c: unknown) => String(rec(c).company ?? ''),
    customerPerson: (c: unknown) => String(rec(c).contactName ?? ''),
    customerMobile: (c: unknown) => String(rec(rec(c).user).mobile ?? ''),
    customerVerified: (c: unknown) => rec(c).verified === true,
    prettyMobile: (raw: string) => raw,
    Button: ({ label, onPress, disabled }: { label: string; onPress?: () => void; disabled?: boolean }) =>
      h(RN.Pressable, { onPress, disabled, accessibilityRole: 'button' }, h(RN.Text, null, label)),
  };
});

import React from 'react';
import { Alert, Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { NewTripScreen } from '../src/screens/NewTripScreen';

const CUSTOMER = {
  id: 'c1',
  company: 'Sri Sai Traders',
  contactName: 'Anil Kumar',
  user: { mobile: '9876543210' },
  verified: true,
};

const textOf = (node: ReactTestInstance) => ([] as unknown[]).concat(node.props.children).join('');

const button = (root: ReactTestInstance, label: string) =>
  root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.type === Text && textOf(child) === label).length > 0,
  )[0];

const field = (root: ReactTestInstance, label: string) =>
  root.find(node => node.type === TextInput && node.props.accessibilityLabel === label);

const picker = (root: ReactTestInstance, id: string) => root.findByProps({ testID: id });

const render = async (mode?: 'trip' | 'booking') => {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<NewTripScreen mode={mode} />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
};

/** The route, the receiver and the pickup date — everything but the customer. */
const fillTheRest = async (root: ReactTestInstance) => {
  await act(async () => {
    field(root, 'Pickup Point').props.onChangeText('Kompally');
    field(root, 'Drop Point').props.onChangeText('Vijayawada');
    field(root, 'Receiver Name').props.onChangeText('Anita Sharma');
    field(root, 'Receiver Mobile').props.onChangeText('9123456780');
    picker(root, 'date:Pickup Date').props.onChange('2026-10-20');
  });
};

const press = async (root: ReactTestInstance, label: string) => {
  await act(async () => {
    button(root, label).props.onPress();
  });
};

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  mockGoBack.mockReset();
  mockReplace.mockReset();
  mockCreateBooking.mockReset();
  mockApprove.mockReset();
  mockCreateCustomer.mockReset();
  mockAvailable.mockReset().mockResolvedValue([
    { id: 'v1', registration: 'AP31TE6165', type: '14 Ft Truck' },
  ]);
  mockTypes.mockReset().mockResolvedValue([{ id: 't1', name: '14 Ft Truck' }]);
  mockDrivers.mockReset().mockResolvedValue([{ id: 'd1', user: { name: 'Ramesh' } }]);
  mockFleetList.mockReset().mockResolvedValue([]);
  mockDialog.props = null;
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  alertSpy.mockRestore();
});

describe('NewTripScreen', () => {
  it('leaves the form on "Later" once the booking is saved, so it is not raised twice', async () => {
    mockCreateBooking.mockResolvedValue({ id: 'b1', reference: 'SMB300' });
    mockApprove.mockRejectedValue(new Error('Vehicle papers are not approved'));
    const root = await render();

    await act(async () => {
      field(root, 'Search customer').props.onSelect(CUSTOMER);
    });
    await fillTheRest(root);
    await act(async () => {
      picker(root, 'select:Vehicle').props.onChange('v1');
      picker(root, 'select:Driver').props.onChange('d1');
    });
    await press(root, 'Create Trip');
    // Asked first — nothing is created until the confirmation says so.
    expect(mockCreateBooking).not.toHaveBeenCalled();
    expect(mockDialog.props?.visible).toBe(true);
    await act(async () => {
      mockDialog.props?.onConfirm();
    });

    expect(mockCreateBooking).toHaveBeenCalledTimes(1);
    expect(mockApprove).toHaveBeenCalledWith('b1', expect.objectContaining({ vehicleId: 'v1', driverId: 'd1' }));
    const [title, , buttons] = alertSpy.mock.calls[0];
    expect(title).toBe('Booking created');
    const later = (buttons as Array<{ text: string; onPress?: () => void }>).find(b => b.text === 'Later');
    expect(later?.onPress).toBeDefined();
    later?.onPress?.();
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('books a retry onto the walk-in it already added, and says "booking" on New Booking', async () => {
    mockCreateCustomer.mockResolvedValue({ ...CUSTOMER, id: 'c9', verified: false });
    mockCreateBooking
      .mockRejectedValueOnce(new Error('Pickup date cannot be in the past'))
      .mockResolvedValueOnce({ id: 'b2', reference: 'SMB301' });
    const root = await render('booking');

    // "Other" with the name typed into the search, then the rest of the walk-in.
    await act(async () => {
      field(root, 'Search customer').props.onAddNew('Sri Sai Traders');
    });
    // One keystroke event each, as typing is: each field writes from the last render.
    await act(async () => {
      field(root, 'Contact Person').props.onChangeText('Anil Kumar');
    });
    await act(async () => {
      field(root, 'Mobile').props.onChangeText('9876543210');
    });
    await fillTheRest(root);

    await press(root, 'Create booking');
    expect(mockCreateCustomer).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('Could not create the booking');
    expect(mockReplace).not.toHaveBeenCalled();

    await press(root, 'Create booking');
    // The customer is not added again; the booking goes onto the one made.
    expect(mockCreateCustomer).toHaveBeenCalledTimes(1);
    expect(mockCreateBooking).toHaveBeenCalledTimes(2);
    expect(mockCreateBooking.mock.calls[1][0]).toEqual(expect.objectContaining({ customerId: 'c9' }));
    expect(mockReplace).toHaveBeenCalledWith('BookingReview', { bookingId: 'b2' });
  });

  it('says the fleet is loading, then that it could not be read — not "No vehicle free"', async () => {
    let failVehicles: (error: Error) => void = () => undefined;
    mockAvailable.mockReturnValue(new Promise((_, reject) => (failVehicles = reject)));
    mockDrivers.mockReturnValue(new Promise(() => undefined));
    const root = await render();
    expect(picker(root, 'select:Vehicle').props.placeholder).toBe('Loading vehicles…');
    expect(picker(root, 'select:Driver').props.placeholder).toBe('Loading drivers…');

    await act(async () => {
      failVehicles(new Error('Network down'));
    });
    expect(picker(root, 'select:Vehicle').props.placeholder).toBe('Could not load vehicles');
  });
});

describe('NewTripScreen — who can be assigned', () => {
  const BLOCKED = {
    id: 'd2',
    status: 'OFFLINE',
    offDuty: true,
    user: { name: 'Suman Kumar' },
    documents: [{ kind: 'DL', reviewStatus: 'PENDING' }],
  };
  const OFF_DUTY = {
    id: 'd3',
    status: 'OFFLINE',
    offDuty: true,
    user: { name: 'Prasad Varma' },
    documents: [{ kind: 'DL', reviewStatus: 'APPROVED' }],
  };

  it('marks a driver whose papers are not approved, refuses the pick, and leaves no half-made booking', async () => {
    mockDrivers.mockResolvedValue([BLOCKED, { id: 'd1', user: { name: 'Ramesh' } }]);
    mockCreateBooking.mockResolvedValue({ id: 'b5', reference: 'SMB305' });
    const root = await render();
    const labels = (picker(root, 'select:Driver').props.options as Array<{ label: string }>).map(o => o.label);
    expect(labels).toEqual(['Ramesh — online', 'Suman Kumar · documents not approved']);

    await act(async () => {
      field(root, 'Search customer').props.onSelect(CUSTOMER);
    });
    await fillTheRest(root);
    await act(async () => {
      picker(root, 'select:Vehicle').props.onChange('v1');
      picker(root, 'select:Driver').props.onChange('d2');
    });
    expect(picker(root, 'select:Driver').props.value).toBe('');
    const all = root.findAll(n => n.type === Text).map(textOf);
    expect(all.some(t => t.startsWith('Suman Kumar can’t be assigned'))).toBe(true);

    // Without a driver it is saved as a booking — never a booking whose
    // approval the server then refuses.
    await press(root, 'Save as booking');
    expect(mockApprove).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('BookingReview', { bookingId: 'b5' });
  });

  it('marks a lorry whose papers are not approved and refuses it', async () => {
    mockAvailable.mockResolvedValue([
      { id: 'v2', registration: 'AP16AX3375', type: '14 Ft Truck', documents: [{ kind: 'RC', reviewStatus: 'PENDING' }] },
      { id: 'v1', registration: 'AP31TE6165', type: '14 Ft Truck' },
    ]);
    const root = await render();
    const options = picker(root, 'select:Vehicle').props.options as Array<{ label: string; value: string }>;
    expect(options.map(o => o.value)).toEqual(['v1', 'v2']);
    expect(options[1].label).toBe('AP16AX3375 (14 Ft Truck) · documents not approved');
    await act(async () => {
      picker(root, 'select:Vehicle').props.onChange('v2');
    });
    expect(picker(root, 'select:Vehicle').props.value).toBe('');
  });

  it('says an off-duty driver stays offline and untracked until they go online', async () => {
    mockDrivers.mockResolvedValue([OFF_DUTY]);
    const root = await render();
    await act(async () => {
      picker(root, 'select:Driver').props.onChange('d3');
    });
    const all = root.findAll(n => n.type === Text).map(textOf);
    expect(all).toContain(
      'Prasad Varma has signed off. Approving gives them the trip and notifies them — they stay offline, and untracked, until they go online to start it.',
    );
  });

  /*
   * Create Trip made the booking and dispatched the pair on the first tap (the
   * web's B30). It now opens the same confirmation as Approve & Assign, with
   * the vehicle, the driver and the off-duty flag; Cancel creates nothing.
   */
  it('asks before creating a trip, naming the pair and the off-duty driver', async () => {
    mockDrivers.mockResolvedValue([OFF_DUTY]);
    const root = await render();
    await act(async () => {
      field(root, 'Search customer').props.onSelect(CUSTOMER);
    });
    await fillTheRest(root);
    await act(async () => {
      picker(root, 'select:Vehicle').props.onChange('v1');
      picker(root, 'select:Driver').props.onChange('d3');
    });
    await press(root, 'Create Trip');
    expect(mockCreateBooking).not.toHaveBeenCalled();
    expect(mockDialog.props).toEqual(
      expect.objectContaining({
        visible: true,
        route: 'Kompally → Vijayawada',
        vehicle: { registration: 'AP31TE6165', type: '14 Ft Truck' },
        driver: expect.objectContaining({ name: 'Prasad Varma', offDuty: true }),
      }),
    );
    await act(async () => {
      mockDialog.props?.onCancel();
    });
    expect(mockDialog.props?.visible).toBe(false);
    expect(mockCreateBooking).not.toHaveBeenCalled();
  });

  /* A lorry the free list leaves out for its papers is still listed, marked. */
  it('lists a lorry held back by its papers from the fleet list', async () => {
    mockFleetList.mockResolvedValue([
      { id: 'v7', registration: 'AP39MB2601', type: '14 Ft Truck', status: 'AVAILABLE', driverId: 'd9', documents: [{ kind: 'INS', reviewStatus: 'REJECTED' }] },
    ]);
    const root = await render();
    const options = picker(root, 'select:Vehicle').props.options as Array<{ label: string; value: string }>;
    expect(options.map(o => o.value)).toEqual(['v1', 'v7']);
    expect(options[1].label).toBe('AP39MB2601 (14 Ft Truck) · documents not approved');
  });
});
