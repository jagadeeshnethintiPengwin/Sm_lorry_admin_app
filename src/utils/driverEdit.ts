/**
 * The body of a driver edit: only the fields that changed.
 *
 * The update DTO checks every field it is sent — the licence expiry must be in
 * the future, the name and licence number have stricter patterns than sign-up.
 * Re-sending them unchanged meant a driver whose licence had lapsed could not
 * be edited at all, not even to change a phone number. The web panel sends only
 * the changed fields; so does this.
 *
 * Blank optional fields are never sent: the API cannot clear an address or an
 * email, only replace one, and an empty string fails its checks.
 */
export type DriverEditValues = {
  name: string;
  /** Already packed to the national digits. */
  mobile: string;
  /** Already packed of spaces. */
  licence: string;
  /** `YYYY-MM-DD`, or '' when not set. */
  valid: string;
  address: string;
  email: string;
};

export type DriverEditBody = Partial<{
  name: string;
  mobile: string;
  licenceNumber: string;
  licenceValid: string;
  address: string;
  email: string;
}>;

export function driverEditChanges(
  was: DriverEditValues,
  now: DriverEditValues,
): DriverEditBody {
  const name = now.name.trim();
  const address = now.address.trim();
  const email = now.email.trim();
  return {
    ...(name !== was.name.trim() ? { name } : {}),
    ...(now.mobile !== was.mobile ? { mobile: now.mobile } : {}),
    ...(now.licence !== was.licence ? { licenceNumber: now.licence } : {}),
    ...(now.valid && now.valid !== was.valid
      ? { licenceValid: now.valid }
      : {}),
    ...(address && address !== was.address.trim() ? { address } : {}),
    ...(email && email !== was.email.trim() ? { email } : {}),
  };
}
