import ImageResizer from '@bam.tech/react-native-image-resizer';

/**
 * Shrinks and re-encodes a picture before it is uploaded.
 *
 * A phone camera produces 8–12 MB files that nothing downstream benefits from:
 * these are licences, RCs, insurance and fitness scans, looked at on a screen
 * and never printed. Sending them full size is slow on a patchy office
 * connection — and, more to the point, decoding one at full resolution is what
 * takes a memory-tight phone down with an out-of-memory crash the moment a
 * document is attached. Scaling first removes both problems.
 *
 * Three guarantees, in one place so every upload path gets them:
 *
 *   - **JPEG.** Whatever went in comes out as JPEG.
 *   - **Compressed.** Quality 80, which is visually indistinguishable at these
 *     sizes and a fraction of the bytes.
 *   - **2400 px on the longest edge**, preserving aspect ratio, never upscaled.
 *
 * ## Why this exists when the picker already resizes
 *
 * `react-native-image-picker` does resize and compress, and for a camera or
 * gallery pick it is the better place to do it: the work happens natively
 * before a full-size bitmap is ever handed to JavaScript. But it has two gaps.
 *
 * It will not convert **PNG**. Both platforms branch on the source format and
 * re-encode PNG as PNG — and a PNG encoder ignores the quality setting
 * entirely, so a screenshotted licence is resized and then written back out at
 * full weight. That is a common case: people screenshot documents constantly.
 *
 * And it never sees a file chosen through the **document picker**, which is how
 * a scan already saved on the phone arrives. Those reach the upload untouched
 * at whatever size they happen to be — including the large ones that crash.
 *
 * HEIC needs no special handling: iOS sniffs an unrecognised header and falls
 * through to its JPEG branch, and Android converts HEIC/HEIF explicitly.
 */
const MAX_EDGE = 2400;

/** 0–100 here, unlike the picker's 0–1. */
const QUALITY = 80;

/**
 * Above this, a JPEG is re-encoded even though it is already a JPEG.
 *
 * A picture the picker produced — 2000 px at quality 0.8 — lands comfortably
 * under it, so the common path is never encoded twice and never loses quality
 * for nothing. A raw camera JPEG or a document-picked scan is well over, and
 * that is exactly the file worth shrinking.
 */
const RECOMPRESS_JPEG_OVER_BYTES = 1.5 * 1024 * 1024;

const JPEG_TYPES = new Set(['image/jpeg', 'image/jpg']);

export type UploadableFile = {
  uri: string;
  fileName: string;
  /**
   * Bytes, when the caller knows. Some upload paths only carry a uri and a
   * name — a file chosen through the document picker, for instance — and an
   * unknown size is treated as "possibly large" below.
   */
  fileSize?: number;
  type: string;
};

/** `licence.png` → `licence.jpg`, so the name matches what is actually sent. */
function asJpegName(name: string): string {
  return name.replace(/\.[^./\\]+$/, '') + '.jpg';
}

function needsWork(file: UploadableFile): boolean {
  if (!file.type.toLowerCase().startsWith('image/')) {
    // A PDF is already the smallest useful form of itself, and re-encoding one
    // as a picture would destroy the text.
    return false;
  }
  if (!JPEG_TYPES.has(file.type.toLowerCase())) {
    return true;
  }
  /*
   * An unknown size is treated as too large.
   *
   * The alternative — assuming it is small — is the one that fails badly: a
   * document-picked 9 MB scan would sail through untouched, which is the exact
   * case this function exists for. Being wrong the other way costs one extra
   * encode on a picture that was already small.
   */
  return (file.fileSize ?? Number.POSITIVE_INFINITY) > RECOMPRESS_JPEG_OVER_BYTES;
}

/**
 * Returns the file to upload — converted when it needs to be, untouched
 * otherwise.
 *
 * Never throws. A conversion that fails falls back to the original: the upload
 * is the point, and a larger file that arrives beats a clear failure that does
 * not. This also means the app degrades gracefully if the native resizer is not
 * present in a given build — it simply uploads the original. The server
 * enforces its own 5 MB cap either way.
 */
export async function prepareForUpload<T extends UploadableFile>(
  file: T,
): Promise<T> {
  if (!needsWork(file)) {
    return file;
  }

  try {
    const out = await ImageResizer.createResizedImage(
      file.uri,
      MAX_EDGE,
      MAX_EDGE,
      'JPEG',
      QUALITY,
      0,
      undefined,
      false,
      // `contain` fits inside the box and keeps the ratio; `onlyScaleDown`
      // stops a small picture being blown up to 2400 and gaining nothing but
      // bytes.
      { mode: 'contain', onlyScaleDown: true },
    );

    return {
      ...file,
      uri: out.uri,
      fileName: asJpegName(file.fileName),
      fileSize: out.size,
      type: 'image/jpeg',
    };
  } catch {
    return file;
  }
}
