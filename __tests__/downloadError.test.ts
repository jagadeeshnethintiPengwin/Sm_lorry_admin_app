/**
 * The trip PDFs download as bytes, so a refusal arrives as bytes too — the
 * office is shown the server's own sentence, not "Not Found".
 */
import {
  downloadErrorMessage,
  isPdfBytes,
  messageFromBody,
  utf8Decode,
} from '../src/utils/downloadError';

/* eslint-disable no-bitwise -- UTF-8 encoding is bit arithmetic */
/** A string as UTF-8 bytes, built in this realm (no TextEncoder needed). */
function bytes(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(
        0xe0 | (cp >> 12),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return new Uint8Array(out);
}
/* eslint-enable no-bitwise */

const bufferOf = (text: string): ArrayBuffer => {
  const b = bytes(text);
  return b.buffer.slice(
    b.byteOffset,
    b.byteOffset + b.byteLength,
  ) as ArrayBuffer;
};

describe('utf8Decode', () => {
  it('reads ASCII, accents, the rupee sign and emoji', () => {
    expect(utf8Decode(bytes('Trip not found'))).toBe('Trip not found');
    expect(utf8Decode(bytes('Café — ₹1,200 “POD” 🚚'))).toBe(
      'Café — ₹1,200 “POD” 🚚',
    );
  });

  it('marks a broken sequence instead of throwing', () => {
    expect(utf8Decode(new Uint8Array([0x41, 0xe2, 0x82]))).toBe('A��');
    expect(utf8Decode(new Uint8Array([0xff, 0x42]))).toBe('�B');
  });
});

describe('messageFromBody', () => {
  it('decodes a Nest error that arrived as an ArrayBuffer', () => {
    const body = bufferOf(
      '{"statusCode":404,"message":"Trip TR-9 not found","error":"Not Found"}',
    );
    expect(messageFromBody(body)).toBe('Trip TR-9 not found');
  });

  it('joins a validation error’s messages', () => {
    expect(
      messageFromBody(
        bytes('{"message":["kind must be one of","id is required"]}'),
      ),
    ).toBe('kind must be one of\nid is required');
  });

  it('reads an already-parsed object or a short plain-text body', () => {
    expect(messageFromBody({ message: 'No delivery yet' })).toBe(
      'No delivery yet',
    );
    expect(messageFromBody(bufferOf('Service unavailable'))).toBe(
      'Service unavailable',
    );
  });

  it('ignores an HTML error page, junk JSON and nothing at all', () => {
    expect(
      messageFromBody(bufferOf('<html><body>502 Bad Gateway</body></html>')),
    ).toBe('');
    expect(messageFromBody(bufferOf('{"message":'))).toBe('');
    expect(messageFromBody(bufferOf('{"statusCode":500}'))).toBe('');
    expect(messageFromBody(undefined)).toBe('');
    expect(messageFromBody(new ArrayBuffer(0))).toBe('');
  });
});

describe('isPdfBytes', () => {
  it('knows a PDF by its header', () => {
    expect(isPdfBytes(bytes('%PDF-1.7\n…'))).toBe(true);
    expect(isPdfBytes(bytes('{"message":"x"}'))).toBe(false);
    expect(isPdfBytes(new Uint8Array(0))).toBe(false);
  });
});

describe('downloadErrorMessage', () => {
  const apiError = (status: number, payload?: unknown, message = '') => ({
    name: 'ApiError',
    status,
    payload,
    message,
  });

  it('says what the server said', () => {
    expect(
      downloadErrorMessage(
        apiError(404, bufferOf('{"message":"Trip not found"}'), 'Not Found'),
        'proof of delivery',
      ),
    ).toBe('Trip not found');
  });

  it('puts a bare status into a sentence', () => {
    expect(
      downloadErrorMessage(
        apiError(404, new ArrayBuffer(0), 'Not Found'),
        'proof of delivery',
      ),
    ).toBe('The proof of delivery for this trip could not be found.');
    expect(
      downloadErrorMessage(apiError(502, bufferOf('<html/>'), ''), 'invoice'),
    ).toBe('The server could not prepare the invoice. Try again in a minute.');
    expect(downloadErrorMessage(apiError(403), 'trip report')).toBe(
      'This account is not allowed to download the trip report.',
    );
    expect(downloadErrorMessage(apiError(401), 'trip report')).toMatch(
      /Sign in again/,
    );
    expect(downloadErrorMessage(apiError(418, undefined, ''), 'invoice')).toBe(
      'The invoice could not be downloaded (error 418). Try again.',
    );
  });

  it('keeps the client’s own sentence for a timeout or no connection', () => {
    expect(
      downloadErrorMessage(
        apiError(408, undefined, 'Request timed out'),
        'proof of delivery',
      ),
    ).toMatch(/took too long/);
    expect(
      downloadErrorMessage(
        apiError(
          0,
          undefined,
          'No connection. Check your network and try again.',
        ),
        'invoice',
      ),
    ).toBe('No connection. Check your network and try again.');
  });

  it('copes with anything thrown', () => {
    expect(downloadErrorMessage(undefined, 'invoice')).toBe(
      'The invoice could not be downloaded. Check your signal and try again.',
    );
    expect(
      downloadErrorMessage(
        new Error('Request failed with status code 500'),
        'invoice',
      ),
    ).toBe(
      'The invoice could not be downloaded. Check your signal and try again.',
    );
  });
});
