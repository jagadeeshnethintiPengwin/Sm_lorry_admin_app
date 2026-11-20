/**
 * Settings → Security on the phone, as the web panel's section
 * (`settings/ReviewSignIn.tsx`):
 *
 *   - the test numbers are read, listed, added (with a random code), removed,
 *     and saved as `reviewAccounts`, canonical;
 *   - a simple code is allowed and said — "Simple code — anyone who tries…" —
 *     never refused, for the review number or a test number;
 *   - a half-typed test number holds Save with the card's sentence;
 *   - the session timeout and the IP allowlist are read and saved.
 */
const mockAll = jest.fn();
const mockStatus = jest.fn();
const mockSave = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
  useFocusEffect: () => undefined,
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@store/index', () => ({
  useAppSelector: (pick: (state: unknown) => unknown) =>
    pick({ auth: { profile: { role: 'OWNER' } } }),
}));
jest.mock('@services/auth.service', () => ({
  authService: { getProfile: () => Promise.resolve({ role: 'OWNER' }) },
}));
jest.mock('@services/settings.service', () => ({
  settingsService: {
    all: (...a: unknown[]) => mockAll(...a),
    status: (...a: unknown[]) => mockStatus(...a),
    saveSecurity: (...a: unknown[]) => mockSave(...a),
  },
}));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  const Pass = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  return {
    Screen: Pass,
    Content: Pass,
    Footer: Pass,
    Card: Pass,
    AppHeader: ({ title }: { title: string }) => h(RN.Text, null, title),
    Icon: () => null,
    ListState: () => null,
    Toast: ({ message }: { message: string | null }) =>
      message ? h(RN.Text, null, `TOAST ${message}`) : null,
    Toggle: (props: { value: boolean; onValueChange: (v: boolean) => void; accessibilityLabel: string }) =>
      h(RN.Switch, props),
    Select: (props: {
      label: string;
      value: string;
      onChange: (v: string) => void;
    }) =>
      h(
        RN.View,
        { accessibilityLabel: props.label, onChange: props.onChange },
        h(RN.Text, null, `SELECT ${props.label}: ${props.value}`),
      ),
    Button: (props: { label: string; disabled?: boolean; onPress: () => void }) =>
      h(
        RN.Pressable,
        { onPress: props.onPress, disabled: props.disabled, accessibilityLabel: props.label },
        h(RN.Text, null, props.label),
      ),
  };
});

import React from 'react';
import { Text, TextInput, View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { SecuritySettingsScreen } from '../src/screens/SecuritySettingsScreen';

const SIMPLE =
  'Simple code — anyone who tries this number with it can open the account. Use it only for a test account with no real customer data.';

beforeEach(() => {
  [mockAll, mockStatus, mockSave].forEach(fn => fn.mockReset());
  mockStatus.mockResolvedValue({});
  mockSave.mockResolvedValue(undefined);
  mockAll.mockResolvedValue({
    security: {
      twoFactor: true,
      twoStepDelivery: 'phone',
      twoStepPhone: '+919704563679',
      reviewPhone: '+919912652752',
      reviewCode: '480173',
      reviewAccounts: [{ phone: '+919876543211', code: '123456' }],
      sessionTimeout: '2 hours',
      ipAllowlist: '103.21.44.0/24',
    },
  });
});

async function render() {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<SecuritySettingsScreen />);
  });
  await act(async () => {});
  return root;
}

const texts = (root: TestRenderer.ReactTestRenderer) =>
  root.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
const field = (root: TestRenderer.ReactTestRenderer, label: string) =>
  root.root.find(node => node.type === TextInput && node.props.accessibilityLabel === label);
const press = async (root: TestRenderer.ReactTestRenderer, label: string) => {
  const target = root.root.findAll(
    node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function',
  )[0];
  await act(async () => {
    target.props.onPress();
  });
};

it('lists the stored test numbers, and says a simple code is simple rather than refusing it', async () => {
  const root = await render();
  expect(field(root, 'Test number 1').props.value).toBe('9876543211');
  expect(field(root, 'Code for test number 1').props.value).toBe('123456');
  expect(texts(root)).toContain(SIMPLE);
  expect(texts(root).join(' ')).not.toMatch(/too easy/);
});

it('a simple review code is saved, not refused', async () => {
  const root = await render();
  await act(async () => {
    field(root, 'Review sign-in code').props.onChangeText('111111');
  });
  expect(texts(root)).toContain(SIMPLE);
  await press(root, 'Save changes');
  expect(mockSave).toHaveBeenCalledWith(
    expect.objectContaining({ reviewPhone: '+919912652752', reviewCode: '111111' }),
  );
});

it('adds a test number with a random code, and saves the list canonical with the session rules', async () => {
  const root = await render();
  await press(root, 'Add test number');
  const code = field(root, 'Code for test number 2').props.value;
  expect(code).toMatch(/^\d{6}$/);
  await act(async () => {
    field(root, 'Test number 2').props.onChangeText('98765 43212');
    field(root, 'IP allowlist').props.onChangeText('10.0.0.0/8');
  });
  const timeout = root.root.find(
    node => node.type === View && node.props.accessibilityLabel === 'Session Timeout',
  );
  await act(async () => {
    timeout.props.onChange('24 hours');
  });
  await press(root, 'Save changes');
  expect(mockSave).toHaveBeenCalledWith({
    twoFactor: true,
    twoStepDelivery: 'phone',
    twoStepPhone: '+919704563679',
    reviewPhone: '+919912652752',
    reviewCode: '480173',
    reviewAccounts: [
      { phone: '+919876543211', code: '123456' },
      { phone: '+919876543212', code },
    ],
    sessionTimeout: '24 hours',
    ipAllowlist: '10.0.0.0/8',
  });
});

it('removes a test number — an emptied list is sent as empty', async () => {
  const root = await render();
  await press(root, 'Remove test number 1');
  expect(texts(root)).toContain('No test numbers.');
  await press(root, 'Save changes');
  expect(mockSave.mock.calls[0][0].reviewAccounts).toEqual([]);
});

it('holds Save on a half-typed test number, in the card’s words', async () => {
  const root = await render();
  await act(async () => {
    field(root, 'Test number 1').props.onChangeText('98765');
  });
  expect(texts(root)).toContain('Enter a 10-digit mobile number.');
  await press(root, 'Save changes');
  expect(mockSave).not.toHaveBeenCalled();
  expect(texts(root)).toContain('Test number 1: Enter a 10-digit mobile number.');
});

it('names a test number that repeats the review number', async () => {
  const root = await render();
  await act(async () => {
    field(root, 'Test number 1').props.onChangeText('9912652752');
  });
  expect(texts(root)).toContain('This number is already listed.');
});

it('stops at ten test numbers', async () => {
  mockAll.mockResolvedValue({
    security: {
      reviewAccounts: Array.from({ length: 10 }, (_, i) => ({
        phone: `+9198765432${String(i).padStart(2, '0')}`,
        code: '480173',
      })),
    },
  });
  const root = await render();
  const add = root.root.findAll(
    node => node.props.accessibilityLabel === 'Add test number' && typeof node.props.onPress === 'function',
  )[0];
  expect(add.props.disabled).toBe(true);
  expect(texts(root)).toContain('Up to 10 test numbers.');
});

it('reads the stored session timeout and allowlist', async () => {
  const root = await render();
  expect(texts(root)).toContain('SELECT Session Timeout: 2 hours');
  expect(field(root, 'IP allowlist').props.value).toBe('103.21.44.0/24');
});
