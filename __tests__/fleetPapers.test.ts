/**
 * Key papers: which of a driver's or a truck's papers the lists and pickers
 * show, the licence's fallback to `licenceValid`, "not on file" for an empty
 * or missing row, validity read from the dates today (never the stored
 * `health`), the one-line alert, and the not-approved count the server's
 * dispatch gate uses.
 *
 * The clock is pinned: 29 Sep 2026, noon in India.
 */
import {
  DRIVER_KEY_PAPERS,
  VEHICLE_KEY_PAPERS,
  driverPapers,
  keyPapers,
  papersAlert,
  reviewOf,
  unapprovedLine,
  unapprovedPapers,
  vehiclePapers,
  type KeyPaper,
} from '../src/utils/fleetPapers';

const NOW = new Date('2026-09-29T06:30:00.000Z');

const truck = {
  documents: [
    {
      kind: 'FIT', // seeded when the truck was added — nothing filed yet
      fileUrl: null,
      issuedAt: null,
      expiresAt: null,
      reviewStatus: 'PENDING',
    },
    {
      kind: 'INS',
      fileUrl: 'https://cdn/ins.jpg',
      issuedAt: '2025-10-03',
      expiresAt: '2026-10-02',
      health: 'VALID',
      reviewStatus: 'APPROVED',
    },
    {
      kind: 'PHOTO_1',
      fileUrl: 'https://cdn/p1.jpg',
      reviewStatus: 'PENDING',
    },
    {
      kind: 'RC',
      fileUrl: 'https://cdn/rc.jpg',
      issuedAt: '2019-01-04',
      expiresAt: '2034-01-03',
      health: 'VALID',
      reviewStatus: 'approved',
    },
    {
      kind: 'RC_BACK',
      fileUrl: 'https://cdn/rc-back.jpg',
      reviewStatus: 'APPROVED',
    },
  ],
};

describe('the key papers', () => {
  it('are the licence for a driver and RC / INS / FIT / PUC for a truck', () => {
    expect(DRIVER_KEY_PAPERS).toEqual(['DL']);
    expect(VEHICLE_KEY_PAPERS).toEqual(['RC', 'INS', 'FIT', 'PUC']);
  });

  it('come out in that order, whatever order the API sent them in', () => {
    expect(vehiclePapers(truck, NOW).map(p => p.kind)).toEqual([
      'RC',
      'INS',
      'FIT',
      'PUC',
    ]);
  });

  it('carry the dates and a chip read from them today', () => {
    const [rc, ins] = vehiclePapers(truck, NOW);
    expect(rc).toMatchObject({
      kind: 'RC',
      recorded: true,
      issuedAt: '2019-01-04',
      expiresAt: '2034-01-03',
      reviewStatus: 'APPROVED',
    });
    expect(rc.validity).toEqual({ tone: 'ok', label: 'Valid · 7 yrs left' });
    expect(ins.validity).toEqual({ tone: 'warn', label: 'Expiring in 3 days' });
  });

  it('never mistake the back of a card or a photo for the paper', () => {
    const rc = vehiclePapers(
      { documents: [{ kind: 'RC_BACK', fileUrl: 'x', expiresAt: '2020-01-01' }] },
      NOW,
    )[0];
    expect(rc.recorded).toBe(false);
    expect(rc.expiresAt).toBeNull();
  });

  it('read an empty seeded row, or no row at all, as not on file', () => {
    const [, , fit, puc] = vehiclePapers(truck, NOW);
    expect(fit).toMatchObject({ recorded: false, validity: null, reviewStatus: 'PENDING' });
    expect(puc).toMatchObject({ recorded: false, validity: null, reviewStatus: null });
  });

  it('take the colour from the expiry, not the health stored when it was saved', () => {
    const [ins] = keyPapers(
      [{ kind: 'INS', fileUrl: 'x', expiresAt: '2026-09-01', health: 'VALID' }],
      ['INS'],
      NOW,
    );
    expect(ins.validity).toEqual({ tone: 'bad', label: 'Expired 28 days ago' });
  });

  it('say "No expiry date" for a paper on file without one', () => {
    const [rc] = keyPapers([{ kind: 'RC', number: 'AP31XX1234' }], ['RC'], NOW);
    expect(rc.recorded).toBe(true);
    expect(rc.validity).toEqual({ tone: 'warn', label: 'No expiry date' });
  });

  it('cope with a record that has no documents at all', () => {
    for (const record of [null, undefined, {}, { documents: 'nope' }]) {
      expect(vehiclePapers(record as never, NOW).every(p => !p.recorded)).toBe(true);
    }
  });
});

