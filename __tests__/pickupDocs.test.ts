/**
 * Start Pickup's document rules: what a pick admits against the 20-photo limit
 * and the 5 MB cap, what it says about the rest, how filed photos are named,
 * what counts as already on file, and the upload pool's concurrency.
 */
import {
  MAX_PHOTO_BYTES,
  admitNotice,
  admitPhotos,
  countOnFile,
  fileExtension,
  nameNewPhotos,
  runWithConcurrency,
  type StagedPhoto,
} from '../src/screens/pickup/helpers';

const file = (
  fileSize: number,
  fileName = 'rn_image_picker_lib_temp_1.jpg',
) => ({
  uri: `file:///${fileName}`,
  fileName,
  fileSize,
  type: 'image/jpeg',
});

const photo = (id: string, over: Partial<StagedPhoto> = {}): StagedPhoto => ({
  id,
  kind: 'EWAY',
  file: file(400_000),
  status: 'ready',
  ...over,
});

const NONE = { EWAY: 0, WAYBILL: 0, INVOICE: 0, OTHER: 0 };

describe('admitPhotos', () => {
  it('takes everything that fits', () => {
    const r = admitPhotos([file(1), file(2)], 20);
    expect(r).toEqual({
      admitted: [file(1), file(2)],
      oversize: 0,
      overLimit: 0,
    });
  });

  it('fills the room left and counts the rest', () => {
    const r = admitPhotos([file(1), file(2), file(3), file(4)], 3);
    expect(r.admitted.map(f => f.fileSize)).toEqual([1, 2, 3]);
    expect(r.overLimit).toBe(1);
  });

  it('drops files over 5 MB before they take a slot', () => {
    const r = admitPhotos([file(MAX_PHOTO_BYTES + 1), file(1), file(2)], 2);
    expect(r.admitted.map(f => f.fileSize)).toEqual([1, 2]);
    expect(r).toMatchObject({ oversize: 1, overLimit: 0 });
  });

  it('keeps a file whose size the picker could not read', () => {
    expect(admitPhotos([file(0)], 1).admitted).toHaveLength(1);
  });

  it('admits nothing when the limit is reached', () => {
    expect(admitPhotos([file(1)], 0)).toMatchObject({
      admitted: [],
      overLimit: 1,
    });
  });
});

describe('admitNotice', () => {
  it('is empty when nothing was left out', () => {
    expect(admitNotice({ oversize: 0, overLimit: 0 })).toBe('');
  });

  it('says how many were not added, singular and plural', () => {
    expect(admitNotice({ oversize: 0, overLimit: 3 })).toBe(
      "3 photos weren't added — the limit is 20 photos per pickup.",
    );
    expect(admitNotice({ oversize: 1, overLimit: 0 })).toBe(
      "1 photo was over 5 MB and wasn't added.",
    );
    expect(admitNotice({ oversize: 2, overLimit: 1 })).toBe(
      "1 photo wasn't added — the limit is 20 photos per pickup. 2 photos were over 5 MB and weren't added.",
    );
  });
});

describe('naming', () => {
  it('reads the extension from the name, then the type', () => {
    expect(fileExtension({ fileName: 'a.JPEG', type: '' })).toBe('jpg');
    expect(fileExtension({ fileName: 'scan', type: 'image/png' })).toBe('png');
    expect(fileExtension({ fileName: '', type: '' })).toBe('jpg');
  });

  it('numbers on from what is on file, per paper, and keeps given names', () => {
    const { items, taken } = nameNewPhotos(
      [
        photo('a'),
        photo('b', { kind: 'INVOICE' }),
        photo('c'),
        photo('d', { name: 'E-way bill 1 · SMT154.jpg' }),
        photo('e', { kind: 'WAYBILL', file: file(1, 'IMG_1.PNG') }),
      ],
      { ...NONE, EWAY: 2 },
      'SMT154',
    );
    expect(items.map(p => p.name)).toEqual([
      'E-way bill 3 · SMT154.jpg',
      'Invoice 1 · SMT154.jpg',
      'E-way bill 4 · SMT154.jpg',
      'E-way bill 1 · SMT154.jpg',
      'Way bill 1 · SMT154.png',
    ]);
    expect(taken).toEqual({ EWAY: 4, WAYBILL: 1, INVOICE: 1, OTHER: 0 });
  });

  it('leaves the reference out when the trip has none', () => {
    const { items } = nameNewPhotos([photo('a', { kind: 'OTHER' })], NONE, '');
    expect(items[0].name).toBe('Loading photo 1.jpg');
  });
});

describe('countOnFile', () => {
  it('counts each paper, the lorry receipt as a way bill', () => {
    expect(
      countOnFile([
        { kind: 'EWAY' },
        { kind: 'EWAY' },
        { kind: 'LR' },
        { kind: 'WAYBILL' },
        { kind: 'POD' },
        { kind: 'OTHER' },
        {},
      ]),
    ).toEqual({ EWAY: 2, WAYBILL: 2, INVOICE: 0, OTHER: 1 });
  });
});

describe('runWithConcurrency', () => {
  it('runs every item with no more than the limit in flight', async () => {
    let inFlight = 0;
    let peak = 0;
    const started: number[] = [];
    await runWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async n => {
      started.push(n);
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise<void>(resolve => setTimeout(resolve, (8 - n) * 2));
      inFlight -= 1;
    });
    expect(started).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(peak).toBe(3);
  });

  it('settles at once with nothing to do', async () => {
    const worker = jest.fn(async () => {});
    await runWithConcurrency([], 3, worker);
    expect(worker).not.toHaveBeenCalled();
  });
});
