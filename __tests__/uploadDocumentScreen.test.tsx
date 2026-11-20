/**
 * Upload Document — the one-sided papers (insurance, fitness, PUC) are not
 * asked for a back, the RC still is, and a scan already on file previews with
 * the session token (`/uploads/*` is guarded; a bare `{ uri }` drew nothing).
 *
 * And, as the web viewer's "Edit number & dates": a paper's number or dates
 * are corrected without re-uploading the scan, only what changed is sent (so
 * fixing a date keeps the approval), a paper with no row is created by kind
 * rather than refused, and the expiry warning shown is the fleet's own setting
 * in Operations — the per-paper switch saved nothing.
 */
const mockGet = jest.fn();
const mockSaveDocument = jest.fn();
const mockSaveByKind = jest.fn();
const mockSettings = jest.fn();
const mockGoBack = jest.fn();
const mockNavigate = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('@services/fleet.service', () => ({
  vehicleService: {
    get: (...a: unknown[]) => mockGet(...a),
    saveDocument: (...a: unknown[]) => mockSaveDocument(...a),
    saveDocumentByKind: (...a: unknown[]) => mockSaveByKind(...a),
  },
}));
jest.mock('@services/settings.service', () => ({
  settingsService: { all: (...a: unknown[]) => mockSettings(...a) },
}));
jest.mock('@services/upload.service', () => ({ uploadService: { upload: jest.fn() } }));
jest.mock('@hooks/useImagePicker', () => ({
  useImagePicker: () => ({ fromCamera: jest.fn(), fromGallery: jest.fn() }),
  useDocumentPicker: () => ({ pickDocument: jest.fn() }),
}));
jest.mock('@utils/mediaUrl', () => ({
  resolveMediaUrl: (u: string) => u,
  isImageDoc: (u?: string | null) => /\.(jpg|jpeg|png)$/i.test(String(u ?? '')),
  authedImageSource: (u: string) => ({ uri: u, headers: { Authorization: 'Bearer t' } }),
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('react-native-linear-gradient', () => {
  const RN = require('react-native');
  return { __esModule: true, default: RN.View };
});
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: mockGoBack, navigate: mockNavigate }),
  useRoute: () => ({ params: mockParams }),
  useFocusEffect: () => undefined,
}));
jest.mock('@components/index', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const h = ReactLib.createElement;
  const Pass = ({ children }: { children?: unknown }) => h(RN.View, null, children);
  const Nothing = () => null;
  const Field = ({
    label,
    value,
    onChangeText,
    onChange,
    error,
  }: {
    label: string;
    value: string;
    onChangeText?: (v: string) => void;
    onChange?: (v: string) => void;
    error?: string;
  }) =>
    h(
      RN.View,
      null,
      h(RN.TextInput, { accessibilityLabel: label, value, onChangeText: onChangeText ?? onChange }),
      error ? h(RN.Text, null, `ERROR ${error}`) : null,
    );
  return {
    AppHeader: Nothing,
    Button: ({ label, onPress }: { label: string; onPress: () => void }) =>
      h(RN.Pressable, { onPress, accessibilityLabel: label }, h(RN.Text, null, label)),
    Card: ({
      children,
      onPress,
      accessibilityLabel,
    }: {
      children?: unknown;
      onPress?: () => void;
      accessibilityLabel?: string;
    }) => h(onPress ? RN.Pressable : RN.View, { onPress, accessibilityLabel }, children),
    Content: Pass,
    DateField: Field,
    FieldError: ({ children }: { children?: unknown }) =>
      children ? h(RN.Text, null, `ERROR ${children}`) : null,
    Footer: Pass,
    Icon: Nothing,
    IconWell: Nothing,
    ImageSourceSheet: Nothing,
    Input: Field,
    RadialGlow: Nothing,
    Screen: Pass,
    ValidityChip: Nothing,
  };
});

import React from 'react';
import { Image, Text, TextInput } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { UploadDocumentScreen } from '../src/screens/UploadDocumentScreen';

const render = async () => {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<UploadDocumentScreen />);
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  return root;
};

const textOf = (root: TestRenderer.ReactTestRenderer) =>
  root.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat().join(''))
    .join(' | ');
const field = (root: TestRenderer.ReactTestRenderer, label: string) =>
  root.root.find(node => node.type === TextInput && node.props.accessibilityLabel === label);
const type = async (root: TestRenderer.ReactTestRenderer, label: string, value: string) => {
  await act(async () => {
    field(root, label).props.onChangeText(value);
  });
};
const press = async (root: TestRenderer.ReactTestRenderer, label: string) => {
  const target = root.root.findAll(
    node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function',
  )[0];
  await act(async () => {
    target.props.onPress();
  });
};

const FILED = {
  id: 'd1',
  kind: 'INS',
  number: 'POL-778812',
  issuedAt: '2025-10-01T00:00:00.000Z',
  expiresAt: '2026-11-30T00:00:00.000Z',
  fileUrl: 'http://localhost:4100/uploads/ins.jpg',
  reviewStatus: 'APPROVED',
};

beforeEach(() => {
  [mockGet, mockSaveDocument, mockSaveByKind, mockSettings, mockGoBack, mockNavigate].forEach(fn =>
    fn.mockReset(),
  );
  mockSettings.mockResolvedValue({ operations: { docWarningDays: '45' } });
  mockSaveDocument.mockResolvedValue(undefined);
  mockSaveByKind.mockResolvedValue(undefined);
});