describe("a driver's licence", () => {
  it('uses the DL document, legacy LICENCE rows included', () => {
    for (const kind of ['DL', 'LICENCE', 'licence']) {
      const [dl] = driverPapers(
        {
          documents: [
            { kind: 'AADHAAR', number: '1234' },
            { kind, fileUrl: 'x', issuedAt: '2021-03-12', expiresAt: '2041-03-11' },
          ],
          licenceValid: '2030-01-01',
        },
        NOW,
      );
      expect(dl).toMatchObject({
        kind: 'DL',
        issuedAt: '2021-03-12',
        expiresAt: '2041-03-11',
      });
    }
  });

  it("falls back to licenceValid when the DL row has no expiry, or there is no row", () => {
    const [undated] = driverPapers(
      {
        documents: [{ kind: 'DL', fileUrl: 'x', issuedAt: '2021-03-12', expiresAt: null }],
        licenceValid: '2029-03-11T00:00:00.000Z',
      },
      NOW,
    );
    expect(undated).toMatchObject({
      recorded: true,
      issuedAt: '2021-03-12',
      expiresAt: '2029-03-11T00:00:00.000Z',
    });

    const [rowless] = driverPapers({ documents: [], licenceValid: '2026-10-09' }, NOW);
    expect(rowless).toMatchObject({
      recorded: true,
      issuedAt: null,
      expiresAt: '2026-10-09',
      reviewStatus: null,
    });
    expect(rowless.validity).toEqual({ tone: 'warn', label: 'Expiring in 10 days' });
  });

  it('is not on file when there is neither a DL row nor a licenceValid', () => {
    const [dl] = driverPapers({ documents: [], licenceValid: null }, NOW);
    expect(dl.recorded).toBe(false);
  });
});

describe('papersAlert', () => {
  const paper = (kind: string, expiresAt: string | null, recorded = true): KeyPaper =>
    keyPapers(
      recorded ? [{ kind, fileUrl: 'x', expiresAt }] : [],
      [kind],
      NOW,
    )[0];

  it('says nothing when every paper is in date', () => {
    expect(papersAlert([paper('RC', '2034-01-03'), paper('DL', '2041-03-11')])).toBeNull();
    expect(papersAlert([])).toBeNull();
  });

  it('is amber for expiring, undated and missing papers', () => {
    expect(
      papersAlert([
        paper('RC', '2034-01-03'),
        paper('INS', '2026-10-02'),
        paper('FIT', null),
        paper('PUC', null, false),
      ]),
    ).toEqual({
      tone: 'warn',
      message: 'INS expiring in 3 days · FIT has no expiry date · PUC not on file',
    });
    expect(papersAlert([paper('DL', '2026-09-29')])).toEqual({
      tone: 'warn',
      message: 'DL expires today',
    });
  });

  it('turns red once one has expired, and leads with it', () => {
    expect(
      papersAlert([paper('INS', '2026-10-02'), paper('PUC', '2026-09-28')]),
    ).toEqual({
      tone: 'bad',
      message: 'PUC expired yesterday · INS expiring in 3 days',
    });
  });
});

describe('the not-approved count — the server dispatch gate', () => {
  it('reads a missing verdict as pending', () => {
    expect(reviewOf(undefined)).toBe('PENDING');
    expect(reviewOf('approved')).toBe('APPROVED');
    expect(reviewOf(' REJECTED ')).toBe('REJECTED');
  });

  it('counts every paper, photos and card backs included', () => {
    expect(unapprovedPapers(truck.documents)).toEqual({ pending: 2, rejected: 0 });
    expect(
      unapprovedPapers([
        { kind: 'DL', reviewStatus: 'REJECTED' },
        { kind: 'AADHAAR' },
        { kind: 'PAN', reviewStatus: 'APPROVED' },
      ]),
    ).toEqual({ pending: 1, rejected: 1 });
  });

  // The PAN card is optional: the server never holds a driver back for it.
  it('leaves a driver’s optional PAN out of the count', () => {
    expect(
      unapprovedPapers([
        { kind: 'DL', reviewStatus: 'APPROVED' },
        { kind: 'PAN', reviewStatus: 'REJECTED' },
        { kind: 'PAN_BACK' },
      ]),
    ).toBeNull();
  });

  it('is null when all are approved, or when nothing is on file', () => {
    expect(unapprovedPapers([{ kind: 'DL', reviewStatus: 'APPROVED' }])).toBeNull();
    expect(unapprovedPapers([])).toBeNull();
    expect(unapprovedPapers(undefined)).toBeNull();
  });

  it("words the count the way the server's refusal does", () => {
    expect(unapprovedLine({ pending: 2, rejected: 0 })).toBe('2 pending');
    expect(unapprovedLine({ pending: 0, rejected: 1 })).toBe('1 rejected');
    expect(unapprovedLine({ pending: 2, rejected: 1 })).toBe('2 pending, 1 rejected');
    expect(unapprovedLine(null)).toBeNull();
  });
});
