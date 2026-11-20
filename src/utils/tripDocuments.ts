/**
 * A trip's paperwork, as the office manages it on Trip Details — adding a
 * document, replacing its file, renaming it, filing it under another type and
 * deleting it, on any trip that is not cancelled, completed ones included.
 *
 * Everything the screen decides lives here so it can be tested without a
 * phone: which kinds exist and what they are called, which documents may be
 * changed at all (every paper on the consignment — the booking's own too, as
 * on the web panel), what a new one is named, what an edit actually sends,
 * and what the office is told afterwards.
 *
 * The server stays the authority (`POST /trips/:id/documents`,
 * `PATCH|DELETE /trips/:id/documents/:documentId`); once the load is delivered
 * it writes each change onto the trip timeline as `DOCUMENTS_UPDATED`.
 *
 * Pure: no React, no network.
 */

/**
 * Whether the mobile app may delete a shipment (trip or booking) document.
 *
 * Off on the handset by design: in the field the office can add, replace,
 * rename and retype a consignment's papers, but removing one outright is a
 * desk decision left to the web admin panel, where it stays available. This is
 * a deliberate mobile-only divergence from the web (owner, 2026-10-21), not a
 * parity gap — so it is one switch here rather than scattered edits, and both
 * delete surfaces (the tile's Delete and the edit sheet's Delete) read it.
 *
 * The server still enforces nothing extra; this only hides the field app's
 * entry points. Flip to `true` to restore delete on mobile.
 */
export const SHIPMENT_DOC_DELETE_ENABLED = false;

/** The kinds a trip document can be filed under — the backend's `DocumentKind`. */
export const TRIP_DOC_KINDS = [
  'WAYBILL',
  'EWAY',
  'INVOICE',
  'LR',
  'CHALLAN',
  'POD',
  'OTHER',
] as const;

export type TripDocKind = (typeof TRIP_DOC_KINDS)[number];

export type KindMeta = {
  /** The name used in pickers and messages. */
  label: string;
  /** A shorter form for a list row's heading. */
  short: string;
  /** What the kind is for — under the option in the type picker. */
  hint: string;
};

export const TRIP_DOC_META: Record<TripDocKind, KindMeta> = {
  WAYBILL: { label: 'Waybill', short: 'Waybill', hint: 'Consignment waybill' },
  EWAY: { label: 'E-way bill', short: 'E-way bill', hint: 'GST e-way bill for the load' },
  INVOICE: { label: 'Invoice', short: 'Invoice', hint: 'Tax invoice for the goods' },
  LR: { label: 'LR', short: 'LR (Lorry receipt)', hint: 'Lorry receipt / consignment note' },
  CHALLAN: { label: 'Challan', short: 'Challan', hint: 'Delivery challan' },
  POD: {
    label: 'Proof of delivery photo',
    short: 'Proof of delivery',
    hint: 'Signed copy or photo at the drop',
  },
  OTHER: {
    label: 'Pickup / loading photo',
    short: 'Loading photo',
    hint: 'Photo at pickup or of the load',
  },
};

/**
 * The kinds a host files papers under — their order in the pickers and their
 * words. The trip's, unless the host files others (the booking's own papers).
 */
export type DocKindSet = {
  order: readonly TripDocKind[];
  meta: Record<TripDocKind, KindMeta>;
};

export const TRIP_DOC_SET: DocKindSet = { order: TRIP_DOC_KINDS, meta: TRIP_DOC_META };

/**
 * The types a booking's own paper can be — the web panel's `BOOKING_DOC_KINDS`.
 * The trip's list words `OTHER` as "pickup / loading photo" because that is
 * what the driver files under it; on a booking it is simply anything else the
 * customer sent, and `POD` is the proof of delivery, not a photo of it.
 */
