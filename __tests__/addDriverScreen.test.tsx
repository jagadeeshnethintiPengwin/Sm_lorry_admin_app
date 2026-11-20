/**
 * Add Driver, as the web panel adds one (`lib/drivers.ts` → `addDriver`):
 *
 *   - no scan is required — the licence and Aadhaar photos used to be
 *     mandatory and filed PENDING, so every driver added from a phone waited
 *     on a second review before a trip could be assigned;
 *   - the licence details the office typed are filed as the DL paper and
 *     approved as "entered by the office", so the new driver is assignable;
 *   - the date of birth, experience and licence classes are gone — the driver
 *     record has nowhere to keep them, and they were silently dropped;
 *   - a paper that will not file is said, with the server's reason.
 */
const mockGoBack = jest.fn();
const mockCreate = jest.fn();
const mockSaveDocument = jest.fn();
const mockReview = jest.fn();
const mockAlert = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack }),
  useRoute: () => ({ params: undefined }),
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('react-native-linear-gradient', () => {
  const RN = require('react-native');
  return { __esModule: true, default: RN.View };
});
jest.mock('@services/fleet.service', () => ({
  driverService: {
    get: jest.fn(),
    create: (...a: unknown[]) => mockCreate(...a),
    saveDocument: (...a: unknown[]) => mockSaveDocument(...a),
    reviewDocument: (...a: unknown[]) => mockReview(...a),
  },
}));
jest.mock('@services/upload.service', () => ({ uploadService: { upload: jest.fn() } }));
jest.mock('@hooks/useImagePicker', () => ({
  useImagePicker: () => ({ fromCamera: jest.fn(), fromGallery: jest.fn() }),
  useDocumentPicker: () => ({ pickDocument: jest.fn() }),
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
    onChange,
  }: {
    label?: string;
    accessibilityLabel?: string;
    value: string;
    onChangeText?: (v: string) => void;
    onChange?: (v: string) => void;
  }) =>
    h(RN.TextInput, {
      accessibilityLabel: accessibilityLabel ?? label,
      value,
      onChangeText: onChangeText ?? onChange,
    });
  return {
    AppHeader: ({ title }: { title: string }) => h(RN.Text, null, title),
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: label }, h(RN.Text, null, label)),
    Card: Pass,
    Content: Pass,
    DateField: Field,
    FieldError: ({ children }: { children?: unknown }) =>
      children ? h(RN.Text, null, children) : null,
    Footer: Pass,
    Icon: () => null,
    ImageSourceSheet: () => null,
    // The result dialog that replaced Alert.alert: surfaces its title and
    // message as text, with an OK that runs onConfirm.
    ConfirmDialog: ({
      visible,
      title,
      message,
      confirmLabel,
      onConfirm,
    }: {
      visible: boolean;
      title: string;
      message?: string;
      confirmLabel?: string;
      onConfirm: () => void;
    }) =>
      visible
        ? h(
            RN.View,
            null,
            h(RN.Text, null, title),
            message ? h(RN.Text, null, message) : null,
            h(
              RN.Pressable,
              { accessibilityLabel: confirmLabel ?? 'OK', onPress: onConfirm },
              h(RN.Text, null, confirmLabel ?? 'OK'),
            ),
          )
        : null,
    Input: Field,
    Screen: Pass,
  };
});

import React from 'react';
import { Alert, Text, TextInput } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { AddDriverScreen } from '../src/screens/AddDriverScreen';

const nextYear = new Date().getFullYear() + 3;

async function render() {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<AddDriverScreen />);
  });
  return root;
}
const field = (root: TestRenderer.ReactTestRenderer, label: string) =>
  root.root.find(node => node.type === TextInput && node.props.accessibilityLabel === label);
const type = async (root: TestRenderer.ReactTestRenderer, label: string, value: string) => {
  await act(async () => {
    field(root, label).props.onChangeText(value);
  });
};
const texts = (root: TestRenderer.ReactTestRenderer) =>
  root.root.findAllByType(Text).map(node => [node.props.children].flat().join('')).join(' | ');
const save = async (root: TestRenderer.ReactTestRenderer) => {
  const button = root.root.findAll(
    node => node.props.accessibilityLabel === 'Add Driver' && typeof node.props.onPress === 'function',
  )[0];
  await act(async () => {
    button.props.onPress();
  });
};

