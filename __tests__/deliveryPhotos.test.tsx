/**
 * Delivery photos on Trip Details, corrected the way the web panel's Delivery
 * photos gallery does it — the calls behind Replace, Delete and Add photo
 * (the gallery itself is in deliveryPhotoGallery.test.tsx). They are the
 * app's own document routes: upload, then
 *   `PATCH /trips/:id/documents/:docId { fileUrl, sizeBytes }`,
 *   `DELETE /trips/:id/documents/:docId`, `POST /trips/:id/documents` (POD).
 */
const mockUpdate = jest.fn();
const mockRemove = jest.fn();
const mockAttach = jest.fn();
const mockUpload = jest.fn();
const mockFromGallery = jest.fn();
const mockFromCamera = jest.fn();

jest.mock('@services/fleet.service', () => ({
  tripService: {
    updateDocument: (...a: unknown[]) => mockUpdate(...a),
    removeDocument: (...a: unknown[]) => mockRemove(...a),
    attachDocument: (...a: unknown[]) => mockAttach(...a),
  },
}));
jest.mock('@services/upload.service', () => ({
  uploadService: { upload: (...a: unknown[]) => mockUpload(...a) },
}));
jest.mock('@hooks/useImagePicker', () => ({
  useImagePicker: () => ({ fromCamera: mockFromCamera, fromGallery: mockFromGallery }),
  useDocumentPicker: () => ({ pickDocument: jest.fn().mockResolvedValue([]) }),
}));
jest.mock('@utils/mediaUrl', () => ({
  authedImageSource: (uri: string) => ({ uri }),
  resolveMediaUrl: (uri: string) => uri,
}));
jest.mock('@utils/openExternalUrl', () => ({ openExternalUrl: jest.fn() }));
jest.mock('@components/inputs/DateField', () => ({ DateField: () => null }));
jest.mock('react-native-safe-area-context', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const Pass = ({ children }: { children?: unknown }) => ReactLib.createElement(RN.View, null, children);
  return {
    SafeAreaProvider: Pass,
    SafeAreaView: Pass,
    initialWindowMetrics: null,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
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
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { TripDocumentSheet } from '../src/components/modals/TripDocumentSheet';
import type { TripDocumentRow } from '../src/utils/tripDocuments';

const textOf = (node: ReactTestInstance): string =>
  node.children.map(child => (typeof child === 'string' ? child : textOf(child))).join('');
const screenText = (root: ReactTestInstance) =>
  root
    .findAll(node => node.type === Text)
    .map(textOf)
    .join(' | ');
/** The pressable whose own label reads `label`. */
const pressable = (root: ReactTestInstance, label: string) =>
  root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAll(child => child.type === Text && textOf(child) === label).length > 0,
  )[0];

const photo = (over: Partial<TripDocumentRow> = {}): TripDocumentRow => ({
  id: 'p1',
  name: 'Drop photo.jpg',
  kind: 'POD',
  sizeBytes: 120000,
  createdAt: '2026-10-04T10:00:00.000Z',
  editable: true,
  origin: 'trip',
  fileUrl: '/uploads/drop-1.jpg',
  ...over,
});

const PICKED = {
  uri: 'file:///tmp/IMG_2001.jpg',
  fileName: 'IMG_2001.jpg',
  fileSize: 245000,
  type: 'image/jpeg',
};

beforeEach(() => {
  [mockUpdate, mockRemove, mockAttach, mockUpload, mockFromGallery, mockFromCamera].forEach(fn =>
    fn.mockReset(),
  );
});

/* ------------------------------------------------- the sheet's calls */

describe('the delivery photo calls', () => {
  const renderSheet = (
    target: React.ComponentProps<typeof TripDocumentSheet>['target'],
    trail: 'delivered' | 'completed' | null = 'delivered',
  ) => {
    const onDone = jest.fn();
    const onClose = jest.fn();
    let renderer: TestRenderer.ReactTestRenderer | null = null;
    act(() => {
      renderer = TestRenderer.create(
        <TripDocumentSheet
          target={target}
          tripId="t1"
          reference="SMT166"
          trail={trail}
          takenNames={['Drop photo.jpg']}
          onClose={onClose}
          onView={jest.fn()}
          onDone={onDone}
        />,
      );
    });
    return {
      root: (renderer as unknown as TestRenderer.ReactTestRenderer).root,
      onDone,
      onClose,
    };
  };

  it('Replace goes straight to choosing the photo, then uploads and PATCHes the new file', async () => {
    mockFromGallery.mockResolvedValue([PICKED]);
    mockUpload.mockResolvedValue({ url: '/uploads/new-drop.jpg', size: 245000 });
    mockUpdate.mockResolvedValue({ id: 'p1' });
    const { root, onDone } = renderSheet({ mode: 'edit', doc: photo(), step: 'source' });

    // Straight on choosing — no menu first; backing out cancels.
    expect(screenText(root)).toContain('Replace file');
    expect(pressable(root, 'Cancel')).toBeTruthy();
    expect(pressable(root, 'Back')).toBeUndefined();

    await act(async () => {
      pressable(root, 'Choose from gallery').props.onPress();
    });
    expect(screenText(root)).toContain('This file replaces the one on “Drop photo.jpg”.');
    await act(async () => {
      pressable(root, 'Replace file').props.onPress();
    });
    expect(mockUpload).toHaveBeenCalledWith(
      expect.objectContaining({ uri: PICKED.uri }),
      expect.anything(),
    );
    expect(mockUpdate).toHaveBeenCalledWith('t1', 'p1', {
      fileUrl: '/uploads/new-drop.jpg',
      sizeBytes: 245000,
    });
    // Delivered: the timeline has it, and the office is told so.
    expect(onDone).toHaveBeenCalledWith(
      'File replaced on “Drop photo.jpg”. Recorded on the trip timeline.',
    );
  });

  it('Back from the picked photo returns to choosing, not to a menu', async () => {
    mockFromCamera.mockResolvedValue([PICKED]);
    const { root, onClose } = renderSheet({ mode: 'edit', doc: photo(), step: 'source' });
    await act(async () => {
      pressable(root, 'Take photo').props.onPress();
    });
    await act(async () => {
      pressable(root, 'Back').props.onPress();
    });
    expect(pressable(root, 'Choose from gallery')).toBeTruthy();
    expect(screenText(root)).not.toContain('Rename');
    await act(async () => {
      pressable(root, 'Cancel').props.onPress();
    });
    expect(onClose).toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('Delete confirms, then DELETEs the photo', async () => {
    mockRemove.mockResolvedValue({ id: 'p1', deleted: true });
    const { root, onDone } = renderSheet({ mode: 'edit', doc: photo(), step: 'delete' });
    expect(screenText(root)).toContain('will be removed from this trip');
    await act(async () => {
      pressable(root, 'Delete').props.onPress();
    });
    expect(mockRemove).toHaveBeenCalledWith('t1', 'p1');
    expect(onDone).toHaveBeenCalledWith(
      'Proof of delivery photo “Drop photo.jpg” deleted. Recorded on the trip timeline.',
    );
  });

  it('Add photo uploads and POSTs a POD', async () => {
    mockFromGallery.mockResolvedValue([PICKED]);
    mockUpload.mockResolvedValue({ url: '/uploads/drop-2.jpg', size: 245000 });
    mockAttach.mockResolvedValue({ id: 'p2' });
    const { root, onDone } = renderSheet({ mode: 'add', kind: 'POD' }, null);
    await act(async () => {
      pressable(root, 'Choose from gallery').props.onPress();
    });
    await act(async () => {
      pressable(root, 'Upload').props.onPress();
    });
    expect(mockAttach).toHaveBeenCalledWith('t1', {
      name: 'IMG_2001.jpg',
      kind: 'POD',
      fileUrl: '/uploads/drop-2.jpg',
      sizeBytes: 245000,
    });
    // Not yet delivered: no timeline line.
    expect(onDone).toHaveBeenCalledWith('Proof of delivery photo added.');
  });

  it('keeps a refused replace on the sheet', async () => {
    mockFromGallery.mockResolvedValue([PICKED]);
    mockUpload.mockResolvedValue({ url: '/uploads/new-drop.jpg', size: 245000 });
    mockUpdate.mockRejectedValue(new Error('That document is not this trip’s own.'));
    const { root, onDone } = renderSheet({ mode: 'edit', doc: photo(), step: 'source' });
    await act(async () => {
      pressable(root, 'Choose from gallery').props.onPress();
    });
    await act(async () => {
      pressable(root, 'Replace file').props.onPress();
    });
    expect(onDone).not.toHaveBeenCalled();
    expect(screenText(root)).toContain('That document is not this trip’s own.');
  });
});
