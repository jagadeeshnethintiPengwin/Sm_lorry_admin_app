/**
 * Send Notification's picture, while it uploads.
 *
 * The ✕ on the preview stays live during the upload. Removing the picture
 * then has to stick: the upload finishing afterwards must not put the address
 * back, or a picture the operator took off goes out with the message.
 */
const mockSend = jest.fn();
const mockUpload = jest.fn();
const mockPick = jest.fn();
const mockSheet: { current: Record<string, () => void> | null } = {
  current: null,
};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
}));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@hooks/useImagePicker', () => ({
  useImagePicker: () => ({ fromCamera: mockPick, fromGallery: mockPick }),
}));
jest.mock('@services/fleet.service', () => ({
  notificationService: { send: (...a: unknown[]) => mockSend(...a) },
}));
jest.mock('@services/upload.service', () => ({
  uploadService: { upload: (...a: unknown[]) => mockUpload(...a) },
}));
jest.mock('@utils/mediaUrl', () => ({
  resolveMediaUrl: (url: string) => url,
}));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  const Pass = ({ children }: { children?: unknown }) =>
    h(RN.View, null, children);
  return {
    Screen: Pass,
    Content: Pass,
    Footer: Pass,
    Card: Pass,
    AppHeader: ({ title }: { title: string }) => h(RN.Text, null, title),
    Icon: () => null,
    Select: () => null,
    Button: (props: {
      label: string;
      disabled?: boolean;
      onPress: () => void;
    }) =>
      h(
        RN.Pressable,
        {
          onPress: props.onPress,
          disabled: props.disabled,
          accessibilityLabel: props.label,
        },
        h(RN.Text, null, props.label),
      ),
    Input: (props: {
      label: string;
      value: string;
      onChangeText: (text: string) => void;
    }) =>
      h(RN.TextInput, {
        accessibilityLabel: props.label,
        value: props.value,
        onChangeText: props.onChangeText,
      }),
    ImageSourceSheet: (props: Record<string, () => void>) => {
      mockSheet.current = props;
      return null;
    },
  };
});

import React from 'react';
import { Alert, Image } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { SendNotificationScreen } from '../src/screens/SendNotificationScreen';

const flush = () => act(async () => {});

/* The outermost node carrying the label — Pressable is memoised, so its
   instance does not compare equal to the import. */
const byLabel = (root: TestRenderer.ReactTestRenderer, label: string) =>
  root.root.findAll(node => node.props.accessibilityLabel === label)[0];
const sendButton = (root: TestRenderer.ReactTestRenderer) =>
  root.root.findAll(
    node =>
      String(node.props.accessibilityLabel).startsWith('Send to') &&
      typeof node.props.onPress === 'function',
  )[0];

beforeEach(() => {
  mockSend.mockReset();
  mockSend.mockResolvedValue(undefined);
  mockUpload.mockReset();
  mockPick.mockReset();
  mockPick.mockResolvedValue([
    {
      uri: 'file:///photo.jpg',
      fileName: 'photo.jpg',
      fileSize: 1000,
      type: 'image/jpeg',
    },
  ]);
  mockSheet.current = null;
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function renderWithMessage() {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<SendNotificationScreen />);
  });
  await act(async () => {
    byLabel(root, 'Title').props.onChangeText('Depot closed');
    byLabel(root, 'Message').props.onChangeText('Shut this Sunday.');
  });
  return root;
}

it('drops a picture removed while it was still uploading', async () => {
  let finish!: (value: { url: string }) => void;
  mockUpload.mockReturnValue(
    new Promise(resolve => {
      finish = resolve;
    }),
  );

  const root = await renderWithMessage();
  await act(async () => {
    mockSheet.current?.onGallery();
  });
  await flush();
  expect(root.root.findAllByType(Image)).toHaveLength(1);

  // Taken off mid-upload…
  await act(async () => {
    byLabel(root, 'Remove the picture').props.onPress();
  });
  // …and the upload lands afterwards.
  await act(async () => {
    finish({ url: 'https://api.example/uploads/photo.jpg' });
  });
  await flush();

  expect(root.root.findAllByType(Image)).toHaveLength(0);

  const send = sendButton(root);
  expect(send.props.disabled).toBe(false);
  await act(async () => {
    send.props.onPress();
  });
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend.mock.calls[0][0]).not.toHaveProperty('imageUrl');
});

it('still sends a picture whose upload finished', async () => {
  mockUpload.mockResolvedValue({ url: 'https://api.example/uploads/photo.jpg' });

  const root = await renderWithMessage();
  await act(async () => {
    mockSheet.current?.onGallery();
  });
  await flush();

  const send = sendButton(root);
  await act(async () => {
    send.props.onPress();
  });
  expect(mockSend.mock.calls[0][0]).toMatchObject({
    imageUrl: 'https://api.example/uploads/photo.jpg',
  });
});