export const BOOKING_DOC_SET: DocKindSet = {
  order: ['EWAY', 'INVOICE', 'WAYBILL', 'LR', 'CHALLAN', 'POD', 'OTHER'],
  meta: {
    EWAY: { label: 'E-way bill', short: 'E-way bill', hint: '' },
    INVOICE: { label: 'Invoice', short: 'Invoice', hint: '' },
    WAYBILL: { label: 'Waybill', short: 'Waybill', hint: '' },
    LR: { label: 'LR', short: 'LR', hint: 'The lorry receipt.' },
    CHALLAN: { label: 'Challan', short: 'Challan', hint: '' },
    POD: { label: 'Proof of delivery', short: 'Proof of delivery', hint: '' },
    OTHER: { label: 'Other', short: 'Other', hint: 'Any other paper or photo for this booking.' },
  },
};

/** A kind the API sent, as one of ours — anything unknown reads as `OTHER`. */
export function asTripDocKind(value: unknown): TripDocKind {
  const upper = String(value ?? '').trim().toUpperCase();
  return (TRIP_DOC_KINDS as readonly string[]).includes(upper)
    ? (upper as TripDocKind)
    : 'OTHER';
}

export const tripDocLabel = (kind: unknown): string =>
  TRIP_DOC_META[asTripDocKind(kind)].label;

/* ---------------------------------------------------------------- rows */

/** One document on the trip screen. The API's own fields ride along. */
export type TripDocumentRow = Record<string, unknown> & {
  id: string;
  name: string;
  kind: TripDocKind;
  sizeBytes: number;
  createdAt: string | null;
  /**
   * The office can replace, rename, re-type or delete it. Every paper on the
   * consignment is — the booking's own included, through the trip's routes,
   * as the web panel offers them. Only without a trip id is there no route to
   * send a change on.
   */
  editable: boolean;
  /** Filed on this trip, or carried over from the booking it was made from. */
  origin: 'trip' | 'booking';
};

const asRows = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value)
    ? value.filter(
        (row): row is Record<string, unknown> =>
          Boolean(row) && typeof row === 'object' && row.id != null,
      )
    : [];

/** E-way bill and invoice first — what a checkpoint or a customer asks for. */
const rank = (kind: TripDocKind) => (kind === 'EWAY' ? 0 : kind === 'INVOICE' ? 1 : 2);

const timeOf = (value: unknown): number => {
  const at = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? at : Number.MAX_SAFE_INTEGER;
};

/**
 * Every document on the consignment, once each.
 *
 * `listed` is `GET /documents?tripId=` — the trip's own papers and the
 * customer's booking scans, each carrying its `tripId`. The trip record's
 * embedded `documents` / `booking.documents` (older servers) are merged in.
 * A paper is the trip's own when it carries this trip's id or came in the
 * trip's own list; the rest came with the booking.
 *
 * Both kinds are editable. The booking's papers used to be view only because
 * the trip routes refused them ("That document is not on this trip"); the API
 * now accepts them there, as the web panel has always offered. Should an older
 * server still refuse one, the sheet shows its message as written.
 */
export function tripDocumentsOf(input: {
  tripId: string;
  listed?: unknown;
  tripDocuments?: unknown;
  bookingDocuments?: unknown;
}): TripDocumentRow[] {
  const tripId = String(input.tripId ?? '');
  const byId = new Map<string, TripDocumentRow>();

  const add = (row: Record<string, unknown>, fromTrip: boolean) => {
    const id = String(row.id);
    const ownTrip =
      fromTrip || (tripId !== '' && row.tripId != null && String(row.tripId) === tripId);
    const existing = byId.get(id);
    if (existing) {
      if (ownTrip && existing.origin !== 'trip') {
        byId.set(id, { ...existing, origin: 'trip' });
      }
      return;
    }
    const kind = asTripDocKind(row.kind);
    const size = Number(row.sizeBytes ?? 0);
    byId.set(id, {
      ...row,
      id,
      name: String(row.name ?? '').trim() || TRIP_DOC_META[kind].label,
      kind,
      sizeBytes: Number.isFinite(size) && size > 0 ? size : 0,
      createdAt: typeof row.createdAt === 'string' ? row.createdAt : null,
      editable: tripId !== '',
      origin: ownTrip ? 'trip' : 'booking',
    });
  };

  asRows(input.listed).forEach(row => add(row, false));
  asRows(input.tripDocuments).forEach(row => add(row, true));
  asRows(input.bookingDocuments).forEach(row => add(row, false));

  return [...byId.values()].sort(
    (a, b) =>
      rank(a.kind) - rank(b.kind) || timeOf(a.createdAt) - timeOf(b.createdAt),
  );
}

