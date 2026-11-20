/**
 * Managing a trip's paperwork on Trip Details: which documents are the trip's
 * own (and so editable), what a new one is called, what an edit sends, when
 * changes land on the timeline, and what the office is told.
 */
import {
  BOOKING_DOC_SET,
  DOC_NAME_MAX,
  TRIP_DOC_GROUPS,
  TRIP_DOC_KINDS,
  TRIP_DOC_META,
  asTripDocKind,
  bookingDeleteNote,
  bookingDocsTripOf,
  bookingPaperNote,
  canManageTripDocuments,
  changeMessage,
  documentChanges,
  documentNameError,
  driverPapersLine,
  groupTripDocuments,
  paperTrailNote,
  paperTrailOf,
  photoViewerStart,
  suggestDocumentName,
  tileRows,
  tripDocIsPdf,
  tripDocIsPhoto,
  tripDocLabel,
  tripDocumentsOf,
  type TripDocKind,
} from '../src/utils/tripDocuments';

describe('kinds', () => {
  it('offers exactly the backend kinds, labelled as the office knows them', () => {
    expect(TRIP_DOC_KINDS).toEqual([
      'WAYBILL',
      'EWAY',
      'INVOICE',
      'LR',
      'CHALLAN',
      'POD',
      'OTHER',
    ]);
    expect(TRIP_DOC_META.EWAY.label).toBe('E-way bill');
    expect(TRIP_DOC_META.POD.label).toBe('Proof of delivery photo');
    expect(TRIP_DOC_META.OTHER.label).toBe('Pickup / loading photo');
  });

  it('reads unknown or messy kinds as OTHER', () => {
    expect(asTripDocKind('eway')).toBe('EWAY');
    expect(asTripDocKind(' invoice ')).toBe('INVOICE');
    expect(asTripDocKind('RC')).toBe('OTHER');
    expect(asTripDocKind(null)).toBe('OTHER');
    expect(tripDocLabel('LR')).toBe('LR');
  });
});

describe('tripDocumentsOf', () => {
  const TRIP = 'trip-1';

  it('tells the trip’s own papers from the booking’s, and lets the office edit both', () => {
    const rows = tripDocumentsOf({
      tripId: TRIP,
      listed: [
        { id: 'a', name: 'LR 88', kind: 'LR', tripId: TRIP, bookingId: 'b1', sizeBytes: 2048 },
        { id: 'b', name: 'PO scan', kind: 'INVOICE', tripId: null, bookingId: 'b1' },
      ],
    });
    const byId = Object.fromEntries(rows.map(r => [r.id, r]));
    expect(byId.a.editable).toBe(true);
    expect(byId.a.origin).toBe('trip');
    // The booking's papers go through the trip's routes, as on the web panel.
    expect(byId.b.editable).toBe(true);
    expect(byId.b.origin).toBe('booking');
  });

  it('lists each document once across the list, the trip and the booking', () => {
    const rows = tripDocumentsOf({
      tripId: TRIP,
      listed: [{ id: 'a', name: 'From list', kind: 'POD', tripId: TRIP }],
      tripDocuments: [
        { id: 'a', name: 'Embedded copy', kind: 'POD' },
        { id: 'c', name: 'Old embedded', kind: 'WAYBILL' },
      ],
      bookingDocuments: [{ id: 'd', name: 'Customer bill', kind: 'INVOICE' }],
    });
    expect(rows.map(r => r.id).sort()).toEqual(['a', 'c', 'd']);
    // The list's copy wins; an embedded trip document is the trip's own.
    expect(rows.find(r => r.id === 'a')?.name).toBe('From list');
    expect(rows.find(r => r.id === 'c')?.editable).toBe(true);
    expect(rows.find(r => r.id === 'd')?.editable).toBe(true);
    expect(rows.find(r => r.id === 'd')?.origin).toBe('booking');
  });

  it('counts a booking row as the trip’s own when the trip also lists it', () => {
    const rows = tripDocumentsOf({
      tripId: TRIP,
      bookingDocuments: [{ id: 'x', name: 'Bill', kind: 'INVOICE', tripId: null }],
      tripDocuments: [{ id: 'x', name: 'Bill', kind: 'INVOICE' }],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].editable).toBe(true);
    expect(rows[0].origin).toBe('trip');
  });

  it('puts the e-way bill and invoice first, then the rest in filing order', () => {
    const rows = tripDocumentsOf({
      tripId: TRIP,
      listed: [
        { id: '1', name: 'Photo', kind: 'OTHER', tripId: TRIP, createdAt: '2026-09-01T10:00:00Z' },
        { id: '2', name: 'Inv', kind: 'INVOICE', tripId: TRIP, createdAt: '2026-09-01T12:00:00Z' },
        { id: '3', name: 'LR', kind: 'LR', tripId: TRIP, createdAt: '2026-09-01T09:00:00Z' },
        { id: '4', name: 'EWB', kind: 'EWAY', tripId: TRIP, createdAt: '2026-09-01T13:00:00Z' },
      ],
    });
    expect(rows.map(r => r.id)).toEqual(['4', '2', '3', '1']);
  });

  it('cleans each row: a name, a known kind, a size in bytes', () => {
    const [row] = tripDocumentsOf({
      tripId: TRIP,
      listed: [{ id: 7, name: '  ', kind: 'weird', tripId: TRIP, sizeBytes: 'abc' }],
    });
    expect(row.id).toBe('7');
    expect(row.kind).toBe('OTHER');
    expect(row.name).toBe('Pickup / loading photo');
    expect(row.sizeBytes).toBe(0);
    expect(row.createdAt).toBeNull();
  });

  it('ignores junk and copes with nothing at all', () => {
    expect(tripDocumentsOf({ tripId: TRIP })).toEqual([]);
    expect(
      tripDocumentsOf({ tripId: TRIP, listed: [null, 3, { name: 'no id' }] as unknown }),
    ).toEqual([]);
  });

  it('never treats a booking scan as the trip’s when the trip id is unknown', () => {
    const [row] = tripDocumentsOf({
      tripId: '',
      listed: [{ id: 'a', name: 'x', kind: 'LR', tripId: null }],
    });
    // No trip id, no route to send a change on.
    expect(row.editable).toBe(false);
    expect(row.origin).toBe('booking');
  });
});

