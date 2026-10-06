/**
 * The Sign-in codes screen, as the web panel's page draws it:
 *
 *   - one row per number: who, badges, the grey line, the amber warning, the
 *     pill, and Show code / Signed in / ask for a new code;
 *   - only a full-access (`OWNER`) admin sees the list;
 *   - Show code reveals the digits (selectable, "Hold to copy"), the list is
 *     asked again and says "Shown by you"; Hide takes them away;
 *   - a refused reveal says why on the row; an older server is told apart;
 *   - asks every 5 s only while focused, at once on coming back; search waits
 *     300 ms; the chips narrow the list; a live code that runs out drops its
 *     digits.
 */
const mockList = jest.fn();
const mockReveal = jest.fn();
const mockProfile = jest.fn();
const mockCached: { current: { name: string; role?: string } | null } = {
  current: null,
};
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
    useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn() }),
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
jest.mock('@services/signInCodes.service', () => ({
  signInCodesService: {
    list: (...a: unknown[]) => mockList(...a),
    reveal: (...a: unknown[]) => mockReveal(...a),
  },
}));
jest.mock('@services/auth.service', () => ({
  authService: { getProfile: (...a: unknown[]) => mockProfile(...a) },
}));
jest.mock('@store/index', () => ({
  useAppSelector: (select: (state: unknown) => unknown) =>
    select({ auth: { profile: mockCached.current } }),
}));
jest.mock('@components/index', () => {
  const RN = require('react-native');
  const ReactLib = require('react');
  const h = ReactLib.createElement;
  return {
    Screen: ({ children }: { children?: unknown }) => h(RN.View, null, children),
    AppHeader: ({ title }: { title: string }) => h(RN.Text, null, title),
    Content: ({
      children,
      refreshControl,
    }: {
      children?: unknown;
      refreshControl?: unknown;
    }) => h(RN.View, null, refreshControl, children),
    Card: ({ children }: { children?: unknown }) => h(RN.View, null, children),
    Icon: () => null,
    Avatar: ({ initials }: { initials: string }) => h(RN.Text, null, initials),
  };
});

import React from 'react';
import {
  AppState,
  RefreshControl,
  Text,
  TextInput,
  type AppStateStatus,
} from 'react-native';
import TestRenderer, {
  act,
  type ReactTestInstance,
} from 'react-test-renderer';

import { SignInCodesScreen } from '../src/screens/SignInCodesScreen';
import type { SentCode } from '../src/services/signInCodes.service';

// 5 Oct 2026, 7:20 pm IST.
const NOW = Date.parse('2026-10-05T13:50:00Z');

const sent = (over: Partial<SentCode> = {}): SentCode => ({
  id: 'c1',
  mobile: '+91 98765 00001',
  name: 'Ravi Kumar',
  company: 'Sri Lakshmi Traders',
  audience: 'customer',
  purpose: 'sign-in',
  status: 'live',
  kept: true,
  sentAt: '2026-10-05T13:45:00Z', // 7:15 pm IST
  expiresAt: '2026-10-05T13:51:05Z', // 65 s after NOW
  usedAt: null,
  wrongTries: 0,
  sentCount: 3,
  reveals: [],
  ...over,
});

const ROWS: SentCode[] = [
  sent(),
  sent({
    id: 'c2',
    mobile: '+91 98765 00002',
    name: 'Mahesh',
    company: null,
    audience: 'driver',
    status: 'used',
    usedAt: '2026-10-05T13:47:00Z',
    sentCount: 1,
  }),
  sent({
    id: 'c3',
    mobile: '+91 98765 00003',
    name: 'Suresh Reddy',
    company: null,
    audience: 'admin',
    purpose: 'admin-2fa',
    status: 'locked',
    wrongTries: 5,
    sentCount: 2,
  }),
];

let appListener: ((state: AppStateStatus) => void) | null = null;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
  mockList.mockReset();
  mockList.mockResolvedValue(ROWS);
  mockReveal.mockReset();
  mockProfile.mockReset();
  mockProfile.mockResolvedValue({ id: 'a1', name: 'Asha Rao', role: 'OWNER' });
  mockCached.current = null;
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

/** Lets pending requests settle. */
const flush = () => act(async () => {});
/** Moves the clock on and lets whatever it set off settle. */
const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

async function render() {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<SignInCodesScreen />);
  });
  // The profile, then the list.
  await flush();
  await flush();
  return root;
}

