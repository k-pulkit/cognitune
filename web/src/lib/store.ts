import { useSyncExternalStore } from "react";

/** One value kept outside the components, for things that outlive a page or are shown in several places. */
export function store<T>(value: T) {
  const listeners = new Set<() => void>();
  const get = () => value;
  const subscribe = (f: () => void) => {
    listeners.add(f);
    return () => void listeners.delete(f);
  };
  return {
    get,
    subscribe,
    set(next: T) {
      if (Object.is(value, next)) return;
      value = next;
      listeners.forEach((f) => f());
    },
    use: () => useSyncExternalStore(subscribe, get),
  };
}
