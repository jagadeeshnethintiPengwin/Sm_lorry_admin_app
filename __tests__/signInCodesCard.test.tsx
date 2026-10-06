/**
 * The SIGN-IN CODES card on Admins & access, as the web panel draws it:
 *
 *   - one row per admin with its pill, the live code selectable with a
 *     "Hold to copy" hint; no digits once a code is entered or dead ("Signed
 *     in" / "Ask for a new code"), "Code not kept" for a live one without;
 *   - nothing at all for anyone but a full-access (`OWNER`) admin;
 *   - asks again every 5 s only while the screen is focused and the app is in
 *     front, and at once on coming back to either; a pull asks at once too;
 *   - a live code whose countdown runs out shows Expired.
 */
const mockCodes = jest.fn();
const mockFocus = {
  focused: true,
  listeners: new Set<() => void>(),
  set(next: boolean) {
    this.focused = next;
    this.listeners.forEach(listener => listener());
  },
};

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react');
  const useFocused = (): boolean =>
    ReactLib.useSyncExternalStore(
      (listener: () => void) => {
        mockFocus.listeners.add(listener);
        return () => mockFocus.listeners.delete(listener);
      },
      () => mockFocus.focused,
    );
  return {
    useIsFocused: useFocused,
    // The effect runs on focus and is cleaned up on blur, as navigation does.
    useFocusEffect: (effect: () => void | (() => void)) => {
      const focused = useFocused();
      ReactLib.useEffect(
        () => (focused ? effect() : undefined),
        [focused, effect],
      );
    },
  };
});
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@services/staff.service', () => ({
  staffService: { codes: (...a: unknown[]) => mockCodes(...a) },
}));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  return {
    Card: ({ children }: { children?: unknown }) => h(RN.View, null, children),
    Icon: () => null,
    Avatar: ({ initials }: { initials: string }) => h(RN.Text, null, initials),
  };
});

import React from 'react';
import { AppState, StyleSheet, Text, type AppStateStatus } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { SignInCodes } from '../src/screens/staff/SignInCodes';
import type { SignInCode } from '../src/services/staff.service';

// 5 Oct 2026, 7:20 pm IST.
const NOW = Date.parse('2026-10-05T13:50:00Z');

const code = (over: Partial<SignInCode> = {}): SignInCode => ({
  userId: 'u1',
  name: 'Suresh Reddy',
  mobile: '+91 98765 00001',
  code: '716934',
  status: 'live',
  sentAt: '2026-10-05T13:45:00Z',
  expiresAt: '2026-10-05T13:51:05Z', // 65 s after NOW
  usedAt: null,
  wrongTries: 1,
  ...over,
});

const ROWS: SignInCode[] = [
  code(),
  code({
    userId: 'u2',
    name: 'Lakshmi Devi',
    mobile: '+91 98765 00002',
    code: '273283',
    status: 'used',
    usedAt: '2026-10-05T13:47:00Z',
    wrongTries: 0,
  }),
  code({
    userId: 'u3',
    name: 'Ravi Kumar',
    mobile: '+91 98765 00003',
    code: '555123',
    status: 'locked',
    wrongTries: 5,
  }),
  code({
    userId: 'u4',
    name: 'Anil',
    mobile: '+91 98765 00004',
    code: null,
    status: 'expired',
    sentAt: '2026-10-04T13:45:00Z',
    wrongTries: 0,
  }),
];

let appListener: ((state: AppStateStatus) => void) | null = null;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  mockCodes.mockReset();
  mockCodes.mockResolvedValue(ROWS);
  mockFocus.focused = true;
  mockFocus.listeners.clear();
  appListener = null;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, listener) => {
      appListener = listener as (state: AppStateStatus) => void;
      return { remove: jest.fn() } as unknown as ReturnType<
        typeof AppState.addEventListener
      >;
    });
  Object.defineProperty(AppState, 'currentState', {
    value: 'active',
    configurable: true,
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Lets the pending request settle. */
const flush = () => act(async () => {});
/** Moves the clock on and lets whatever it set off settle. */
const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

async function render(
  props: React.ComponentProps<typeof SignInCodes> = { role: 'OWNER' },
) {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<SignInCodes {...props} />);
  });
  return root;
}

/** Every string drawn, nested text joined, so a row reads as it would. */
const texts = (root: TestRenderer.ReactTestRenderer): string[] =>
  root.root.findAllByType(Text).map(node => {
    const collect = (children: unknown): string =>
      React.Children.toArray(children as React.ReactNode)
        .map(child =>
          typeof child === 'string' || typeof child === 'number'
            ? String(child)
            : React.isValidElement(child)
            ? collect((child.props as { children?: unknown }).children)
            : '',
        )
        .join('');
    return collect(node.props.children);
  });

const codeText = (root: TestRenderer.ReactTestRenderer, digits: string) =>
  root.root.find(
    node =>
      node.type === Text &&
      node.props.accessibilityLabel === `Code ${digits.split('').join(' ')}`,
  );