describe('suggestDocumentName', () => {
  it('keeps a real file name', () => {
    expect(suggestDocumentName('EWAY', 'TR-1', 'EWB-2231.pdf')).toBe('EWB-2231.pdf');
  });

  it('names a camera photo after its kind and the trip', () => {
    expect(
      suggestDocumentName('INVOICE', 'TR-2026-8836', 'rn_image_picker_lib_temp_9eb4.jpg'),
    ).toBe('Invoice · TR-2026-8836');
    expect(suggestDocumentName('POD', '', 'photo.jpg')).toBe('Proof of delivery photo');
    expect(suggestDocumentName('LR', null, 'document.pdf')).toBe('LR');
  });

  it('numbers a name that is already taken', () => {
    expect(
      suggestDocumentName('LR', 'TR-1', 'photo.jpg', ['LR · TR-1', 'lr · tr-1 (2)']),
    ).toBe('LR · TR-1 (3)');
  });

  it('clips a very long file name to the server limit', () => {
    const long = `${'Lorry receipt '.repeat(20)}.pdf`;
    expect(suggestDocumentName('OTHER', 'T', long)).toHaveLength(DOC_NAME_MAX);
  });
});

describe('documentNameError', () => {
  it('needs a name within the limit', () => {
    expect(documentNameError('')).toMatch(/name/);
    expect(documentNameError('   ')).toMatch(/name/);
    expect(documentNameError('a'.repeat(DOC_NAME_MAX + 1))).toMatch(/190/);
    expect(documentNameError(' E-way bill ')).toBeNull();
  });
});

describe('documentChanges', () => {
  const doc = { name: 'Invoice 12', kind: 'INVOICE' as const, fileUrl: '/uploads/a.pdf' };

  it('sends only what changed', () => {
    expect(documentChanges(doc, { name: ' Invoice 13 ' })).toEqual({ name: 'Invoice 13' });
    expect(documentChanges(doc, { kind: 'EWAY' })).toEqual({ kind: 'EWAY' });
    expect(
      documentChanges(doc, { fileUrl: '/uploads/b.pdf', sizeBytes: 1200.4 }),
    ).toEqual({ fileUrl: '/uploads/b.pdf', sizeBytes: 1200 });
  });

  it('is null when nothing did', () => {
    expect(documentChanges(doc, { name: 'Invoice 12 ' })).toBeNull();
    expect(documentChanges(doc, { kind: 'INVOICE' })).toBeNull();
    expect(documentChanges(doc, { name: '   ' })).toBeNull();
    expect(documentChanges(doc, {})).toBeNull();
  });

  it('never sends a size without a new file', () => {
    expect(documentChanges(doc, { sizeBytes: 99 })).toBeNull();
  });
});