const fill = async (root: TestRenderer.ReactTestRenderer) => {
  await type(root, 'Full Name', 'Suman Kumar');
  await type(root, 'Mobile number', '9000000177');
  await type(root, 'DL Number', 'AP04 20100012345');
  await type(root, 'Issue Date', '2020-01-15');
  await type(root, 'Valid Till', `${nextYear}-01-14`);
};

beforeEach(() => {
  [mockGoBack, mockCreate, mockSaveDocument, mockReview, mockAlert].forEach(fn => fn.mockReset());
  jest.spyOn(Alert, 'alert').mockImplementation(mockAlert);
  mockCreate.mockResolvedValue({ id: 'd9' });
  mockSaveDocument.mockResolvedValue({ id: 'p1', kind: 'DL' });
  mockReview.mockResolvedValue(undefined);
});

it('no longer asks for a date of birth, experience or licence classes', async () => {
  const root = await render();
  const labels = root.root
    .findAll(node => node.type === TextInput)
    .map(node => node.props.accessibilityLabel);
  expect(labels).not.toContain('DOB');
  expect(labels).not.toContain('Experience (yrs)');
  expect(texts(root)).not.toContain('AUTHORIZED FOR');
  expect(texts(root)).toContain('(OPTIONAL)');
});

it('adds a driver with no scan, and approves the licence details as entered by the office', async () => {
  const root = await render();
  await fill(root);
  await save(root);
  expect(mockCreate).toHaveBeenCalledWith({
    name: 'Suman Kumar',
    mobile: '9000000177',
    licenceNumber: 'AP0420100012345',
    licenceValid: `${nextYear}-01-14`,
  });
  expect(mockSaveDocument).toHaveBeenCalledWith('d9', {
    kind: 'DL',
    number: 'AP0420100012345',
    issuedAt: '2020-01-15',
    expiresAt: `${nextYear}-01-14`,
  });
  expect(mockReview).toHaveBeenCalledWith(
    'd9',
    'p1',
    'APPROVED',
    'Licence details entered by the office',
  );
  expect(mockAlert).not.toHaveBeenCalled();
  expect(mockGoBack).toHaveBeenCalled();
});

it('files a typed Aadhaar and PAN, approved the same way', async () => {
  mockSaveDocument.mockImplementation((_id: string, body: { kind: string }) =>
    Promise.resolve({ id: `p-${body.kind}`, kind: body.kind }),
  );
  const root = await render();
  await fill(root);
  await type(root, 'Aadhar Number', '1234 5678 9012');
  await type(root, 'PAN Number', 'abcde1234f');
  await save(root);
  expect(mockSaveDocument).toHaveBeenCalledWith('d9', { kind: 'AADHAAR', number: '1234 5678 9012' });
  expect(mockSaveDocument).toHaveBeenCalledWith('d9', { kind: 'PAN', number: 'ABCDE1234F' });
  expect(mockReview.mock.calls.map(call => call[1])).toEqual(['p-DL', 'p-AADHAAR', 'p-PAN']);
});

it('says when a paper did not file — the driver is already added', async () => {
  mockSaveDocument.mockRejectedValue(new Error('Enter a valid issue date'));
  const root = await render();
  await fill(root);
  await save(root);
  expect(mockCreate).toHaveBeenCalledTimes(1);
  // The app's own result dialog, not the platform Alert.
  expect(mockAlert).not.toHaveBeenCalled();
  expect(texts(root)).toContain('Driver added');
  expect(texts(root)).toContain(
    'Suman Kumar was added, but the licence was not saved: Enter a valid issue date',
  );
  // The screen stays until the operator reads it and taps OK.
  expect(mockGoBack).not.toHaveBeenCalled();
  const ok = root.root.findAll(
    node => node.props.accessibilityLabel === 'OK' && typeof node.props.onPress === 'function',
  )[0];
  await act(async () => {
    ok.props.onPress();
  });
  expect(mockGoBack).toHaveBeenCalled();
});

it('with no issue date and no scan files no paper, as the web does', async () => {
  const root = await render();
  await fill(root);
  await type(root, 'Issue Date', '');
  await save(root);
  expect(mockCreate).toHaveBeenCalled();
  expect(mockSaveDocument).not.toHaveBeenCalled();
  expect(mockGoBack).toHaveBeenCalled();
});
