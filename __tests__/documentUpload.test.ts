/**
 * Uploading a paper from the office: which files may go up, which slots each
 * profile shows, what the form requires, and that only changed fields are
 * sent — the rules the driver and vehicle profiles' shared sheet runs on.
 *
 * The clock is pinned: 29 Sep 2026, noon in India.
 */
import {
  MAX_UPLOAD_BYTES,
  buildUploadBody,
  canUploadKind,
  checkUploadFile,
  expiredOnFile,
  expiryInPast,
  initialUploadForm,
  mimeOf,
  missingSlots,
  readableSize,
  slotOf,
  slotOrder,
  uploadFailureMessage,
  uploadKindOf,
  uploadedMessage,
  validateUploadForm,
  type PickedFile,
} from '../src/utils/documentUpload';
import {
  EXPIRY_NOT_AFTER_ISSUE,
  ISSUE_DATE_IN_FUTURE,
} from '../src/utils/documentDates';

const NOW = new Date('2026-09-29T06:30:00.000Z');

const file = (over: Partial<PickedFile> = {}): PickedFile => ({
  uri: 'file:///tmp/licence.jpg',
  fileName: 'licence.jpg',
  fileSize: 900 * 1024,
  type: 'image/jpeg',
  ...over,
});

describe('mimeOf', () => {
  it('normalises image/jpg to image/jpeg', () => {
    expect(mimeOf({ type: 'image/jpg', fileName: 'a.jpg' })).toBe('image/jpeg');
  });

  it('reads a missing or generic type off the extension', () => {
    expect(mimeOf({ type: null, fileName: 'scan.PDF' })).toBe('application/pdf');
    expect(mimeOf({ type: '', fileName: 'rc.png' })).toBe('image/png');
    expect(mimeOf({ type: 'application/octet-stream', fileName: 'ins.jpeg' })).toBe(
      'image/jpeg',
    );
  });

  it('never guesses PDF for a file it cannot type', () => {
    expect(mimeOf({ type: null, fileName: 'document' })).toBe(
      'application/octet-stream',
    );
  });

  it('keeps a declared type as it is', () => {
    expect(mimeOf({ type: 'IMAGE/WEBP', fileName: 'x.bin' })).toBe('image/webp');
  });
});

describe('checkUploadFile', () => {
  it('accepts a photo within the cap', () => {
    const check = checkUploadFile(file());
    expect(check.ok).toBe(true);
    if (check.ok) {
      expect(check.isPdf).toBe(false);
      expect(check.file.type).toBe('image/jpeg');
    }
  });

  it('accepts a PDF, typed from its name when the picker could not', () => {
    const check = checkUploadFile(
      file({ fileName: 'policy.pdf', type: '', fileSize: 2 * 1024 * 1024 }),
    );
    expect(check.ok).toBe(true);
    if (check.ok) {
      expect(check.isPdf).toBe(true);
      expect(check.file.type).toBe('application/pdf');
    }
  });

  it('refuses a type the server does not store', () => {
    for (const type of [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'image/heif',
      'application/vnd.google-apps.document',
    ]) {
      const check = checkUploadFile(file({ type, fileName: 'x' }));
      expect(check.ok).toBe(false);
      if (!check.ok) {
        expect(check.title).toMatch(/can’t be uploaded/);
      }
    }
  });

  it('refuses anything over 5 MB, and says how big it was', () => {
    const photo = checkUploadFile(file({ fileSize: 7.2 * 1024 * 1024 }));
    expect(photo.ok).toBe(false);
    if (!photo.ok) {
      expect(photo.title).toBe('That file is 7.2 MB — the limit is 5 MB');
      expect(photo.message).toMatch(/compressed automatically/);
    }
    const pdf = checkUploadFile(
      file({ type: 'application/pdf', fileName: 'rc.pdf', fileSize: 6 * 1024 * 1024 }),
    );
    expect(pdf.ok).toBe(false);
    if (!pdf.ok) {
      expect(pdf.message).toMatch(/smaller copy of the PDF/);
    }
  });

  it('lets exactly 5 MB and an unknown size through', () => {
    expect(checkUploadFile(file({ fileSize: MAX_UPLOAD_BYTES })).ok).toBe(true);
    expect(checkUploadFile(file({ fileSize: 0 })).ok).toBe(true);
  });

  it('names a nameless file after what it is', () => {
    const check = checkUploadFile(file({ fileName: '  ', type: 'application/pdf' }));
    expect(check.ok && check.file.fileName).toBe('document.pdf');
  });
});

