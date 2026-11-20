import { HALT_DEFAULT, haltProblem } from './haltMinutes';

/**
 * Settings → Operations and Settings → Alerts, as the web panel keeps them
 * (`lib/settings.ts` → `Operations`, `DEFAULT_OPERATIONS`, `AlertPrefs`,
 * `DEFAULT_ALERTS`; the form in `settings/SettingsPanel.tsx`).
 *
 * The phone offered only the idle-halt threshold, so an office away from the
 * desk could not see or change the rest of the section the panel edits —
 * workday hours, auto-assign and its radius, the document warning, the e-way
 * bill and POD rules, the default vehicle — nor which alerts go out by which
 * channel. Same fields, same defaults, same limits and the same sentences
 * here, so the two screens edit one record the same way.
 */

/** One section of `PUT /settings/operations`, as the form holds it. */
export type OperationsForm = {
  defaultVehicle: string;
  autoAssign: boolean;
  /** Kilometres, as typed. */
  autoAssignRadius: string;
  /** `HH:mm`. */
  workdayStart: string;
  workdayEnd: string;
  /** Days before a paper expires that the fleet is warned. */
  docWarningDays: string;
  /** Minutes still on a trip before an idle-halt alert. */
  haltMinutes: string;
  requireEwayBill: boolean;
  requirePodPhotos: boolean;
};

/** The web panel's `DEFAULT_OPERATIONS` — what an unsaved section reads as. */
export const DEFAULT_OPERATIONS: OperationsForm = {
  defaultVehicle: '14 Ft Truck',
  autoAssign: true,
  autoAssignRadius: '25',
  workdayStart: '06:00',
  workdayEnd: '22:00',
  docWarningDays: '30',
  haltMinutes: String(HALT_DEFAULT),
  requireEwayBill: true,
  requirePodPhotos: true,
};

export const DOC_WARNING_MIN = 1;
export const DOC_WARNING_MAX = 180;
export const RADIUS_MIN = 1;
export const RADIUS_MAX = 200;

const TEXT_FIELDS = [
  'defaultVehicle',
  'autoAssignRadius',
  'workdayStart',
  'workdayEnd',
  'docWarningDays',
  'haltMinutes',
] as const;
const SWITCHES = ['autoAssign', 'requireEwayBill', 'requirePodPhotos'] as const;

/**
 * What is stored, over the defaults — the web panel's `{ ...current,
 * ...stored }`. Numbers arrive as numbers or strings depending on which screen
 * saved them; the form holds text either way.
 */
export function operationsFormOf(stored: unknown): OperationsForm {
  const row = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const form: OperationsForm = { ...DEFAULT_OPERATIONS };
  for (const key of TEXT_FIELDS) {
    const value = row[key];
    if (typeof value === 'string' || typeof value === 'number') {
      form[key] = String(value);
    }
  }
  for (const key of SWITCHES) {
    if (typeof row[key] === 'boolean') {
      form[key] = row[key] as boolean;
    }
  }
  return form;
}

/** The document warning's lead time, for a screen that only shows it. */
export function docWarningDaysOf(stored: unknown): number {
  const days = Number(operationsFormOf(stored).docWarningDays);
  return Number.isFinite(days) && days >= DOC_WARNING_MIN && days <= DOC_WARNING_MAX
    ? Math.round(days)
    : Number(DEFAULT_OPERATIONS.docWarningDays);
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Why the section cannot be saved, or null — the web panel's checks, in its
 * words, plus the ones its inputs enforce by their bounds (the radius box's
 * 1–200, a time box that always holds a time).
 */
export function operationsProblem(form: OperationsForm): string | null {
  const days = Number(form.docWarningDays);
  if (!form.docWarningDays.trim() || !Number.isFinite(days) || days < DOC_WARNING_MIN || days > DOC_WARNING_MAX) {
    return `Document warning must be between ${DOC_WARNING_MIN} and ${DOC_WARNING_MAX} days.`;
  }
  const halt = haltProblem(form.haltMinutes);
  if (halt) {
    return halt;
  }
  if (form.autoAssign) {
    const radius = Number(form.autoAssignRadius);
    if (!form.autoAssignRadius.trim() || !Number.isFinite(radius) || radius < RADIUS_MIN || radius > RADIUS_MAX) {
      return `Auto-assign radius must be between ${RADIUS_MIN} and ${RADIUS_MAX} km.`;
    }
  }
  if (!TIME.test(form.workdayStart) || !TIME.test(form.workdayEnd)) {
    return 'Choose the workday start and end times.';
  }
  return null;
}

/**
 * Only the fields that changed, for `PUT /settings/operations`.
 *
 * The server merges a section field by field, so this saves exactly what the
 * office touched and leaves anything the panel stored — including a field this
 * phone does not know — as it was. The idle-halt minutes go as a number, as
 * the poller reads them; the rest as the web panel stores them.
 */
export function operationsChanges(
  before: OperationsForm,
  form: OperationsForm,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const key of TEXT_FIELDS) {
    const value = form[key].trim();
    if (value !== before[key].trim()) {
      out[key] = key === 'haltMinutes' ? Number(value) : value;
    }
  }
  for (const key of SWITCHES) {
    if (form[key] !== before[key]) {
      out[key] = form[key];
    }
  }
  return out;
}

