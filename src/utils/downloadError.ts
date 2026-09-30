/**
 * Why a trip paper (the report, the invoice, the proof of delivery) could not
 * be downloaded — in the server's own words where it gave some.
 *
 * The PDFs are fetched with `responseType: 'arraybuffer'`, so when the API
 * refuses one its JSON error (`{ "message": "Trip not found" }`) arrives as raw
 * bytes too. The shared client reads `message` off an object and finds none,
 * which left the office with a bare "Not Found" — or nothing at all, as React
 * Native often has no status text. The bytes are decoded here, and failing
 * that the status is put into a sentence.
 *
 * Pure: no React, no network. No `TextDecoder` either — it is not a given on
 * every Hermes build this app runs on.
 */

/** Only the head of an error body is worth reading — enough for any message. */
const READ_AT_MOST = 4096;

/* eslint-disable no-bitwise */
/**
 * UTF-8 bytes to text. A malformed or truncated sequence becomes U+FFFD
 * rather than throwing, since what is being read is already a failure.
 */
export function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  const end = bytes.length;
  const cont = (at: number) => at < end && (bytes[at] & 0xc0) === 0x80;
  while (i < end) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if (b0 >= 0xc2 && b0 < 0xe0 && cont(i + 1)) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
      i += 2;
    } else if (b0 >= 0xe0 && b0 < 0xf0 && cont(i + 1) && cont(i + 2)) {
      out += String.fromCharCode(
        ((b0 & 0x0f) << 12) |
          ((bytes[i + 1] & 0x3f) << 6) |
          (bytes[i + 2] & 0x3f),
      );
      i += 3;
    } else if (
      b0 >= 0xf0 &&
      b0 < 0xf5 &&
      cont(i + 1) &&
      cont(i + 2) &&
      cont(i + 3)
    ) {
      out += String.fromCodePoint(
        ((b0 & 0x07) << 18) |
          ((bytes[i + 1] & 0x3f) << 12) |
          ((bytes[i + 2] & 0x3f) << 6) |
          (bytes[i + 3] & 0x3f),
      );
      i += 4;
    } else {
      out += '�';
      i += 1;
    }
  }
  return out;
}
/* eslint-enable no-bitwise */

/** Whatever an error body arrived as, as bytes — or null if it is not binary. */
function bytesOf(payload: unknown): Uint8Array | null {
  // `instanceof` alone misses a buffer made in another realm (a test runner's).
  if (
    payload instanceof ArrayBuffer ||
    Object.prototype.toString.call(payload) === '[object ArrayBuffer]'
  ) {
    const buffer = payload as ArrayBuffer;
    return new Uint8Array(buffer, 0, Math.min(buffer.byteLength, READ_AT_MOST));
  }
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(
      payload.buffer,
      payload.byteOffset,
      Math.min(payload.byteLength, READ_AT_MOST),
    );
  }
  return null;
}

/** A Nest error's `message` — one string, or one per failed rule. */
function messageField(value: unknown): string {
  if (!value || typeof value !== 'object') {
    return '';
  }
  const message = (value as { message?: unknown }).message;
  if (typeof message === 'string') {
    return message.trim();
  }
  if (Array.isArray(message)) {
    return message
      .filter(
        (line): line is string =>
          typeof line === 'string' && line.trim() !== '',
      )
      .join('\n');
  }
  return '';
}

/**
 * What an error body says: the JSON `message` when it is JSON, else a short
 * plain-text body as it stands. An HTML error page (a proxy's 502) says
 * nothing useful and is ignored.
 */
export function messageFromBody(payload: unknown): string {
  const direct = messageField(payload);
  if (direct) {
    return direct;
  }
  const bytes = bytesOf(payload);
  const body = (
    bytes ? utf8Decode(bytes) : typeof payload === 'string' ? payload : ''
  )
    .replace(/^﻿/, '')
    .trim();
  if (!body) {
    return '';
  }
  if (body.startsWith('{') || body.startsWith('[')) {
    try {
      return messageField(JSON.parse(body));
    } catch {
      return '';
    }
  }
  if (body.startsWith('<') || body.length > 240) {
    return '';
  }
  return body;
}

/** Whether downloaded bytes are a PDF at all (`%PDF-`), not an error page. */
export function isPdfBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

/** Axios's own wording, which says nothing a person can act on. */
const GENERIC =
  /^(request failed with status code \d+|network error|not found|internal server error|bad gateway|forbidden|unauthorized|)$/i;

/**
 * One sentence for the office, `what` naming the paper ("proof of delivery").
 *
 * The server's message wins; then what the status means; then whatever the
 * client said (a timeout, no connection).
 */
export function downloadErrorMessage(error: unknown, what: string): string {
  const failure = (error ?? {}) as {
    status?: unknown;
    payload?: unknown;
    message?: unknown;
  };
  const said = messageFromBody(failure.payload);
  if (said) {
    return said;
  }
  const status = typeof failure.status === 'number' ? failure.status : 0;
  const message =
    typeof failure.message === 'string' ? failure.message.trim() : '';
  if (status === 401) {
    return 'Your session has ended. Sign in again, then download it.';
  }
  if (status === 403) {
    return `This account is not allowed to download the ${what}.`;
  }
  if (status === 404) {
    return `The ${what} for this trip could not be found.`;
  }
  if (status === 408 || /timed? ?out/i.test(message)) {
    return `The ${what} took too long to prepare. Check your signal and try again.`;
  }
  if (status >= 500) {
    return `The server could not prepare the ${what}. Try again in a minute.`;
  }
  if (message && !GENERIC.test(message)) {
    return message;
  }
  return status
    ? `The ${what} could not be downloaded (error ${status}). Try again.`
    : `The ${what} could not be downloaded. Check your signal and try again.`;
}
