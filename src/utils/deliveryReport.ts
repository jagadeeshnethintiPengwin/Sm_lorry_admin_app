/**
 * The customer's delivery report, as the office reads it off a trip.
 *
 * When the customer confirms a delivered trip in their app they now say how
 * it went: a 1–5 star rating, the state the goods arrived in, what went wrong
 * if anything did, photographs of it, and a comment. The trip record carries
 * these as `customerRating`, `customerCondition`, `customerIssue`,
 * `customerReportPhotos` (display links the server has already signed) and
 * `customerConfirmNote`.
 *
 * When the office recorded the confirmation on the customer's behalf the four
 * report fields are null and `customerConfirmNote` is the office's own note —
 * so "is there a report?" is read off the report fields alone, never off the
 * note, and a trip without one renders exactly as it did before.
 *
 * Plain functions, no React, so the trip screen, the trips list and the
 * timeline all read the report the same way and it can be tested on its own.
 */

/** The states the backend accepts, in the order the customer is offered them. */
export const DELIVERY_CONDITIONS = [
  'GOOD',
  'MINOR_DAMAGE',
  'DAMAGED',
  'SHORTAGE',
] as const;
export type DeliveryCondition = (typeof DELIVERY_CONDITIONS)[number];

/** The backend's own wording (`CONDITION_LABEL` in `delivery-report.ts`). */
export const CONDITION_LABEL: Record<DeliveryCondition, string> = {
  GOOD: 'Received in good condition',
  MINOR_DAMAGE: 'Minor damage',
  DAMAGED: 'Goods damaged',
  SHORTAGE: 'Short / missing items',
};

/**
 * How a condition is coloured: green for a clean hand-over, amber for minor
 * damage, red for goods damaged or short.
 */
export type ReportTone = 'good' | 'warn' | 'bad';

export const CONDITION_TONE: Record<DeliveryCondition, ReportTone> = {
  GOOD: 'good',
  MINOR_DAMAGE: 'warn',
  DAMAGED: 'bad',
  SHORTAGE: 'bad',
};

/**
 * The report fields as they arrive on `GET /trips/:id` (and the list rows).
 * Open-ended, so a whole trip record can be handed in as it is.
 */
export type TripWithReport = {
  [field: string]: unknown;
  customerConfirmedAt?: unknown;
  customerConfirmNote?: unknown;
  customerRating?: unknown;
  customerCondition?: unknown;
  customerIssue?: unknown;
  customerReportPhotos?: unknown;
};

export type DeliveryReport = {
  /** Whole stars, 1–5; null when the customer did not rate. */
  rating: number | null;
  /** The condition as the API spells it — `DAMAGED`. */
  condition: string | null;
  /** `Goods damaged` — null when no condition was given. */
  conditionLabel: string | null;
  tone: ReportTone | null;
  /** Anything but a clean hand-over — what the office must read first. */
  problem: boolean;
  /** What went wrong, in the customer's words. */
  issue: string | null;
  /** Signed display links, openable as they are. */
  photos: string[];
  /** The customer's comments (`customerConfirmNote`). */
  comment: string | null;
  confirmedAt: string | null;
};

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/** A whole-star rating from 1 to 5, or null for anything else. */
export function ratingOf(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    return null;
  }
  const whole = Math.round(n);
  return whole >= 1 && whole <= 5 ? whole : null;
}

/** `DAMAGED` from whatever the API sent — trimmed and upper-cased — or null. */
function conditionOf(value: unknown): string | null {
  const raw = text(value);
  return raw ? raw.toUpperCase() : null;
}

const isKnown = (condition: string): condition is DeliveryCondition =>
  (DELIVERY_CONDITIONS as readonly string[]).includes(condition);

/**
 * `Goods damaged` for a known condition; one this app has not heard of yet is
 * shown in words (`WET_GOODS` → `Wet goods`) rather than hidden.
 */
export function conditionLabel(value: unknown): string | null {
  const condition = conditionOf(value);
  if (!condition) {
    return null;
  }
  if (isKnown(condition)) {
    return CONDITION_LABEL[condition];
  }
  const words = condition.replace(/_+/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The colour a condition wears; an unknown one is amber — flagged, not alarming. */
export function conditionTone(value: unknown): ReportTone | null {
  const condition = conditionOf(value);
  if (!condition) {
    return null;
  }
  return isKnown(condition) ? CONDITION_TONE[condition] : 'warn';
}

/**
 * Whether the customer reported something the office has to look at — the
 * backend's own test: a condition was given and it is not `GOOD`.
 */
export function reportsProblem(trip: TripWithReport | null | undefined): boolean {
  const condition = conditionOf(trip?.customerCondition);
  return condition !== null && condition !== 'GOOD';
}

/**
 * The customer's report on a trip, or null when there is none — an older
 * trip, one not yet confirmed, or one the office confirmed for the customer.
 */
export function deliveryReportOf(
  trip: TripWithReport | null | undefined,
): DeliveryReport | null {
  if (!trip) {
    return null;
  }
  const rating = ratingOf(trip.customerRating);
  const condition = conditionOf(trip.customerCondition);
  const issue = text(trip.customerIssue);
  const photos = Array.isArray(trip.customerReportPhotos)
    ? (trip.customerReportPhotos as unknown[]).filter(
        (url): url is string => typeof url === 'string' && url.trim() !== '',
      )
    : [];
  if (rating === null && condition === null && issue === null && !photos.length) {
    return null;
  }
  return {
    rating,
    condition,
    conditionLabel: conditionLabel(condition),
    tone: conditionTone(condition),
    problem: reportsProblem(trip),
    issue,
    photos,
    comment: text(trip.customerConfirmNote),
    confirmedAt: text(trip.customerConfirmedAt),
  };
}

/** `Goods damaged — two cartons crushed`, the problem in one line. */
export function problemLine(report: DeliveryReport): string {
  const label = report.conditionLabel ?? 'Problem reported';
  return report.issue ? `${label} — ${report.issue}` : label;
}

/**
 * The question the office answers before approving a trip the customer
 * reported a problem on — approval is not blocked, only made deliberate.
 */
export function approveAnywayQuestion(report: DeliveryReport): string {
  const line = problemLine(report);
  return `The customer reported: ${line}${/[.!?]$/.test(line) ? '' : '.'} Approve anyway?`;
}

/** `4/5` — or null when the customer did not rate. */
export function ratingText(rating: number | null): string | null {
  return rating === null ? null : `${rating}/5`;
}

/** `3 photos` / `1 photo` — or null with none. */
export function photoCountText(count: number): string | null {
  return count > 0 ? `${count} photo${count === 1 ? '' : 's'}` : null;
}