describe('the paper trail', () => {
  it('lands on the timeline only once delivered', () => {
    expect(paperTrailOf(null)).toBeNull();
    expect(paperTrailOf({ deliveredAt: null })).toBeNull();
    expect(paperTrailOf({ deliveredAt: '2026-09-26T05:00:00Z' })).toBe('delivered');
    expect(
      paperTrailOf({
        deliveredAt: '2026-09-26T05:00:00Z',
        completionApprovedAt: '2026-09-27T05:00:00Z',
      }),
    ).toBe('completed');
  });

  it('says so above the documents', () => {
    expect(paperTrailNote(null)).toBeNull();
    expect(paperTrailNote('delivered')).toMatch(/timeline/);
    expect(paperTrailNote('completed')).toMatch(/completed/);
  });

  it('keeps every trip’s paperwork manageable, cancelled ones included', () => {
    expect(canManageTripDocuments(null)).toBe(false);
    expect(canManageTripDocuments({ status: 'CANCELLED' })).toBe(true);
    expect(canManageTripDocuments({ status: 'DELIVERED' })).toBe(true);
    expect(canManageTripDocuments({ status: 'IN_TRANSIT' })).toBe(true);
  });
});

describe('changeMessage', () => {
  const doc = { name: 'EWB 2231', kind: 'EWAY' as const };

  it('says what happened', () => {
    expect(changeMessage('added', doc, null)).toBe('E-way bill added.');
    expect(changeMessage('replaced', doc, null)).toBe('File replaced on “EWB 2231”.');
    expect(changeMessage('renamed', doc, null)).toBe('Renamed to “EWB 2231”.');
    expect(changeMessage('retyped', doc, null)).toBe('“EWB 2231” is now filed as E-way bill.');
    expect(changeMessage('deleted', doc, null)).toBe('E-way bill “EWB 2231” deleted.');
  });

  it('adds that it is on the timeline once delivered', () => {
    expect(changeMessage('deleted', doc, 'completed')).toMatch(/Recorded on the trip timeline\.$/);
  });
});

describe('the tile sections', () => {
  const doc = (id: string, kind: TripDocKind, name = `${id}.jpg`, fileUrl: string | null = `/uploads/${id}.jpg`) => ({
    id,
    kind,
    name,
    fileUrl,
  });

  it('are the web panel’s four, in its order, each with its own Add type', () => {
    expect(TRIP_DOC_GROUPS.map(g => g.title)).toEqual([
      'Goods receipt',
      'Invoice',
      'Proof of delivery',
      'Pickup / loading & other',
    ]);
    expect(TRIP_DOC_GROUPS.map(g => g.addKind)).toEqual([null, 'INVOICE', 'POD', 'OTHER']);
  });

  it('files every kind in exactly one section', () => {
    const everyKind = TRIP_DOC_KINDS.map(kind => doc(kind, kind));
    const groups = groupTripDocuments(everyKind);
    expect(groups.map(g => g.docs.map(d => d.kind))).toEqual([
      ['WAYBILL', 'EWAY', 'LR', 'CHALLAN'],
      ['INVOICE'],
      ['POD'],
      ['OTHER'],
    ]);
    expect(groups.flatMap(g => g.docs)).toHaveLength(TRIP_DOC_KINDS.length);
  });

  it('keeps the order it was given and the empty sections', () => {
    const groups = groupTripDocuments([
      doc('p2', 'POD'),
      doc('e', 'EWAY'),
      doc('p1', 'POD'),
    ]);
    expect(groups.find(g => g.key === 'pod')?.docs.map(d => d.id)).toEqual(['p2', 'p1']);
    expect(groups.find(g => g.key === 'invoice')?.docs).toEqual([]);
    expect(groups).toHaveLength(4);
    expect(groupTripDocuments([]).every(g => g.docs.length === 0)).toBe(true);
  });

  it('lays tiles two to a row, an odd last one alone', () => {
    expect(tileRows([1, 2, 3, 4, 5])).toEqual([[1, 2], [3, 4], [5]]);
    expect(tileRows([1, 2])).toEqual([[1, 2]]);
    expect(tileRows([])).toEqual([]);
    expect(tileRows([1, 2, 3], 0)).toEqual([[1], [2], [3]]);
  });
});