/** A node's text, nested text joined, so a line reads as it would. */
const textOf = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');

const texts = (root: TestRenderer.ReactTestRenderer): string[] =>
  root.root.findAllByType(Text).map(textOf);

/** The first pressable whose prop `key` is `value`. */
const pressable = (
  root: TestRenderer.ReactTestRenderer,
  key: string,
  value: string,
): ReactTestInstance =>
  root.root.findAll(
    node => node.props[key] === value && typeof node.props.onPress === 'function',
  )[0];

const SHOW_HINT = 'Shows the code and records that you did';
const press = (node: ReactTestInstance) =>
  act(async () => {
    node.props.onPress();
  });

it('draws a row per number, as the web page does', async () => {
  const root = await render();
  expect(mockList).toHaveBeenCalledWith({});
  const all = texts(root);

  expect(all).toContain('Sign-in codes');
  expect(all).toContain('CODES SENT IN THE LAST 24 HOURS');

  // A customer with a company: the contact after it, the badge, the line.
  expect(all).toContain('Sri Lakshmi Traders');
  expect(all).toContain('· Ravi Kumar');
  expect(all).toContain('SL');
  expect(all).toContain('Customer');
  expect(all).toContain('+91 98765 00001 · Sent 7:15 pm');
  expect(all).toContain('3 codes in 24 h — their texts may not be arriving');
  expect(all).toContain('Live · 1:05 left');
  expect(pressable(root, 'accessibilityHint', SHOW_HINT)).toBeTruthy();
  expect(all).toContain('Show code');

  // A driver who signed in.
  expect(all).toContain('Mahesh');
  expect(all).toContain('Driver');
  expect(all).toContain('Entered 7:17 pm');
  expect(all).toContain('Signed in');

  // An admin's 2-step code, locked.
  expect(all).toContain('Admin');
  expect(all).toContain('2-step');
  expect(all).toContain('2 codes in 24 h');
  expect(all).toContain('Locked — too many wrong tries');
  expect(all).toContain('Ask them to request a new code');
});

it('shows nothing but a note to anyone but a full-access admin', async () => {
  mockProfile.mockResolvedValue({ id: 'a2', name: 'Kiran', role: 'MANAGER' });
  let root = await render();
  expect(texts(root)).toContain('Only full-access admins can see sign-in codes.');
  expect(texts(root)).not.toContain('CODES SENT IN THE LAST 24 HOURS');
  act(() => root.unmount());

  // Until the server says who this is, nothing at all.
  mockProfile.mockReturnValue(new Promise(() => {}));
  root = await render();
  expect(texts(root)).toEqual(['Sign-in codes']);
  act(() => root.unmount());

  expect(mockList).not.toHaveBeenCalled();
});

it('trusts the signed-in profile while the server is asked', async () => {
  mockCached.current = { name: 'Asha Rao', role: 'OWNER' };
  mockProfile.mockReturnValue(new Promise(() => {}));
  const root = await render();
  expect(mockList).toHaveBeenCalledTimes(1);
  expect(texts(root)).toContain('Sri Lakshmi Traders');
});

it('reveals a code on Show code, reloads, says "Shown by you", and hides it', async () => {
  mockReveal.mockResolvedValue({ code: '799093', expiresAt: ROWS[0].expiresAt });
  const root = await render();
  expect(mockList).toHaveBeenCalledTimes(1);

  // The server has recorded the reveal by the time the list is asked again.
  mockList.mockResolvedValue([
    sent({ reveals: [{ by: 'Asha Rao', at: '2026-10-05T13:50:00Z' }] }),
    ...ROWS.slice(1),
  ]);
  await press(pressable(root, 'accessibilityHint', SHOW_HINT));
  await flush();

  expect(mockReveal).toHaveBeenCalledWith('c1');
  expect(mockList).toHaveBeenCalledTimes(2);

  const digits = root.root.findAll(
    node => node.type === Text && node.props.accessibilityLabel === 'Code 7 9 9 0 9 3',
  )[0];
  expect(digits).toBeTruthy();
  expect(digits.props.selectable).toBe(true);
  expect(textOf(digits)).toBe('799093');
  expect(texts(root)).toContain('Hold to copy');
  expect(texts(root)).toContain('Shown by you at 7:20 pm');
  expect(texts(root)).not.toContain('Show code');

  await press(pressable(root, 'accessibilityLabel', 'Hide the code'));
  expect(texts(root)).not.toContain('799093');
  expect(texts(root)).not.toContain('Hold to copy');
  expect(texts(root)).toContain('Show code');
});

