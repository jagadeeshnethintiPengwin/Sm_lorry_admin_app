/**
 * The office's side of a customer's "Request a Vehicle".
 *
 * The app could list and read a request but never answer one — the service
 * had `setStatus` and no screen called it — so a customer asking for a
 * 32-footer waited for someone at a desk. These are the rules the web panel's
 * "Answer this request" dialog follows, against the API's own
 * `SetVehicleRequestStatusDto` (`status` ∈ QUOTED / CONFIRMED / CLOSED /
 * CANCELLED, `note` 2–300 characters when sent).
 */

/** Every state a request can be in, in the order the office works them. */
export const REQUEST_STATUSES = [
  'OPEN',
  'QUOTED',
  'CONFIRMED',
  'CLOSED',
  'CANCELLED',
] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** The four answers the API accepts. */
export type RequestAnswer = 'QUOTED' | 'CONFIRMED' | 'CLOSED' | 'CANCELLED';

export const ANSWER_OPTIONS: ReadonlyArray<{ value: RequestAnswer; label: string }> = [
  { value: 'QUOTED', label: 'Quoted — a price has been sent' },
  { value: 'CONFIRMED', label: 'Confirmed — a lorry is arranged' },
  { value: 'CLOSED', label: 'Closed — cannot be supplied' },
  { value: 'CANCELLED', label: 'Cancelled — withdrawn or a duplicate' },
];

export const NOTE_MIN = 2;
export const NOTE_MAX = 300;

/** `QUOTED` → `Quoted`, the tab and pill wording. */
export const statusLabel = (status: string): string => {
  const raw = String(status ?? '').trim();
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase() : '—';
};

/**
 * Whether a request can still be answered. A closed one has had its answer;
 * a cancelled one the server refuses to reopen ("already cancelled").
 */
export const canAnswer = (status: string | null | undefined): boolean => {
  const s = String(status ?? '').toUpperCase();
  return s !== 'CLOSED' && s !== 'CANCELLED';
};

/**
 * The answer the dialog opens on: an open request usually gets a price first,
 * a quoted one is usually being confirmed.
 */
export const defaultAnswer = (status: string | null | undefined): RequestAnswer =>
  String(status ?? '').toUpperCase() === 'OPEN' ? 'QUOTED' : 'CONFIRMED';

/**
 * A request that has become a booking cannot be cancelled here — the server
 * refuses, since that would leave the booking running. Offered answers leave
 * it out rather than letting the office find that out from an error.
 */
export function answersFor(bookingId: string | null | undefined): typeof ANSWER_OPTIONS {
  return bookingId
    ? ANSWER_OPTIONS.filter(option => option.value !== 'CANCELLED')
    : ANSWER_OPTIONS;
}

/**
 * The PATCH body for an answer, or the reason it cannot be sent.
 *
 * A blank note is left out entirely — the DTO's `@Length(2, 300)` would refuse
 * an empty string, and `@IsOptional` does not skip one.
 */
export function answerBody(
  status: RequestAnswer,
  note: string,
): { body?: { status: RequestAnswer; note?: string }; error?: string } {
  const text = note.trim();
  if (text && text.length < NOTE_MIN) {
    return { error: 'Write at least a couple of characters, or leave the note empty.' };
  }
  if (text.length > NOTE_MAX) {
    return { error: `Keep the note under ${NOTE_MAX} characters.` };
  }
  return { body: { status, ...(text ? { note: text } : {}) } };
}

/**
 * Counts per status for the tabs. The server sends its own tally with the
 * list; this is the fallback when it does not, counted from the rows.
 */
export function requestCounts(
  items: ReadonlyArray<{ status?: string | null }>,
  serverCounts?: Record<string, number> | null,
): Record<string, number> {
  if (serverCounts && Object.keys(serverCounts).length > 0) {
    return { ...serverCounts, ALL: items.length };
  }
  const tally: Record<string, number> = { ALL: items.length };
  for (const item of items) {
    const key = String(item.status ?? '').toUpperCase();
    tally[key] = (tally[key] ?? 0) + 1;
  }
  return tally;
}

/**
 * The company a request was filed for, when the customer filed it on a
 * company's behalf (`bookedFor: 'COMPANY'`) — whose load it is, whose GSTIN
 * the paperwork carries, and the company's person handing the load over.
 * Null for a request the customer filed for themselves.
 */
export type RequestCompany = {
  companyName: string;
  gstin: string;
  address: string;
  senderName: string;
  senderPhone: string;
};

const text = (v: unknown): string => (v == null ? '' : String(v).trim());

export function requestCompanyOf(
  request: Record<string, unknown> | null | undefined,
): RequestCompany | null {
  if (!request || text(request.bookedFor).toUpperCase() !== 'COMPANY') {
    return null;
  }
  return {
    companyName: text(request.companyName),
    gstin: text(request.companyGstin),
    address: text(request.companyAddress),
    senderName: text(request.senderName),
    senderPhone: text(request.senderPhone),
  };
}

/** `Company · Sri Sai Traders` — the list card's badge; null on a SELF request. */
export function companyBadge(
  request: Record<string, unknown> | null | undefined,
): string | null {
  const company = requestCompanyOf(request);
  return company ? `Company · ${company.companyName || 'name not given'}` : null;
}