/* ---------------------------------------------------------------- names */

/** The server's limit on a document name (`@Length(1, 190)`). */
export const DOC_NAME_MAX = 190;

/** A picker's own temp name, or a stand-in, says nothing about the paper. */
const MEANINGLESS_NAME =
  /^(rn_image_picker_lib_temp|image_picker|photo\.jpe?g$|document(\.pdf)?$|image\.jpe?g$|[0-9a-f-]{20,}\.)/i;

/**
 * What a new document is called unless the office types something else: the
 * file's own name when it has a real one (`EWB-2231.pdf`), else the kind and
 * the trip (`Invoice · TR-2026-8836`), numbered if that name is taken.
 */
export function suggestDocumentName(
  kind: TripDocKind,
  reference: string | null | undefined,
  fileName: string | null | undefined,
  takenNames: readonly string[] = [],
  /** The host's words for the kinds — the trip's unless it files others. */
  meta: Record<TripDocKind, KindMeta> = TRIP_DOC_META,
): string {
  const file = String(fileName ?? '').trim();
  if (file && !MEANINGLESS_NAME.test(file)) {
    return file.slice(0, DOC_NAME_MAX);
  }
  const ref = String(reference ?? '').trim();
  const base = `${meta[kind].label}${ref ? ` · ${ref}` : ''}`;
  const taken = new Set(takenNames.map(name => name.trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) {
    return base;
  }
  let n = 2;
  while (taken.has(`${base} (${n})`.toLowerCase())) {
    n += 1;
  }
  return `${base} (${n})`;
}

/** Why a typed name cannot be saved, or null. */
export function documentNameError(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) {
    return 'Give the document a name.';
  }
  if (trimmed.length > DOC_NAME_MAX) {
    return `Keep the name under ${DOC_NAME_MAX} characters.`;
  }
  return null;
}

/* ---------------------------------------------------------------- edits */

export type DocumentChanges = {
  name?: string;
  kind?: TripDocKind;
  fileUrl?: string;
  sizeBytes?: number;
};

/**
 * What a PATCH should carry: only what actually changed (a name compared
 * trimmed; the size only alongside a new file). Null when nothing did — the
 * sheet then says so instead of sending a no-op the timeline would not log.
 */
export function documentChanges(
  doc: { name: string; kind: TripDocKind; fileUrl?: unknown },
  next: DocumentChanges,
): DocumentChanges | null {
  const out: DocumentChanges = {};
  if (next.name !== undefined) {
    const name = next.name.trim();
    if (name && name !== doc.name.trim()) {
      out.name = name;
    }
  }
  if (next.kind !== undefined && next.kind !== doc.kind) {
    out.kind = next.kind;
  }
  if (next.fileUrl !== undefined && next.fileUrl && next.fileUrl !== doc.fileUrl) {
    out.fileUrl = next.fileUrl;
    if (next.sizeBytes !== undefined && next.sizeBytes >= 0) {
      out.sizeBytes = Math.round(next.sizeBytes);
    }
  }
  return Object.keys(out).length ? out : null;
}

/* ---------------------------------------------------------------- the trail */

/**
 * Whether changes land on the timeline: once delivered the server logs each
 * one (`Document updated`, `… after completion` once the office approved).
 */
export type PaperTrail = 'completed' | 'delivered' | null;

