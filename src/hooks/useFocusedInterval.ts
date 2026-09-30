import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

/**
 * Runs `task` every `ms` while this screen is focused *and* the app is in
 * front — and at no other time.
 *
 * A screen left open under another one, or a phone put in a pocket with the
 * app still on it, would otherwise keep asking the server for a card nobody can
 * see. Focus starts the timer, blur stops it; the app going to the background
 * stops it too, and coming back runs the task at once before resuming, so the
 * figures are fresh the moment they are looked at again.
 *
 * The latest `task` is always the one that runs, so a caller can pass an inline
 * function without the timer restarting on every render.
 */
export function useFocusedInterval(task: () => void, ms: number): void {
  const latest = useRef(task);
  useEffect(() => {
    latest.current = task;
  }, [task]);

  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setInterval> | null = null;
      const arm = () => {
        if (!timer) {
          timer = setInterval(() => latest.current(), ms);
        }
      };
      const disarm = () => {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
      };

      if (AppState.currentState === 'active') {
        arm();
      }
      const subscription = AppState.addEventListener('change', next => {
        if (next === 'active') {
          latest.current();
          arm();
        } else {
          disarm();
        }
      });

      return () => {
        disarm();
        subscription.remove();
      };
    }, [ms]),
  );
}
