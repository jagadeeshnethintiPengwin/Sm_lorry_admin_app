/**
 * The office's conversation with a customer about their delivery report.
 *
 * When a customer confirms a delivered trip they rate it and say how the goods
 * arrived (`deliveryReport.ts`). The office can now answer on the trip — an
 * apology, what it will do, a thank-you — and the customer sees it in their app
 * with a notification, and can answer back. A reported problem can be marked
 * resolved; a customer's answer after that opens it again (the server does
 * that, not this app).
 *
 *   GET  /trips/:id/report-replies           → the thread, oldest first
 *   POST /trips/:id/report-replies           { message, resolve? } → thread
 *   POST /trips/:id/report-replies/resolve   { resolved }          → thread
 *
 * Plain functions, no React: the trip screen, the reply sheet and the trips
 * list read the thread the same way, and it is tested on its own. The admin
 * web panel carries the same module (`src/lib/report-replies.ts`) — keep the
 * two in step.
 */
import { deliveryReportOf, type TripWithReport } from './deliveryReport';

/** Longest single message the server accepts, in characters. */
export const MAX_REPLY_CHARS = 1000;

/** How often an open trip screen re-reads the conversation. */
export const THREAD_REFRESH_MS = 60_000;

export type ReplyAuthor = 'OFFICE' | 'CUSTOMER';

export type ReportReply = {
  id: string;
  author: ReplyAuthor;
  /** Who wrote it — the office user's name, or the customer's. */
  authorName: string | null;
  message: string;
  /** ISO timestamp. */
  createdAt: string;
};

export type ReportThread = {
  /** Oldest first. */
  replies: ReportReply[];
  resolvedAt: string | null;
  resolvedBy: string | null;
};

/** A reported problem marked resolved, and by whom. */
export type Resolution = { at: string; by: string | null };

/** The colour a status wears. */
export type ReplyTone = 'good' | 'warn' | 'bad' | 'neutral';

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/** An ISO string the clock can read, or null. */
function isoOf(value: unknown): string | null {
  const raw = text(value);
  return raw && !Number.isNaN(new Date(raw).getTime()) ? raw : null;
}

const timeOf = (iso: string): number => new Date(iso).getTime();

/* ------------------------------------------------------------- the thread */

/**
 * The thread from whatever the API sent — messages without text or a readable
 * time are dropped rather than drawn blank, and the order is re-checked
 * oldest first, so a reply never lands above the one it answers.
 */
export function threadOf(raw: unknown): ReportThread {
  const body =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(body.replies) ? (body.replies as unknown[]) : [];
  const replies: ReportReply[] = [];
  list.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      return;
    }
    const row = item as Record<string, unknown>;
    const message = text(row.message);
    const createdAt = isoOf(row.createdAt);
    if (!message || !createdAt) {
      return;
    }
    replies.push({
      id: text(row.id) ?? `reply-${index}`,
      author: row.author === 'CUSTOMER' ? 'CUSTOMER' : 'OFFICE',
      authorName: text(row.authorName),
      message,
      createdAt,
    });
  });
  // `sort` is stable, so two messages in the same millisecond keep their order.
  replies.sort((a, b) => timeOf(a.createdAt) - timeOf(b.createdAt));
  return {
    replies,
    resolvedAt: isoOf(body.resolvedAt),
    resolvedBy: text(body.resolvedBy),
  };
}

/** The resolution the thread carries, or null while the problem is open. */
export function threadResolution(
  thread: ReportThread | null | undefined,
): Resolution | null {
  return thread?.resolvedAt
    ? { at: thread.resolvedAt, by: thread.resolvedBy }
    : null;
}

/**
 * The resolution the trip record carries (`customerReportResolvedAt` / `By`) —
 * what the screen shows before the thread has loaded, and what the trips list
 * reads, since its rows carry every trip column.
 */
export function tripResolution(
  trip: Record<string, unknown> | null | undefined,
): Resolution | null {
  const at = isoOf(trip?.customerReportResolvedAt);
  return at ? { at, by: text(trip?.customerReportResolvedBy) } : null;
}

/**
 * Whether the customer confirmed the trip themselves — the only confirmation
 * there is a report to reply to. A confirmation the office recorded on the
 * customer's behalf has no report and is not replied to (the customer never
 * wrote anything). One from an older customer app with only a comment still
 * counts: its timeline entry says the customer confirmed.
 */
