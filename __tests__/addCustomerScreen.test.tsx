/**
 * Add / Edit Customer, held to the web panel's form and profile:
 *
 * Edit sends only what changed (`CustomerProfile.tsx` → `saveEdit`):
 *   - nothing changed closes without a write;
 *   - an untouched field — a stored state off the picker's list, a contact
 *     name the stricter update rules would refuse — is never re-sent, so an
 *     older account stays editable;
 *   - a cleared optional field is left out; the business type goes when moved;
 *   - the stored `+91 98765 43210` fills the field as its ten digits;
 *   - a read that fails says so, with a retry.
 *
 * Add follows `NewCustomerForm.tsx`: the email is required, the state list is
 * the panel's, a picked address fills the State, and only the create DTO's
 * fields are sent — the business type rides on an update straight after, the
 * PIN on the end of the address line.
 */
const mockGoBack = jest.fn();
const mockGet = jest.fn();
const mockUpdate = jest.fn();
const mockCreate = jest.fn();
const mockPlace: { onSelect: ((d: Record<string, unknown>) => void) | null } = { onSelect: null };
const mockRoute: { params: Record<string, unknown> | undefined } = {
  params: { customerId: 'c1' },
};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
  useRoute: () => mockRoute,
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@services/fleet.service', () => ({
  customerService: {
    get: (...a: unknown[]) => mockGet(...a),
    update: (...a: unknown[]) => mockUpdate(...a),
    create: (...a: unknown[]) => mockCreate(...a),
  },
}));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  const Pass = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  const Field = ({
    label,
    accessibilityLabel,
    value,
    onChangeText,
  }: {
    label?: string;
    accessibilityLabel?: string;
    value: string;
    onChangeText: (text: string) => void;
  }) =>
    h(RN.TextInput, { accessibilityLabel: accessibilityLabel ?? label, value, onChangeText });
  return {
    AppHeader: ({ title }: { title: string }) => h(RN.Text, null, title),
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityRole: 'button' }, h(RN.Text, null, label)),
    Card: Pass,
    Content: Pass,
    Footer: Pass,
    Screen: Pass,
    Icon: () => null,
    Input: Field,
    PlaceInput: (props: {
      label?: string;
      value: string;
      onChangeText: (text: string) => void;
      onSelect: (d: Record<string, unknown>) => void;
    }) => {
      mockPlace.onSelect = props.onSelect;
      return Field(props);
    },
    // The chosen option's label, and every option, so both can be read.
    Select: ({
      options,
      value,
      placeholder,
      onChange,
    }: {
      options: Array<{ label: string; value: string }>;
      value: string;
      placeholder?: string;
      onChange: (v: string) => void;
    }) =>
      h(
        RN.View,
        { accessibilityLabel: 'State picker', onChange },
        h(RN.Text, null, `STATE ${options.find(o => o.value === value)?.label ?? placeholder ?? ''}`),
        ...options.map(o => h(RN.Text, { key: o.value }, `OPTION ${o.label}`)),
      ),
  };
});

import React from 'react';
import { Text, TextInput, View } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { AddCustomerScreen } from '../src/screens/AddCustomerScreen';

const CUSTOMER = {
  id: 'c1',
  company: 'Sri Sai Traders',
  contactName: 'Ravi Kumar',
  email: 'ravi@sri.in',
  addressLine: 'Plot 42, Industrial Estate',
  city: 'Bhubaneswar',
  state: 'Odisha',
  gstin: null,
  businessType: 'COMPANY',
  user: { mobile: '+91 98765 43210' },
};

const textOf = (node: ReactTestInstance): string =>
  node.children.map(child => (typeof child === 'string' ? child : textOf(child))).join('');
const screenText = (root: ReactTestInstance) =>
  root
    .findAll(node => node.type === Text)
    .map(textOf)
    .join(' | ');
const pressLabelled = async (root: ReactTestInstance, label: string) => {
  const target = root.find(
    node =>
      typeof node.props.onPress === 'function' &&
      (node.props.accessibilityLabel === label ||
        (node.props.accessibilityRole === 'button' &&
          node.findAll(child => child.type === Text && textOf(child) === label).length > 0)),
  );
  await act(async () => {
    target.props.onPress();
  });
};
const field = (root: ReactTestInstance, label: string) =>
  root.find(node => node.type === TextInput && node.props.accessibilityLabel === label);
const type = async (root: ReactTestInstance, label: string, text: string) => {
  await act(async () => {
    field(root, label).props.onChangeText(text);
  });
};

async function renderScreen() {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<AddCustomerScreen />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
}

