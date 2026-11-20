/**
 * Edit Booking: it opens on the booking as it stands with Save off, says who
 * will be told, sends only what changed and closes — handing the screen
 * underneath the web panel's confirmation — keeps the server's refusal on
 * screen instead of closing, says what to fix before sending anything the
 * server would refuse, and follows the web panel's rules for the package
 * type, the slot, the expected delivery and a place typed by hand.
 */
const mockGet = jest.fn();
const mockTypes = jest.fn();
const mockUpdate = jest.fn();
const mockGoBack = jest.fn();
const mockDispatch = jest.fn();
/** The screen's last `usePreventRemove` call — whether it guards, and what it does. */
let mockPreventRemove: {
  prevent: boolean;
  onPrevented: (event: { data: { action: object } }) => void;
} | null = null;
/** The stack under Edit Booking — Review Booking opened it. */
const mockState = {
  index: 1,
  routes: [
    { key: 'review-1', name: 'BookingReview', params: { bookingId: 'bk_1' } },
    { key: 'edit-1', name: 'EditBooking', params: { bookingId: 'bk_1' } },
  ],
};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    goBack: mockGoBack,
    navigate: jest.fn(),
    dispatch: mockDispatch,
    getState: () => mockState,
  }),
  useRoute: () => ({ params: { bookingId: 'bk_1' } }),
  CommonActions: {
    setParams: (params: object) => ({ type: 'SET_PARAMS', payload: { params } }),
  },
  // `useApi` re-reads on focus; a test has no navigator to focus.
  useFocusEffect: () => undefined,
  // The phone's own Back is a navigator event; the guard is held here to fire by hand.
  usePreventRemove: (
    prevent: boolean,
    onPrevented: (event: { data: { action: object } }) => void,
  ) => {
    mockPreventRemove = { prevent, onPrevented };
  },
}));
jest.mock('@services/fleet.service', () => ({
  bookingService: { get: (...a: unknown[]) => mockGet(...a) },
  vehicleService: { types: (...a: unknown[]) => mockTypes(...a) },
}));
jest.mock('@services/bookingEdits.service', () => ({
  bookingEditsService: { update: (...a: unknown[]) => mockUpdate(...a) },
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/inputs/TimeField', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    TimeField: ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) =>
      ReactLib.createElement(RN.View, { testID: `time:${label}`, value, onChange }),
  };
});
/*
 * The app's components animate with Reanimated and read safe-area insets;
 * plain stand-ins keep each one's contract — a labelled text box, a button
 * that can be disabled, a callout that says its words — so what is tested is
 * the screen's own logic.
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
    error,
  }: {
    label: string;
    value: string;
    onChangeText: (v: string) => void;
    error?: string;
  }) =>
    h(
      RN.View,
      null,
      h(RN.TextInput, { accessibilityLabel: label, value, onChangeText }),
      error ? h(RN.Text, null, error) : null,
    );
  return {
    AppHeader: () => null,
    Screen: Wrap,
    Content: Wrap,
    Footer: Wrap,
    Card: Wrap,
    Icon: () => null,
    ListState: () => null,
    // Pickers as plain nodes holding their value, choices and handler.
    DateField: ({ label, value, onChange, error }: { label: string; value: string; onChange: (v: string) => void; error?: string }) =>
      h(
        RN.View,
        { testID: `date:${label}`, value, onChange },
        error ? h(RN.Text, null, error) : null,
      ),
    Select: ({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: unknown[] }) =>
      h(RN.View, { testID: `select:${label}`, value, onChange, options }),
    // The discard question: its Discard as a plain pressable while it is up.
    ConfirmDialog: ({ visible, onConfirm }: { visible: boolean; onConfirm: () => void }) =>
      visible ? h(RN.Pressable, { testID: 'discard', onPress: onConfirm }) : null,
    Input: Field,
    PlaceInput: Field,
    Callout: ({ title, text }: { title?: string; text?: string }) =>
      h(RN.View, null, title ? h(RN.Text, null, title) : null, h(RN.Text, null, text)),
    Button: ({
      label,
      onPress,
      disabled,
    }: {
      label: string;
      onPress?: () => void;
      disabled?: boolean;
    }) =>
      h(
        RN.Pressable,
        { onPress, disabled, accessibilityRole: 'button' },
        h(RN.Text, null, label),
      ),
  };
});

import React from 'react';
import { Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { EditBookingScreen } from '../src/screens/EditBookingScreen';

const BOOKING = {
  id: 'bk_1',
  reference: 'SMB214',
  pickupPlace: 'Kompally',
  pickupAddress: 'Kompally, Hyderabad, Telangana',
  pickupLat: 17.5361,
  pickupLng: 78.4867,
  dropPlace: 'Vijayawada',
  dropAddress: 'Benz Circle, Vijayawada',
  vehicleType: '14 Feet Truck',
  vehicleTypeId: 'truck-14ft',
  material: 'Steel pipes',
  weightTons: '12.50',
  units: '25 bundles',
  pickupAt: '2026-10-05T03:30:00.000Z',
  timeSlot: 'morning',
  // 5:30 am in India on 7 Oct.
  expectedAt: '2026-10-07T00:00:00.000Z',
  receiverName: 'Anita Sharma',
  // A receiver needs both halves — editing one is refused while the other is blank.
  receiverPhone: '9848022110',
  trip: { status: 'IN_TRANSIT', driver: { user: { name: 'Ramesh Kumar' } } },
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

const says = (root: ReactTestInstance, words: string) =>
  root.findAll(node => node.type === Text && textOf(node) === words).length > 0;

const render = async () => {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<EditBookingScreen />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
};

const picker = (root: ReactTestInstance, id: string) => root.findByProps({ testID: id });

/** Change a field, then press Save. */
const saveAfter = async (root: ReactTestInstance, change: () => void) => {
  await act(async () => change());
  await act(async () => {
    button(root, 'Save changes').props.onPress();
  });
};

