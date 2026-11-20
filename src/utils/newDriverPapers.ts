/**
 * The papers Add Driver files for a new driver, and which of them the office's
 * own entry approves.
 *
 * The web panel's rule (`lib/drivers.ts` → `addDriver`): no scan is needed to
 * add a driver, and the licence's details the office typed in — number, issue
 * date, valid till — are filed as the DL paper and approved as they are filed,
 * "entered by the office". Any pending paper stops a driver being assigned a
 * trip, so leaving the office's own typing pending took a driver it had just
 * added off the road until somebody approved it.
 *
 * The phone made two scans mandatory and filed both as PENDING, so every
 * driver added from a phone waited on a second review step. Now the scans are
 * optional and the rule is the panel's, extended to the other numbers the
 * phone's form collects:
 *
 *  - a paper filed with **no scan** carries only what the office read off the
 *    card, so it is approved as entered by the office;
 *  - a paper filed **with a scan** goes to the review queue, exactly as a scan
 *    uploaded later from the profile or the driver app does — somebody looks
 *    at the picture before the driver is cleared.
 */

export type NewDriverPaperInput = {
  /** The licence number, already packed (`AP0420100012345`). */
  licenceNumber: string;
  /** `YYYY-MM-DD`, optional. */
  issuedAt: string;
  /** `YYYY-MM-DD`, required by the form. */
  validTill: string;
  /** The uploaded licence scan's URL, when one was attached. */
  licenceScan?: string | null;
  aadhaarNumber: string;
  aadhaarScan?: string | null;
  panNumber: string;
};

export type NewDriverPaper = {
  /** What `POST drivers/:id/documents` is sent. */
  body: {
    kind: string;
    number?: string;
    fileUrl?: string;
    issuedAt?: string;
    expiresAt?: string;
  };
  /** The office's own entry, with nothing to look at — approved as filed. */
  approve: boolean;
  /** The note the approval carries, the web panel's wording. */
  note: string;
  /** `licence`, `Aadhaar`, `PAN` — how a failure names it. */
  label: string;
};

/** Every paper to file, in the order the form shows them. */
export function newDriverPapers(input: NewDriverPaperInput): NewDriverPaper[] {
  const papers: NewDriverPaper[] = [];

  /*
   * The licence: filed when there is something beyond what the driver record
   * already holds — an issue date (the record has no column for it) or a scan.
   * With neither, the web files nothing and neither does this; the number and
   * expiry live on the driver record.
   */
  const licenceScan = input.licenceScan || undefined;
  if (input.issuedAt || licenceScan) {
    papers.push({
      body: {
        kind: 'DL',
        number: input.licenceNumber,
        ...(licenceScan ? { fileUrl: licenceScan } : {}),
        ...(input.issuedAt ? { issuedAt: input.issuedAt } : {}),
        expiresAt: input.validTill,
      },
      approve: !licenceScan,
      note: 'Licence details entered by the office',
      label: 'licence',
    });
  }

  const aadhaar = input.aadhaarNumber.trim();
  const aadhaarScan = input.aadhaarScan || undefined;
  if (aadhaar || aadhaarScan) {
    papers.push({
      body: {
        kind: 'AADHAAR',
        ...(aadhaar ? { number: aadhaar } : {}),
        ...(aadhaarScan ? { fileUrl: aadhaarScan } : {}),
      },
      approve: !aadhaarScan,
      note: 'Aadhaar details entered by the office',
      label: 'Aadhaar',
    });
  }

  // A PAN typed with no scan is still worth recording — and is the office's.
  const pan = input.panNumber.trim().toUpperCase();
  if (pan) {
    papers.push({
      body: { kind: 'PAN', number: pan },
      approve: true,
      note: 'PAN details entered by the office',
      label: 'PAN',
    });
  }
  return papers;
}

/** A paper that would not file, and the server's reason. */
export type PaperFailure = { label: string; message: string };

/**
 * What to tell the office once the driver is saved, or null to just go back:
 * which papers did not file and why — the web form's "…was added, but the
 * licence issue date was not saved: <reason>" — and which scans now wait for
 * approval (the driver cannot be assigned a trip until they are).
 */
export function newDriverOutcome(
  name: string,
  failed: PaperFailure[],
  pendingScans: string[],
): string | null {
  const lines: string[] = [];
  if (failed.length) {
    const labels = failed.map(f => f.label).join(' and ');
    lines.push(
      `${name} was added, but the ${labels} ${
        failed.length > 1 ? 'were' : 'was'
      } not saved: ${failed[0].message}`,
    );
  }
  if (pendingScans.length) {
    lines.push(
      `The ${pendingScans.join(' and ')} scan${
        pendingScans.length > 1 ? 's wait' : ' waits'
      } for your approval on the driver's profile — a trip can't be assigned until ${
        pendingScans.length > 1 ? 'they are' : 'it is'
      } approved.`,
    );
  }
  return lines.length ? lines.join('\n\n') : null;
}
