import type { IconName } from '@components/common/Icon';
import type { PickedImage, PickOptions } from '@hooks/useImagePicker';

/**
 * The pickup paperwork the office photographs in Start Pickup — the rules
 * only, kept apart from the screen so they can be tested without a device.
 */

/** The three papers a load travels with, as the API's document `kind`. */
export type PickupDocKind = 'EWAY' | 'WAYBILL' | 'INVOICE';

/** What a staged photo is filed as: one of the papers, or a loading photo. */
export type StagedKind = PickupDocKind | 'OTHER';

export type PickupDocType = {
  kind: PickupDocKind;
  label: string;
  help: string;
  icon: IconName;
  /**
   * The kinds that already count as this paper when they are on file. The
   * driver app and the web still file the lorry receipt as its own `LR`, and
   * that is the same paper as a way bill here.
   */
  onFileKinds: readonly string[];
};

export const PICKUP_DOC_TYPES: readonly PickupDocType[] = [
  {
    kind: 'EWAY',
    label: 'E-way bill',
    help: 'Required for most consignments above the GST value threshold — photograph every page.',
    icon: 'scroll-text',
    onFileKinds: ['EWAY'],
  },
  {
    kind: 'WAYBILL',
    label: 'Way bill / LR',
    help: 'The lorry receipt issued for this load.',
    icon: 'file-text',
    onFileKinds: ['WAYBILL', 'LR'],
  },
  {
    kind: 'INVOICE',
    label: 'Invoice',
    help: "The consignor's tax invoice for the goods.",
    icon: 'receipt',
    onFileKinds: ['INVOICE'],
  },
];

/**
 * Photos one pickup may add across the three papers. Papers already on file
 * do not count against it, and neither do loading photos.
 */
export const PICKUP_PHOTO_LIMIT = 20;

/** The server's `MAX_UPLOAD_BYTES`: `POST /uploads` refuses anything larger. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/** Uploads in flight at once — overlaps the round trips without choking a weak uplink. */
export const UPLOAD_CONCURRENCY = 3;

/**
 * What the picker is asked for. A paper is read on screen, not printed: a
 * 1600px long edge keeps every line legible and brings a 12 MP phone photo
 * down to a few hundred KB, well inside the server's 5 MB.
 */
export const PICKUP_PHOTO_OPTIONS: PickOptions = {
  maxWidth: 1600,
  maxHeight: 1600,
  quality: 0.8,
};

export type StagedStatus = 'ready' | 'uploading' | 'done' | 'failed';

/** A picked photo waiting in the step, and how far its upload has got. */
export type StagedPhoto = {
  id: string;
  kind: StagedKind;
  file: PickedImage;
  status: StagedStatus;
  /** Given on the first send and kept, so a retry files it under the same name. */
  name?: string;
  /** Set once the bytes are stored, so a retry after a failed attach does not resend them. */
  stored?: { url: string; size: number };
};

/** Name used in the filed document's name — no slash, it may become a filename. */
const FILE_LABEL: Record<StagedKind, string> = {
  EWAY: 'E-way bill',
  WAYBILL: 'Way bill',
  INVOICE: 'Invoice',
  OTHER: 'Loading photo',
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Everything on file for the trip, counted by the paper it answers. */
export function countOnFile(
  documents: ReadonlyArray<{ kind?: unknown }>,
): Record<StagedKind, number> {
  const counts: Record<StagedKind, number> = {
    EWAY: 0,
    WAYBILL: 0,
    INVOICE: 0,
    OTHER: 0,
  };
  for (const doc of documents) {
    const kind = String(doc.kind ?? '');
    const type = PICKUP_DOC_TYPES.find(t => t.onFileKinds.includes(kind));
    if (type) {
      counts[type.kind] += 1;
    } else if (kind === 'OTHER') {
      counts.OTHER += 1;
    }
  }
  return counts;
}

/**
 * Splits a fresh pick into what the step takes. Files over the server's limit
 * go first, so one of them never takes a slot; the rest fill what room is
 * left, in the order they were picked.
 */
export function admitPhotos<T extends { fileSize: number }>(
  picked: readonly T[],
  room: number,
  maxBytes = MAX_PHOTO_BYTES,
): { admitted: T[]; oversize: number; overLimit: number } {
  const fitting = picked.filter(p => !(p.fileSize > maxBytes));
  const admitted = fitting.slice(0, Math.max(0, room));
  return {
    admitted,
    oversize: picked.length - fitting.length,
    overLimit: fitting.length - admitted.length,
  };
}

/** Says what a pick left out, or nothing when everything went in. */
export function admitNotice(
  result: { oversize: number; overLimit: number },
  limit = PICKUP_PHOTO_LIMIT,
): string {
  const parts: string[] = [];
  if (result.overLimit > 0) {
    parts.push(
      `${result.overLimit} ${plural(
        result.overLimit,
        "photo wasn't",
        "photos weren't",
      )} added — the limit is ${limit} photos per pickup.`,
    );
  }
  if (result.oversize > 0) {
    parts.push(
      `${result.oversize} ${plural(
        result.oversize,
        'photo was',
        'photos were',
      )} over 5 MB and ${plural(result.oversize, "wasn't", "weren't")} added.`,
    );
  }
  return parts.join(' ');
}

/** `jpg` for the picker's JPEG output, else the file's own extension. */
export function fileExtension(file: {
  fileName: string;
  type: string;
}): string {
  const fromName = /\.([a-z0-9]{2,5})$/i.exec(file.fileName ?? '')?.[1];
  const fromType = /^image\/([a-z0-9]+)$/i.exec(file.type ?? '')?.[1];
  const ext = (fromName ?? fromType ?? 'jpg').toLowerCase();
  return ext === 'jpeg' ? 'jpg' : ext;
}

/** `E-way bill 1 · SMT154.jpg` — what the office reads in the trip's documents. */
export function photoName(
  kind: StagedKind,
  n: number,
  reference: string,
  file: { fileName: string; type: string },
): string {
  const base = `${FILE_LABEL[kind]} ${n}`;
  return `${reference ? `${base} · ${reference}` : base}.${fileExtension(
    file,
  )}`;
}

/**
 * Names every photo not named yet, numbering on from the highest number
 * already taken for its paper — what is on file, and what this session has
 * named before — so a trip never carries two "E-way bill 1"s.
 */
export function nameNewPhotos<T extends StagedPhoto>(
  items: readonly T[],
  taken: Record<StagedKind, number>,
  reference: string,
): { items: T[]; taken: Record<StagedKind, number> } {
  const next = { ...taken };
  const named = items.map(item => {
    if (item.name) {
      return item;
    }
    next[item.kind] += 1;
    return {
      ...item,
      name: photoName(item.kind, next[item.kind], reference, item.file),
    };
  });
  return { items: named, taken: next };
}

/**
 * Runs `worker` over `items` with at most `limit` in flight, starting them in
 * order. The worker is expected to handle its own failures: one that throws
 * rejects the whole run while the other lanes carry on.
 */
export async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await worker(item);
    }
  };
  const lanes = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: lanes }, lane));
}