it('draws a row per admin with its pill, and the live code to hold and copy', async () => {
  const root = await render();
  const all = texts(root);

  expect(all).toContain('SIGN-IN CODES');
  expect(all).toEqual(
    expect.arrayContaining([
      'Suresh Reddy',
      '+91 98765 00001 · Sent 7:15 pm · 1 wrong try',
      'Live · 1:05 left',
      'Entered 7:17 pm',
      'Signed in',
      // A locked code's pill says why; its wrong tries are not repeated.
      '+91 98765 00003 · Sent 7:15 pm',
      'Locked — too many wrong tries',
      '+91 98765 00004 · Sent 4 Oct, 7:15 pm',
      'Expired',
      'Ask for a new code',
      'SR',
    ]),
  );

  // The live code: bare digits (it copies whole), selectable, navy.
  const live = codeText(root, '716934');
  expect(texts(root)).toContain('716934');
  expect(live.props.selectable).toBe(true);
  expect(live.props.accessibilityHint).toBe("Hold to copy Suresh Reddy's code");
  expect(StyleSheet.flatten(live.props.style)).toMatchObject({
    color: '#0d2647',
  });
  expect(all.filter(text => text === 'Hold to copy')).toHaveLength(1);

  // An entered or dead code shows no digits, even if a server sent them.
  expect(all).not.toContain('273283');
  expect(all).not.toContain('555123');
  expect(all.filter(text => text === 'Ask for a new code')).toHaveLength(2);
});

it('says Code not kept for a live code without digits, and tags where it came from', async () => {
  mockCodes.mockResolvedValueOnce([
    code({ code: null, via: 'app' }),
  ]);
  const root = await render();
  expect(texts(root)).toEqual(
    expect.arrayContaining(['Code not kept', 'Admin app']),
  );
});

it('draws nothing, and asks for nothing, for anyone but a full-access admin', async () => {
  for (const role of ['MANAGER', undefined, null]) {
    const root = await render({ role });
    expect(root.toJSON()).toBeNull();
    act(() => root.unmount());
  }
  expect(mockCodes).not.toHaveBeenCalled();
});

it('asks every 5 s while focused, stops on blur, and asks at once on refocus', async () => {
  await render();
  expect(mockCodes).toHaveBeenCalledTimes(1);

  await advance(5000);
  await advance(5000);
  expect(mockCodes).toHaveBeenCalledTimes(3);

  await act(async () => mockFocus.set(false));
  await advance(5000);
  await advance(20000);
  expect(mockCodes).toHaveBeenCalledTimes(3);

  await act(async () => mockFocus.set(true));
  expect(mockCodes).toHaveBeenCalledTimes(4);
  await advance(5000);
  expect(mockCodes).toHaveBeenCalledTimes(5);
});

it('stops in the background and asks at once on coming back', async () => {
  await render();
  expect(mockCodes).toHaveBeenCalledTimes(1);

  await act(async () => appListener?.('background'));
  await advance(15000);
  expect(mockCodes).toHaveBeenCalledTimes(1);

  await act(async () => appListener?.('active'));
  expect(mockCodes).toHaveBeenCalledTimes(2);
});

it('asks again at once on a pull', async () => {
  const root = await render({ role: 'OWNER', refreshKey: 0 });
  expect(mockCodes).toHaveBeenCalledTimes(1);
  await act(async () => {
    root.update(<SignInCodes role="OWNER" refreshKey={1} />);
  });
  expect(mockCodes).toHaveBeenCalledTimes(2);
});

it('counts a live code down and shows it Expired when the clock runs out', async () => {
  // Only the live row, so the countdown is the only thing that changes.
  mockCodes.mockResolvedValue([code()]);
  const root = await render();
  expect(texts(root)).toContain('Live · 1:05 left');

  await advance(1000);
  expect(texts(root)).toContain('Live · 1:04 left');

  await advance(64000);
  expect(texts(root)).toContain('Expired');
  expect(texts(root)).not.toContain('Hold to copy');
  // The digits go with it — a dead code is nobody's to read out.
  expect(texts(root)).not.toContain('716934');
  expect(texts(root)).toContain('Ask for a new code');
});

it('says when nobody has asked, while it loads, and what the server refused', async () => {
  mockCodes.mockResolvedValue([]);
  let root = await render();
  expect(texts(root)).toContain(
    'No admin has asked for a sign-in code in the last 24 hours.',
  );
  act(() => root.unmount());

  mockCodes.mockReturnValue(new Promise(() => {}));
  root = await render();
  expect(texts(root)).toContain('Loading sign-in codes…');
  act(() => root.unmount());

  mockCodes.mockRejectedValue(new Error('Only a full-access admin can see this'));
  root = await render();
  await flush();
  expect(texts(root)).toContain('Only a full-access admin can see this');
});

it("links to the Sign-in codes screen — customers' & drivers' codes", async () => {
  const onOpenAll = jest.fn();
  let root = await render({ role: 'OWNER', onOpenAll });
  expect(texts(root)).toContain('Customers’ & drivers’ codes →');
  const link = root.root.findAll(
    node =>
      node.props.accessibilityRole === 'link' &&
      typeof node.props.onPress === 'function',
  )[0];
  act(() => link.props.onPress());
  expect(onOpenAll).toHaveBeenCalledTimes(1);
  act(() => root.unmount());

  // Without somewhere to go, no link.
  root = await render({ role: 'OWNER' });
  expect(texts(root)).not.toContain('Customers’ & drivers’ codes →');
});
