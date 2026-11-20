/**
 * A session the server ends mid-use goes back to sign-in, and signing in
 * again picks the work up where it stopped — the web panel's
 * `signOut(next)` → `/login?next=<page>`.
 *
 *   - `returnToSignIn` resets the whole stack to Login with one line saying
 *     why, and remembers the screen the operator was on (only from the
 *     signed-in app — never over Splash or a half-typed sign-in);
 *   - the sign-in form shows that line until they try to sign in;
 *   - a successful sign-in lands on the remembered screen, over the
 *     dashboard, once.
 *
 * Navigation and the services are mocked; nothing leaves the test.
 */
const mockReset = jest.fn();
const mockReady = jest.fn(() => true);
let mockRootState: Record<string, unknown> = {};
let mockRouteParams: Record<string, unknown> | undefined;
const mockNavReset = jest.fn();
const mockDispatch = jest.fn();

jest.mock('@react-navigation/native', () => ({
  createNavigationContainerRef: () => ({
    isReady: () => mockReady(),
    getRootState: () => mockRootState,
    reset: (...a: unknown[]) => mockReset(...a),
    navigate: jest.fn(),
  }),
  useNavigation: () => ({ reset: mockNavReset, replace: jest.fn() }),
  useRoute: () => ({ key: 'login-1', name: 'Login', params: mockRouteParams }),
}));
jest.mock('@store/index', () => ({ useAppDispatch: () => mockDispatch }));
jest.mock('@store/slices/auth.slice', () => ({
  login: (body: unknown) => ({ type: 'auth/login', body }),
  verifyTwoStep: (body: unknown) => ({ type: 'auth/verifyTwoStep', body }),
}));
jest.mock('@services/auth.service', () => ({ authService: {} }));
jest.mock('@hooks/useTopInset', () => ({ useTopInset: () => 0 }));
jest.mock('react-native-safe-area-context', () => {
  const RN = require('react-native');
  return { SafeAreaView: RN.View };
});
jest.mock('@components/common/Gradient', () => {
  const RN = require('react-native');
  return { Gradient: RN.View };
});
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string) => parseFloat(value),
  heightPercentageToDP: (value: string) => parseFloat(value),
}));
jest.mock('@components/index', () => {
  const ReactLib = require('react');
  const RN = require('react-native');
  const h = ReactLib.createElement;
  return {
    Screen: ({ children }: { children?: unknown }) => h(RN.View, null, children),
    Icon: () => null,
    OtpInput: () => null,
    FORM_KEYBOARD_BEHAVIOR: 'padding',
    Button: ({ label, onPress, disabled }: { label: string; onPress?: () => void; disabled?: boolean }) =>
      h(RN.Pressable, { onPress, disabled, accessibilityLabel: label }, h(RN.Text, null, label)),
  };
});

import React from 'react';
import { Text, TextInput } from 'react-native';
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';

import {
  SESSION_ENDED_NOTICE,
  returnToSignIn,
  takeResumeRoute,
} from '../src/navigation/navigationRef';
import { LoginScreen, landingState } from '../src/screens/LoginScreen';

const signedIn = (top: Record<string, unknown>) => ({
  index: 1,
  routes: [{ name: 'Tabs', state: { index: 0, routes: [{ name: 'Home' }] } }, top],
});

beforeEach(() => {
  mockReset.mockReset();
  mockNavReset.mockReset();
  mockDispatch.mockReset();
  mockReady.mockReturnValue(true);
  mockRouteParams = undefined;
  takeResumeRoute();
});

