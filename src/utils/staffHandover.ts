/**
 * What an owner hands a new admin — or one whose password was just reset.
 *
 * The web panel shows the name, email and starting password with a copy button
 * beside each. A phone has no clipboard module here, so the details go through
 * the system share sheet instead, which offers Copy alongside WhatsApp, SMS
 * and the rest: one text, laid out to be read on the receiving end.
 */
import { formatMobile } from '@screens/staff/helpers';

export function handoverMessage(details: {
  name: string;
  email?: string | null;
  mobile?: string | null;
  password: string;
  /** A reset rather than a new account — the wording changes, not the fields. */
  reset?: boolean;
}): string {
  const lines = [
    details.reset
      ? `Your SMT admin password has been reset, ${details.name}.`
      : `Welcome to SMT admin, ${details.name}.`,
    '',
    details.email ? `Email: ${details.email}` : null,
    details.mobile ? `Mobile: ${formatMobile(details.mobile)}` : null,
    `${details.reset ? 'New' : 'Starting'} password: ${details.password}`,
    '',
    'Sign in to the SMT admin app or panel with these, then change the password from Admins & access.',
  ];
  return lines.filter((line): line is string => line !== null).join('\n');
}