// ------------------------------------------------------------------ alerts

export type AlertChannel = 'inApp' | 'email' | 'sms';

/** One row of `PUT /settings/alerts` — an event and its three channels. */
export type AlertPrefs = {
  key: string;
  label: string;
  detail: string;
  inApp: boolean;
  email: boolean;
  sms: boolean;
};

/** The web panel's `DEFAULT_ALERTS`, word for word. */
export const DEFAULT_ALERTS: AlertPrefs[] = [
  {
    key: 'booking',
    label: 'New booking received',
    detail: 'A customer submits a request',
    inApp: true,
    email: true,
    sms: false,
  },
  {
    key: 'trip',
    label: 'Trip started & completed',
    detail: 'Driver leaves the pickup or marks delivered',
    inApp: true,
    email: false,
    sms: false,
  },
  {
    key: 'gps',
    label: 'GPS signal lost',
    detail: 'No ping from a vehicle for 10 minutes',
    inApp: true,
    email: true,
    sms: true,
  },
  {
    key: 'docs',
    label: 'Document expiring',
    detail: 'RC, insurance, fitness, PUC or a licence nears expiry',
    inApp: true,
    email: true,
    sms: false,
  },
  {
    key: 'driver',
    label: 'Driver goes offline',
    detail: 'Location sharing stops mid-trip',
    inApp: true,
    email: false,
    sms: false,
  },
];

/**
 * The stored rows, or the defaults when there are none — as the web panel
 * reads them. A row missing a field takes the default's, so a half-written
 * list can never leave a switch undefined.
 */
export function alertsOf(stored: unknown): AlertPrefs[] {
  if (!Array.isArray(stored) || stored.length === 0) {
    return DEFAULT_ALERTS.map(row => ({ ...row }));
  }
  return stored
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
    .map(row => {
      const key = String(row.key ?? '');
      const base = DEFAULT_ALERTS.find(d => d.key === key);
      const flag = (name: AlertChannel) =>
        typeof row[name] === 'boolean' ? (row[name] as boolean) : base?.[name] ?? false;
      return {
        key,
        label: String(row.label ?? base?.label ?? key),
        detail: String(row.detail ?? base?.detail ?? ''),
        inApp: flag('inApp'),
        email: flag('email'),
        sms: flag('sms'),
      };
    })
    .filter(row => row.key);
}

/** One switch flipped — a new list, the rest untouched. */
export function setAlertChannel(
  rows: readonly AlertPrefs[],
  key: string,
  channel: AlertChannel,
  on: boolean,
): AlertPrefs[] {
  return rows.map(row => (row.key === key ? { ...row, [channel]: on } : row));
}

/** Whether any switch differs — `alerts` is a list the server replaces whole. */
export function alertsChanged(before: readonly AlertPrefs[], now: readonly AlertPrefs[]): boolean {
  if (before.length !== now.length) {
    return true;
  }
  return now.some((row, i) => {
    const was = before[i];
    return (
      !was ||
      was.key !== row.key ||
      was.inApp !== row.inApp ||
      was.email !== row.email ||
      was.sms !== row.sms
    );
  });
}
