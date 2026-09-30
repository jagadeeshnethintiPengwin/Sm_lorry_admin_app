/**
 * The driver-away alarm's key interactions: an open alert shows a card and
 * buzzes, Silence takes that card away (and a new episode on the same trip
 * brings it back), View trip opens the trip, and a closed alert goes by itself.
 */
jest.mock('react-native-responsive-screen', () => ({
  widthPercentageToDP: (value: string | number) =>
    parseFloat(String(value)) * 3.6,
  heightPercentageToDP: (value: string | number) =>
    parseFloat(String(value)) * 7.4,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../src/components/common/Icon', () => ({ Icon: () => null }));
jest.mock('../src/services/vibrate', () => ({ buzz: jest.fn() }));
jest.mock('../src/services/officeWatch', () => ({
  officeWatch: { start: jest.fn(), stop: jest.fn() },
}));
jest.mock('../src/navigation/navigationRef', () => ({
  navigationRef: { isReady: () => true, navigate: jest.fn() },
}));

/* A tiny store standing in for the office watch, so an update re-renders the
   alarm the way `useSyncExternalStore` does in the app. */
const mockStore = {
  separations: [] as unknown[],
  listeners: new Set<() => void>(),
  set(next: unknown[]) {
    this.separations = next;
    this.listeners.forEach(listener => listener());
  },
};
jest.mock('../src/hooks/useOfficeWatch', () => {
  const { useSyncExternalStore } = require('react');
  return {
    useOfficeWatch: () => ({
      separations: useSyncExternalStore(
        (listener: () => void) => {
          mockStore.listeners.add(listener);
          return () => mockStore.listeners.delete(listener);
        },
        () => mockStore.separations,
      ),
      pendingBookings: 0,
    }),
  };
});

import React from 'react';
import { AppState, Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { SeparationAlarm } from '../src/components/common/SeparationAlarm';
import { buzz } from '../src/services/vibrate';
import { officeWatch } from '../src/services/officeWatch';
import { navigationRef } from '../src/navigation/navigationRef';
import type { Separation } from '../src/utils/separations';

const alert = (over: Partial<Separation> = {}): Separation => ({
  tripId: 'trip-1',
  reference: 'SMT104',
  registration: 'AP31 TX 1234',
  driverName: 'Ramesh',
  metres: 240,
  place: 'Kompally',
  since: '2026-09-30T08:00:00.000Z',
  alertedAt: '2026-09-30T08:04:00.000Z',
  ...over,
});

const texts = (root: TestRenderer.ReactTestRenderer) =>
  root.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat().join(''));

const press = (root: TestRenderer.ReactTestRenderer, label: string) => {
  const [target] = root.root.findAll(
    node =>
      node.props.accessibilityLabel === label &&
      typeof node.props.onPress === 'function',
  );
  if (!target) {
    throw new Error(`No button "${label}"`);
  }
  act(() => target.props.onPress());
};

let mounted: TestRenderer.ReactTestRenderer[] = [];
const mount = () => {
  let root: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    root = TestRenderer.create(<SeparationAlarm />);
  });
  mounted.push(root!);
  return root!;
};

afterEach(() => {
  act(() => mounted.forEach(root => root.unmount()));
  mounted = [];
  jest.useRealTimers();
});

beforeEach(() => {
  jest.useFakeTimers();
  /* The repeat buzz only fires with the app in front. */
  Object.defineProperty(AppState, 'currentState', {
    value: 'active',
    configurable: true,
  });
  jest.clearAllMocks();
  mockStore.separations = [];
});

it('starts the office watch and stops it when unmounted', () => {
  const root = mount();
  expect(officeWatch.start).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
  mounted = [];
  expect(officeWatch.stop).toHaveBeenCalledTimes(1);
});

it('draws nothing while every driver is with their lorry', () => {
  const root = mount();
  expect(root.toJSON()).toBeNull();
  expect(buzz).not.toHaveBeenCalled();
});

it('shows and buzzes for an open alert; Silence takes it away', () => {
  mockStore.separations = [alert()];
  const root = mount();
  expect(texts(root).some(t => t.includes('Driver away from the lorry'))).toBe(
    true,
  );
  expect(buzz).toHaveBeenCalledTimes(1);

  press(root, 'Silence the alarm for SMT104');
  expect(root.toJSON()).toBeNull();

  /* The same trip alerting again is a new episode, and rings again. */
  act(() => mockStore.set([alert({ alertedAt: '2026-09-30T09:30:00.000Z' })]));
  expect(root.toJSON()).not.toBeNull();
  expect(buzz).toHaveBeenCalledTimes(2);
});

it('keeps buzzing every thirty seconds until silenced', () => {
  mockStore.separations = [alert()];
  const root = mount();
  expect(buzz).toHaveBeenCalledTimes(1);
  act(() => {
    jest.advanceTimersByTime(30_000);
  });
  expect(buzz).toHaveBeenCalledTimes(2);

  press(root, 'Silence the alarm for SMT104');
  act(() => {
    jest.advanceTimersByTime(90_000);
  });
  expect(buzz).toHaveBeenCalledTimes(2);
});

it('opens the trip from View trip', () => {
  mockStore.separations = [alert()];
  const root = mount();
  press(root, 'View trip SMT104');
  expect(navigationRef.navigate).toHaveBeenCalledWith('TripDetails', {
    tripId: 'trip-1',
  });
});

it('goes by itself when the server closes the alert', () => {
  mockStore.separations = [alert()];
  const root = mount();
  act(() => mockStore.set([]));
  expect(root.toJSON()).toBeNull();
});