describe('slots', () => {
  it('files a legacy LICENCE, and its back, as the DL the routes accept', () => {
    expect(uploadKindOf('LICENCE')).toBe('DL');
    expect(uploadKindOf('licence_back')).toBe('DL_BACK');
    expect(uploadKindOf('rc')).toBe('RC');
  });

  it('names each side and knows which carry details', () => {
    const dl = slotOf('DL');
    expect(dl).toMatchObject({
      base: 'DL',
      side: 'front',
      fullTitle: 'Driving License',
      twoSided: true,
      expiring: true,
      hasDetails: true,
      numberLabel: 'Licence number',
    });

    const rcBack = slotOf('RC_BACK');
    expect(rcBack).toMatchObject({
      base: 'RC',
      side: 'back',
      fullTitle: 'RC Book (back)',
      sideLabel: 'Back side',
      expiring: false,
      hasDetails: false,
      optional: false,
    });

    expect(slotOf('PAN_BACK').optional).toBe(true);
    expect(slotOf('AADHAAR')).toMatchObject({ expiring: false, hasDetails: true });
    expect(slotOf('INS')).toMatchObject({ twoSided: false, expiring: true });
    expect(slotOf('PHOTO_FRONT')).toMatchObject({
      title: 'Photo Front',
      hasDetails: false,
    });
  });

  it("offers the driver only their own papers, the truck anything", () => {
    expect(canUploadKind('driver', 'DL_BACK')).toBe(true);
    expect(canUploadKind('driver', 'LICENCE')).toBe(true);
    expect(canUploadKind('driver', 'PAN')).toBe(true);
    expect(canUploadKind('driver', 'RC')).toBe(false);
    expect(canUploadKind('driver', 'PHOTO_FRONT')).toBe(false);
    expect(canUploadKind('vehicle', 'RC_BACK')).toBe(true);
    expect(canUploadKind('vehicle', 'PHOTO_FRONT')).toBe(true);
    expect(canUploadKind('vehicle', '')).toBe(false);
  });

  it('lists what a driver is missing, front beside back', () => {
    expect(missingSlots('driver', [{ kind: 'DL' }]).map(s => s.kind)).toEqual([
      'DL_BACK',
      'AADHAAR',
      'AADHAAR_BACK',
      'PAN',
    ]);
  });

  it('offers the optional PAN back only once the PAN is on file', () => {
    const kinds = (docs: Array<{ kind: string }>) =>
      missingSlots('driver', docs).map(s => s.kind);
    expect(kinds([])).not.toContain('PAN_BACK');
    expect(kinds([{ kind: 'PAN' }])).toContain('PAN_BACK');
  });

  it('lists a missing PAN card as optional, the licence and Aadhaar as needed', () => {
    const slots = missingSlots('driver', []);
    const pan = slots.find(s => s.kind === 'PAN');
    expect(pan?.optional).toBe(true);
    expect(slots.find(s => s.kind === 'DL')?.optional).toBe(false);
    expect(slots.find(s => s.kind === 'AADHAAR')?.optional).toBe(false);
  });

  it('counts a legacy LICENCE row as the licence on file', () => {
    expect(missingSlots('driver', [{ kind: 'LICENCE' }]).map(s => s.kind)).not.toContain(
      'DL',
    );
  });

  it('leaves a seeded truck only its RC back to add', () => {
    const seeded = [{ kind: 'RC' }, { kind: 'INS' }, { kind: 'FIT' }, { kind: 'PUC' }];
    expect(missingSlots('vehicle', seeded).map(s => s.kind)).toEqual(['RC_BACK']);
    expect(missingSlots('vehicle', null).map(s => s.kind)).toEqual([
      'RC',
      'RC_BACK',
      'INS',
      'FIT',
      'PUC',
    ]);
  });

  it('orders a back right after its front, unknown kinds last', () => {
    expect(slotOrder('vehicle', 'RC')).toBeLessThan(slotOrder('vehicle', 'RC_BACK'));
    expect(slotOrder('vehicle', 'RC_BACK')).toBeLessThan(slotOrder('vehicle', 'INS'));
    expect(slotOrder('vehicle', 'PHOTO_FRONT')).toBe(5);
    expect(slotOrder('driver', 'LICENCE')).toBe(0);
  });
});

