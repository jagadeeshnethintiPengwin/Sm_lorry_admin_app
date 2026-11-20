/**
 * Filing a scan against one of a driver's or a truck's papers, from the
 * office's phone.
 *
 * The driver and vehicle profiles both offer "Upload" on a paper that has no
 * scan and "Replace" on one that has, through the same sheet. Everything that
 * sheet decides — which papers a profile should have, what a side is called,
 * whether a picked file can go up at all, which fields the form needs and what
 * is actually sent — lives here, so the two screens cannot drift apart and the
 * rules can be tested without a phone.
 *
 * The server stays the authority (`POST /uploads`, then the paper's own
 * upsert-by-kind route). These checks only let the sheet say "no" first, in
 * words the office can act on, before a 5 MB file has crawled up a patchy
 * connection only to be refused.
 *
 * Pure: no React, no clock of its own. Anything that depends on "today" takes
 * `now`, so the tests can pin it.
 */
import {
  canonicalKind,
  carriesExpiry,
  checkDocumentDates,
  documentLabel,
  formatDate,
  isExpired,
  toDateInput,
  type DateLike,
} from './documentDates';

/** Whose paper it is — which decides the route and the kinds on offer. */
export type DocumentOwner = 'driver' | 'vehicle';

/** The two faces of a card. Most papers only have a front. */
export type DocumentSide = 'front' | 'back';

/* ------------------------------------------------------------------ files */

/** The server's cap (`MAX_UPLOAD_BYTES` in the backend's uploads service). */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** The line under the source options — what the server will take. */
export const UPLOAD_HINT = 'JPG, PNG, HEIC, WEBP or PDF · max 5 MB';

/**
 * How a photo of a paper is taken or picked.
 *
 * The picker resizes and re-encodes natively, before a full-size bitmap ever
 * reaches JavaScript: a 2000 px JPEG of a licence is sharp enough to read every
 * digit and lands around a megabyte, comfortably inside the 5 MB cap that a raw
 * 12 MP camera frame would blow straight through.
 */
export const DOCUMENT_PHOTO_OPTIONS = {
  maxWidth: 2000,
  maxHeight: 2000,
  quality: 0.8,
} as const;

/** The types `POST /uploads` stores, by the MIME type it is told. */
const ALLOWED_TYPES: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/webp',
  'application/pdf',
]);

const TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
  heif: 'image/heif',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

/** The shape both pickers hand over (`PickedImage` in `useImagePicker`). */
export type PickedFile = {
  uri: string;
  fileName: string;
  /** Bytes; 0 when the picker could not tell. */
  fileSize: number;
  type: string;
};

const extensionOf = (name: string | null | undefined): string => {
  const match = /\.([a-z0-9]+)$/i.exec(String(name ?? '').trim());
  return match ? match[1].toLowerCase() : '';
};

/**
 * The MIME type to declare for a file.
 *
 * The server names the stored file from the type it is *told*, so a wrong one
 * is not harmless: an image the document picker could not type used to be
 * declared `application/pdf` and stored as a `.pdf` nothing could open.
 * `image/jpg` is the same thing as `image/jpeg`; a missing or generic type is
 * read off the file's extension instead.
 */
export function mimeOf(file: {
  type?: string | null;
  fileName?: string | null;
}): string {
  const declared = String(file.type ?? '').trim().toLowerCase();
  if (declared === 'image/jpg' || declared === 'image/pjpeg') {
    return 'image/jpeg';
  }
  if (declared && declared !== 'application/octet-stream' && declared.includes('/')) {
    return declared;
  }
  return TYPE_BY_EXTENSION[extensionOf(file.fileName)] ?? 'application/octet-stream';
}

/** Whether a declared type is a PDF rather than a picture. */
export const isPdfType = (type: string | null | undefined): boolean =>
  String(type ?? '').toLowerCase() === 'application/pdf';

