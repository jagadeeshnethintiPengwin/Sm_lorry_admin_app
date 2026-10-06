/**
 * Review Booking's documents, as the web panel's Booking documents card: one
 * grid titled "Booking documents" with Add in its heading, the booking's own
 * words for the types ("Other", "Proof of delivery"), the empty card about the
 * customer attaching none, each change noted on the trip once there is one,
 * and a line at the foot pointing at the driver's papers on that trip.
 *
 * The sheet and the viewer are stand-ins; what the section hands them is what
 * is tested.
 */
const mockSheet: { props: Record<string, any> | null } = { props: null };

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
jest.mock('@components/modals/ImageViewerModal', () => ({ ImageViewerModal: () => null }));
jest.mock('@services/bookingEdits.service', () => ({
  bookingEditsService: {
    attachDocument: jest.fn(),
    updateDocument: jest.fn(),
    removeDocument: jest.fn(),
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

import { BookingDocuments } from '../src/components/bookings/BookingDocuments';
import { BOOKING_DOC_SET } from '../src/utils/tripDocuments';

const textOf = (node: ReactTestInstance): string =>
  node.children.map(child => (typeof child === 'string' ? child : textOf(child))).join('');
const texts = (root: ReactTestInstance) => root.findAll(node => node.type === Text).map(textOf);
const byLabel = (root: ReactTestInstance, label: string) =>
  root.findAll(
    node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === label,
  );

const TRIP = {
  id: 't1',
  reference: 'SMT166',
  status: 'IN_TRANSIT',
  documents: [{ id: 'lr1' }, { id: 'pod1' }, { id: 'pod2' }],
};

const render = (over: Partial<React.ComponentProps<typeof BookingDocuments>> = {}) => {
  const onOpenTrip = jest.fn();
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(
      <BookingDocuments
        bookingId="bk_1"
        reference="SMB214"
        documents={[]}
        trip={TRIP}
        onView={jest.fn()}
        onChanged={jest.fn()}
        onOpenTrip={onOpenTrip}
        {...over}
      />,
    );
  });
  return { root: (renderer as unknown as TestRenderer.ReactTestRenderer).root, onOpenTrip };
};

beforeEach(() => {
  mockSheet.props = null;
});

it('is one grid titled Booking documents, and says when the customer attached none', () => {
  const { root } = render();
  const words = texts(root);
  expect(words).toContain('BOOKING DOCUMENTS · 0');
  expect(words).toContain(
    'What the customer attached, and anything filed since — view, replace, rename, retype or delete any of them.',
  );
  expect(words).toContain(
    'No documents on this booking yet — the customer attached none. Add one with the button above.',
  );
  // Not the trip's four sections.
  expect(words.some(w => w.startsWith('GOODS RECEIPT'))).toBe(false);
  expect(words.some(w => w.startsWith('DOCUMENTS ·'))).toBe(false);
});

it('reads the booking’s papers in the booking’s words — “Other”, not a loading photo', () => {
  const { root } = render({
    documents: [
      { id: 'd1', kind: 'OTHER', name: 'Load photo.jpg', fileUrl: '/uploads/load.jpg' },
      { id: 'd2', kind: 'POD', name: '', fileUrl: '/uploads/pod.pdf' },
    ],
  });
  const words = texts(root);
  expect(words).toContain('BOOKING DOCUMENTS · 2');
  expect(words).toContain('Other');
  expect(words).toContain('Proof of delivery');
  expect(words).not.toContain('Loading photo');
  expect(words).not.toContain('Proof of delivery photo');
});

it('adds from the heading, filing through the booking with its types and the trip note', async () => {
  const { root } = render();
  const add = byLabel(root, 'Add document');
  expect(add).toHaveLength(1);
  await act(async () => {
    add[0].props.onPress();
  });
  expect(mockSheet.props?.target).toEqual({ mode: 'add' });
  const routes = mockSheet.props?.routes;
  expect(routes.owner).toBe('booking');
  expect(routes.kinds).toBe(BOOKING_DOC_SET);
  expect(routes.saveNote).toBe(
    'This booking is on trip #SMT166 — the change is noted on the trip’s timeline with your name.',
  );
  expect(routes.deleteNote).toBe(
    'It is taken off this booking for good. The removal is noted on trip #SMT166’s timeline with your name.',
  );
  // Said with each change instead of the trip's delivered line.
  expect(mockSheet.props?.trail).toBeNull();
});

it('points at the driver’s papers on the trip, a tap away', () => {
  const { root, onOpenTrip } = render();
  expect(texts(root)).toContain(
    'The driver’s papers — LR, proof of delivery, pickup photos (3 filed) — are on trip #SMT166 →',
  );
  const link = byLabel(root, 'Open trip SMT166');
  expect(link.length).toBeGreaterThan(0);
  link[0].props.onPress();
  expect(onOpenTrip).toHaveBeenCalledWith('t1');
});

it('has no trip line or trip note before the booking has a trip', async () => {
  const { root } = render({ trip: null });
  expect(texts(root).some(w => w.startsWith('The driver’s papers'))).toBe(false);
  await act(async () => {
    byLabel(root, 'Add document')[0].props.onPress();
  });
  expect(mockSheet.props?.routes.saveNote).toBeNull();
  expect(mockSheet.props?.routes.deleteNote).toBe('It is taken off this booking for good.');
});
