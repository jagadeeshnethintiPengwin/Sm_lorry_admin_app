/**
 * The shipment-document archive (`GET documents`) — waybills, e-way bills,
 * invoices, LRs, challans, PODs — as the Documents screen and the document
 * detail screen read it.
 */

export const DOCUMENT_KINDS = [
  'WAYBILL',
  'EWAY',
  'INVOICE',
  'LR',
  'CHALLAN',
  'POD',
  'OTHER',
] as const;

export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** What each kind is called on the chips and the detail screen. */
export const KIND_LABEL: Record<string, string> = {
  WAYBILL: 'Waybill',
  EWAY: 'E-Way Bill',
  INVOICE: 'Invoice',
  LR: 'Lorry Receipt (LR)',
  CHALLAN: 'Challan',
  POD: 'Proof of Delivery',
  OTHER: 'Other Document',
};

/** The short form a chip has room for. */
export const KIND_CHIP: Record<string, string> = {
  WAYBILL: 'Waybill',
  EWAY: 'E-way',
  INVOICE: 'Invoice',
  LR: 'LR',
  CHALLAN: 'Challan',
  POD: 'POD',
  OTHER: 'Other',
};

export const kindLabel = (kind: string | null | undefined): string =>
  KIND_LABEL[String(kind ?? '').toUpperCase()] ?? 'Document';

/** `240 KB` / `1.4 MB`, or `Unknown size` for a row with none on record. */
export function formatSize(bytes: unknown): string {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) {
    return 'Unknown size';
  }
  return n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** One archive row, the fields the app reads. */
export type ArchiveDocument = {
  id: string;
  name?: string | null;
  kind?: string | null;
  sizeBytes?: number | null;
  fileUrl?: string | null;
  uploadedBy?: string | null;
  createdAt?: string | null;
  tripId?: string | null;
  bookingId?: string | null;
  trip?: { reference?: string | null; booking?: { reference?: string | null } | null } | null;
  booking?: { reference?: string | null } | null;
};

/** The trip reference a document is filed under, if any. */
export const tripRefOf = (doc: ArchiveDocument): string | null =>
  doc.trip?.reference ?? null;

/** The booking reference — its own, or the booking behind its trip. */
export const bookingRefOf = (doc: ArchiveDocument): string | null =>
  doc.booking?.reference ?? doc.trip?.booking?.reference ?? null;

/**
 * The per-kind tally for the chips.
 *
 * The server counts within the filter it was given, so a list narrowed to POD
 * reports zero invoices. The chips want the whole archive's numbers, so the
 * tally from the last unfiltered read is kept and reused while a kind is
 * picked; `all` is the sum.
 */
export function kindCounts(counts: Record<string, number> | null | undefined): Record<string, number> {
  const out: Record<string, number> = { all: 0 };
  for (const kind of DOCUMENT_KINDS) {
    const n = Number(counts?.[kind] ?? 0);
    out[kind] = Number.isFinite(n) ? n : 0;
    out.all += out[kind];
  }
  return out;
}

export type ArchiveGroup = {
  /** The reference the group is keyed by, or `__unfiled__`. */
  key: string;
  title: string;
  subtitle: string;
  filing: 'TRIP' | 'BOOKING' | 'UNFILED';
  /** How many rows have a stored file — a metadata-only row has none. */
  attached: number;
  docs: ArchiveDocument[];
};

/**
 * The rows grouped by the shipment they belong to, in the order they arrived
 * (newest first), so a trip's LR, invoice and POD sit together.
 *
 * The groups are named for what they are — filed against a trip, against a
 * booking only, or not filed at all. They used to sit under tabs called "In
 * Transit", "Delivered" and "Incomplete", which read as trip states and meant
 * none of those things.
 */
export function groupByShipment(docs: readonly ArchiveDocument[]): ArchiveGroup[] {
  const groups = new Map<string, ArchiveGroup>();
  for (const doc of docs) {
    const trip = tripRefOf(doc);
    const booking = bookingRefOf(doc);
    const reference = trip ?? booking;
    const key = reference ?? '__unfiled__';
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        title: reference ? `#${reference}` : 'Not filed against a trip',
        subtitle: trip
          ? 'Trip paperwork'
          : booking
            ? 'Booking paperwork'
            : 'Uploaded without a trip or booking',
        filing: trip ? 'TRIP' : booking ? 'BOOKING' : 'UNFILED',
        attached: 0,
        docs: [],
      };
      groups.set(key, group);
    }
    group.docs.push(doc);
    if (doc.fileUrl) {
      group.attached += 1;
    }
  }
  return [...groups.values()];
}

/**
 * Whether a row matches the search box — its name, or the trip or booking it
 * is filed under.
 *
 * Matched on the phone over the rows loaded: the server's own search reads
 * only the file name, and the office mostly searches by trip number.
 */
export function matchesArchiveSearch(doc: ArchiveDocument, term: string): boolean {
  const q = term.trim().toLowerCase().replace(/^#/, '');
  if (!q) {
    return true;
  }
  return [doc.name, tripRefOf(doc), bookingRefOf(doc)]
    .filter(Boolean)
    .some(value => String(value).toLowerCase().includes(q));
}

/** `12 Sep 2026, 4:52 pm` for the detail screen. */
export function stampOf(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
}

/** `12 Sep` for a row's meta line. */
export function dayOf(iso: string | null | undefined): string {
  if (!iso) {
    return '';
  }
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** `Delete 3 documents?` / `Delete "LR-2231.pdf"?` — the confirm's title. */
export function deleteTitle(names: readonly string[]): string {
  if (names.length === 1) {
    return `Delete "${names[0]}"?`;
  }
  return `Delete ${names.length} documents?`;
}