export function paperTrailOf(
  trip: { deliveredAt?: unknown; completionApprovedAt?: unknown } | null | undefined,
): PaperTrail {
  if (!trip?.deliveredAt) {
    return null;
  }
  return trip.completionApprovedAt ? 'completed' : 'delivered';
}

/** The line over the documents on a delivered or completed trip. */
export function paperTrailNote(trail: PaperTrail): string | null {
  if (trail === 'completed') {
    return 'This trip is completed. You can still add, replace, rename or delete its documents — every change is recorded on the trip timeline with your name.';
  }
  if (trail === 'delivered') {
    return 'The load is delivered. Every change to these documents is recorded on the trip timeline with your name.';
  }
  return null;
}

/**
 * Every trip's paperwork can be managed — completed and cancelled ones too, the
 * same as the web panel. A cancelled run still collects papers (a cancelled
 * e-way bill, the reason in writing), and the server allows it at every stage.
 */
export function canManageTripDocuments(
  trip: { status?: unknown } | null | undefined,
): boolean {
  return Boolean(trip);
}

export type DocumentAction = 'added' | 'replaced' | 'renamed' | 'retyped' | 'deleted';

/** What the office is told once a change has gone through. */
export function changeMessage(
  action: DocumentAction,
  doc: { name: string; kind: TripDocKind },
  trail: PaperTrail,
  /** The host's words for the kinds — the trip's unless it files others. */
  meta: Record<TripDocKind, KindMeta> = TRIP_DOC_META,
): string {
  const label = meta[doc.kind].label;
  const said: Record<DocumentAction, string> = {
    added: `${label} added.`,
    replaced: `File replaced on “${doc.name}”.`,
    renamed: `Renamed to “${doc.name}”.`,
    retyped: `“${doc.name}” is now filed as ${label}.`,
    deleted: `${label} “${doc.name}” deleted.`,
  };
  return trail ? `${said[action]} Recorded on the trip timeline.` : said[action];
}

/* ------------------------------------------------- the booking's own papers */

/** The trip a booking became, as its documents section points at it. */
export type BookingDocsTrip = { id: string; reference: string; documentCount: number };

/** `booking.trip` read for the documents section — its id, reference and papers filed. */
export function bookingDocsTripOf(trip: unknown): BookingDocsTrip | null {
  if (!trip || typeof trip !== 'object') {
    return null;
  }
  const t = trip as Record<string, unknown>;
  const id = String(t.id ?? '').trim();
  if (!id) {
    return null;
  }
  return {
    id,
    reference: String(t.reference ?? '').trim() || id,
    documentCount: Array.isArray(t.documents) ? t.documents.length : 0,
  };
}

/**
 * Said with every change to a booking's papers once it has a trip — the API
 * notes each one on that trip's timeline. The web panel's words.
 */
export function bookingPaperNote(tripReference: string | null | undefined): string | null {
  return tripReference
    ? `This booking is on trip #${tripReference} — the change is noted on the trip’s timeline with your name.`
    : null;
}

/** What deleting a booking's paper does, in the web panel's words. */
export function bookingDeleteNote(tripReference: string | null | undefined): string {
  return (
    'It is taken off this booking for good.' +
    (tripReference
      ? ` The removal is noted on trip #${tripReference}’s timeline with your name.`
      : '')
  );
}

/** The line under the booking's papers that points at the driver's, on the trip. */
export function driverPapersLine(trip: BookingDocsTrip): string {
  return `The driver’s papers — LR, proof of delivery, pickup photos${
    trip.documentCount ? ` (${trip.documentCount} filed)` : ''
  } — are on`;
}

/* ---------------------------------------------------------------- tiles */

/**
 * The four sections the office reviews a trip's papers in — the web panel's
 * grouping, so a paper is found in the same place on both. Each is a grid of
 * equal medium tiles; a photo in one pages through that section's photos.
 */
export type TripDocGroupKey = 'receipt' | 'invoice' | 'pod' | 'other';