beforeEach(() => {
  mockGet.mockReset().mockResolvedValue(BOOKING);
  mockTypes.mockReset().mockResolvedValue([{ id: 'truck-14ft', name: '14 Feet Truck' }]);
  mockUpdate.mockReset().mockResolvedValue(BOOKING);
  mockGoBack.mockReset();
  mockDispatch.mockReset();
  mockPreventRemove = null;
});

describe('EditBookingScreen', () => {
  it('opens on the booking with Save off, and says who will be told', async () => {
    const root = await render();
    expect(mockGet).toHaveBeenCalledWith('bk_1');
    expect(field(root, 'Weight (tonnes)').props.value).toBe('12.5');
    expect(field(root, 'Pickup point').props.value).toBe('Kompally');
    expect(button(root, 'Save changes').props.disabled).toBe(true);
    expect(says(root, 'This trip is on the road')).toBe(true);
    expect(
      says(
        root,
        'The customer and the driver (Ramesh Kumar) will be told what changed. A new pickup or drop re-plans the road distance.',
      ),
    ).toBe(true);
  });

  it('sends only what changed, then goes back', async () => {
    mockUpdate.mockResolvedValue({ ...BOOKING, weightTons: '14' });
    const root = await render();
    await act(async () => {
      field(root, 'Weight (tonnes)').props.onChangeText('14');
    });
    expect(button(root, 'Save changes').props.disabled).toBe(false);
    expect(says(root, '1 change: Weight')).toBe(true);
    await act(async () => {
      button(root, 'Save changes').props.onPress();
    });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledWith('bk_1', { weightTons: 14 });
    expect(mockGoBack).toHaveBeenCalledTimes(1);
    // The confirmation, set on Review Booking's own route for its toast.
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'SET_PARAMS',
      payload: {
        params: {
          saved: 'Booking #SMB214 updated — Weight. The customer and driver have been told.',
        },
      },
      source: 'review-1',
    });
  });

  it('hands nothing back to a screen that does not show it', async () => {
    const root = await render();
    mockState.routes[0] = { key: 'list-1', name: 'Tabs', params: {} as never };
    try {
      await saveAfter(root, () => field(root, 'Receiver').props.onChangeText('Suresh'));
      expect(mockGoBack).toHaveBeenCalledTimes(1);
      expect(mockDispatch).not.toHaveBeenCalled();
    } finally {
      mockState.routes[0] = { key: 'review-1', name: 'BookingReview', params: { bookingId: 'bk_1' } };
    }
  });

  it('gives the weight’s range under it', async () => {
    const root = await render();
    expect(says(root, '0.1 to 1000 tonnes')).toBe(true);
  });

  it('picks the package type from the web panel’s list, "Not set" first', async () => {
    const root = await render();
    const select = picker(root, 'select:Package type');
    expect(select.props.value).toBe('');
    expect((select.props.options as Array<{ label: string }>).map(o => o.label)).toEqual([
      'Not set',
      'Bundles',
      'Bags / Sacks',
      'Boxes / Cartons',
      'Pallets',
      'Drums / Barrels',
      'Loose Load',
      'Other',
    ]);
    await saveAfter(root, () => picker(root, 'select:Package type').props.onChange('bags'));
    expect(mockUpdate).toHaveBeenCalledWith('bk_1', { packageType: 'bags' });
  });

  it('keeps a package type the list does not know, marked as the current one', async () => {
    mockGet.mockResolvedValue({ ...BOOKING, packageType: 'Crates' });
    const root = await render();
    const select = picker(root, 'select:Package type');
    expect(select.props.value).toBe('Crates');
    expect((select.props.options as Array<{ label: string }>)[1].label).toBe('Crates (current)');
  });

  it('sends a chosen slot without moving the pickup time', async () => {
    const root = await render();
    await saveAfter(root, () => picker(root, 'select:Time slot').props.onChange('afternoon'));
    expect(mockUpdate).toHaveBeenCalledWith('bk_1', { timeSlot: 'afternoon' });
    expect(picker(root, 'time:Pickup time').props.value).toBe('09:00');
    expect(says(root, 'Dates and times are India time (IST).')).toBe(true);
  });

  it('sets the expected delivery’s time, and clears it with null', async () => {
    const root = await render();
    expect(picker(root, 'date:Expected delivery').props.value).toBe('2026-10-07');
    expect(picker(root, 'time:Delivery time').props.value).toBe('05:30');
    await act(async () => {
      picker(root, 'time:Delivery time').props.onChange('18:00');
    });
    expect(says(root, '1 change: Expected delivery')).toBe(true);
    const clear = root.findAll(
      node =>
        typeof node.props.onPress === 'function' &&
        node.props.accessibilityLabel === 'Clear the expected delivery',
    );
    expect(clear.length).toBeGreaterThan(0);
    await saveAfter(root, () => clear[0].props.onPress());
    expect(mockUpdate).toHaveBeenCalledWith('bk_1', { expectedAt: null });
    expect(mockDispatch.mock.calls[0][0].payload.params.saved).toBe(
      'Booking #SMB214 updated — Expected delivery. The customer and driver have been told.',
    );
  });

  it('refuses half an expected delivery', async () => {
    mockGet.mockResolvedValue({ ...BOOKING, expectedAt: null });
    const root = await render();
    // No clear button while there is nothing to clear.
    expect(
      root.findAll(node => node.props.accessibilityLabel === 'Clear the expected delivery'),
    ).toHaveLength(0);
    await saveAfter(root, () => picker(root, 'date:Expected delivery').props.onChange('2026-10-09'));
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(says(root, 'Choose a full date and time, or clear it')).toBe(true);
  });

  it('lets the address go when the place is typed by hand, and sends the place alone', async () => {
    const root = await render();
    await act(async () => {
      field(root, 'Pickup point').props.onChangeText('Medchal');
    });
    expect(field(root, 'Pickup address').props.value).toBe('');
    await act(async () => {
      button(root, 'Save changes').props.onPress();
    });
    expect(mockUpdate).toHaveBeenCalledWith('bk_1', { pickupPlace: 'Medchal' });
  });

  it('brings the address back when the old place is typed back', async () => {
    const root = await render();
    await act(async () => {
      field(root, 'Pickup point').props.onChangeText('Medchal');
    });
    await act(async () => {
      field(root, 'Pickup point').props.onChangeText('Kompally');
    });
    expect(field(root, 'Pickup address').props.value).toBe('Kompally, Hyderabad, Telangana');
    expect(button(root, 'Save changes').props.disabled).toBe(true);
  });

  it('keeps the server’s refusal on screen and stays open', async () => {
    mockUpdate.mockRejectedValue(new Error('Booking SMB214 is locked for billing'));
    const root = await render();
    await act(async () => {
      field(root, 'Receiver').props.onChangeText('Suresh');
    });
    await act(async () => {
      button(root, 'Save changes').props.onPress();
    });
    expect(mockUpdate).toHaveBeenCalledWith('bk_1', { receiverName: 'Suresh' });
    expect(says(root, 'Booking SMB214 is locked for billing')).toBe(true);
    expect(mockGoBack).not.toHaveBeenCalled();
    // Still there to try again.
    expect(button(root, 'Save changes').props.disabled).toBe(false);
  });

  describe("the phone's own Back", () => {
    const BACK = { type: 'GO_BACK' };
    const pressBack = async () => {
      await act(async () => {
        mockPreventRemove?.onPrevented({ data: { action: BACK } });
      });
    };
    const discardShown = (root: ReactTestInstance) =>
      root.findAll(node => node.props.testID === 'discard').length > 0;

    it('lets an untouched form go without asking', async () => {
      await render();
      expect(mockPreventRemove?.prevent).toBe(false);
    });

    it('asks before throwing unsaved edits away, and Discard leaves', async () => {
      const root = await render();
      await act(async () => {
        field(root, 'Receiver').props.onChangeText('Suresh');
      });
      expect(mockPreventRemove?.prevent).toBe(true);

      await pressBack();
      expect(discardShown(root)).toBe(true);
      expect(mockDispatch).not.toHaveBeenCalled();

      await act(async () => {
        root.findByProps({ testID: 'discard' }).props.onPress();
      });
      expect(mockGoBack).toHaveBeenCalledTimes(1);
      // That Back comes round the guard again — and is let through this time.
      await pressBack();
      expect(mockDispatch).toHaveBeenCalledWith(BACK);
    });

    it('lets the Back after a save through', async () => {
      const root = await render();
      await saveAfter(root, () => field(root, 'Receiver').props.onChangeText('Suresh'));
      expect(mockGoBack).toHaveBeenCalledTimes(1);
      mockDispatch.mockClear();
      await pressBack();
      expect(mockDispatch).toHaveBeenCalledWith(BACK);
      expect(discardShown(root)).toBe(false);
    });
  });

  it('says what to fix instead of sending what the server would refuse', async () => {
    const root = await render();
    await act(async () => {
      field(root, 'Material').props.onChangeText('');
    });
    await act(async () => {
      button(root, 'Save changes').props.onPress();
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(says(root, 'Enter what is being carried')).toBe(true);
    expect(says(root, 'Fix the fields marked in red, then save.')).toBe(true);
  });
});
