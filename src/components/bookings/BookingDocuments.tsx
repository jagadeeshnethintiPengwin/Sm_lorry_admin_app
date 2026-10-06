import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { TripDocumentsSection } from '@components/cards/TripDocuments';
import type { DocumentRoutes } from '@components/modals/TripDocumentSheet';
import { bookingEditsService } from '@services/bookingEdits.service';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { s } from '@theme/metrics';
import { bookingDocumentsOf } from '@utils/bookingEdit';
import {
  BOOKING_DOC_SET,
  bookingDeleteNote,
  bookingDocsTripOf,
  bookingPaperNote,
  driverPapersLine,
  type BookingDocsTrip,
  type TripDocumentRow,
} from '@utils/tripDocuments';

/**
 * BOOKING DOCUMENTS on Review Booking — the papers filed against the booking
 * itself (what the customer attached when booking, anything the office files
 * for them), each one manageable: Add from the camera, the gallery or a PDF,
 * then View, Replace file, Rename, Change type or Delete. The web panel's
 * Booking documents card.
 *
 * Not a second implementation: it is Trip Details' documents section and its
 * sheet, handed the booking's routes (`/bookings/:id/documents`) and the
 * booking's own types in place of the trip's — "Other" here, not "Pickup /
 * loading photo"; "Proof of delivery", not a photo of it — drawn as one grid
 * under one heading. The tiles, the photo viewer, the file checks, the upload
 * and the Delete confirmation are the same code, so the two cannot drift.
 *
 * Once the booking has a trip, the API notes every paper change on that
 * trip's timeline, and each change says so. The driver's own papers (the LR,
 * the POD, pickup photos) hang off the trip; the line at the foot points
 * there.
 */
type Props = {
  /** The booking's id (or reference) — what the routes are keyed on. */
  bookingId: string;
  reference?: string;
  /** `booking.documents` as `GET /bookings/:id` sends it. */
  documents: unknown;
  /** `booking.trip` — its id, reference and papers, when there is one. */
  trip: unknown;
  /** The paper whose file is being opened, for its spinner. */
  openingId?: string | null;
  onView: (doc: TripDocumentRow) => void;
  /** After a change: re-read the booking and say what happened. */
  onChanged: (message: string) => void;
  /** Opens the trip the booking became — where the driver's papers are. */
  onOpenTrip?: (tripId: string) => void;
};

/** The heading, its line and the empty card — the web panel's words. */
const BOOKING_GRID = {
  title: 'Booking documents',
  subtitle:
    'What the customer attached, and anything filed since — view, replace, rename, retype or delete any of them.',
  empty:
    'No documents on this booking yet — the customer attached none. Add one with the button above.',
};

/**
 * The booking's document routes, in the shape the shared sheet files through,
 * with the booking's types and what a change goes on to affect.
 */
export const bookingDocumentRoutes = (
  bookingId: string,
  /** The trip the booking became — each change is noted on its timeline. */
  tripReference: string | null = null,
): DocumentRoutes => ({
  owner: 'booking',
  kinds: BOOKING_DOC_SET,
  saveNote: bookingPaperNote(tripReference),
  deleteNote: bookingDeleteNote(tripReference),
  attach: body => bookingEditsService.attachDocument(bookingId, body),
  update: (documentId, body) =>
    bookingEditsService.updateDocument(bookingId, documentId, body),
  remove: documentId => bookingEditsService.removeDocument(bookingId, documentId),
});

/** "The driver's papers — … (3 filed) — are on trip #SMT166 →", the trip a tap away. */
const DriverPapers: React.FC<{
  trip: BookingDocsTrip;
  onOpenTrip?: (tripId: string) => void;
}> = ({ trip, onOpenTrip }) => (
  <View style={styles.foot}>
    <Text style={styles.footText}>
      {`${driverPapersLine(trip)} `}
      <Text
        style={styles.footLink}
        onPress={onOpenTrip ? () => onOpenTrip(trip.id) : undefined}
        suppressHighlighting
        accessibilityRole={onOpenTrip ? 'link' : undefined}
        accessibilityLabel={`Open trip ${trip.reference}`}
      >
        {`trip #${trip.reference} →`}
      </Text>
    </Text>
  </View>
);

const BookingDocumentsComponent: React.FC<Props> = ({
  bookingId,
  reference,
  documents,
  trip,
  openingId = null,
  onView,
  onChanged,
  onOpenTrip,
}) => {
  const rows = useMemo(() => bookingDocumentsOf(documents), [documents]);
  const onTrip = useMemo(() => bookingDocsTripOf(trip), [trip]);
  const tripReference = onTrip?.reference ?? null;
  const routes = useMemo(
    () => bookingDocumentRoutes(bookingId, tripReference),
    [bookingId, tripReference],
  );
  return (
    <TripDocumentsSection
      // With `routes` given the sheet files through them; the id only keys them.
      tripId={bookingId}
      routes={routes}
      reference={reference}
      documents={rows}
      manageable
      // Said with each change instead (the routes' notes), trip or no trip.
      trail={null}
      openingId={openingId}
      onView={onView}
      onChanged={onChanged}
      flat={BOOKING_GRID}
      footer={onTrip ? <DriverPapers trip={onTrip} onOpenTrip={onOpenTrip} /> : null}
    />
  );
};

export const BookingDocuments = memo(BookingDocumentsComponent);
BookingDocuments.displayName = 'BookingDocuments';

const styles = StyleSheet.create({
  foot: {
    marginTop: s(2),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.border,
  },
  footText: font(9, '600', { color: palette.slate500, lineHeight: 1.4 }),
  footLink: font(9, '800', { color: palette.navy }),
});
