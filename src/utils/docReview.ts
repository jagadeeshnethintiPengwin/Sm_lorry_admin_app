import { formatDate, type DateLike } from './documentDates';

/**
 * The office's verdict on a paper, as the owner and the next operator read it.
 *
 * The app approved and rejected with no reason and never said who had decided
 * or when, so a rejected licence reached the driver as a bare "rejected" and
 * the next person in the office could not tell whether anyone had looked at a
 * paper at all. The web panel asks for a reason and prints the reviewer; these
 * helpers make the app do the same, against the same API fields
 * (`reviewNote`, `reviewedBy`, `reviewedAt`).
 */

/** The API's ceiling on a review note (`@Length(0, 500)`). */
export const REVIEW_NOTE_MAX = 500;

export type ReviewedPaper = {
  reviewStatus?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: DateLike;
  reviewNote?: string | null;
};

/**
 * `Approved by Ravi · 12 Sep 2026` / `Rejected · 3 Aug 2026`, or null while a
 * paper is still waiting (a pending paper has no verdict to describe).
 */
export function reviewLine(paper: ReviewedPaper | null | undefined): string | null {
  const status = String(paper?.reviewStatus ?? '').toUpperCase();
  if (status !== 'APPROVED' && status !== 'REJECTED') {
    return null;
  }
  const verb = status === 'APPROVED' ? 'Approved' : 'Rejected';
  const who = paper?.reviewedBy?.trim();
  const when = formatDate(paper?.reviewedAt);
  return [who ? `${verb} by ${who}` : verb, when].filter(Boolean).join(' · ');
}

/** The reason recorded with a rejection, when one was given. */
export function rejectionReason(paper: ReviewedPaper | null | undefined): string | null {
  const status = String(paper?.reviewStatus ?? '').toUpperCase();
  const note = paper?.reviewNote?.trim();
  return status === 'REJECTED' && note ? note : null;
}

/**
 * Whether a rejection must carry a reason.
 *
 * An expired paper is rejected for exactly one reason and the owner has to be
 * told it — which renewal to bring — so the panel will not reject one without
 * a note. Any other rejection may still carry one and should, but is not held
 * up for it.
 */
export const rejectNoteRequired = (blocker: string | null | undefined): boolean =>
  Boolean(blocker);

/** The reason field's rule, in the sentence the sheet shows. */
export function validateRejectNote(note: string, required: boolean): string | undefined {
  const text = note.trim();
  if (required && !text) {
    return 'Say why — the owner reads this, so name the renewal to bring.';
  }
  if (text.length > REVIEW_NOTE_MAX) {
    return `Keep the reason under ${REVIEW_NOTE_MAX} characters.`;
  }
  return undefined;
}

/**
 * The reason a rejection starts with. For an expired paper the panel writes
 * the fix for the office — which paper, and that a renewal is needed — so the
 * note is useful even if the operator sends it unchanged.
 */
export function suggestedRejectNote(label: string, blocker: string | null | undefined): string {
  return blocker
    ? `${label.charAt(0).toUpperCase()}${label.slice(1)} has expired — please upload the renewed one.`
    : '';
}

/**
 * Whether a paper's verdict can be overturned — the web viewer's "Reject
 * instead", offered on an APPROVED paper only.
 *
 * The app used to draw an approved paper as a green tick and nothing else, so
 * a paper approved by mistake (a forged RC, a policy for the wrong lorry) could
 * not be pulled back from the phone and the lorry or driver stayed assignable.
 * Rejecting an approved paper is the same `review` call as any rejection; the
 * server takes it from any state. A rejected paper is approved again with the
 * ordinary Approve, and a pending one has its own Reject, so neither needs this.
 */
export function canRevoke(paper: ReviewedPaper | null | undefined): boolean {
  return String(paper?.reviewStatus ?? '').toUpperCase() === 'APPROVED';
}

/**
 * What overturning an approval does, said on the sheet before it is done:
 * the paper goes back to the owner, and — because every paper must be
 * approved before a trip can be assigned — the lorry or driver comes off
 * dispatch until a replacement is approved.
 */
export const REVOKE_NOTE =
  'This paper is approved. Rejecting it sends it back to the owner, and a trip can’t be assigned until a new one is approved.';
