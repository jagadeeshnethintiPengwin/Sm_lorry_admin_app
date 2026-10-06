/**
 * The proof-of-delivery photos on Trip Details as a gallery the office
 * corrects, as on the web panel's Delivery photos:
 *
 *   - each of the trip's own delivery photos has Replace on the picture —
 *     straight to choosing the new photo — and Delete at its foot;
 *   - an Add photo tile ends the grid, filing a POD;
 *   - the full-screen viewer offers "Replace photo" (for the trip's own
 *     photos), opening the replacement once the viewer has gone;
 *   - a booking's papers (Review Booking) are left as they were.
 *
 * The sheet and the viewer are stand-ins here; what the section hands them is
 * what is tested. Their calls are in deliveryPhotos.test.tsx.
 */
const mockSheet: { props: Record<string, any> | null } = { props: null };
const mockViewer: { props: Record<string, any> | null } = { props: null };

jest.mock('@components/modals/TripDocumentSheet', () => {
  const { palette } = require('../src/theme/colors');
  const look = { icon: 'image', bg: palette.navyTint, color: palette.navy };
  return {
    TRIP_DOC_LOOK: {
      EWAY: look,
      INVOICE: look,
      WAYBILL: look,
      LR: look,
      CHALLAN: look,
      POD: look,
      OTHER: look,
    },
    TripDocumentSheet: (props: Record<string, any>) => {
      mockSheet.props = props;
      return null;
    },
  };
});
jest.mock('@components/modals/ImageViewerModal', () => ({
  ImageViewerModal: (props: Record<string, any>) => {
    mockViewer.props = props;
    return null;
  },
}));
jest.mock('@utils/mediaUrl', () => ({ authedImageSource: (uri: string) => ({ uri }) }));
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/common/Icon', () => ({ Icon: () => null }));
jest.mock('@components/buttons/Button', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  return {
    Button: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      ReactLib.createElement(
        RN.Pressable,
        { onPress, accessibilityRole: 'button', accessibilityLabel: label },
        ReactLib.createElement(RN.Text, null, label),
      ),
  };
});

import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import { TripDocumentsSection } from '../src/components/cards/TripDocuments';
import type { TripDocumentRow } from '../src/utils/tripDocuments';

const textOf = (node: ReactTestInstance): string =>
  node.children.map(child => (typeof child === 'string' ? child : textOf(child))).join('');
const screenText = (root: ReactTestInstance) =>
  root
    .findAll(node => node.type === Text)
    .map(textOf)
    .join(' | ');
const byLabel = (root: ReactTestInstance, label: string) =>
  root.findAll(
    node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === label,
  );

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

const DOCS: TripDocumentRow[] = [
  photo(),
  photo({ id: 'p9', name: 'Customer snap.jpg', editable: false, origin: 'booking' }),
  photo({ id: 'i1', name: 'Invoice 2231.pdf', kind: 'INVOICE', fileUrl: '/uploads/inv.pdf' }),
];

const renderSection = (over: Partial<React.ComponentProps<typeof TripDocumentsSection>> = {}) => {
  const onChanged = jest.fn();
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(
      <TripDocumentsSection
        tripId="t1"
        reference="SMT166"
        documents={DOCS}
        manageable
        trail="delivered"
        onView={jest.fn()}
        onChanged={onChanged}
        {...over}
      />,
    );
  });
  return { root: (renderer as unknown as TestRenderer.ReactTestRenderer).root, onChanged };
};

beforeEach(() => {
  mockSheet.props = null;
  mockViewer.props = null;
});

