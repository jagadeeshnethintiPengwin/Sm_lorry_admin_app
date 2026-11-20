/**
 * The warning on the SMS card, in the web panel's words
 * (`settings/SettingsPanel.tsx`, the SMS integration's `warn`).
 *
 * Three states, not two, and the middle one is the dangerous one. `log` is a
 * deliberately selectable SMS mode — it is how the apps are signed in to
 * before DLT registration and an approved MSG91 template come through — but
 * while it is on, the fixed 123456 signs in as any number in the fleet. The
 * phone's card read "Configured" in green over it. So it warns louder than the
 * unconfigured state does: not configured means nobody gets in, which is safe
 * and merely broken.
 */
export const SMS_LOG_MODE_WARNING =
  'Fixed code 123456 signs in ANY number, and codes are only written to the server log. Live for every app and every role — use this before launch only, and switch to MSG91 before real customers.';

export const SMS_NOT_CONFIGURED_WARNING =
  'Not configured — one-time codes are generated but never sent, so nobody can sign in except on a development build.';

/**
 * The SMS card's warning, or null when real codes are being sent. `provider`
 * is the stored `integrations.smsProvider` (not a secret, so `GET /settings`
 * sends it unmasked); `configured` is `GET /settings/status`'s `sms`.
 */
export function smsWarning(
  provider: string | null | undefined,
  configured: boolean,
): { tone: 'danger' | 'warn'; text: string } | null {
  if (String(provider ?? '').trim().toLowerCase() === 'log') {
    return { tone: 'danger', text: SMS_LOG_MODE_WARNING };
  }
  if (!configured) {
    return { tone: 'warn', text: SMS_NOT_CONFIGURED_WARNING };
  }
  return null;
}
