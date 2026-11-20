/**
 * How a typed search is matched against a vehicle number, a driver's name and
 * a mobile number — one set of rules for every search box that finds a lorry
 * or a driver, so "6165", "ap31 te-6165" and "AP31TE6165" all find the same
 * lorry, and "98480" or "+91 98480" find the same driver.
 *
 * Pure — the web panel's `src/lib/search-normalise.ts`, rule for rule.
 */

/** `AP 31 TE-6165` → `AP31TE6165`: upper case, letters A–Z and digits 0–9 only. */
export function squash(text: string | null | undefined): string {
  return (text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** A mobile number needs at least this many digits typed before it is searched. */
export const MOBILE_MIN_DIGITS = 4;

/**
 * A mobile number's own ten digits: `+91 98480 12345`, `919848012345` and
 * `09848012345` are all `9848012345`. Anything shorter is just its digits.
 */
export function mobileDigits(text: string | null | undefined): string {
  const raw = (text ?? '').trim();
  const digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+91') || (digits.length === 12 && digits.startsWith('91'))) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

/** Whether what was typed is a number (digits, spaces, `+`, `-`, brackets) rather than words. */
function looksLikeNumber(query: string): boolean {
  return /^[\d\s+()-]+$/.test(query.trim());
}

/** Any part of the vehicle number — spaces, hyphens and case ignored ("6165" finds AP31TE6165). */
export function plateMatches(plate: string | null | undefined, query: string): boolean {
  const q = squash(query);
  return q.length > 0 && squash(plate).includes(q);
}

/** The plates that start with what was typed come before those that merely contain it. */
export function plateStartsWith(plate: string | null | undefined, query: string): boolean {
  const q = squash(query);
  return q.length > 0 && squash(plate).startsWith(q);
}

/** Any part of a driver's name, case and extra spaces ignored. */
export function nameMatches(name: string | null | undefined, query: string): boolean {
  const tidy = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();
  const q = tidy(query);
  return q.length > 0 && /[a-z]/.test(q) && tidy(name ?? '').includes(q);
}

/**
 * A mobile number by its digits — at least four typed, `+91` (or a leading 0)
 * stripped from both sides.
 */
export function mobileMatches(mobile: string | null | undefined, query: string): boolean {
  if (!looksLikeNumber(query)) {
    return false;
  }
  const q = mobileDigits(query);
  return q.length >= MOBILE_MIN_DIGITS && mobileDigits(mobile).includes(q);
}

/**
 * Where in `text`, as written, the squashed query matched — `[start, end)` in
 * the original string, so the spaces and hyphens inside a match are kept:
 * "te6165" in `AP 31 TE-6165` is `TE-6165`. Null when it does not match.
 */
export function matchRange(text: string | null | undefined, query: string): [number, number] | null {
  const q = squash(query);
  const source = text ?? '';
  if (!q || !source) {
    return null;
  }
  // The index in `source` of each letter or digit, in order.
  const at: number[] = [];
  let flat = '';
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i].toUpperCase();
    if (/[A-Z0-9]/.test(ch)) {
      at.push(i);
      flat += ch;
    }
  }
  const found = flat.indexOf(q);
  if (found < 0) {
    return null;
  }
  return [at[found], at[found + q.length - 1] + 1];
}

/**
 * `text` cut into the part that matched and the parts around it — what a
 * search result draws, the matched digits highlighted. One unhighlighted part
 * when nothing matched.
 */
export function highlightParts(
  text: string | null | undefined,
  query: string,
): Array<{ text: string; hit: boolean }> {
  const source = text ?? '';
  const range = query.trim() ? matchRange(source, query) : null;
  if (!range) {
    return source ? [{ text: source, hit: false }] : [];
  }
  return [
    { text: source.slice(0, range[0]), hit: false },
    { text: source.slice(range[0], range[1]), hit: true },
    { text: source.slice(range[1]), hit: false },
  ].filter(part => part.text.length > 0);
}
