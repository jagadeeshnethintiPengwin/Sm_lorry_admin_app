import { apiClient } from './api.client';

/**
 * The admin roster — who can sign into the web panel and this app.
 *
 * `admin/v1/staff`, the same endpoints the web panel's Settings → Users page
 * uses. There are no roles: every admin has full access, and any admin may
 * add, edit, reset or remove another. The server creates every admin the same
 * way and ignores a `role` if one is sent, so none is.
 *
 * The rules that keep the business able to sign in — always one active admin,
 * nobody removes their own access, one mobile per account across customers
 * and drivers too — live on the server. Its refusals are written for the
 * person holding the phone ("This is the only active admin. Add another admin
 * first…"), so screens show `error.message` exactly as it arrives.
 */

/** One admin, as `GET /staff` lists them. Never the password, only whether one is set. */
export type StaffRow = {
  id: string;
  name: string;
  email: string | null;
  /** Canonical E.164, `+919704563679` — `formatMobile` spaces it for display. */
  mobile: string;
  /**
   * Still in the payload, and `OWNER` for every admin — the full-access role
   * everybody now holds. Nothing reads it: the app shows everyone as "Admin".
   */
  role?: string;
  /** False once another admin has removed their access. */
  active: boolean;
  /** False for an old invite that was never given a password. */
  canSignIn: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

/**
 * `POST /staff`.
 *
 * `mobile` may be `97045 63679` or `+919704563679` — the server reduces both
 * to the canonical form. The password is the admin's starting one, handed
 * over in person. No `role`: every admin gets full access.
 */
export type NewStaff = {
  name: string;
  email: string;
  mobile: string;
  password: string;
};

/** `PATCH /staff/:id` — only the fields that changed. Never a role. */
export type StaffPatch = Partial<Pick<NewStaff, 'name' | 'email' | 'mobile'>>;

/** What became of a sign-in code, as the server last saw it. */
export type SignInCodeStatus = 'live' | 'used' | 'expired' | 'locked';

/**
 * One admin's latest sign-in code, as `GET /staff/codes` lists them — the
 * code texted to the admin's phone for the web panel's second step or the
 * admin app's sign-in, so an admin already signed in can read it to the
 * colleague whose text has not arrived.
 */
export type SignInCode = {
  userId: string;
  name: string;
  /** Already spaced by the server — `+91 98765 00001`. */
  mobile: string;
  /** Which sign-in asked: the web panel's second step or the admin app. */
  via?: 'web' | 'app';
  /**
   * Six digits while the code is live — the server stops sending them once
   * it is entered or dies — or null for a code it did not keep readable.
   */
  code: string | null;
  kept?: boolean;
  status: SignInCodeStatus;
  sentAt: string;
  expiresAt: string;
  usedAt: string | null;
  wrongTries: number;
};

export const staffService = {
  /** GET /staff — oldest first, the order the accounts were made in. */
  async list(): Promise<StaffRow[]> {
    const { data } = await apiClient.get<StaffRow[]>('/staff');
    return Array.isArray(data) ? data : [];
  },

  /** POST /staff — an admin who can sign in the same minute. */
  async create(body: NewStaff): Promise<StaffRow> {
    const { data } = await apiClient.post<StaffRow>('/staff', body);
    return data;
  },

  /** PATCH /staff/:id — name, email, mobile. */
  async update(id: string, body: StaffPatch): Promise<StaffRow> {
    const { data } = await apiClient.patch<StaffRow>(`/staff/${id}`, body);
    return data;
  },

  /**
   * POST /staff/:id/password — one admin setting another's password.
   *
   * A forgotten password, or a handover. Whoever knew the old one is signed
   * out on every device at once.
   */
  async setPassword(id: string, password: string): Promise<StaffRow> {
    const { data } = await apiClient.post<StaffRow>(`/staff/${id}/password`, {
      password,
    });
    return data;
  },

  /** POST /staff/:id/deactivate — removes their access and signs them out. */
  async deactivate(id: string): Promise<StaffRow> {
    const { data } = await apiClient.post<StaffRow>(`/staff/${id}/deactivate`);
    return data;
  },

  /** POST /staff/:id/activate — gives a removed admin their access back. */
  async activate(id: string): Promise<StaffRow> {
    const { data } = await apiClient.post<StaffRow>(`/staff/${id}/activate`);
    return data;
  },

  /**
   * DELETE /staff/:id — permanently delete an admin account. Unlike
   * `deactivate` this cannot be undone. The server refuses deleting your own
   * account or the last admin who can sign in.
   */
  async remove(id: string): Promise<{ id: string; deleted: true }> {
    const { data } = await apiClient.delete<{ id: string; deleted: true }>(
      `/staff/${id}`,
    );
    return data;
  },

  /**
   * GET /staff/codes — each admin's latest sign-in code from the last 24
   * hours, live ones first, then newest. Full-access (`OWNER`) admins only;
   * the server refuses anyone else.
   */
  async codes(): Promise<SignInCode[]> {
    const { data } = await apiClient.get<{ codes?: SignInCode[] }>(
      '/staff/codes',
    );
    return Array.isArray(data?.codes) ? data.codes : [];
  },

  /**
   * POST /staff/me/password — the signed-in admin's own password.
   *
   * Proved by the current one, so there is no code to send. Unlike a reset by
   * another admin, this leaves the admin's other sessions alone: they are the
   * person who knows the new password.
   */
  async changeOwnPassword(
    currentPassword: string,
    newPassword: string,
  ): Promise<{ changed: true }> {
    const { data } = await apiClient.post<{ changed: true }>(
      '/staff/me/password',
      { currentPassword, newPassword },
    );
    return data;
  },
};
