/**
 * `useApi`'s re-read rules.
 *
 *   - `refetch` answers a promise that settles when the read has;
 *   - a re-read keeps what is on screen — the data and the error — until it
 *     has its own answer (Track Live flickered "offline" ⇄ "live" on every
 *     fifteen-second poll while the error was cleared at the start);
 *   - a retry with nothing on screen yet is a load: the spinner, not the
 *     empty state;
 *   - a slow answer to an older read never lands over a newer one.
 */
jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { useApi, type ApiState } from '../src/hooks/useApi';

let latest: ApiState<string> | null = null;

const Probe: React.FC<{ fetcher: () => Promise<string>; dep?: string }> = ({
  fetcher,
  dep = 'a',
}) => {
  latest = useApi(fetcher, [dep]);
  return null;
};

/** A fetch answered by hand, so each in-between state can be looked at. */
function deferred() {
  let resolve: (v: string) => void = () => undefined;
  let reject: (e: Error) => void = () => undefined;
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const mount = async (fetcher: () => Promise<string>) => {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<Probe fetcher={fetcher} />);
  });
  return renderer as unknown as TestRenderer.ReactTestRenderer;
};

beforeEach(() => {
  latest = null;
});

it('refetch resolves once the re-read has settled', async () => {
  const fetcher = jest.fn().mockResolvedValueOnce('first');
  await mount(fetcher);
  expect(latest?.data).toBe('first');

  const next = deferred();
  fetcher.mockReturnValueOnce(next.promise);
  let settled = false;
  let done: Promise<void> = Promise.resolve();
  act(() => {
    done = latest!.refetch().then(() => {
      settled = true;
    });
  });
  await act(async () => {});
  expect(settled).toBe(false);
  expect(latest?.refreshing).toBe(true);

  await act(async () => {
    next.resolve('second');
    await done;
  });
  expect(settled).toBe(true);
  expect(latest?.data).toBe('second');
  expect(latest?.refreshing).toBe(false);
});

it('keeps the error on screen through a re-read, and clears it on success', async () => {
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce('live')
    .mockRejectedValueOnce(new Error('Offline'));
  await mount(fetcher);
  await act(async () => {
    await latest!.refetch();
  });
  expect(latest?.error).toBe('Offline');
  // The last good data stays too.
  expect(latest?.data).toBe('live');

  const next = deferred();
  fetcher.mockReturnValueOnce(next.promise);
  act(() => {
    latest!.refetch();
  });
  // Mid-read: still offline, not flipped back to "live".
  expect(latest?.error).toBe('Offline');
  expect(latest?.loading).toBe(false);

  await act(async () => {
    next.resolve('live again');
  });
  expect(latest?.error).toBeNull();
  expect(latest?.data).toBe('live again');
});

it('shows a retry with no data yet as loading, not as empty', async () => {
  const fetcher = jest.fn().mockRejectedValueOnce(new Error('Server down'));
  await mount(fetcher);
  expect(latest?.error).toBe('Server down');
  expect(latest?.data).toBeNull();

  const next = deferred();
  fetcher.mockReturnValueOnce(next.promise);
  act(() => {
    latest!.refetch();
  });
  expect(latest?.loading).toBe(true);
  expect(latest?.error).toBeNull();

  await act(async () => {
    next.resolve('here');
  });
  expect(latest?.loading).toBe(false);
  expect(latest?.data).toBe('here');
});

it('drops a slow answer to an older read', async () => {
  const fetcher = jest.fn().mockResolvedValueOnce('first');
  await mount(fetcher);
  const slow = deferred();
  const fast = deferred();
  fetcher.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);
  act(() => {
    latest!.refetch();
  });
  act(() => {
    latest!.refetch();
  });
  await act(async () => {
    fast.resolve('newest');
  });
  await act(async () => {
    slow.resolve('stale');
  });
  expect(latest?.data).toBe('newest');
  expect(latest?.refreshing).toBe(false);
});