describe('the delivery photo gallery', () => {
  it('gives the trip’s own delivery photos Replace, straight to choosing the new photo', async () => {
    const { root } = renderSection();
    const replace = byLabel(root, 'Replace Drop photo.jpg with a new photo');
    expect(replace).toHaveLength(1);
    // Not the customer's booking photo, and not the invoice.
    expect(byLabel(root, 'Replace Customer snap.jpg with a new photo')).toHaveLength(0);
    expect(byLabel(root, 'Replace Invoice 2231.pdf with a new photo')).toHaveLength(0);
    // Delete stays at the tile's foot.
    expect(byLabel(root, 'Delete Drop photo.jpg')).toHaveLength(1);

    await act(async () => {
      replace[0].props.onPress();
    });
    expect(mockSheet.props?.target).toEqual({ mode: 'edit', doc: DOCS[0], step: 'source' });
  });

  it('Delete opens straight on the confirmation', async () => {
    const { root } = renderSection();
    await act(async () => {
      byLabel(root, 'Delete Drop photo.jpg')[0].props.onPress();
    });
    expect(mockSheet.props?.target).toEqual({ mode: 'edit', doc: DOCS[0], step: 'delete' });
  });

  it('ends the grid with Add photo, filing a POD', async () => {
    const { root } = renderSection();
    // The tile stands in for the section's own Add pill.
    expect(byLabel(root, 'Add to Proof of delivery')).toHaveLength(0);
    expect(byLabel(root, 'Add to Invoice')).toHaveLength(1);
    const add = byLabel(root, 'Add a delivery photo');
    expect(add).toHaveLength(1);
    await act(async () => {
      add[0].props.onPress();
    });
    expect(mockSheet.props?.target).toEqual({ mode: 'add', kind: 'POD' });
  });

  it('offers Add photo when none is filed yet', () => {
    const { root } = renderSection({ documents: [DOCS[2]] });
    expect(byLabel(root, 'Add a delivery photo')).toHaveLength(1);
    expect(screenText(root)).toContain('None filed yet — camera or gallery');
  });

  it('refreshes and tells the office after a change', async () => {
    const { root, onChanged } = renderSection();
    await act(async () => {
      byLabel(root, 'Replace Drop photo.jpg with a new photo')[0].props.onPress();
    });
    await act(async () => {
      mockSheet.props?.onDone('File replaced on “Drop photo.jpg”. Recorded on the trip timeline.');
    });
    expect(onChanged).toHaveBeenCalledWith(
      'File replaced on “Drop photo.jpg”. Recorded on the trip timeline.',
    );
  });

  it('the viewer offers Replace photo, and opens the replacement once it has gone', async () => {
    const { root } = renderSection();
    await act(async () => {
      byLabel(root, 'View Proof of delivery, Drop photo.jpg')[0].props.onPress();
    });
    expect(mockViewer.props?.visible).toBe(true);
    expect(
      mockViewer.props?.images.map((image: { label: string; replaceable: boolean }) => [
        image.label,
        image.replaceable,
      ]),
    ).toEqual([
      ['Drop photo.jpg', true],
      ['Customer snap.jpg', false],
    ]);
    expect(typeof mockViewer.props?.onReplace).toBe('function');

    await act(async () => {
      mockViewer.props?.onReplace(0);
    });
    // The viewer goes first; the sheet waits until it has gone.
    expect(mockViewer.props?.visible).toBe(false);
    expect(mockSheet.props).toBeNull();
    await act(async () => {
      mockViewer.props?.onDismissed();
    });
    expect(mockSheet.props?.target).toEqual({ mode: 'edit', doc: DOCS[0], step: 'source' });
  });

  it('opens the replacement anyway if the viewer never reports it has gone', async () => {
    jest.useFakeTimers();
    try {
      const { root } = renderSection();
      await act(async () => {
        byLabel(root, 'View Proof of delivery, Drop photo.jpg')[0].props.onPress();
      });
      await act(async () => {
        mockViewer.props?.onReplace(0);
      });
      expect(mockSheet.props).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(700);
      });
      expect(mockSheet.props?.target).toEqual({ mode: 'edit', doc: DOCS[0], step: 'source' });
    } finally {
      jest.useRealTimers();
    }
  });

  it('offers no Replace photo in a section of other papers', async () => {
    const loading = photo({ id: 'o1', name: 'Loading.jpg', kind: 'OTHER' });
    const { root } = renderSection({ documents: [loading] });
    await act(async () => {
      byLabel(root, 'View Loading photo, Loading.jpg')[0].props.onPress();
    });
    expect(mockViewer.props?.visible).toBe(true);
    expect(mockViewer.props?.onReplace).toBeUndefined();
  });

  it('keeps a booking’s papers as they were — no Replace or Add photo', () => {
    const { root } = renderSection({
      routes: { owner: 'booking', attach: jest.fn(), update: jest.fn(), remove: jest.fn() },
    });
    expect(byLabel(root, 'Replace Drop photo.jpg with a new photo')).toHaveLength(0);
    expect(byLabel(root, 'Add a delivery photo')).toHaveLength(0);
    expect(byLabel(root, 'Add to Proof of delivery')).toHaveLength(1);
  });
});
