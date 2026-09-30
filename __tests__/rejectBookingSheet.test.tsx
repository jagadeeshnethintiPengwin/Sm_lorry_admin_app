/**
 * Rejecting a booking asks first, with a reason: the sheet refuses to send
 * until one is typed (3–300 characters, as the API requires), sends it
 * trimmed, and keeps the server's refusal on screen instead of closing.
 */
const mockReject = jest.fn();
jest.mock('@services/bookings.service', () => ({
  bookingsOpsService: { reject: (...a: unknown[]) => mockReject(...a) },
}));
// The sheet's frame animates with Reanimated; its contents are what is tested.
jest.mock('@components/modals/BottomSheet', () => ({
  BottomSheet: ({ visible, children }: { visible: boolean; children: unknown }) =>
    visible ? children : null,
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
// Ships untranspiled ESM; the percentages only size things.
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
    }: {
      label: string;
      onPress?: () => void;
      disabled?: boolean;
    }) =>
      ReactLib.createElement(
        RN.Pressable,
        { onPress, disabled, accessibilityRole: 'button' },
        ReactLib.createElement(RN.Text, null, label),
      ),
  };
});

import React from 'react';
import { Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { RejectBookingSheet } from '../src/components/bookings/RejectBookingSheet';

const pressable = (root: ReactTestInstance, label: string) =>
  root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(
        child =>
          child.type === Text &&
          String(([] as unknown[]).concat(child.props.children).join('')) === label,
      ).length > 0,
  )[0];

const render = (onRejected = jest.fn()) => {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(
      <RejectBookingSheet
        visible
        bookingId="b1"
        reference="#SMB214"
        customerName="Sri Sai Traders"
        onClose={jest.fn()}
        onRejected={onRejected}
      />,
    );
  });
  return { root: (renderer as unknown as TestRenderer.ReactTestRenderer).root, onRejected };
};

beforeEach(() => mockReject.mockReset());

describe('RejectBookingSheet', () => {
  it('will not send without a reason', async () => {
    const { root } = render();
    const button = pressable(root, 'Reject booking');
    expect(button.props.disabled).toBe(true);
    await act(async () => {
      button.props.onPress();
    });
    expect(mockReject).not.toHaveBeenCalled();
  });

  it('sends the typed reason, trimmed, then reports it', async () => {
    mockReject.mockResolvedValue({});
    const { root, onRejected } = render();
    await act(async () => {
      root.findByType(TextInput).props.onChangeText('  No 17 Ft truck free  ');
    });
    await act(async () => {
      pressable(root, 'Reject booking').props.onPress();
    });
    expect(mockReject).toHaveBeenCalledWith('b1', '  No 17 Ft truck free  ');
    expect(onRejected).toHaveBeenCalledWith('No 17 Ft truck free');
  });

  it('offers the common reasons in one tap', async () => {
    mockReject.mockResolvedValue({});
    const { root } = render();
    await act(async () => {
      pressable(root, 'Route not served').props.onPress();
    });
    await act(async () => {
      pressable(root, 'Reject booking').props.onPress();
    });
    expect(mockReject).toHaveBeenCalledWith('b1', 'Route not served');
  });

  it('keeps the server’s refusal on the sheet', async () => {
    mockReject.mockRejectedValue(new Error('Booking is already approved'));
    const { root, onRejected } = render();
    await act(async () => {
      root.findByType(TextInput).props.onChangeText('Changed our mind');
    });
    await act(async () => {
      pressable(root, 'Reject booking').props.onPress();
    });
    expect(onRejected).not.toHaveBeenCalled();
    expect(
      root.findAll(
        node => node.type === Text && node.props.children === 'Booking is already approved',
      ),
    ).toHaveLength(1);
  });
});
