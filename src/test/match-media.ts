import { act } from "@testing-library/react";

type Listener = (e: MediaQueryListEvent) => void;

/** A controllable matchMedia: `set(true)` is the window growing past 1024px. */
export function mockMatchMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<Listener>();
  const queries: string[] = [];
  window.matchMedia = ((q: string) => {
    queries.push(q);
    return {
      get matches() {
        return matches;
      },
      media: q,
      addEventListener: (_: string, l: Listener) => listeners.add(l),
      removeEventListener: (_: string, l: Listener) => listeners.delete(l),
    } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
  return {
    queries,
    listeners,
    set(next: boolean) {
      matches = next;
      act(() => listeners.forEach((l) => l({ matches: next } as MediaQueryListEvent)));
    },
  };
}