export type TripDocGroupDef = {
  key: TripDocGroupKey;
  title: string;
  /** Kinds filed here; the last section also takes anything unclaimed. */
  kinds: readonly TripDocKind[];
  /** The type the section's own Add starts on — none for the mixed receipt section. */
  addKind: TripDocKind | null;
  /** Said in place of the grid when nothing is filed here. */
  empty: string;
};

export const TRIP_DOC_GROUPS: readonly TripDocGroupDef[] = [
  {
    key: 'receipt',
    title: 'Goods receipt',
    kinds: ['WAYBILL', 'EWAY', 'LR', 'CHALLAN'],
    addKind: null,
    empty: 'No waybill, e-way bill, LR or challan filed.',
  },
  {
    key: 'invoice',
    title: 'Invoice',
    kinds: ['INVOICE'],
    addKind: 'INVOICE',
    empty: 'No invoice filed.',
  },
  {
    key: 'pod',
    title: 'Proof of delivery',
    kinds: ['POD'],
    addKind: 'POD',
    empty: 'No proof-of-delivery photos filed.',
  },
  {
    key: 'other',
    title: 'Pickup / loading & other',
    kinds: ['OTHER'],
    addKind: 'OTHER',
    empty: 'No pickup photos or other papers filed.',
  },
];

export type TripDocGroup<T> = TripDocGroupDef & { docs: T[] };

/**
 * Every section, in the web's order, each with its documents in the order
 * given — empty sections included, since each still offers its own Add. A
 * document lands in exactly one section.
 */
export function groupTripDocuments<T extends { kind: TripDocKind }>(
  docs: readonly T[],
): Array<TripDocGroup<T>> {
  const last = TRIP_DOC_GROUPS.length - 1;
  const homeOf = (kind: TripDocKind): number => {
    const at = TRIP_DOC_GROUPS.findIndex(group => group.kinds.includes(kind));
    return at >= 0 ? at : last;
  };
  const groups = TRIP_DOC_GROUPS.map(group => ({ ...group, docs: [] as T[] }));
  docs.forEach(doc => groups[homeOf(doc.kind)].docs.push(doc));
  return groups;
}

/** Tiles two to a row; an odd last tile rides alone and keeps its half width. */
export function tileRows<T>(items: readonly T[], perRow = 2): T[][] {
  const size = Math.max(1, Math.floor(perRow));
  const rows: T[][] = [];
  for (let at = 0; at < items.length; at += size) {
    rows.push(items.slice(at, at + size));
  }
  return rows;
}

const PHOTO_FILE = /\.(jpe?g|png|webp|gif|heic|heif|bmp|avif)(?:[?#]|$)/i;
const PDF_FILE = /\.pdf(?:[?#]|$)/i;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * A photo the tile can draw and the viewer can page through — judged from the
 * name and from the file's link (a signed link keeps its extension ahead of
 * the query), and only when there is a file to show.
 */
export function tripDocIsPhoto(doc: { name?: unknown; fileUrl?: unknown }): boolean {
  const url = text(doc.fileUrl);
  if (!url) {
    return false;
  }
  return PHOTO_FILE.test(text(doc.name)) || PHOTO_FILE.test(url);
}

/** A PDF — drawn as a PDF card and opened in the phone's own viewer. */
export function tripDocIsPdf(doc: { name?: unknown; fileUrl?: unknown }): boolean {
  return PDF_FILE.test(text(doc.name)) || PDF_FILE.test(text(doc.fileUrl));
}

/**
 * What tapping a tile opens: a photo opens the in-app viewer over its own
 * section's photos, at that photo; anything else (a PDF, a file with no
 * picture) is handed to the phone to open.
 */
export function photoViewerStart<T extends { id: string; name?: unknown; fileUrl?: unknown }>(
  section: readonly T[],
  doc: T,
): { photos: T[]; index: number } | null {
  const photos = section.filter(tripDocIsPhoto);
  const index = photos.findIndex(photo => photo.id === doc.id);
  return index >= 0 ? { photos, index } : null;
}
