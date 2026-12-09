import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * Returns a referentially stable callback that always invokes the latest
 * version of `fn`. Used for row-level handlers passed into `React.memo`
 * components so typing in one segment never invalidates every other row.
 *
 * Note: the returned function must only be called from event handlers /
 * effects (not during render).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useEventCallback<T extends (...args: any[]) => any>(fn: T): T {
  const fnRef = useRef<T>(fn);

  useLayoutEffect(() => {
    fnRef.current = fn;
  });

  return useCallback(
    ((...args: Parameters<T>) => fnRef.current(...args)) as T,
    []
  );
}
