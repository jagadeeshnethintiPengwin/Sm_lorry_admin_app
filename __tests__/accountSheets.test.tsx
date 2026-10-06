/**
 * The block / unblock sheet (customers and drivers) and the customer delete
 * sheet: each asks first, sends the right call, and keeps the server's
 * refusal on the sheet; the delete sheet reads what deleting would do first
 * and lights Delete customer only once DELETE is typed.
 */
const mockCustomer = {
  block: jest.fn(),
  unblock: jest.fn(),
  deletion: jest.fn(),
  remove: jest.fn(),
  setInvoices: jest.fn(),
};
const mockDriver = { block: jest.fn(), unblock: jest.fn() };
jest.mock('@services/accountAccess.service', () => ({
  customerAccessService: {
    block: (...a: unknown[]) => mockCustomer.block(...a),
    unblock: (...a: unknown[]) => mockCustomer.unblock(...a),
    deletion: (...a: unknown[]) => mockCustomer.deletion(...a),
    remove: (...a: unknown[]) => mockCustomer.remove(...a),
    setInvoices: (...a: unknown[]) => mockCustomer.setInvoices(...a),
  },
  driverAccessService: {
    block: (...a: unknown[]) => mockDriver.block(...a),
    unblock: (...a: unknown[]) => mockDriver.unblock(...a),
  },
}));
// The sheet's frame animates with Reanimated; its contents are what is tested.
jest.mock('@components/modals/BottomSheet', () => ({
  BottomSheet: ({ visible, children }: { visible: boolean; children: unknown }) =>
    visible ? children : null,
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
// The app's Button springs with Reanimated; a plain pressable keeps its contract.
jest.mock('@components/buttons/Button', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    Button: ({
      label,
      onPress,
      disabled,
      loading,
    }: {
      label: string;
      onPress?: () => void;
      disabled?: boolean;
      loading?: boolean;
    }) =>
      ReactLib.createElement(
        RN.Pressable,
        { onPress, disabled: disabled || loading, accessibilityRole: 'button' },
        ReactLib.createElement(RN.Text, null, label),
      ),
  };
});

import React from 'react';
import { Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { BlockAccountSheet } from '../src/components/accounts/BlockAccountSheet';
import { DeleteCustomerSheet } from '../src/components/accounts/DeleteCustomerSheet';

const textOf = (node: ReactTestInstance): string =>
  node.children
    .map(child => (typeof child === 'string' ? child : textOf(child)))
    .join('');

/** Everything written on screen, as one string. */
const screenText = (root: ReactTestInstance) =>
  root
    .findAll(node => node.type === Text)
    .map(textOf)
    .join(' | ');

/** The pressable whose own label reads `label`. */
const button = (root: ReactTestInstance, label: string) =>
  root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.type === Text && textOf(child) === label).length > 0,
  )[0];

const flush = () => act(async () => {});

beforeEach(() => {
  Object.values(mockCustomer).forEach(fn => fn.mockReset());
  Object.values(mockDriver).forEach(fn => fn.mockReset());
});

/* ------------------------------------------------------------- block */

