import { useState } from "react";

export type Entrance = {
  /** "a" / "b" for `data-rise` or `data-fade` (alternates to restart); undefined: no animation. */
  play: "a" | "b" | undefined;
  /**
   * "rise": the content was ready on its first frame (cached, or a day already
   * read): it rises into place. "fade": a skeleton stood there first: the
   * content fades in where the skeleton was, with no movement.
   */
  mode: "rise" | "fade";
};

type S = { key: string | null; n: number; mode: Entrance["mode"]; waited: boolean };

/**
 * An entrance that plays once per visit (mount) and once per change of what
 * is shown (the day), and only when the content is on screen: pass the
 * content's key when it is ready and null while a skeleton stands in.
 *
 * - Mounted with content ready: plays at once ("rise").
 * - Mounted, or moved to something not yet read: nothing plays while the
 *   skeleton shows; when the content arrives it plays once as "fade".
 * - The same key again (a background re-read landing, a realtime update):
 *   nothing replays.
 */
export function useEntrance(readyKey: string | null): Entrance {
  const [s, setS] = useState<S>(() => ({
    key: readyKey,
    n: readyKey === null ? 0 : 1,
    mode: "rise",
    waited: readyKey === null,
  }));
  let cur = s;
  if (readyKey !== s.key) {
    cur =
      readyKey === null
        ? { ...s, key: null, waited: true }
        : { key: readyKey, n: s.n + 1, mode: s.waited ? "fade" : "rise", waited: false };
    // Adjusting state while rendering, the React-documented way to follow a prop.
    setS(cur);
  }
  return { play: cur.n === 0 ? undefined : cur.n % 2 === 1 ? "a" : "b", mode: cur.mode };
}
