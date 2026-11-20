/**
 * The approve confirmation — the web's "Approve & assign" modal.
 *
 * It names the booking, the vehicle (plate and type) and the driver (name and
 * mobile); warns, in the web's words, that an off-duty driver stays offline
 * and untracked until they go online; shows a refusal inside itself; and
 * turns into the outcome rather than raising a second modal.
 */
jest.mock('@components/modals/CenterModal', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    CenterModal: ({ visible, children }: { visible: boolean; children?: unknown }) =>
      visible ? ReactLib.createElement(RN.View, null, children) : null,
  };
});
jest.mock('@components/common/Gradient', () => {
  const RN = require('react-native');
  return { Gradient: RN.View };
});
jest.mock('@components/common/RadialGlow', () => ({ RadialGlow: () => null }));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('@components/buttons/Button', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    Button: ({ label, onPress, disabled }: { label: string; onPress?: () => void; disabled?: boolean }) =>
      ReactLib.createElement(
        RN.Pressable,
        { onPress, disabled, accessibilityLabel: label },
        ReactLib.createElement(RN.Text, null, label),
      ),
  };
});
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { ApproveAssignDialog } from '../src/components/bookings/ApproveAssignDialog';

const flat = (node: ReactTestInstance): string =>
  node.children.map(c => (typeof c === 'string' ? c : flat(c))).join('');
const texts = (root: ReactTestInstance) => root.findAll(n => n.type === Text).map(flat);
const button = (root: ReactTestInstance, label: string) =>
  root.find(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function');

const base = {
  visible: true,
  reference: 'SMB214',
  route: 'Rajahmundry → Hyderabad',
  vehicle: { registration: 'TS07FH9530', type: '17 Ft Truck' },
  driver: { name: 'Prasad Varma', mobile: '9000000106', offDuty: false },
  onConfirm: jest.fn(),
  onCancel: jest.fn(),
};

const render = (props: Partial<React.ComponentProps<typeof ApproveAssignDialog>> = {}) => {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(<ApproveAssignDialog {...base} {...props} />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
};

it('names the booking, the vehicle and the driver', () => {
  const root = render();
  const all = texts(root);
  expect(all).toContain('#SMB214 · Rajahmundry → Hyderabad');
  expect(all).toContain('Vehicle · TS07FH9530 (17 Ft Truck)');
  expect(all).toContain('Driver · Prasad Varma (9000000106)');
  expect(all.some(t => t.includes('has signed off'))).toBe(false);
});

it('warns that an off-duty driver stays offline, and untracked, until online', () => {
  const root = render({ driver: { ...base.driver, offDuty: true } });
  expect(texts(root)).toContain(
    'Prasad Varma has signed off. Approving gives them the trip and notifies them — they stay offline, and untracked, until they go online to start it.',
  );
});

it('confirms and cancels, and sends nothing without both halves', () => {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  const root = render({ onConfirm, onCancel });
  act(() => button(root, 'Approve & assign').props.onPress());
  act(() => button(root, 'Cancel').props.onPress());
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onCancel).toHaveBeenCalledTimes(1);
  const empty = render({ vehicle: null });
  expect(button(empty, 'Approve & assign').props.disabled).toBe(true);
});

it('shows a refusal inside itself', () => {
  const root = render({ error: 'TS07FH9530 is already on trip SMT4' });
  expect(texts(root)).toContain('TS07FH9530 is already on trip SMT4');
});

it('turns into the outcome, with Done', () => {
  const onDone = jest.fn();
  const root = render({ done: 'The trip has been raised.', onDone });
  expect(texts(root)).toContain('Approved & dispatched');
  expect(texts(root)).toContain('The trip has been raised.');
  act(() => button(root, 'Done').props.onPress());
  expect(onDone).toHaveBeenCalled();
});

it('says the dashboard picked the pair', () => {
  const root = render({ picked: true });
  expect(
    texts(root).some(t => t.includes('the free lorry of the booked type and its own driver')),
  ).toBe(true);
});