describe('BlockAccountSheet', () => {
  const renderBlock = (props: Partial<React.ComponentProps<typeof BlockAccountSheet>> = {}) => {
    const onDone = jest.fn();
    const onClose = jest.fn();
    let renderer: TestRenderer.ReactTestRenderer | null = null;
    act(() => {
      renderer = TestRenderer.create(
        <BlockAccountSheet
          visible
          owner="customer"
          accountId="c1"
          name="Sri Sai Traders"
          blocked={false}
          onClose={onClose}
          onDone={onDone}
          {...props}
        />,
      );
    });
    return {
      root: (renderer as unknown as TestRenderer.ReactTestRenderer).root,
      onDone,
      onClose,
    };
  };

  it('explains a customer block, then blocks and hands back the answer', async () => {
    const updated = { id: 'c1', user: { active: false } };
    mockCustomer.block.mockResolvedValue(updated);
    const { root, onDone } = renderBlock();
    expect(screenText(root)).toContain('Block customer?');
    expect(screenText(root)).toContain(
      'Sri Sai Traders is signed out of the customer app at once, and cannot sign in or book until you unblock them.',
    );
    expect(screenText(root)).toContain('Nothing is deleted');
    // The company leads in bold, its own run inside the sentence — the web's <strong>.
    const named = root.findAll(
      node => node.type === Text && textOf(node) === 'Sri Sai Traders',
    );
    expect(named).toHaveLength(1);
    expect(named[0].props.style).toMatchObject({ fontFamily: 'PlusJakartaSans-ExtraBold' });
    const sentence = root.find(
      node => node.type === Text && textOf(node).startsWith('Sri Sai Traders is signed out'),
    );
    expect(sentence.findAll(node => node === named[0])).toHaveLength(1);
    await act(async () => {
      button(root, 'Block').props.onPress();
    });
    expect(mockCustomer.block).toHaveBeenCalledWith('c1');
    expect(mockCustomer.unblock).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledWith(updated, true);
  });

  it('unblocks a blocked customer', async () => {
    mockCustomer.unblock.mockResolvedValue({ id: 'c1', user: { active: true } });
    const { root, onDone } = renderBlock({ blocked: true });
    expect(screenText(root)).toContain('Unblock customer?');
    expect(screenText(root)).toContain('Keep blocked');
    await act(async () => {
      button(root, 'Unblock').props.onPress();
    });
    expect(mockCustomer.unblock).toHaveBeenCalledWith('c1');
    expect(onDone).toHaveBeenCalledWith({ id: 'c1', user: { active: true } }, false);
  });

  it('blocks a driver through the driver route, with the driver’s words', async () => {
    mockDriver.block.mockResolvedValue({ id: 'd1' });
    const { root, onDone } = renderBlock({ owner: 'driver', accountId: 'd1', name: 'Ramesh Kumar' });
    expect(screenText(root)).toContain('Block driver?');
    expect(screenText(root)).toContain('set off duty');
    expect(screenText(root)).toContain('roster record and every trip they drove stay');
    await act(async () => {
      button(root, 'Block').props.onPress();
    });
    expect(mockDriver.block).toHaveBeenCalledWith('d1');
    expect(mockCustomer.block).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledWith({ id: 'd1' }, true);
  });

  it('keeps the server’s refusal on the sheet', async () => {
    mockDriver.block.mockRejectedValue(
      new Error('Ramesh Kumar is on trip SMT166 — block them once it is complete.'),
    );
    const { root, onDone, onClose } = renderBlock({ owner: 'driver', accountId: 'd1' });
    await act(async () => {
      button(root, 'Block').props.onPress();
    });
    expect(onDone).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screenText(root)).toContain('Ramesh Kumar is on trip SMT166 — block them once it is complete.');
    // Still there to try again or keep things as they are.
    expect(button(root, 'Block')).toBeTruthy();
    await act(async () => {
      button(root, 'Keep active').props.onPress();
    });
    expect(onClose).toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------ delete */

describe('DeleteCustomerSheet', () => {
  const renderDelete = (blocked = false) => {
    const onDeleted = jest.fn();
    const onClose = jest.fn();
    let renderer: TestRenderer.ReactTestRenderer | null = null;
    act(() => {
      renderer = TestRenderer.create(
        <DeleteCustomerSheet
          visible
          customerId="c1"
          company="Sri Sai Traders"
          blocked={blocked}
          onClose={onClose}
          onDeleted={onDeleted}
        />,
      );
    });
    return {
      root: (renderer as unknown as TestRenderer.ReactTestRenderer).root,
      onDeleted,
      onClose,
    };
  };

  const preview = (over: Record<string, unknown> = {}) => ({
    canDelete: true,
    blockers: [],
    erase: false,
    company: 'Sri Sai Traders',
    bookings: 4,
    trips: 3,
    ...over,
  });

  it('checks what deleting would do before offering it', async () => {
    mockCustomer.deletion.mockReturnValue(new Promise(() => undefined));
    const { root } = renderDelete();
    expect(mockCustomer.deletion).toHaveBeenCalledWith('c1');
    expect(screenText(root)).toContain('Checking what deleting this account would do…');
    expect(button(root, 'Delete customer')).toBeUndefined();
  });

  it('shows what stops it, and only Close', async () => {
    mockCustomer.deletion.mockResolvedValue(
      preview({
        canDelete: false,
        blockers: ['An unpaid balance of ₹4,500 is outstanding.', 'Booking SMB214 is awaiting approval.'],
      }),
    );
    const { root, onClose } = renderDelete();
    await flush();
    const text = screenText(root);
    expect(text).toContain('Sri Sai Traders can’t be deleted yet.');
    expect(text).toContain('An unpaid balance of ₹4,500 is outstanding.');
    expect(text).toContain('Booking SMB214 is awaiting approval.');
    expect(text).toContain('block the account instead');
    expect(button(root, 'Delete customer')).toBeUndefined();
    expect(root.findAllByType(TextInput)).toHaveLength(0);
    await act(async () => {
      button(root, 'Close').props.onPress();
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('does not suggest blocking an account already blocked', async () => {
    mockCustomer.deletion.mockResolvedValue(preview({ canDelete: false, blockers: ['x'] }));
    const { root } = renderDelete(true);
    await flush();
    expect(screenText(root)).not.toContain('block the account instead');
  });

  it('says an account that never booked is erased outright', async () => {
    mockCustomer.deletion.mockResolvedValue(preview({ erase: true, bookings: 0, trips: 0 }));
    const { root } = renderDelete();
    await flush();
    const text = screenText(root);
    expect(text).toContain('has never booked');
    expect(text).toContain('permanently erased');
    expect(text).not.toContain('REMOVED');
    expect(text).toContain('This cannot be undone.');
  });

  it('says what goes and what is kept otherwise', async () => {
    mockCustomer.deletion.mockResolvedValue(preview());
    const { root } = renderDelete();
    await flush();
    const text = screenText(root);
    expect(text).toContain('is removed from your customers and signed out of the app for good.');
    expect(text).toContain('REMOVED');
    expect(text).toContain('Login, contact name, e-mail and photo. Their number is freed to sign up again.');
    expect(text).toContain('KEPT');
    expect(text).toContain('4 bookings, 3 trips, payments and invoices — GST law needs them kept.');
    expect(text).toContain('This cannot be undone.');
  });

  it('lights Delete customer only once DELETE is typed, then deletes', async () => {
    mockCustomer.deletion.mockResolvedValue(preview());
    mockCustomer.remove.mockResolvedValue(undefined);
    const { root, onDeleted } = renderDelete();
    await flush();
    expect(button(root, 'Delete customer').props.disabled).toBe(true);
    await act(async () => {
      root.findByType(TextInput).props.onChangeText('DELET');
    });
    expect(button(root, 'Delete customer').props.disabled).toBe(true);
    await act(async () => {
      button(root, 'Delete customer').props.onPress?.();
    });
    expect(mockCustomer.remove).not.toHaveBeenCalled();
    await act(async () => {
      root.findByType(TextInput).props.onChangeText('delete');
    });
    expect(button(root, 'Delete customer').props.disabled).toBe(false);
    await act(async () => {
      button(root, 'Delete customer').props.onPress();
    });
    expect(mockCustomer.remove).toHaveBeenCalledWith('c1');
    expect(onDeleted).toHaveBeenCalledWith('Sri Sai Traders');
  });

  it('keeps a refused delete on the sheet', async () => {
    mockCustomer.deletion.mockResolvedValue(preview());
    mockCustomer.remove.mockRejectedValue(new Error('A trip for this customer has just started.'));
    const { root, onDeleted } = renderDelete();
    await flush();
    await act(async () => {
      root.findByType(TextInput).props.onChangeText('DELETE');
    });
    await act(async () => {
      button(root, 'Delete customer').props.onPress();
    });
    expect(onDeleted).not.toHaveBeenCalled();
    expect(screenText(root)).toContain('A trip for this customer has just started.');
  });

  it('says so when the check itself fails', async () => {
    mockCustomer.deletion.mockRejectedValue(new Error('Could not reach the server'));
    const { root } = renderDelete();
    await flush();
    expect(screenText(root)).toContain('Could not reach the server');
    expect(button(root, 'Delete customer')).toBeUndefined();
    expect(button(root, 'Close')).toBeTruthy();
  });
});
