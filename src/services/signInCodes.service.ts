import { apiClient } from './api.client';
import type { SignInCodeStatus } from './staff.service';

/**
 * Sign-in codes sent to customers, drivers and admins — `admin/v1/sign-in-codes`,
 * the endpoints behind the web panel's Sign-in codes page.
 *
 * A customer or driver rings the office because their OTP text never came.
 * The office finds their number here and reads them the live code. The list
 * carries no digits; `reveal` fetches one live code and the server records who
 * asked, so every admin sees "Shown by Ravi at 10:31 am". Full-access (`OWNER`)
 * admins only — the server refuses anyone else.
 *
 * Refusals are written for the person on the call ("A newer code was sent to
 * this number — show that one instead."), so screens show `error.message`
 * exactly as it arrives.
 */

/** Who a code was sent to. */
export type CodeAudience = 'customer' | 'driver' | 'admin';

/** The newest code sent to one number in the last 24 hours — no digits. */
export type SentCode = {
  id: string;
  /** Already spaced by the server — `+91 98765 00001`. */
  mobile: string;
  /** The person's name, or null for a number with no account yet. */
  name: string | null;
  /** A customer's company, when they have one. */
  company: string | null;
  audience: CodeAudience;
  /** `admin-2fa` is an admin's second sign-in step. */
  purpose: 'sign-in' | 'admin-2fa';
  status: SignInCodeStatus;
  /** False for a code the server did not keep readable — it cannot be shown. */
  kept: boolean;
  sentAt: string;
  expiresAt: string;
  usedAt: string | null;
  wrongTries: number;
  /** How many codes this number was sent in the last 24 hours. */
  sentCount: number;
  /** Who showed this code, newest first. */
  reveals: Array<{ by: string; at: string }>;
};

/** What the list is narrowed to; both optional. */
export type SentCodesQuery = {
  search?: string;
  audience?: CodeAudience;
};

export const signInCodesService = {
  /** GET /sign-in-codes — newest code per number from the last 24 hours. */
  async list(query: SentCodesQuery = {}): Promise<SentCode[]> {
    const params: Record<string, string> = {};
    if (query.search) {
      params.search = query.search;
    }
    if (query.audience) {
      params.audience = query.audience;
    }
    const { data } = await apiClient.get<{ codes?: SentCode[] }>(
      '/sign-in-codes',
      { params },
    );
    return Array.isArray(data?.codes) ? data.codes : [];
  },

  /**
   * POST /sign-in-codes/:id/reveal — one live code's digits, recorded against
   * the admin who asked.
   */
  async reveal(id: string): Promise<{ code: string; expiresAt: string }> {
    const { data } = await apiClient.post<{ code: string; expiresAt: string }>(
      `/sign-in-codes/${encodeURIComponent(id)}/reveal`,
    );
    return data;
  },
};