describe('photo or file', () => {
  it('knows a photo by its name or its link, signed or not', () => {
    expect(tripDocIsPhoto({ name: 'POD 1.jpg', fileUrl: '/uploads/x' })).toBe(true);
    expect(
      tripDocIsPhoto({ name: 'Invoice · TR-1', fileUrl: 'https://cdn.x/2026/09/30/a.jpeg?sig=1' }),
    ).toBe(true);
    expect(tripDocIsPhoto({ name: 'Loading', fileUrl: '/uploads/a.HEIC#page' })).toBe(true);
    expect(tripDocIsPhoto({ name: 'EWB.pdf', fileUrl: '/uploads/b.pdf?sig=2' })).toBe(false);
  });

  it('never calls a paper with no file a photo', () => {
    expect(tripDocIsPhoto({ name: 'photo.jpg', fileUrl: null })).toBe(false);
    expect(tripDocIsPhoto({ name: 'photo.jpg' })).toBe(false);
  });

  it('knows a PDF', () => {
    expect(tripDocIsPdf({ name: 'LR', fileUrl: '/uploads/c.pdf?x=1' })).toBe(true);
    expect(tripDocIsPdf({ name: 'LR.PDF', fileUrl: null })).toBe(true);
    expect(tripDocIsPdf({ name: 'a.jpg', fileUrl: '/uploads/a.jpg' })).toBe(false);
  });
});

describe('photoViewerStart', () => {
  const section = [
    { id: 'a', name: 'a.jpg', fileUrl: '/uploads/a.jpg' },
    { id: 'b', name: 'b.pdf', fileUrl: '/uploads/b.pdf' },
    { id: 'c', name: 'c.png', fileUrl: '/uploads/c.png' },
    { id: 'd', name: 'd.jpg', fileUrl: null },
  ];

  it('opens a photo among its section’s photos only', () => {
    const start = photoViewerStart(section, section[2]);
    expect(start?.photos.map(p => p.id)).toEqual(['a', 'c']);
    expect(start?.index).toBe(1);
  });

  it('hands a PDF, or a photo with no file, to the phone instead', () => {
    expect(photoViewerStart(section, section[1])).toBeNull();
    expect(photoViewerStart(section, section[3])).toBeNull();
  });
});

describe('the booking’s own papers — the web panel’s Booking documents', () => {
  it('has the booking’s own types and words, not the trip’s', () => {
    expect(BOOKING_DOC_SET.order).toEqual(['EWAY', 'INVOICE', 'WAYBILL', 'LR', 'CHALLAN', 'POD', 'OTHER']);
    expect(BOOKING_DOC_SET.meta.OTHER.label).toBe('Other');
    expect(BOOKING_DOC_SET.meta.OTHER.short).toBe('Other');
    expect(BOOKING_DOC_SET.meta.POD.label).toBe('Proof of delivery');
    expect(BOOKING_DOC_SET.meta.LR.hint).toBe('The lorry receipt.');
    // The trip's words stay as they were.
    expect(TRIP_DOC_META.OTHER.label).toBe('Pickup / loading photo');
  });

  it('names and confirms in the booking’s words', () => {
    expect(suggestDocumentName('OTHER', 'SMB214', null, [], BOOKING_DOC_SET.meta)).toBe(
      'Other · SMB214',
    );
    expect(changeMessage('added', { name: 'x', kind: 'POD' }, null, BOOKING_DOC_SET.meta)).toBe(
      'Proof of delivery added.',
    );
    expect(changeMessage('added', { name: 'x', kind: 'POD' }, null)).toBe(
      'Proof of delivery photo added.',
    );
  });

  it('says a change goes on the trip’s timeline once the booking has a trip', () => {
    expect(bookingPaperNote('SMT166')).toBe(
      'This booking is on trip #SMT166 — the change is noted on the trip’s timeline with your name.',
    );
    expect(bookingPaperNote(null)).toBeNull();
    expect(bookingDeleteNote('SMT166')).toBe(
      'It is taken off this booking for good. The removal is noted on trip #SMT166’s timeline with your name.',
    );
    expect(bookingDeleteNote(null)).toBe('It is taken off this booking for good.');
  });

  it('points at the driver’s papers on the trip, counting them', () => {
    const trip = bookingDocsTripOf({ id: 't1', reference: 'SMT166', documents: [{ id: 'a' }, { id: 'b' }] });
    expect(trip).toEqual({ id: 't1', reference: 'SMT166', documentCount: 2 });
    expect(driverPapersLine(trip!)).toBe(
      'The driver’s papers — LR, proof of delivery, pickup photos (2 filed) — are on',
    );
    expect(driverPapersLine({ id: 't1', reference: 'SMT166', documentCount: 0 })).toBe(
      'The driver’s papers — LR, proof of delivery, pickup photos — are on',
    );
    expect(bookingDocsTripOf(null)).toBeNull();
    expect(bookingDocsTripOf({ reference: 'SMT1' })).toBeNull();
  });
});