describe('returnToSignIn', () => {
  it('resets to Login with the reason, and remembers the screen', () => {
    mockRootState = signedIn({ name: 'TripDetails', params: { tripId: 'SMT42' } });
    expect(returnToSignIn()).toBe(true);
    expect(mockReset).toHaveBeenCalledWith({
      index: 0,
      routes: [
        { name: 'Auth', params: { screen: 'Login', params: { notice: SESSION_ENDED_NOTICE } } },
      ],
    });
    expect(takeResumeRoute()).toEqual({ name: 'TripDetails', params: { tripId: 'SMT42' } });
    // Once only.
    expect(takeResumeRoute()).toBeNull();
  });

  it('remembers a tab other than the dashboard as a tab', () => {
    mockRootState = {
      index: 0,
      routes: [
        { name: 'Tabs', state: { index: 3, routes: [{ name: 'Home' }, { name: 'Vehicles' }, { name: 'Drivers' }, { name: 'Bookings', params: { tab: 'approved' } }] } },
      ],
    };
    returnToSignIn();
    expect(takeResumeRoute()).toEqual({ name: 'Tabs', tab: 'Bookings', params: { tab: 'approved' } });
  });

  it('remembers nothing for the dashboard or the sign-out sheet', () => {
    mockRootState = signedIn({ name: 'LogoutConfirm' });
    returnToSignIn();
    expect(takeResumeRoute()).toBeNull();
    mockRootState = { index: 0, routes: [{ name: 'Tabs', state: { index: 0, routes: [{ name: 'Home' }] } }] };
    returnToSignIn();
    expect(takeResumeRoute()).toBeNull();
  });

  it('does nothing over Splash or the sign-in form', () => {
    mockRootState = { index: 0, routes: [{ name: 'Auth' }] };
    expect(returnToSignIn()).toBe(false);
    expect(mockReset).not.toHaveBeenCalled();
    mockReady.mockReturnValue(false);
    expect(returnToSignIn()).toBe(false);
  });
});

describe('landingState', () => {
  it('is the dashboard when nothing was remembered', () => {
    expect(landingState(null)).toEqual({ index: 0, routes: [{ name: 'Tabs' }] });
  });

  it('puts the remembered screen over the dashboard', () => {
    expect(landingState({ name: 'BookingReview', params: { bookingId: 'b1' } })).toEqual({
      index: 1,
      routes: [{ name: 'Tabs' }, { name: 'BookingReview', params: { bookingId: 'b1' } }],
    });
  });

  it('opens a remembered tab on that tab', () => {
    expect(landingState({ name: 'Tabs', tab: 'Drivers' })).toEqual({
      index: 0,
      routes: [{ name: 'Tabs', params: { screen: 'Drivers', params: undefined } }],
    });
  });
});

const textOf = (node: ReactTestInstance) => ([] as unknown[]).concat(node.props.children).join('');
const says = (root: ReactTestInstance, words: string) =>
  root.findAll(n => n.type === Text && textOf(n) === words).length > 0;

const renderLogin = async () => {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<LoginScreen />);
  });
  return (renderer as unknown as TestRenderer.ReactTestRenderer).root;
};

const typeCredentials = async (root: ReactTestInstance) => {
  const [email, password] = root.findAllByType(TextInput);
  await act(async () => {
    email.props.onChangeText('owner@simhadritransport.in');
    password.props.onChangeText('admin1234');
  });
};

const pressSignIn = async (root: ReactTestInstance) => {
  const button = root.find(n => n.props.accessibilityLabel === 'Sign In' && n.props.onPress);
  await act(async () => {
    button.props.onPress();
  });
};

describe('LoginScreen after the session ended', () => {
  it('says why, until they try to sign in', async () => {
    mockRouteParams = { notice: SESSION_ENDED_NOTICE };
    mockDispatch.mockReturnValue({ unwrap: () => Promise.reject(new Error('Email or password is not correct')) });
    const root = await renderLogin();
    expect(says(root, SESSION_ENDED_NOTICE)).toBe(true);

    await typeCredentials(root);
    await pressSignIn(root);
    expect(says(root, SESSION_ENDED_NOTICE)).toBe(false);
    expect(says(root, 'Email or password is not correct')).toBe(true);
  });

  it('says nothing on an ordinary visit', async () => {
    const root = await renderLogin();
    expect(says(root, SESSION_ENDED_NOTICE)).toBe(false);
  });

  it('lands on the screen the operator was on, over the dashboard', async () => {
    mockRootState = signedIn({ name: 'TripDetails', params: { tripId: 'SMT42' } });
    returnToSignIn();
    mockRouteParams = { notice: SESSION_ENDED_NOTICE };
    mockDispatch.mockReturnValue({ unwrap: () => Promise.resolve({ token: 't', profile: { id: 'u1' } }) });
    const root = await renderLogin();
    await typeCredentials(root);
    await pressSignIn(root);
    expect(mockNavReset).toHaveBeenCalledWith({
      index: 1,
      routes: [{ name: 'Tabs' }, { name: 'TripDetails', params: { tripId: 'SMT42' } }],
    });
  });
});
