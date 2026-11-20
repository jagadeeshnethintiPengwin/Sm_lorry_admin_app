/**
 * Source-level guards for three app-wide rules found in the UI audit. Each one
 * was broken in many files at once, and each looks harmless on review, so it
 * is cheaper to keep them out by test than by memory.
 */
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));

/*
 * Node's own modules, typed by hand: the app's TypeScript setup carries no
 * Node types, and these few calls are all a source scan needs.
 */
declare const __dirname: string;
const { readdirSync, readFileSync, statSync }: {
  readdirSync: (dir: string) => string[];
  readFileSync: (file: string, encoding: 'utf8') => string;
  statSync: (path: string) => { isDirectory: () => boolean };
} = require('fs');
const { join, relative }: {
  join: (...parts: string[]) => string;
  relative: (from: string, to: string) => string;
} = require('path');

import { FORM_KEYBOARD_BEHAVIOR } from '../src/components/common/ScreenContainer';

const SRC = join(__dirname, '..', 'src');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return sources(path);
    }
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const UI = [...sources(join(SRC, 'screens')), ...sources(join(SRC, 'components'))];
const read = (path: string) => readFileSync(path, 'utf8');
const where = (path: string) => relative(SRC, path);

it('avoids the keyboard with padding on Android as well as iOS', () => {
  /*
   * An edge-to-edge window (Android 15+, which this app gets by targeting SDK
   * 36) is not resized for the keyboard, so an avoiding view with no Android
   * behaviour left the lower fields and the footer under it.
   */
  expect(FORM_KEYBOARD_BEHAVIOR).toBe('padding');
  const offenders = UI.filter(path =>
    /behavior=\{Platform\.OS === 'ios' \? '(padding|height)' : undefined\}/.test(read(path)),
  ).map(where);
  expect(offenders).toEqual([]);
});

it('names a kind on every upload, so papers stay off the public file domain', () => {
  /*
   * The server stores an office upload that names no kind on the PUBLIC file
   * domain. Licence, Aadhaar, RC and proof-of-delivery scans went there.
   */
  /** The call's own argument list — up to its matching parenthesis. */
  const argumentsAt = (source: string, open: number): string => {
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
      if (source[i] === '(') {
        depth += 1;
      } else if (source[i] === ')') {
        depth -= 1;
        if (depth === 0) {
          return source.slice(open + 1, i);
        }
      }
    }
    return source.slice(open + 1);
  };
  const calls = UI.flatMap(path => {
    const source = read(path);
    return [...source.matchAll(/uploadService\.upload\(/g)].map(match => ({
      where: where(path),
      args: argumentsAt(source, (match.index ?? 0) + match[0].length - 1),
    }));
  });
  expect(calls.length).toBeGreaterThan(5);
  expect(calls.filter(call => !/\bkind\b/.test(call.args)).map(call => call.where)).toEqual([]);
});

it('uses no reanimated layout-animation presets (they never play on Fabric here)', () => {
  const offenders = UI.filter(path => /\b(entering|exiting)=\{/.test(read(path))).map(where);
  expect(offenders).toEqual([]);
});
