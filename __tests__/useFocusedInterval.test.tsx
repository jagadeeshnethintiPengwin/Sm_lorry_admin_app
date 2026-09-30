/**
 * The screen-scoped timer behind the dashboard's live trip card and the
 * notification feed's open-decisions list: it runs while focused and in front,
 * stops in the background, catches up on return, and stops for good on blur.
 */
jest.mock('@react-navigation/native', () => {
  const { useEffect } = require('react');
  return {
    // Focus is modelled as mount: the effect runs, and blur is unmount.
    useFocusEffect: (effect: () => void | (() => void)) =>
      useEffect(effect, [effect]),
  };
});

import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { useFocusedInterval } from '../src/hooks/useFocusedInterval';

let appListener: ((state: AppStateStatus) => void) | null = null;
const remove = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  appListener = null;
  remove.mockClear();
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, listener) => {
      appListener = listener as (state: AppStateStatus) => void;
      return { remove } as unknown as ReturnType<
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

const Probe: React.FC<{ task: () => void }> = ({ task }) => {
  useFocusedInterval(task, 1000);
  return null;
};

it('runs on the interval while focused and in front', () => {
  const task = jest.fn();
  act(() => {
    TestRenderer.create(<Probe task={task} />);
  });
  act(() => {
    jest.advanceTimersByTime(3000);
  });
  expect(task).toHaveBeenCalledTimes(3);
});

it('stops in the background and runs at once on return', () => {
  const task = jest.fn();
  act(() => {
    TestRenderer.create(<Probe task={task} />);
  });
  act(() => {
    appListener?.('background');
    jest.advanceTimersByTime(5000);
  });
  expect(task).not.toHaveBeenCalled();

  act(() => {
    appListener?.('active');
  });
  expect(task).toHaveBeenCalledTimes(1);
  act(() => {
    jest.advanceTimersByTime(1000);
  });
  expect(task).toHaveBeenCalledTimes(2);
});

it('stops and unsubscribes on blur', () => {
  const task = jest.fn();
  let root: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    root = TestRenderer.create(<Probe task={task} />);
  });
  act(() => {
    root?.unmount();
  });
  act(() => {
    jest.advanceTimersByTime(5000);
  });
  expect(task).not.toHaveBeenCalled();
  expect(remove).toHaveBeenCalled();
});

it('always runs the latest task without restarting the timer', () => {
  const first = jest.fn();
  const second = jest.fn();
  let root: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    root = TestRenderer.create(<Probe task={first} />);
  });
  act(() => {
    root?.update(<Probe task={second} />);
  });
  act(() => {
    jest.advanceTimersByTime(1000);
  });
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});