/** `842 KB` / `1.2 MB`. */
export const readableSize = (bytes: number): string => {
  if (!bytes || bytes < 0) {
    return '';
  }
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export type FileRefusal = { ok: false; title: string; message: string };
export type FileCheck =
  | { ok: true; file: PickedFile; isPdf: boolean }
  | FileRefusal;

/**
 * Whether a picked file can go up, and the file as it should be sent.
 *
 * Refused here, before any bytes move: a type the server does not store (a
 * Word file, a Google Doc, a HEIF that is not HEIC) and anything over 5 MB. An
 * unknown size (0) is let through — the server enforces its own cap and says so.
 */
export function checkUploadFile(picked: PickedFile): FileCheck {
  const type = mimeOf({ type: picked.type, fileName: picked.fileName });
  if (!ALLOWED_TYPES.has(type)) {
    return {
      ok: false,
      title: 'That file type can’t be uploaded',
      message:
        'Use a photo (JPG, PNG, HEIC or WEBP) or a PDF. Taking a photo of the paper always works.',
    };
  }
  const pdf = isPdfType(type);
  if (picked.fileSize > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      title: `That file is ${readableSize(picked.fileSize)} — the limit is 5 MB`,
      message: pdf
        ? 'Save a smaller copy of the PDF, or take a photo of the paper instead — photos are compressed automatically.'
        : 'Take a photo with the camera or pick it from the gallery instead — photos are compressed automatically.',
    };
  }
  /*
   * A name the server never sees (it names files itself) but the preview
   * does, so it is given one that matches what is being sent.
   */
  const fallbackName = pdf ? 'document.pdf' : 'photo.jpg';
  return {
    ok: true,
    isPdf: pdf,
    file: {
      uri: picked.uri,
      fileName: picked.fileName?.trim() || fallbackName,
      fileSize: picked.fileSize > 0 ? picked.fileSize : 0,
      type,
    },
  };
}

/**
 * The server's refusal of an upload or a save, in words the office can use.
 *
 * Multer answers an over-size body with a bare 413 "File too large"; the rest
 * of the API already writes its sentences for people and is shown as written.
 */