it('says on the row why a reveal was refused, and asks the list again', async () => {
  const message = 'A newer code was sent to this number — show that one instead.';
  mockReveal.mockRejectedValue(new Error(message));
  const root = await render();

  await press(pressable(root, 'accessibilityHint', SHOW_HINT));
  await flush();

  expect(texts(root)).toContain(message);
  expect(texts(root)).not.toContain('799093');
  expect(mockList).toHaveBeenCalledTimes(2);
});

it('says an older server keeps no codes — no error box — and shows a real failure', async () => {
  mockList.mockRejectedValue(new Error('Cannot GET /admin/v1/sign-in-codes'));
  let root = await render();
  expect(texts(root)).toContain(
    'This server doesn’t keep sign-in codes yet — they appear here once it is updated.',
  );
  expect(root.root.findAll(node => node.props.accessibilityRole === 'alert')).toHaveLength(0);
  act(() => root.unmount());

  mockList.mockRejectedValue(new Error('Forbidden resource'));
  root = await render();
  expect(texts(root)).toContain('Forbidden resource');
  expect(
    root.root.findAll(node => node.props.accessibilityRole === 'alert').length,
  ).toBeGreaterThan(0);
});

it('asks every 5 s while focused, stops on blur, and asks at once on refocus', async () => {
  await render();
  expect(mockList).toHaveBeenCalledTimes(1);

  await advance(5000);
  await advance(5000);
  expect(mockList).toHaveBeenCalledTimes(3);

  await act(async () => mockFocus.set(false));
  await advance(5000);
  await advance(20000);
  expect(mockList).toHaveBeenCalledTimes(3);

  await act(async () => mockFocus.set(true));
  expect(mockList).toHaveBeenCalledTimes(4);
  await advance(5000);
  expect(mockList).toHaveBeenCalledTimes(5);
});

it('stops in the background and asks at once on coming back', async () => {
  await render();
  expect(mockList).toHaveBeenCalledTimes(1);

  await act(async () => appListener?.('background'));
  await advance(15000);
  expect(mockList).toHaveBeenCalledTimes(1);

  await act(async () => appListener?.('active'));
  expect(mockList).toHaveBeenCalledTimes(2);
});

it('searches 300 ms after typing stops, narrows by chip, and hints when nothing matches', async () => {
  const root = await render();
  mockList.mockResolvedValue([]);

  await act(async () => {
    root.root.findByType(TextInput).props.onChangeText('98765');
  });
  await advance(299);
  expect(mockList).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(mockList).toHaveBeenLastCalledWith({ search: '98765' });

  await press(pressable(root, 'accessibilityLabel', 'Drivers'));
  await flush();
  expect(mockList).toHaveBeenLastCalledWith({ search: '98765', audience: 'driver' });
  expect(texts(root)).toContain(
    'No code was sent to a matching number in the last 24 hours. Ask them to tap “Send code” in the app, then look again.',
  );
});

it('says when nothing was sent at all', async () => {
  mockList.mockResolvedValue([]);
  const root = await render();
  expect(texts(root)).toContain('No sign-in codes were sent in the last 24 hours.');
});

it('counts down, and a code that runs out shows Expired and drops its digits', async () => {
  mockList.mockResolvedValue([sent()]);
  mockReveal.mockResolvedValue({ code: '799093', expiresAt: ROWS[0].expiresAt });
  const root = await render();
  await press(pressable(root, 'accessibilityHint', SHOW_HINT));
  await flush();
  expect(texts(root)).toContain('799093');

  await advance(1000);
  expect(texts(root)).toContain('Live · 1:04 left');

  await advance(64000);
  expect(texts(root)).toContain('Expired');
  expect(texts(root)).not.toContain('799093');
  expect(texts(root)).not.toContain('Hold to copy');
  expect(texts(root)).toContain('Ask them to request a new code');
});

it('asks again at once on a pull', async () => {
  const root = await render();
  expect(mockList).toHaveBeenCalledTimes(1);
  await act(async () => {
    root.root.findByType(RefreshControl).props.onRefresh();
  });
  expect(mockList).toHaveBeenCalledTimes(2);
});
