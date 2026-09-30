import { useEffect, useState } from 'react';

/**
 * A value that settles `delay` ms after it stops changing.
 *
 * The fleet lists search on the server now, and a request per keystroke would
 * send "A", "AP", "AP3"… and redraw the list under the operator's thumb. The
 * search waits until they pause.
 */
export function useDebounced<T>(value: T, delay = 350): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
