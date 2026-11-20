/**
 * The customer profile's account actions, as the web panel runs them:
 *
 *   - Block and Delete are offered with no trip running, and stand aside (with
 *     a note saying when they return) while one is; Unblock never does.
 *   - Blocked shows a BLOCKED badge and a red banner with Unblock.
 *   - The Invoice switch flips at once, PATCHes `{ enabled }`, and goes back —
 *     with the reason in a toast — if the server refuses.
 *   - A deleted customer lands the office back on the customers list.
 */
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockPopTo = jest.fn();
const mockGet = jest.fn();
const mockVerify = jest.fn();
const mockStats = jest.fn();
const mockShipments = jest.fn();
const mockWallet = jest.fn();
const mockSetInvoices = jest.fn();
const mockSheets: {
  block: Record<string, any> | null;
  remove: Record<string, any> | null;
} = { block: null, remove: null };

jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return {
    useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack, popTo: mockPopTo }),
    useRoute: () => ({ params: { customerId: 'c1' } }),
    // Focus is modelled as mount.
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
  customerService: {
    get: (...a: unknown[]) => mockGet(...a),
    verify: (...a: unknown[]) => mockVerify(...a),
  },
}));
jest.mock('@services/fleetRecords.service', () => ({
  customerRecordService: {
    stats: (...a: unknown[]) => mockStats(...a),
    shipments: (...a: unknown[]) => mockShipments(...a),
    wallet: (...a: unknown[]) => mockWallet(...a),
  },
}));
jest.mock('@services/accountAccess.service', () => ({
  customerAccessService: { setInvoices: (...a: unknown[]) => mockSetInvoices(...a) },
}));
// The sheets are tested on their own; here, that the screen opens them right.
jest.mock('@components/accounts/BlockAccountSheet', () => ({
  BlockAccountSheet: (props: Record<string, any>) => {
    mockSheets.block = props;
    return null;
  },
}));
jest.mock('@components/accounts/DeleteCustomerSheet', () => ({
  DeleteCustomerSheet: (props: Record<string, any>) => {
    mockSheets.remove = props;
    return null;
  },
}));
jest.mock('@components/fleet/RecordPanel', () => ({ MetricGrid: () => null, RecordLink: () => null }));
jest.mock('@components/fleet/ShipmentRow', () => ({ ShipmentRow: () => null }));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  const Pass = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  return {
    AppHeader: ({ title }: { title: string }) => h(RN.Text, null, title),
    Button: ({
      label,
      onPress,
      disabled,
      accessibilityLabel,
    }: {
      label: string;
      onPress?: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
    }) =>
      h(
        RN.Pressable,
        { onPress, disabled, accessibilityRole: 'button', accessibilityLabel: accessibilityLabel ?? label },
        h(RN.Text, null, label),
      ),
    Card: Pass,
    Content: Pass,
    Screen: Pass,
    // The un-verify confirmation: its words and both answers, when open.
    ConfirmDialog: ({
      visible,
      title,
      confirmLabel,
      onConfirm,
      onCancel,
    }: {
      visible: boolean;
      title: string;
      confirmLabel?: string;
      onConfirm: () => void;
      onCancel: () => void;
    }) =>
      visible
        ? h(
            RN.View,
            null,
            h(RN.Text, null, `DIALOG ${title}`),
            h(RN.Pressable, { onPress: onConfirm, accessibilityRole: 'button' }, h(RN.Text, null, `CONFIRM ${confirmLabel}`)),
            h(RN.Pressable, { onPress: onCancel, accessibilityRole: 'button' }, h(RN.Text, null, 'CANCEL')),
          )
        : null,
    Icon: () => null,
    IconWell: () => null,
    RadialGlow: () => null,
    ListState: ({ loading, error }: { loading?: boolean; error?: string | null }) =>
      loading ? h(RN.Text, null, 'LOADING') : error ? h(RN.Text, null, `Could not load: ${error}`) : null,
    Toast: ({ message, tone }: { message: string | null; tone?: string }) =>
      message ? h(RN.Text, null, `TOAST ${tone ?? 'success'}: ${message}`) : null,
    Toggle: ({
      value,
      onValueChange,
      disabled,
    }: {
      value: boolean;
      onValueChange: (next: boolean) => void;
      disabled?: boolean;
    }) =>
      h(RN.Pressable, {
        accessibilityRole: 'switch',
        accessibilityState: { checked: value, disabled },
        onPress: () => onValueChange(!value),
        disabled,
      }),
  };
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { CustomerDetailsScreen } from '../src/screens/CustomerDetailsScreen';

