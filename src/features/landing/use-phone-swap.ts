import { useState } from "react";

/** How far above its place a phone starts: less on a small screen, where it would cover the buttons over it. */
export const PHONE_DROP = "clamp(80px, 15vw, 220px)";

export interface Swap<T extends string> {
  shown: T;
  /** The one before, kept underneath until `shown` has faded in over it. */
  was: T | null;
  show: (next: T) => void;
  settle: () => void;
}

/**
 * What a phone on the page shows. The phone stays where it is; `FadeSwap` fades
 * its screen to the next one. Not a view transition: those redraw the whole
 * page, and what is below the phone can be seen to blink.
 */
export function usePhoneSwap<T extends string>(first: T): Swap<T> {
  const [{ shown, was }, setState] = useState<{ shown: T; was: T | null }>({
    shown: first,
    was: null,
  });
  return {
    shown,
    was,
    show: (next) => {
      if (next === shown) return;
      const fades = !!window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches;
      setState({ shown: next, was: fades ? shown : null });
    },
    settle: () => setState((s) => (s.was === null ? s : { ...s, was: null })),
  };
}