it('asks for no back side on a one-sided paper', async () => {
  mockParams = { ownerId: 'v1', ownerLabel: 'AP31XX1234', kind: 'INS', kindLabel: 'Insurance' };
  mockGet.mockResolvedValue({ id: 'v1', documents: [{ id: 'd1', kind: 'INS' }] });
  const text = JSON.stringify((await render()).toJSON());
  expect(text).not.toContain('BACK SIDE');
  expect(text).not.toContain('Both sides required');
  expect(text).toContain('Not uploaded yet');
});

it('still asks for both sides of the RC', async () => {
  mockParams = { ownerId: 'v1', ownerLabel: 'AP31XX1234', kind: 'RC', kindLabel: 'RC Book' };
  mockGet.mockResolvedValue({ id: 'v1', documents: [{ id: 'd1', kind: 'RC' }] });
  const text = JSON.stringify((await render()).toJSON());
  expect(text).toContain('BACK SIDE');
  expect(text).toContain('Both sides required');
});

it('previews a scan already on file with the session token', async () => {
  mockParams = { ownerId: 'v1', ownerLabel: 'AP31XX1234', kind: 'RC', kindLabel: 'RC Book' };
  mockGet.mockResolvedValue({
    id: 'v1',
    documents: [{ id: 'd1', kind: 'RC', fileUrl: 'http://10.0.0.1:4000/uploads/abc.jpg' }],
  });
  const root = await render();
  const [thumb] = root.root.findAllByType(Image);
  expect(thumb.props.source).toEqual({
    uri: 'http://10.0.0.1:4000/uploads/abc.jpg',
    headers: { Authorization: 'Bearer t' },
  });
});

describe('correcting a paper without re-uploading it', () => {
  beforeEach(() => {
    mockParams = { ownerId: 'v1', ownerLabel: 'AP31XX1234', kind: 'INS', kindLabel: 'Insurance' };
    mockGet.mockResolvedValue({ id: 'v1', documents: [FILED] });
  });

  it('a corrected expiry is sent alone — no scan, no number, so the approval stands', async () => {
    const root = await render();
    expect(field(root, 'Valid Till').props.value).toBe('2026-11-30');
    await type(root, 'Valid Till', '2026-12-31');
    await press(root, 'Save Document');
    expect(mockSaveDocument).toHaveBeenCalledWith('d1', { expiresAt: '2026-12-31' });
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('a changed number is sent; an unchanged one never is', async () => {
    const root = await render();
    await type(root, 'Policy Number', 'POL-778813');
    await press(root, 'Save Document');
    expect(mockSaveDocument).toHaveBeenCalledWith('d1', { number: 'POL-778813' });
  });

  it('nothing changed: back, without a write', async () => {
    const root = await render();
    await press(root, 'Save Document');
    expect(mockSaveDocument).not.toHaveBeenCalled();
    expect(mockSaveByKind).not.toHaveBeenCalled();
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('refuses an expiry on or before the issue date, in the server’s words', async () => {
    const root = await render();
    await type(root, 'Valid Till', '2025-09-01');
    await press(root, 'Save Document');
    expect(mockSaveDocument).not.toHaveBeenCalled();
    expect(textOf(root)).toContain('ERROR The expiry date must be after the issue date');
  });

  it('shows the fleet’s own expiry warning and opens it in Operations', async () => {
    const root = await render();
    expect(textOf(root)).toContain('45 days before expiry');
    expect(textOf(root)).not.toContain('Notify 30 days before expiry');
    await press(root, 'Expiry warning, 45 days before. Change it in Operations settings');
    expect(mockNavigate).toHaveBeenCalledWith('OperationsSettings');
  });
});

it('a paper with details but no scan can be corrected', async () => {
  mockParams = { ownerId: 'v1', ownerLabel: 'AP31XX1234', kind: 'FIT', kindLabel: 'Fitness' };
  mockGet.mockResolvedValue({
    id: 'v1',
    documents: [{ id: 'd3', kind: 'FIT', number: 'FC-1', expiresAt: '2027-01-31T00:00:00.000Z' }],
  });
  const root = await render();
  await type(root, 'Certificate Number', 'FC-2');
  await press(root, 'Save Document');
  expect(textOf(root)).not.toContain('Attach the front');
  expect(mockSaveDocument).toHaveBeenCalledWith('d3', { number: 'FC-2' });
});

it('a lorry with no row for the paper gets one by kind, rather than an error', async () => {
  mockParams = { ownerId: 'v1', ownerLabel: 'AP31XX1234', kind: 'PUC', kindLabel: 'PUC' };
  mockGet.mockResolvedValue({ id: 'v1', documents: [] });
  const root = await render();
  await type(root, 'Certificate Number', 'PUC-9');
  await type(root, 'Valid Till', '2027-03-01');
  await press(root, 'Save Document');
  expect(mockSaveDocument).not.toHaveBeenCalled();
  expect(mockSaveByKind).toHaveBeenCalledWith('v1', {
    kind: 'PUC',
    number: 'PUC-9',
    expiresAt: '2027-03-01',
  });
});

it('a paper with nothing on it asks for the scan or its details, and an expiry', async () => {
  mockParams = { ownerId: 'v1', ownerLabel: 'AP31XX1234', kind: 'INS', kindLabel: 'Insurance' };
  mockGet.mockResolvedValue({ id: 'v1', documents: [{ id: 'd1', kind: 'INS' }] });
  const root = await render();
  await press(root, 'Save Document');
  expect(textOf(root)).toContain('ERROR Attach the front of the document, or enter its details.');
  await type(root, 'Policy Number', 'POL-1');
  await press(root, 'Save Document');
  expect(textOf(root)).toContain('ERROR Choose the expiry date.');
  expect(mockSaveDocument).not.toHaveBeenCalled();
});
