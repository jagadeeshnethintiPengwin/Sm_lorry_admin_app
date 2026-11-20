/**
 * A relaunch restores who is signed in.
 *
 * Splash already asks the server whether a stored session still works
 * (`GET /owner/profile`); the account it gets back is now kept in redux, so
 * Menu and the Log out sheet name the operator from the first frame instead
 * of flashing "This account" until their own request answers.
 */
const mockDispatch = jest.fn();
const mockGetProfile = jest.fn();
let mockHasSession = true;

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ replace: jest.fn(), reset: jest.fn() }),
}));
jest.mock('@store/index', () => ({ useAppDispatch: () => mockDispatch }));
jest.mock('@services/auth.service', () => ({
  authService: { getProfile: () => mockGetProfile() },
}));
jest.mock('@services/storage', () => ({
  session: { hasSession: () => mockHasSession, clear: jest.fn() },
}));
jest.mock('@services/realtime', () => ({ connectRealtime: jest.fn() }));
jest.mock('@services/push', () => ({ registerForPush: () => Promise.resolve() }));
jest.mock('@services/api.client', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));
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
  const Wrap = ({ children }: { children?: unknown }) => ReactLib.createElement(RN.View, null, children);
  return new Proxy({ Screen: Wrap } as Record<string, unknown>, {
    get: (target, name: string) => (name in target ? target[name] : () => null),
  });
});

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { SplashScreen } from '../src/screens/SplashScreen';

const PROFILE = { id: 'u1', name: 'Raghu Ram', email: 'raghu@smt.in', mobile: '+919000000001', role: 'OWNER' };

const render = async () => {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<SplashScreen />);
  });
  await act(async () => {});
  return renderer as unknown as TestRenderer.ReactTestRenderer;
};

beforeEach(() => {
  mockDispatch.mockReset();
  mockGetProfile.mockReset();
  mockHasSession = true;
});

it('keeps the account the server vouched for in the store', async () => {
  mockGetProfile.mockResolvedValue(PROFILE);
  const renderer = await render();
  expect(mockDispatch).toHaveBeenCalledWith({ type: 'auth/profileRestored', payload: PROFILE });
  act(() => renderer.unmount());
});

it('restores nobody when there is no stored session', async () => {
  mockHasSession = false;
  const renderer = await render();
  expect(mockGetProfile).not.toHaveBeenCalled();
  expect(mockDispatch).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});

it('restores nobody when the server says the session is over', async () => {
  const { ApiError } = jest.requireMock('@services/api.client') as {
    ApiError: new (m: string, s: number) => Error;
  };
  mockGetProfile.mockRejectedValue(new ApiError('Session has expired', 401));
  const renderer = await render();
  expect(mockDispatch).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});
