import { apiClient } from './api.client';
import type { ReviewAccount, TwoStepDelivery } from '@utils/reviewSignIn';
import type { AlertPrefs } from '@utils/operationsSettings';

/**
 * `/settings` — the sections the phone reads and writes.
 *
 * The server keeps each section as one record and *merges* a `PUT` into it
 * field by field, so a body carrying only `haltMinutes` leaves every other
 * Operations value the web panel stored exactly as it was. The phone relies on
 * that: it only ever sends the fields that changed. `alerts` is the exception
 * — a list, replaced whole — so it is always sent entire.
 *
 * Integration keys are deliberately absent. Pasting a Firebase service account
 * or reading a secret back is desktop work, and the phone never holds one —
 * it reads `GET /settings/status`, which reports what is configured without any
 * key leaving the server, and runs the tests.
 */

/** `GET /settings` — every section, integration secrets masked by the server. */
export type StoredSettings = {
  company?: Record<string, unknown>;
  operations?: { haltMinutes?: number | string } & Record<string, unknown>;
  /** The alert rows — absent until somebody saves the section. */
  alerts?: unknown;
  security?: {
    twoFactor?: boolean;
    twoStepDelivery?: TwoStepDelivery;
    twoStepPhone?: string;
    reviewPhone?: string;
    reviewCode?: string;
    reviewAccounts?: ReviewAccount[];
    sessionTimeout?: string;
    ipAllowlist?: string;
  } & Record<string, unknown>;
  /** Secrets arrive masked; `smsProvider` (e.g. `log`) is not a secret. */
  integrations?: { smsProvider?: string } & Record<string, unknown>;
} & Record<string, unknown>;

/** An object, or `{}` — a section the API sent as anything else is unread. */
const section = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/** `GET /settings/status` — which integrations are usable, and what two-step does. */
export type IntegrationStatus = Partial<
  Record<
    | 'googleMaps'
    | 'firebase'
    | 'sms'
    | 'email'
    | 'emailVerified'
    | 'payments'
    | 'gps'
    | 'storage'
    | 'twoStep'
    | 'twoStepSms'
    | 'twoStepToPhone'
    | 'twoStepServerOff',
    boolean
  >
>;

/** One one-time-code delivery, as `GET /settings/sms-log` reports it. */
export type SmsDelivery = {
  at: string;
  mobile: string;
  provider: string;
  outcome: 'logged' | 'sent' | 'failed';
  /** The provider's own reason, when it gave one. */
  detail?: string;
  /**
   * Present only while the SMS mode is `log`. The API withholds it for a real
   * provider — showing a genuine code would let anyone who can open this
   * screen sign in as any customer.
   */
  code?: string;
};

export type SmsLog = {
  provider: string | null;
  showsCodes: boolean;
  deliveries: SmsDelivery[];
};

/** The integrations `POST /settings/integrations/:integration/test` accepts. */
export type TestableIntegration =
  | 'maps'
  | 'firebase'
  | 'sms'
  | 'email'
  | 'storage';

export type IntegrationCheck = {
  name: string;
  ok: boolean;
  detail: string;
  skipped?: boolean;
  /** `email-code` — the e-mail test finished by typing back its code. */
  action?: 'email-code';
};

export type IntegrationResult = {
  ok: boolean;
  checks: IntegrationCheck[];
  testedAt: string;
};

export const settingsService = {
  /**
   * Every section, each checked to be an object (`alerts` a list) — a row
   * holding junk reads as unsaved, so the screens fall back to the defaults
   * rather than spreading whatever it holds over a form.
   */
  async all(): Promise<StoredSettings> {
    const { data } = await apiClient.get<unknown>('/settings');
    const row = section(data) ?? {};
    return {
      ...row,
      company: section(row.company),
      operations: section(row.operations),
      security: section(row.security),
      integrations: section(row.integrations),
      alerts: Array.isArray(row.alerts) ? row.alerts : undefined,
    } as StoredSettings;
  },

  async status(): Promise<IntegrationStatus> {
    const { data } = await apiClient.get<IntegrationStatus>('/settings/status');
    return data ?? {};
  },

  /** Owner and managers only on the server; every admin is an owner now. */
  async smsLog(): Promise<SmsLog> {
    const { data } = await apiClient.get<SmsLog>('/settings/sms-log');
    return {
      provider: data?.provider ?? null,
      showsCodes: Boolean(data?.showsCodes),
      deliveries: Array.isArray(data?.deliveries) ? data.deliveries : [],
    };
  },

  /**
   * `PUT /settings/operations { haltMinutes }` — the idle-halt threshold.
   *
   * Sent as a number; the poller reads it with `Number()` and clamps it, and
   * the server merges it into the section without touching the rest.
   */
  async saveHaltMinutes(minutes: number): Promise<void> {
    await apiClient.put('/settings/operations', { haltMinutes: minutes });
  },

  /**
   * `PUT /settings/operations` with only the fields that changed — the web
   * panel's Operations section (`operationsChanges`). The server merges them
   * into what is stored.
   */
  async saveOperations(changes: Record<string, string | number | boolean>): Promise<void> {
    await apiClient.put('/settings/operations', changes);
  },

  /**
   * `PUT /settings/alerts` — every row, since the server stores the list as
   * sent (there is nothing to merge a list into).
   */
  async saveAlerts(rows: readonly AlertPrefs[]): Promise<void> {
    await apiClient.put('/settings/alerts', rows);
  },

  /**
   * `PUT /settings/security` — two-step sign-in, the review number and the
   * test numbers, the session timeout and the IP allowlist (`securityBody`).
   */
  async saveSecurity(body: {
    twoFactor: boolean;
    twoStepDelivery: TwoStepDelivery;
    twoStepPhone: string;
    reviewPhone?: string;
    reviewCode?: string;
    reviewAccounts?: ReviewAccount[];
    sessionTimeout?: string;
    ipAllowlist?: string;
  }): Promise<void> {
    await apiClient.put('/settings/security', body);
  },

  /**
   * Runs one integration's live test. Sends only ever go to the person running
   * it — their own phone, number or address — so a test cannot message a
   * customer. `to` is the e-mail test's optional address.
   */
  async test(
    integration: TestableIntegration,
    to?: string,
  ): Promise<IntegrationResult> {
    const { data } = await apiClient.post<IntegrationResult>(
      `/settings/integrations/${integration}/test`,
      to ? { to } : {},
      // Several of these call Google or a mail server; give them room.
      { timeout: 60_000 },
    );
    return {
      ok: Boolean(data?.ok),
      checks: Array.isArray(data?.checks) ? data.checks : [],
      testedAt: data?.testedAt ?? new Date().toISOString(),
    };
  },

  /** Confirms e-mail with the code the e-mail test sent. */
  async confirmEmail(code: string): Promise<{ to: string; twoStep: string }> {
    const { data } = await apiClient.post<{ to: string; twoStep: string }>(
      '/settings/integrations/email/confirm',
      { code },
    );
    return data;
  },
};