describe('the form', () => {
  const dl = slotOf('DL');
  const aadhaar = slotOf('AADHAAR');
  const back = slotOf('DL_BACK');

  it('starts from what is on file', () => {
    expect(
      initialUploadForm(
        dl,
        { number: ' AP042019 ', issuedAt: '2019-04-15', expiresAt: '2039-04-14' },
        NOW,
      ),
    ).toEqual({ number: 'AP042019', issuedAt: '2019-04-15', expiresAt: '2039-04-14' });
  });

  it('does not carry a lapsed expiry over — and says when it lapsed', () => {
    const onFile = { expiresAt: '2026-03-12' };
    expect(initialUploadForm(dl, onFile, NOW).expiresAt).toBe('');
    expect(expiredOnFile(dl, onFile, NOW)).toBe('12 Mar 2026');
    expect(expiredOnFile(dl, { expiresAt: '2030-01-01' }, NOW)).toBeNull();
    expect(expiredOnFile(aadhaar, onFile, NOW)).toBeNull();
  });

  it('asks nothing of the back of a card', () => {
    expect(initialUploadForm(back, { number: 'X' }, NOW)).toEqual({
      number: '',
      issuedAt: '',
      expiresAt: '',
    });
    expect(
      validateUploadForm('driver', back, { number: '', issuedAt: '', expiresAt: '' }, {}, NOW),
    ).toEqual({});
  });

  it('needs a valid-till when nothing valid is on file', () => {
    const blank = { number: '', issuedAt: '', expiresAt: '' };
    expect(validateUploadForm('driver', dl, blank, {}, NOW).expiresAt).toBe(
      'Enter the valid-till date printed on the driving licence.',
    );
    expect(
      validateUploadForm('vehicle', slotOf('INS'), blank, { expiresAt: '2026-01-01' }, NOW)
        .expiresAt,
    ).toBe('Enter the valid-till date printed on the insurance.');
    // A valid one on file is enough.
    expect(
      validateUploadForm('driver', dl, blank, { expiresAt: '2030-01-01' }, NOW),
    ).toEqual({});
    // Aadhaar never runs out.
    expect(validateUploadForm('driver', aadhaar, blank, {}, NOW)).toEqual({});
  });

  it("holds the dates to the server's rules, in its words", () => {
    expect(
      validateUploadForm(
        'driver',
        dl,
        { number: '', issuedAt: '2026-10-05', expiresAt: '2046-10-04' },
        {},
        NOW,
      ).issuedAt,
    ).toBe(ISSUE_DATE_IN_FUTURE);
    expect(
      validateUploadForm(
        'vehicle',
        slotOf('FIT'),
        { number: '', issuedAt: '2025-06-01', expiresAt: '2025-06-01' },
        {},
        NOW,
      ).expiresAt,
    ).toBe(EXPIRY_NOT_AFTER_ISSUE);
  });

  it('checks a number only when one is given', () => {
    const form = (number: string) => ({ number, issuedAt: '', expiresAt: '2030-01-01' });
    expect(validateUploadForm('driver', dl, form(''), {}, NOW)).toEqual({});
    expect(validateUploadForm('driver', dl, form('AB'), {}, NOW).number).toBe(
      'Enter the full licence number.',
    );
    const long = 'X'.repeat(41);
    expect(validateUploadForm('driver', dl, form(long), {}, NOW).number).toMatch(/40/);
    expect(validateUploadForm('vehicle', slotOf('INS'), form(long), {}, NOW)).toEqual({});
  });

  it('flags a chosen expiry that has already passed', () => {
    expect(expiryInPast(dl, { number: '', issuedAt: '', expiresAt: '2026-09-01' }, NOW)).toBe(
      true,
    );
    // The last valid day still counts as valid.
    expect(expiryInPast(dl, { number: '', issuedAt: '', expiresAt: '2026-09-29' }, NOW)).toBe(
      false,
    );
  });
});