beforeEach(() => {
  [mockGoBack, mockGet, mockUpdate, mockCreate].forEach(fn => fn.mockReset());
  mockPlace.onSelect = null;
  mockRoute.params = { customerId: 'c1' };
  mockUpdate.mockResolvedValue({ id: 'c1' });
});

describe('Edit Customer — only what changed', () => {
  it('closes without a write when nothing changed', async () => {
    mockGet.mockResolvedValue(CUSTOMER);
    const root = await renderScreen();
    await pressLabelled(root, 'Save Changes');
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('keeps a state the picker does not list, and never re-sends it untouched', async () => {
    mockGet.mockResolvedValue(CUSTOMER);
    const root = await renderScreen();
    expect(screenText(root)).toContain('STATE Odisha');
    await type(root, 'City', 'Cuttack');
    await pressLabelled(root, 'Save Changes');
    expect(mockUpdate).toHaveBeenCalledWith('c1', { city: 'Cuttack' });
  });

  it('sends a newly picked state as itself', async () => {
    mockGet.mockResolvedValue({ ...CUSTOMER, state: 'Andhra Pradesh' });
    const root = await renderScreen();
    expect(screenText(root)).toContain('STATE Andhra Pradesh');
    expect(screenText(root)).not.toContain('OPTION Odisha');
    const picker = root.find(node => node.type === View && node.props.accessibilityLabel === 'State picker');
    await act(async () => {
      picker.props.onChange('Telangana');
    });
    await pressLabelled(root, 'Save Changes');
    expect(mockUpdate).toHaveBeenCalledWith('c1', { state: 'Telangana' });
  });

  it('an account with no state is saved with none — not Telangana', async () => {
    mockGet.mockResolvedValue({ ...CUSTOMER, state: null });
    const root = await renderScreen();
    await type(root, 'City', 'Cuttack');
    await pressLabelled(root, 'Save Changes');
    expect(mockUpdate.mock.calls[0][1]).not.toHaveProperty('state');
  });

  it('does not re-send an old contact name the stricter edit rules would refuse', async () => {
    mockGet.mockResolvedValue({ ...CUSTOMER, contactName: 'Ravi K. (Mgr) 2' });
    const root = await renderScreen();
    await type(root, 'Full Address', 'Plot 7, Sanathnagar');
    await pressLabelled(root, 'Save Changes');
    expect(mockUpdate).toHaveBeenCalledWith('c1', { addressLine: 'Plot 7, Sanathnagar' });
  });

  it('leaves a cleared email out — the API cannot blank it', async () => {
    mockGet.mockResolvedValue(CUSTOMER);
    const root = await renderScreen();
    await type(root, 'Email', '');
    await type(root, 'City', 'Cuttack');
    await pressLabelled(root, 'Save Changes');
    expect(mockUpdate).toHaveBeenCalledWith('c1', { city: 'Cuttack' });
  });

  it('sends the business type when it moved', async () => {
    mockGet.mockResolvedValue(CUSTOMER);
    const root = await renderScreen();
    await pressLabelled(root, 'Individual');
    await pressLabelled(root, 'Save Changes');
    expect(mockUpdate).toHaveBeenCalledWith('c1', { businessType: 'INDIVIDUAL' });
  });

  it('fills the +91 field with the ten digits of the stored number', async () => {
    mockGet.mockResolvedValue(CUSTOMER);
    const root = await renderScreen();
    expect(field(root, 'Mobile number').props.value).toBe('9876543210');
  });

  it('a failed read says so, and Try again reads it once more', async () => {
    mockGet.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValueOnce(CUSTOMER);
    const root = await renderScreen();
    expect(screenText(root)).toContain('Could not load this customer’s details');
    await pressLabelled(root, 'TRY AGAIN');
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(screenText(root)).not.toContain('Could not load');
    expect(screenText(root)).toContain('STATE Odisha');
  });

  it('refuses a mobile changed to fewer than ten digits, before sending anything', async () => {
    mockGet.mockResolvedValue(CUSTOMER);
    const root = await renderScreen();
    await type(root, 'Mobile number', '98765');
    await pressLabelled(root, 'Save Changes');
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(screenText(root)).toContain(
      'Company, contact person and a valid mobile number are required.',
    );
  });

  it('shows the server’s refusal on the form', async () => {
    mockGet.mockResolvedValue(CUSTOMER);
    mockUpdate.mockRejectedValue(new Error('Enter a valid 15-character GSTIN'));
    const root = await renderScreen();
    await type(root, 'GSTIN', '36aabcs1234h1z5');
    expect(field(root, 'GSTIN').props.value).toBe('36AABCS1234H1Z5');
    await pressLabelled(root, 'Save Changes');
    expect(mockUpdate).toHaveBeenCalledWith('c1', { gstin: '36AABCS1234H1Z5' });
    expect(screenText(root)).toContain('Enter a valid 15-character GSTIN');
    expect(mockGoBack).not.toHaveBeenCalled();
  });
});

describe('Add Customer — the web form', () => {
  beforeEach(() => {
    mockRoute.params = undefined;
    mockCreate.mockResolvedValue({ id: 'new1' });
  });

  const fillRequired = async (root: ReactTestInstance) => {
    await type(root, 'Company Name', 'Godavari Agro Foods');
    await type(root, 'Full Name', 'Lakshmi Prasad');
    await type(root, 'Mobile number', '9000000299');
  };

  it('offers the panel’s states only — no Maharashtra — and opens on Telangana', async () => {
    const root = await renderScreen();
    const text = screenText(root);
    for (const state of ['Telangana', 'Andhra Pradesh', 'Tamil Nadu', 'Karnataka', 'Kerala']) {
      expect(text).toContain(`OPTION ${state}`);
    }
    expect(text).not.toContain('Maharashtra');
    expect(text).toContain('STATE Telangana');
  });

  it('no longer offers fields that went nowhere — PAN, designation, welcome SMS', async () => {
    const root = await renderScreen();
    const labels = root
      .findAll(node => node.type === TextInput)
      .map(node => node.props.accessibilityLabel);
    expect(labels).not.toContain('PAN Number');
    expect(labels).not.toContain('Designation');
    expect(screenText(root)).not.toContain('Welcome SMS');
  });

  it('requires an email — it becomes their sign-in', async () => {
    const root = await renderScreen();
    await fillRequired(root);
    await pressLabelled(root, 'Save Customer');
    expect(mockCreate).not.toHaveBeenCalled();
    expect(screenText(root)).toContain('An email is required — it becomes their sign-in.');

    await type(root, 'Email', 'not-an-email');
    await pressLabelled(root, 'Save Customer');
    expect(mockCreate).not.toHaveBeenCalled();
    expect(screenText(root)).toContain('Enter a valid email address.');
  });

  it('sends exactly the create DTO’s fields, the PIN on the end of the address', async () => {
    const root = await renderScreen();
    await fillRequired(root);
    await type(root, 'Email', 'lakshmi@godavari.in');
    await type(root, 'Full Address', 'Plot 12, Kompally');
    await type(root, 'City', 'Hyderabad');
    await type(root, 'PIN Code', '500014');
    await pressLabelled(root, 'Save Customer');
    expect(mockCreate).toHaveBeenCalledWith({
      company: 'Godavari Agro Foods',
      contactName: 'Lakshmi Prasad',
      mobile: '9000000299',
      email: 'lakshmi@godavari.in',
      state: 'Telangana',
      addressLine: 'Plot 12, Kompally - 500014',
      city: 'Hyderabad',
    });
    // A company is the API's default — no follow-up write.
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('marks an individual with an update straight after the create', async () => {
    const root = await renderScreen();
    await fillRequired(root);
    await type(root, 'Email', 'lakshmi@godavari.in');
    await pressLabelled(root, 'Individual');
    await pressLabelled(root, 'Save Customer');
    expect(mockCreate.mock.calls[0][0]).not.toHaveProperty('businessType');
    expect(mockUpdate).toHaveBeenCalledWith('new1', { businessType: 'INDIVIDUAL' });
  });

  it('a picked address fills the line and lifts the State from it', async () => {
    const root = await renderScreen();
    await act(async () => {
      mockPlace.onSelect?.({
        address: '12-3, MG Road, Vijayawada, Andhra Pradesh 520010, India',
        summary: 'Vijayawada, NTR District, Andhra Pradesh',
      });
    });
    expect(field(root, 'Full Address').props.value).toBe(
      '12-3, MG Road, Vijayawada, Andhra Pradesh 520010, India',
    );
    expect(screenText(root)).toContain('STATE Andhra Pradesh');
  });

  it('refuses a short PIN code', async () => {
    const root = await renderScreen();
    await fillRequired(root);
    await type(root, 'Email', 'lakshmi@godavari.in');
    await type(root, 'PIN Code', '5000');
    await pressLabelled(root, 'Save Customer');
    expect(mockCreate).not.toHaveBeenCalled();
    expect(screenText(root)).toContain('A PIN code is 6 digits.');
  });
});