const CUSTOMER = {
  id: 'c1',
  company: 'Sri Sai Traders',
  contactName: 'Ravi',
  verified: true,
  city: 'Vizag',
  state: 'Andhra Pradesh',
  since: '2024-01-01T00:00:00.000Z',
  user: { mobile: '9876543210', active: true },
  _count: { bookings: 4 },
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
const toggle = (root: ReactTestInstance) =>
  root.find(node => node.props.accessibilityRole === 'switch' && typeof node.props.onPress === 'function');

async function renderScreen(customer: Record<string, unknown>, liveTrips: number | null) {
  mockGet.mockResolvedValue(customer);
  mockStats.mockResolvedValue(
    liveTrips === null
      ? { totalShipments: 4, activeShipments: 0, completedShipments: 4, pendingShipments: 0 }
      : { totalShipments: 4, activeShipments: 1, completedShipments: 3, pendingShipments: 0, liveTrips },
  );
  mockShipments.mockResolvedValue({ items: [], totalBilled: 0 });
  mockWallet.mockResolvedValue({ totals: { bills: 0, photos: 0 }, shipments: [] });
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<CustomerDetailsScreen />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
}

beforeEach(() => {
  [
    mockNavigate,
    mockGoBack,
    mockPopTo,
    mockGet,
    mockVerify,
    mockStats,
    mockShipments,
    mockWallet,
    mockSetInvoices,
  ].forEach(fn => fn.mockReset());
  mockSheets.block = null;
  mockSheets.remove = null;
});

describe('Block and Delete', () => {
  it('are offered when no trip of theirs is running', async () => {
    const root = await renderScreen(CUSTOMER, 0);
    expect(buttons(root, 'Block')).toHaveLength(1);
    expect(buttons(root, 'Delete')).toHaveLength(1);
    expect(screenText(root)).not.toContain('BLOCKED');
    expect(screenText(root)).not.toContain('return once');
  });

  it('stand aside while a trip runs, with a note saying when they return', async () => {
    const root = await renderScreen(CUSTOMER, 1);
    expect(buttons(root, 'Block')).toHaveLength(0);
    expect(buttons(root, 'Delete')).toHaveLength(0);
    expect(screenText(root)).toContain('Block and delete return once their trip is complete');
  });

  it('a blocked customer shows the badge and banner, and Unblock even mid-trip', async () => {
    const root = await renderScreen({ ...CUSTOMER, user: { ...CUSTOMER.user, active: false } }, 1);
    const text = screenText(root);
    expect(text).toContain('BLOCKED');
    expect(text).toContain('Blocked — this customer is signed out and cannot sign in or book.');
    // The banner's and the action row's.
    expect(buttons(root, 'Unblock').length).toBeGreaterThanOrEqual(1);
    expect(buttons(root, 'Block')).toHaveLength(0);
    expect(buttons(root, 'Delete')).toHaveLength(0);
    expect(text).toContain('Delete returns once their trip is complete');
  });

  it('Block opens the sheet, and its answer shows the customer blocked', async () => {
    const root = await renderScreen(CUSTOMER, 0);
    expect(mockSheets.block).toBeNull();
    await act(async () => {
      buttons(root, 'Block')[0].props.onPress();
    });
    expect(mockSheets.block).toMatchObject({
      owner: 'customer',
      accountId: 'c1',
      name: 'Sri Sai Traders',
      blocked: false,
    });
    mockGet.mockResolvedValue({ ...CUSTOMER, user: { ...CUSTOMER.user, active: false } });
    await act(async () => {
      mockSheets.block?.onDone({ id: 'c1', user: { active: false } }, true);
    });
    const text = screenText(root);
    expect(text).toContain('BLOCKED');
    expect(text).toContain('TOAST success: Sri Sai Traders is blocked — signed out of the customer app.');
    expect(buttons(root, 'Unblock').length).toBeGreaterThanOrEqual(1);
  });

  it('a deleted customer returns the office to the customers list', async () => {
    const root = await renderScreen(CUSTOMER, 0);
    await act(async () => {
      buttons(root, 'Delete')[0].props.onPress();
    });
    expect(mockSheets.remove).toMatchObject({ customerId: 'c1', company: 'Sri Sai Traders', blocked: false });
    await act(async () => {
      mockSheets.remove?.onDeleted('Sri Sai Traders');
    });
    expect(mockPopTo).toHaveBeenCalledWith('Customers');
  });
});

describe('the Invoice switch', () => {
  it('reads ON when the field is missing, flips at once and PATCHes { enabled }', async () => {
    let answer: (value: unknown) => void = () => undefined;
    mockSetInvoices.mockReturnValue(new Promise(resolve => (answer = resolve)));
    const root = await renderScreen(CUSTOMER, 0);
    expect(toggle(root).props.accessibilityState.checked).toBe(true);
    expect(screenText(root)).toContain('ON');
    expect(screenText(root)).not.toContain('INVOICES OFF');

    await act(async () => {
      toggle(root).props.onPress();
    });
    // Optimistic: off before the server has answered.
    expect(mockSetInvoices).toHaveBeenCalledWith('c1', false);
    expect(toggle(root).props.accessibilityState.checked).toBe(false);
    expect(screenText(root)).toContain('INVOICES OFF');

    await act(async () => {
      answer({ ...CUSTOMER, invoicesEnabled: false });
    });
    expect(toggle(root).props.accessibilityState.checked).toBe(false);
    expect(screenText(root)).toContain('INVOICES OFF');
    expect(screenText(root)).not.toContain('TOAST');
  });

  it('goes back, with the reason, when the server refuses', async () => {
    mockSetInvoices.mockRejectedValue(new Error('You do not have permission to change this.'));
    const root = await renderScreen({ ...CUSTOMER, invoicesEnabled: false }, 0);
    expect(toggle(root).props.accessibilityState.checked).toBe(false);
    expect(screenText(root)).toContain('INVOICES OFF');

    await act(async () => {
      toggle(root).props.onPress();
    });
    expect(mockSetInvoices).toHaveBeenCalledWith('c1', true);
    expect(toggle(root).props.accessibilityState.checked).toBe(false);
    expect(screenText(root)).toContain('INVOICES OFF');
    expect(screenText(root)).toContain('TOAST error: You do not have permission to change this.');
  });
});

describe('loading, verifying and the shipments read', () => {
  it('a failed read shows only the error — no empty profile with live buttons', async () => {
    mockGet.mockRejectedValue(new Error('Network Error'));
    mockStats.mockResolvedValue({});
    mockShipments.mockResolvedValue({ items: [], totalBilled: 0 });
    mockWallet.mockResolvedValue({ totals: { bills: 0, photos: 0 }, shipments: [] });
    let renderer: TestRenderer.ReactTestRenderer | null = null;
    await act(async () => {
      renderer = TestRenderer.create(<CustomerDetailsScreen />);
    });
    const root = (renderer as unknown as TestRenderer.ReactTestRenderer).root;
    const text = screenText(root);
    expect(text).toContain('Could not load: Network Error');
    expect(text).not.toContain('NOT VERIFIED');
    expect(buttons(root, 'Edit')).toHaveLength(0);
    expect(buttons(root, 'New Booking')).toHaveLength(0);
  });

  it('a refused verification is said in a toast, not swallowed', async () => {
    mockVerify.mockRejectedValue(new Error('GSTIN does not match the company name.'));
    const root = await renderScreen({ ...CUSTOMER, verified: false }, 0);
    await act(async () => {
      buttons(root, 'Verify account')[0].props.onPress();
    });
    expect(mockVerify).toHaveBeenCalledWith('c1', true);
    expect(screenText(root)).toContain('TOAST error: GSTIN does not match the company name.');
    expect(buttons(root, 'Verify account')).toHaveLength(1);
  });

  /* Un-verify stops trips being assigned — it asks first (web B17, in the app too). */
  it('asks before un-verifying, and only the confirmation un-verifies', async () => {
    mockVerify.mockResolvedValue(undefined);
    const root = await renderScreen({ ...CUSTOMER, verified: true }, 0);
    await act(async () => {
      buttons(root, 'Un-verify')[0].props.onPress();
    });
    expect(mockVerify).not.toHaveBeenCalled();
    expect(screenText(root)).toContain('DIALOG Un-verify this account?');
    await act(async () => {
      buttons(root, 'CANCEL')[0].props.onPress();
    });
    expect(mockVerify).not.toHaveBeenCalled();
    await act(async () => {
      buttons(root, 'Un-verify')[0].props.onPress();
    });
    await act(async () => {
      buttons(root, 'CONFIRM Un-verify')[0].props.onPress();
    });
    expect(mockVerify).toHaveBeenCalledWith('c1', false);
  });

  it('a failed shipments read is not "has not booked a shipment yet"', async () => {
    const root = await (async () => {
      mockGet.mockResolvedValue(CUSTOMER);
      mockStats.mockResolvedValue({ totalShipments: 4 });
      mockShipments.mockRejectedValue(new Error('Timed out'));
      mockWallet.mockResolvedValue({ totals: { bills: 0, photos: 0 }, shipments: [] });
      let renderer: TestRenderer.ReactTestRenderer | null = null;
      await act(async () => {
        renderer = TestRenderer.create(<CustomerDetailsScreen />);
      });
      return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
    })();
    const text = screenText(root);
    expect(text).toContain('Could not load shipments. Timed out');
    expect(text).not.toContain('has not booked a shipment yet');
  });

  /*
   * A verified account with no GSTIN read "GST VERIFIED" and "GST YES" beside
   * "GSTIN Not provided" (found end to end on MOB Logistics Pvt Ltd).
   */
  it('claims GST only when a GSTIN is on file', async () => {
    const without = await renderScreen({ ...CUSTOMER, verified: true, gstin: null }, 0);
    expect(screenText(without)).toContain('VERIFIED');
    expect(screenText(without)).not.toContain('GST VERIFIED');
    expect(screenText(without)).toContain('NO | GST');
    const withGst = await renderScreen({ ...CUSTOMER, verified: true, gstin: '36AABCS1234H1Z5' }, 0);
    expect(screenText(withGst)).toContain('GST VERIFIED');
    expect(screenText(withGst)).toContain('YES | GST');
  });

  it('an unreadable "since" date draws a dash, not NaN', async () => {
    const root = await renderScreen({ ...CUSTOMER, since: 'not a date' }, 0);
    expect(screenText(root)).not.toContain('NaN');
  });
});