export function confirmedByCustomer(
  trip: (TripWithReport & { events?: unknown }) | null | undefined,
): boolean {
  if (!trip || !isoOf(trip.customerConfirmedAt)) {
    return false;
  }
  if (deliveryReportOf(trip)) {
    return true;
  }
  const events = Array.isArray(trip.events) ? (trip.events as unknown[]) : [];
  const confirmation = [...events]
    .reverse()
    .find(
      (e): e is Record<string, unknown> =>
        !!e &&
        typeof e === 'object' &&
        (e as { stage?: unknown }).stage === 'CUSTOMER_CONFIRMED',
    );
  if (!confirmation) {
    return false;
  }
  const words = `${text(confirmation.label) ?? ''} ${
    text(confirmation.note) ?? ''
  }`;
  return !/for the customer|on the customer[’']s behalf/i.test(words);
}

/**
 * Whether the trip screen shows the conversation: the customer confirmed in
 * their app, or there is already a conversation to read.
 */
export function showsConversation(
  trip: (TripWithReport & { events?: unknown }) | null | undefined,
  thread: ReportThread | null | undefined,
): boolean {
  return confirmedByCustomer(trip) || (thread?.replies.length ?? 0) > 0;
}

/* -------------------------------------------------------------- status */

/**
 * Where the conversation stands.
 *
 *  - `resolved` — the office marked the reported problem resolved.
 *  - `awaiting` — a problem, and the office has not replied yet.
 *  - `customer` — the customer spoke last; it is the office's turn.
 *  - `replied`  — the office spoke last.
 *  - `quiet`    — a clean report nobody has written about yet.
 */
export type ReplyStatus =
  | 'resolved'
  | 'awaiting'
  | 'customer'
  | 'replied'
  | 'quiet';

export function replyStatus(
  problem: boolean,
  thread: ReportThread,
): ReplyStatus {
  if (thread.resolvedAt) {
    return 'resolved';
  }
  const last = thread.replies[thread.replies.length - 1];
  const officeReplied = thread.replies.some(r => r.author === 'OFFICE');
  if (!officeReplied) {
    return problem ? 'awaiting' : last ? 'customer' : 'quiet';
  }
  return last.author === 'CUSTOMER' ? 'customer' : 'replied';
}

/**
 * The status pill at the head of the conversation. A problem report is `Open`
 * (red while nobody has answered, amber after) until it is `Resolved by X ·
 * time`, in green; a clean report just says whether it has been answered.
 */
export function statusPill(
  problem: boolean,
  thread: ReportThread,
  now: number = Date.now(),
): { label: string; tone: ReplyTone } {
  const status = replyStatus(problem, thread);
  if (status === 'resolved') {
    return { label: resolvedLine(threadResolution(thread), now), tone: 'good' };
  }
  if (problem) {
    switch (status) {
      case 'awaiting':
        return { label: 'Open · awaiting reply', tone: 'bad' };
      case 'customer':
        return { label: 'Open · customer replied', tone: 'warn' };
      default:
        return { label: 'Open', tone: 'warn' };
    }
  }
  switch (status) {
    case 'customer':
      return { label: 'Customer replied', tone: 'warn' };
    case 'replied':
      return { label: 'Replied', tone: 'good' };
    default:
      return { label: 'No reply yet', tone: 'neutral' };
  }
}

/** `Resolved by Ravi · 30 Sep, 4:30 pm` — the name left out when unknown. */
export function resolvedLine(
  resolution: Resolution | null,
  now: number = Date.now(),
): string {
  if (!resolution) {
    return 'Resolved';
  }
  const who = resolution.by ? ` by ${resolution.by}` : '';
  return `Resolved${who} · ${istDateTime(resolution.at, now)}`;
}

/**
 * How a reported problem reads on a trips-list row. The row carries whether it
 * is resolved; whether the office has replied needs the thread, which the list
 * reads only for open problems — `open` until it arrives.
 */
export type ProblemMark =
  | 'resolved'
  | 'awaiting'
  | 'customer'
  | 'replied'
  | 'open';

export const PROBLEM_MARK: Record<
  ProblemMark,
  { label: string; short: string; tone: ReplyTone }
> = {
  resolved: { label: 'Problem resolved', short: 'RESOLVED', tone: 'good' },
  awaiting: {
    label: 'Problem reported · Awaiting reply',
    short: 'AWAITING REPLY',
    tone: 'bad',
  },
  customer: {
    label: 'Problem reported · Customer replied',
    short: 'CUSTOMER REPLIED',
    tone: 'bad',
  },
  replied: {
    label: 'Problem reported · Replied',
    short: 'PROBLEM · REPLIED',
    tone: 'warn',
  },
  open: { label: 'Problem reported', short: 'PROBLEM', tone: 'bad' },
};

export function problemMarkOf(input: {
  problem: boolean;
  resolvedAt?: unknown;
  thread?: ReportThread | null;
}): ProblemMark | null {
  if (!input.problem) {
    return null;
  }
  // The thread is the fresher of the two when the list has read it.
  if (input.thread) {
    const status = replyStatus(true, input.thread);
    return status === 'quiet' ? 'awaiting' : status;
  }
  return isoOf(input.resolvedAt) ? 'resolved' : 'open';
}

/** Whether a list row needs its thread read to say "Awaiting reply". */
export function listNeedsThread(
  problem: boolean,
  resolvedAt: unknown,
): boolean {
  return problem && !isoOf(resolvedAt);
}

/**
 * Whether a live notification is about this trip's conversation — "Customer
 * replied on their delivery report" / "…reopened…", linked to `/trips/:id` —
 * so the open trip screen re-reads the thread at once rather than at the next
 * minute's poll.
 */
export function isReportNotification(
  notification: { title?: unknown; link?: unknown } | null | undefined,
  tripId: string,
): boolean {
  const link = text(notification?.link);
  const title = text(notification?.title);
  if (!link || !title || !tripId) {
    return false;
  }
  const path = link.split(/[?#]/)[0].replace(/\/+$/, '');
  return path === `/trips/${tripId}` && /delivery report/i.test(title);
}

/* --------------------------------------------------------- the composer */

/** A one-tap starting point for the reply — tapped, it fills the message. */
export type QuickReply = {
  key: string;
  /** The chip's words. */
  label: string;
  /** What goes into the message. */
  message: string;
  /** Ticks "Mark as resolved with this reply" when the problem is open. */
  resolves?: boolean;
  /** Offered only on a problem report (`true`) or only on a clean one (`false`). */
  forProblem?: boolean;
};

export const QUICK_REPLIES: readonly QuickReply[] = [
  {
    key: 'thanks',
    label: 'Thank you',
    message: 'Thank you for your feedback!',
  },
  {
    key: 'glad',
    label: 'Glad it went well',
    message: 'We’re glad the delivery went well — thank you for choosing SMT.',
    forProblem: false,
  },
  {
    key: 'sorry',
    label: 'Looking into it',
    message:
      'We’re sorry — we’re looking into this and will update you shortly.',
  },
  {
    key: 'credit',
    label: 'Amount credited',
    message: 'We’ve credited the amount on your next booking.',
    forProblem: true,
  },
  {
    key: 'resolved',
    label: 'Resolved',
    message: 'Resolved — thank you for your patience.',
    resolves: true,
    forProblem: true,
  },
];

/** The chips that fit this report. */
export function quickRepliesFor(problem: boolean): QuickReply[] {
  return QUICK_REPLIES.filter(
    q => q.forProblem === undefined || q.forProblem === problem,
  );
}

/**
 * The message after a chip is tapped: the chip's words into an empty box, or
 * added after what is already written — never twice, never past the limit.
 */
export function applyQuickReply(draft: string, message: string): string {
  const written = draft.trim();
  if (!written) {
    return message;
  }
  if (written.includes(message)) {
    return draft;
  }
  return `${draft.trimEnd()} ${message}`.slice(0, MAX_REPLY_CHARS);
}

/** Why the message cannot be sent yet, or null when it can. */
export function draftProblem(draft: string): string | null {
  const length = draft.trim().length;
  if (!length) {
    return 'Write a message first';
  }
  if (length > MAX_REPLY_CHARS) {
    return `Keep it under ${MAX_REPLY_CHARS} characters`;
  }
  return null;
}

/** `124/1000`, and how urgently it should read. */
export function counterOf(draft: string): { text: string; tone: ReplyTone } {
  const length = draft.length;
  return {
    text: `${length}/${MAX_REPLY_CHARS}`,
    tone:
      length > MAX_REPLY_CHARS
        ? 'bad'
        : length > MAX_REPLY_CHARS * 0.9
        ? 'warn'
        : 'neutral',
  };
}

/** Who wrote a message, as the bubble names them. */
export function authorLabel(reply: ReportReply): string {
  return (
    reply.authorName ?? (reply.author === 'OFFICE' ? 'SMT office' : 'Customer')
  );
}

/* ---------------------------------------------------------- IST clock */

/*
 * Times are India Standard Time wherever the phone or browser is — the office,
 * the customers and the lorries are all in India, and a reply stamped in the
 * device's own zone would disagree with the customer's copy. IST has no summer
 * time, so a fixed +05:30 is exact and needs no time-zone database.
 */
const IST_OFFSET_MS = 330 * 60_000;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function ist(ms: number) {
  const d = new Date(ms + IST_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(),
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

/** The IST calendar day a moment falls on, as a sortable number. */
const istDay = (ms: number): number =>
  Math.floor((ms + IST_OFFSET_MS) / 86_400_000);

/** `4:30 pm` in IST. */
export function istClock(iso: string): string {
  const t = ist(timeOf(iso));
  const hour12 = t.hour % 12 === 0 ? 12 : t.hour % 12;
  return `${hour12}:${String(t.minute).padStart(2, '0')} ${
    t.hour < 12 ? 'am' : 'pm'
  }`;
}

/** `30 Sep` — with the year when it is not this year's. */
function istDate(ms: number, now: number): string {
  const t = ist(ms);
  const year = t.year === ist(now).year ? '' : ` ${t.year}`;
  return `${t.day} ${MONTHS[t.month]}${year}`;
}

/** `30 Sep, 4:30 pm` (IST), with the year when it is not this year's. */
export function istDateTime(iso: string, now: number = Date.now()): string {
  return `${istDate(timeOf(iso), now)}, ${istClock(iso)}`;
}

/** `30 Sep 2026, 4:30 pm IST` — the full stamp, for tooltips and screen readers. */
export function istFull(iso: string): string {
  const t = ist(timeOf(iso));
  return `${t.day} ${MONTHS[t.month]} ${t.year}, ${istClock(iso)} IST`;
}

/** `Today`, `Yesterday` or `28 Sep` — the day a group of messages was sent. */
export function dayLabel(iso: string, now: number = Date.now()): string {
  const days = istDay(now) - istDay(timeOf(iso));
  if (days === 0) {
    return 'Today';
  }
  if (days === 1) {
    return 'Yesterday';
  }
  return istDate(timeOf(iso), now);
}

/**
 * `just now`, `12 min ago`, `3 h ago` today; `Yesterday, 4:30 pm`; then
 * `28 Sep, 4:30 pm`. A stamp a little ahead of this device's clock is `just now`.
 */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const at = timeOf(iso);
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) {
    return 'just now';
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const days = istDay(now) - istDay(at);
  if (days === 0) {
    return `${Math.floor(minutes / 60)} h ago`;
  }
  if (days === 1) {
    return `Yesterday, ${istClock(iso)}`;
  }
  return istDateTime(iso, now);
}

/**
 * The time under a group of messages: relative within the hour, the clock
 * after that — the day heading above the group already names the day.
 */
export function messageTime(iso: string, now: number = Date.now()): string {
  const minutes = Math.floor((now - timeOf(iso)) / 60_000);
  if (minutes < 1) {
    return 'just now';
  }
  return minutes < 60 ? `${minutes} min ago` : istClock(iso);
}

/* ------------------------------------------------------- the bubbles */

/** Messages closer than this, from the same person, share one heading. */
const RUN_GAP_MS = 10 * 60_000;

export type ThreadItem =
  | { kind: 'day'; key: string; label: string }
  | {
      kind: 'message';
      key: string;
      reply: ReportReply;
      /** Opens a run — draws the author and the time. */
      first: boolean;
      /** Closes a run — the bubble's tail, and the gap under it. */
      last: boolean;
    };

/**
 * The thread as the screen draws it: a heading for each IST day, and the
 * messages in runs — one person's consecutive messages, minutes apart, share a
 * single name-and-time heading instead of repeating it on every bubble.
 */
export function groupThread(
  replies: readonly ReportReply[],
  now: number = Date.now(),
): ThreadItem[] {
  const items: ThreadItem[] = [];
  let previous: ReportReply | null = null;
  replies.forEach((reply, index) => {
    const at = timeOf(reply.createdAt);
    const newDay =
      !previous || istDay(timeOf(previous.createdAt)) !== istDay(at);
    if (newDay) {
      items.push({
        kind: 'day',
        key: `day-${istDay(at)}`,
        label: dayLabel(reply.createdAt, now),
      });
    }
    const continues =
      !!previous &&
      !newDay &&
      previous.author === reply.author &&
      previous.authorName === reply.authorName &&
      at - timeOf(previous.createdAt) <= RUN_GAP_MS;
    if (!continues) {
      const before = items[items.length - (newDay ? 2 : 1)];
      if (before?.kind === 'message') {
        before.last = true;
      }
    }
    items.push({
      kind: 'message',
      key: `${reply.id}-${index}`,
      reply,
      first: !continues,
      last: false,
    });
    previous = reply;
  });
  const tail = items[items.length - 1];
  if (tail?.kind === 'message') {
    tail.last = true;
  }
  return items;
}