export function uploadFailureMessage(error: unknown): string {
  const status = (error as { status?: number } | null)?.status;
  if (status === 413) {
    return 'That file is over the 5 MB limit. Take a photo instead — photos are compressed automatically.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'The document could not be uploaded. Check your connection and try again.';
}

/* ------------------------------------------------------------ the papers */

type PaperSpec = {
  title: string;
  numberLabel: string;
  numberPlaceholder: string;
  /** Printed on both faces, each filed as its own record. */
  twoSided: boolean;
  /** The back is accepted but not expected (a PAN card's reverse). */
  backOptional?: boolean;
  /**
   * The whole paper is accepted but not expected — a driver's PAN card. Its
   * empty slot is still listed, marked optional, so it can be uploaded.
   */
  optional?: boolean;
};

/**
 * The papers the office files, named as the profiles name them.
 *
 * A driver's personal papers and a truck's never share a kind, so one table
 * serves both screens.
 */
const PAPERS: Record<string, PaperSpec> = {
  DL: {
    title: 'Driving License',
    numberLabel: 'Licence number',
    numberPlaceholder: 'e.g. AP0420190012345',
    twoSided: true,
  },
  AADHAAR: {
    title: 'Aadhaar',
    numberLabel: 'Aadhaar number',
    numberPlaceholder: 'e.g. 1234 5678 9012',
    twoSided: true,
  },
  PAN: {
    title: 'PAN Card',
    numberLabel: 'PAN number',
    numberPlaceholder: 'e.g. ABCDE1234F',
    twoSided: true,
    backOptional: true,
    // A driver without one is not short of a paper.
    optional: true,
  },
  RC: {
    title: 'RC Book',
    numberLabel: 'RC number',
    numberPlaceholder: 'e.g. TS0987654321',
    twoSided: true,
  },
  INS: {
    title: 'Insurance',
    numberLabel: 'Policy number',
    numberPlaceholder: 'e.g. 1234567890',
    twoSided: false,
  },
  FIT: {
    title: 'Fitness Certificate',
    numberLabel: 'Certificate number',
    numberPlaceholder: 'e.g. FC-1234567',
    twoSided: false,
  },
  PUC: {
    title: 'PUC Certificate',
    numberLabel: 'Certificate number',
    numberPlaceholder: 'e.g. PUC-1234567',
    twoSided: false,
  },
};

/**
 * Every slot a profile should show, in the order it shows them — the front of
 * each paper followed by its back.
 *
 * The driver's own papers only: an RC or a policy sent through the driver's
 * route is filed against their *truck*, which is the vehicle profile's job.
 */
export const DRIVER_SLOT_KINDS: readonly string[] = [
  'DL',
  'DL_BACK',
  'AADHAAR',
  'AADHAAR_BACK',
  'PAN',
  'PAN_BACK',
];

export const VEHICLE_SLOT_KINDS: readonly string[] = [
  'RC',
  'RC_BACK',
  'INS',
  'FIT',
  'PUC',
];

const slotKindsOf = (owner: DocumentOwner): readonly string[] =>
  owner === 'driver' ? DRIVER_SLOT_KINDS : VEHICLE_SLOT_KINDS;

/**
 * The kind a paper is filed under.
 *
 * Upper-cased, with the legacy `LICENCE` rows (and their backs) read as the
 * `DL` the routes accept — the driver route refuses `LICENCE` as an unknown
 * kind, so a replacement has to be filed as the licence it is.
 */
export const uploadKindOf = (kind: string | null | undefined): string => {
  const upper = String(kind ?? '').trim().toUpperCase();
  return canonicalKind(upper.replace(/^LICENCE(?=_BACK$|$)/, 'DL'));
};

/** One slot on a profile: a side of a paper, filed as its own record. */
export type DocumentSlot = {
  /** What it is filed under — `DL`, `DL_BACK`, `RC_BACK`. */
  kind: string;
  /** The paper — `DL`. */
  base: string;
  side: DocumentSide;
  /** `Driving License`. */
  title: string;
  /** `Driving License (back)` — how the list names this side. */
  fullTitle: string;
  /** `Front side` / `Back side`. */
  sideLabel: string;
  twoSided: boolean;
  /** Offered but not expected — only shown once its front is on file. */
  optional: boolean;
  /** The front of a paper that runs out: DL, RC, INS, FIT, PUC. */
  expiring: boolean;
  /**
   * Whether the sheet asks for the number and dates. Only the front carries
   * them — the back of a card shares the front's, and a photo has none.
   */
  hasDetails: boolean;
  numberLabel: string;
  numberPlaceholder: string;
};

const titleCase = (words: string): string =>
  words
    .toLowerCase()
    .split(/[\s_]+/)
    .filter(Boolean)
    .map(word => word[0].toUpperCase() + word.slice(1))
    .join(' ');

/** The slot a kind fills — named, sided and with the fields it needs. */
export function slotOf(kind: string | null | undefined): DocumentSlot {
  const upper = uploadKindOf(kind);
  const back = upper.endsWith('_BACK');
  const base = back ? upper.slice(0, -'_BACK'.length) : upper;
  const paper = PAPERS[base];
  const title = paper?.title ?? (titleCase(base) || 'Document');
  const photo = base.startsWith('PHOTO');
  return {
    kind: upper,
    base,
    side: back ? 'back' : 'front',
    title,
    fullTitle: back ? `${title} (back)` : title,
    sideLabel: back ? 'Back side' : 'Front side',
    twoSided: Boolean(paper?.twoSided) || back,
    optional:
      Boolean(paper?.optional) || (back && Boolean(paper?.backOptional)),
    expiring: !back && carriesExpiry(base),
    hasDetails: !back && !photo,
    numberLabel: paper?.numberLabel ?? 'Document number',
    numberPlaceholder: paper?.numberPlaceholder ?? '',
  };
}

/**
 * Whether the office may file this kind through this owner's route.
 *
 * The driver route files anything it recognises, but sends a truck's papers to
 * the truck — so the driver profile offers only the driver's own. The vehicle
 * route files any kind against the truck it names.
 */
export function canUploadKind(
  owner: DocumentOwner,
  kind: string | null | undefined,
): boolean {
  const slot = slotOf(kind);
  if (!slot.base) {
    return false;
  }
  return owner === 'driver'
    ? ['DL', 'AADHAAR', 'PAN'].includes(slot.base)
    : true;
}

/** Where a kind sits in the profile's list; unknown kinds go after the rest. */
export function slotOrder(owner: DocumentOwner, kind: string | null | undefined): number {
  const index = slotKindsOf(owner).indexOf(uploadKindOf(kind));
  return index === -1 ? slotKindsOf(owner).length : index;
}

/**
 * The slots a profile should show that have no record on file yet — "Upload"
 * rows, so the office can add a paper that was never filed.
 *
 * A record with no scan is not missing (it has its own row, offering Upload).
 * An optional back is only offered once its front is on file: a "PAN (back)"
 * row under a driver with no PAN at all is noise.
 */
export function missingSlots(
  owner: DocumentOwner,
  documents: ReadonlyArray<{ kind?: string | null }> | null | undefined,
): DocumentSlot[] {
  const onFile = new Set(
    (documents ?? []).map(row => uploadKindOf(row?.kind)).filter(Boolean),
  );
  return slotKindsOf(owner)
    .map(slotOf)
    .filter(slot => !onFile.has(slot.kind))
    .filter(
      slot => slot.side !== 'back' || !slot.optional || onFile.has(slot.base),
    );
}

/* -------------------------------------------------------------- the form */

/** What is on file for the paper being replaced — the form starts from it. */
export type OnFile = {
  number?: string | null;
  issuedAt?: DateLike;
  expiresAt?: DateLike;
};

/** The sheet's fields, as `YYYY-MM-DD` strings and the typed number. */
export type UploadForm = {
  number: string;
  issuedAt: string;
  expiresAt: string;
};

export type UploadFormErrors = {
  number?: string;
  issuedAt?: string;
  expiresAt?: string;
};

/**
 * The form, prefilled from what is on file.
 *
 * An expiry that has already passed is *not* carried over: a scan being
 * replaced on an expired paper is almost always the renewal, and a prefilled
 * lapsed date would ride along unnoticed and leave the new paper blocked from
 * approval. The field starts empty and the sheet says why (`expiredOnFile`).
 */
export function initialUploadForm(
  slot: DocumentSlot,
  onFile: OnFile,
  now: Date = new Date(),
): UploadForm {
  if (!slot.hasDetails) {
    return { number: '', issuedAt: '', expiresAt: '' };
  }
  const expiry =
    slot.expiring && onFile.expiresAt && !isExpired(onFile.expiresAt, now)
      ? toDateInput(onFile.expiresAt)
      : '';
  return {
    number: String(onFile.number ?? '').trim(),
    issuedAt: toDateInput(onFile.issuedAt),
    expiresAt: expiry,
  };
}

/** `12 Mar 2026` when the paper on file has run out, otherwise null. */
export function expiredOnFile(
  slot: DocumentSlot,
  onFile: OnFile,
  now: Date = new Date(),
): string | null {
  return slot.expiring && isExpired(onFile.expiresAt, now)
    ? formatDate(onFile.expiresAt)
    : null;
}

/** The number lengths each route accepts (its DTO's `@Length`). */
const NUMBER_LIMITS: Record<DocumentOwner, { min: number; max: number }> = {
  driver: { min: 3, max: 40 },
  vehicle: { min: 3, max: 60 },
};

/**
 * What stops the form being sent, per field.
 *
 * The number is optional (a scan can be replaced without retyping it) but must
 * look like one when given. The dates follow the server's rules — issued no
 * later than today, expiring after the issue — and a paper that runs out needs
 * a valid-till date whenever nothing valid is on file: a new scan with no
 * expiry reads "No expiry date" and a lapsed one cannot be approved.
 */
export function validateUploadForm(
  owner: DocumentOwner,
  slot: DocumentSlot,
  form: UploadForm,
  onFile: OnFile,
  now: Date = new Date(),
): UploadFormErrors {
  if (!slot.hasDetails) {
    return {};
  }
  const errors: UploadFormErrors = {};

  const number = form.number.trim();
  const limits = NUMBER_LIMITS[owner];
  if (number && number.length < limits.min) {
    errors.number = `Enter the full ${slot.numberLabel.toLowerCase()}.`;
  } else if (number.length > limits.max) {
    errors.number = `A ${slot.numberLabel.toLowerCase()} is at most ${limits.max} characters.`;
  }

  const dates = checkDocumentDates(
    {
      issuedAt: form.issuedAt || undefined,
      expiresAt: slot.expiring ? form.expiresAt || undefined : undefined,
    },
    now,
  );
  if (dates.issuedAt) {
    errors.issuedAt = dates.issuedAt;
  }
  if (dates.expiresAt) {
    errors.expiresAt = dates.expiresAt;
  }

  const validOnFile =
    Boolean(onFile.expiresAt) && !isExpired(onFile.expiresAt, now);
  if (slot.expiring && !form.expiresAt && !validOnFile) {
    errors.expiresAt = `Enter the valid-till date printed on the ${documentLabel(slot.base)}.`;
  }
  return errors;
}

/** Whether the chosen expiry has already passed — worth a word, not a block. */
export function expiryInPast(
  slot: DocumentSlot,
  form: UploadForm,
  now: Date = new Date(),
): boolean {
  return slot.expiring && Boolean(form.expiresAt) && isExpired(form.expiresAt, now);
}

/** The body for `POST …/documents` — upsert by kind. */
export type UploadBody = {
  kind: string;
  fileUrl: string;
  number?: string;
  issuedAt?: string;
  expiresAt?: string;
};

/**
 * What is sent: the kind, the new scan, and only the fields that changed.
 *
 * An untouched number is left out on purpose. The server keeps what is on
 * file for anything a request does not carry, and a number or date resent
 * unchanged would be one more thing that could collide with a concurrent edit.
 * The scan itself always changes, which is what sends the paper back to
 * PENDING for the office to approve.
 */
export function buildUploadBody(
  slot: DocumentSlot,
  form: UploadForm,
  onFile: OnFile,
  fileUrl: string,
): UploadBody {
  const body: UploadBody = { kind: slot.kind, fileUrl };
  if (!slot.hasDetails) {
    return body;
  }
  const number = form.number.trim();
  if (number && number !== String(onFile.number ?? '').trim()) {
    body.number = number;
  }
  if (form.issuedAt && form.issuedAt !== toDateInput(onFile.issuedAt)) {
    body.issuedAt = form.issuedAt;
  }
  if (
    slot.expiring &&
    form.expiresAt &&
    form.expiresAt !== toDateInput(onFile.expiresAt)
  ) {
    body.expiresAt = form.expiresAt;
  }
  return body;
}

/** The confirmation once it is filed. */
export function uploadedMessage(slot: DocumentSlot, replaced: boolean): string {
  return `${slot.fullTitle} ${replaced ? 'replaced' : 'uploaded'} — pending your review.`;
}

/* --------------------------------------------- Upload Document, as an edit */

/** What the Upload Document screen read back for the paper it is editing. */
export type PaperOnFile = OnFile & {
  /** The stored scan's path, when one is on file. */
  fileUrl?: string | null;
};

/** What the screen's form holds when Save is pressed. */
export type PaperEdit = {
  number: string;
  /** `YYYY-MM-DD`, or '' for untouched. */
  issuedAt: string;
  expiresAt: string;
  /** A scan picked and uploaded on this visit — not the one already on file. */
  newFileUrl?: string | null;
};

export type PaperEditPlan = {
  /** Per field, why Save is refused; empty when it can go. */
  errors: { front?: string; issuedAt?: string; expiresAt?: string };
  /** Only what changed — empty when nothing did. */
  patch: { fileUrl?: string; number?: string; issuedAt?: string; expiresAt?: string };
};

/**
 * What Upload Document sends, and what stops it — the web viewer's "Edit
 * number & dates" and its upload dialog in one (`components/profile.tsx`,
 * `components/DocUpload.tsx`).
 *
 * The screen used to demand a front scan, a number and an expiry on every
 * save, and re-sent all three — so a date misread off the RC could not be
 * corrected without photographing the card again, and every correction
 * re-sent the number, which the server reads as a content change and sends an
 * approved paper back to PENDING. Now, as on the web:
 *
 *  - a scan is needed only for a paper with nothing on it at all — a paper
 *    whose details are on file (or are being typed) can be corrected alone;
 *  - the number is optional, and sent only when it differs from the one on
 *    file — so fixing a date keeps the approval;
 *  - a date is sent only when it moved, and checked (the server's two rules,
 *    in its words) only then, so odd dates already on record never hold up an
 *    unrelated fix;
 *  - an expiring paper still needs a valid-till date when none is on file —
 *    an approved paper with no expiry could never warn anyone.
 *
 * A cleared box is not a way to erase a value (neither route can null one),
 * so it is left out rather than sent.
 */
export function paperEditPlan(
  kind: string,
  onFile: PaperOnFile,
  edit: PaperEdit,
  now: Date = new Date(),
): PaperEditPlan {
  const errors: PaperEditPlan['errors'] = {};
  const patch: PaperEditPlan['patch'] = {};

  const storedNumber = String(onFile.number ?? '').trim();
  const storedIssued = toDateInput(onFile.issuedAt);
  const storedExpiry = toDateInput(onFile.expiresAt);
  const number = edit.number.trim();
  const expiring = carriesExpiry(kind);

  const anythingOnPaper =
    Boolean(onFile.fileUrl) ||
    Boolean(edit.newFileUrl) ||
    Boolean(storedNumber || storedIssued || storedExpiry) ||
    Boolean(number || edit.issuedAt || edit.expiresAt);
  if (!anythingOnPaper) {
    errors.front = 'Attach the front of the document, or enter its details.';
  }

  const datesMoved =
    (edit.issuedAt !== '' && edit.issuedAt !== storedIssued) ||
    (edit.expiresAt !== '' && edit.expiresAt !== storedExpiry);
  if (datesMoved) {
    const found = checkDocumentDates(
      {
        issuedAt: edit.issuedAt || storedIssued || undefined,
        expiresAt: edit.expiresAt || storedExpiry || undefined,
      },
      now,
    );
    if (found.issuedAt) {
      errors.issuedAt = found.issuedAt;
    }
    if (found.expiresAt) {
      errors.expiresAt = found.expiresAt;
    }
  }
  if (expiring && !storedExpiry && !edit.expiresAt && !errors.front) {
    errors.expiresAt = 'Choose the expiry date.';
  }

  if (edit.newFileUrl) {
    patch.fileUrl = edit.newFileUrl;
  }
  if (number && number !== storedNumber) {
    patch.number = number;
  }
  if (edit.issuedAt && edit.issuedAt !== storedIssued) {
    patch.issuedAt = edit.issuedAt;
  }
  if (edit.expiresAt && edit.expiresAt !== storedExpiry) {
    patch.expiresAt = edit.expiresAt;
  }
  return { errors, patch };
}
