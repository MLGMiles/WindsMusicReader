import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False while a server-rendered web page is being hydrated, true afterwards (and always on
 * iPhone/iPad). Use it to hold back values the server can't know, such as dark mode, so the
 * first render in the browser matches the HTML the server sent.
 */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
