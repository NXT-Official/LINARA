import { useState } from "react";

/**
 * For an entrance that plays again when something changes (the day shown,
 * the month shown): returns "a" or "b", alternating each time `key` changes,
 * for a `data-rise` / `data-fade` attribute. styles.css gives both values the
 * same keyframes under two names, so switching restarts the animation
 * without remounting anything or forcing a reflow.
 *
 * `initial: true` plays it on mount too (Today's summary card on load);
 * otherwise the first render returns undefined (no animation).
 */
export function useReplay(key: unknown, { initial = false } = {}): "a" | "b" | undefined {
  const [state, setState] = useState(() => ({ key, n: initial ? 1 : 0 }));
  let n = state.n;
  if (!Object.is(state.key, key)) {
    n = state.n + 1;
    // Adjusting state while rendering, the React-documented way to follow a prop.
    setState({ key, n });
  }
  return n === 0 ? undefined : n % 2 === 1 ? "a" : "b";
}
