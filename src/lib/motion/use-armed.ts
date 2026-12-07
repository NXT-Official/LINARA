import { useEffect, type RefObject } from "react";

/**
 * Marks an element `data-animate` one frame after it first appears, so CSS
 * transitions keyed on that attribute (progress ring and bar) run for later
 * value changes but never on the first paint. A DOM attribute, not React
 * state: no extra render.
 */
export function useArmed(ref: RefObject<Element | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof requestAnimationFrame !== "function") return;
    const id = requestAnimationFrame(() => el.setAttribute("data-animate", ""));
    return () => cancelAnimationFrame(id);
  }, [ref]);
}
