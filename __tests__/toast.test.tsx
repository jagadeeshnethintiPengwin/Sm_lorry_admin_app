/**
 * The toast goes away on its own even when the screen hands it a new `onHide`
 * every render — `() => setToast(null)` inline, as several screens do. That
 * used to restart its timer (and its fade, and the screen-reader announcement)
 * on every re-render, so a screen that re-rendered often never lost it.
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

import React from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { Toast } from '../src/components/common/Toast';

const shown = (root: TestRenderer.ReactTestRenderer) =>
  root.root.findAllByType(Text).map(node => node.props.children);

describe('Toast', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('hides after its duration although the screen re-renders with a new onHide each time', () => {
    const onHide = jest.fn();
    let root!: TestRenderer.ReactTestRenderer;
    act(() => {
      root = TestRenderer.create(
        <Toast message="Saved" onHide={() => onHide()} duration={4500} />,
      );
    });
    expect(shown(root)).toContain('Saved');

    // A poll landing every second: four re-renders, each with a fresh closure.
    for (let i = 0; i < 4; i += 1) {
      act(() => {
        jest.advanceTimersByTime(1000);
        root.update(<Toast message="Saved" onHide={() => onHide()} duration={4500} />);
      });
    }
    expect(onHide).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(onHide).toHaveBeenCalledTimes(1);
    // Announced once, for the one message — not once per re-render.
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledTimes(1);
  });

  it('calls the latest onHide, and starts over for a new message', () => {
    const first = jest.fn();
    const second = jest.fn();
    let root!: TestRenderer.ReactTestRenderer;
    act(() => {
      root = TestRenderer.create(<Toast message="One" onHide={first} duration={1000} />);
    });
    act(() => {
      jest.advanceTimersByTime(600);
      root.update(<Toast message="Two" onHide={second} duration={1000} />);
    });
    act(() => {
      jest.advanceTimersByTime(600);
    });
    // The new message got its own full second.
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('draws nothing without a message', () => {
    let root!: TestRenderer.ReactTestRenderer;
    act(() => {
      root = TestRenderer.create(<Toast message={null} onHide={() => {}} />);
    });
    expect(root.toJSON()).toBeNull();
  });
});