describe('buildUploadBody', () => {
  const dl = slotOf('DL');
  const onFile = { number: 'AP042019', issuedAt: '2019-04-15', expiresAt: '2039-04-14' };

  it('sends the scan and nothing that did not change', () => {
    expect(
      buildUploadBody(
        dl,
        { number: 'AP042019', issuedAt: '2019-04-15', expiresAt: '2039-04-14' },
        onFile,
        'https://api/uploads/a.jpg',
      ),
    ).toEqual({ kind: 'DL', fileUrl: 'https://api/uploads/a.jpg' });
  });

  it('sends what changed', () => {
    expect(
      buildUploadBody(
        dl,
        { number: ' AP042020 ', issuedAt: '2019-04-15', expiresAt: '2045-01-01' },
        onFile,
        'u',
      ),
    ).toEqual({ kind: 'DL', fileUrl: 'u', number: 'AP042020', expiresAt: '2045-01-01' });
  });

  it('files a suggestion the paper itself does not have', () => {
    expect(
      buildUploadBody(
        dl,
        { number: 'AP042019', issuedAt: '', expiresAt: '2039-04-14' },
        {},
        'u',
      ),
    ).toEqual({ kind: 'DL', fileUrl: 'u', number: 'AP042019', expiresAt: '2039-04-14' });
  });

  it('files the back of a card as its own kind, with nothing else', () => {
    expect(
      buildUploadBody(
        slotOf('LICENCE_BACK'),
        { number: 'ignored', issuedAt: '2019-04-15', expiresAt: '2039-04-14' },
        {},
        'u',
      ),
    ).toEqual({ kind: 'DL_BACK', fileUrl: 'u' });
  });

  it('never sends an expiry for a paper that has none', () => {
    expect(
      buildUploadBody(
        slotOf('PAN'),
        { number: 'ABCDE1234F', issuedAt: '', expiresAt: '2030-01-01' },
        {},
        'u',
      ),
    ).toEqual({ kind: 'PAN', fileUrl: 'u', number: 'ABCDE1234F' });
  });
});

describe('messages', () => {
  it('reads an over-size refusal for the office', () => {
    expect(uploadFailureMessage({ status: 413, message: 'File too large' })).toMatch(
      /over the 5 MB limit/,
    );
  });

  it("shows the server's own sentence otherwise", () => {
    expect(uploadFailureMessage(new Error('Attach a JPG, PNG, HEIC, WEBP or PDF file'))).toBe(
      'Attach a JPG, PNG, HEIC, WEBP or PDF file',
    );
    expect(uploadFailureMessage(null)).toMatch(/could not be uploaded/);
  });

  it('confirms what was filed', () => {
    expect(uploadedMessage(slotOf('RC_BACK'), false)).toBe(
      'RC Book (back) uploaded — pending your review.',
    );
    expect(uploadedMessage(slotOf('INS'), true)).toBe(
      'Insurance replaced — pending your review.',
    );
  });

  it('sizes files the way the tiles do', () => {
    expect(readableSize(0)).toBe('');
    expect(readableSize(300)).toBe('1 KB');
    expect(readableSize(842 * 1024)).toBe('842 KB');
    expect(readableSize(1.25 * 1024 * 1024)).toBe('1.3 MB');
  });
});
