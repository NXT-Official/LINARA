import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

/**
 * A number that ticks when it changes (the pantry stepper): the old value
 * slides out and fades while the new one slides in, upward when it grew,
 * downward when it shrank. The new value is in place at once, so the text
 * (and anything announcing it) is always the latest value; the leaving copy
 * is decorative (`aria-hidden`), absolutely placed so the width follows the
 * new value immediately, and removed when its animation ends (at once when
 * there is no animation: reduced motion, tests). Rapid changes: each one
 * replaces the leaving copy with the value it replaces.
 */
export function Ticker({ value }: { value: number }) {
  const [state, setState] = useState(() => ({
    value,
    key: 0,
    dir: 1 as 1 | -1,
    leaving: null as null | { value: number; key: number },
  }));
  let cur = state;
  if (!Object.is(state.value, value)) {
    cur = {
      value,
      key: state.key + 1,
      dir: value >= state.value ? 1 : -1,
      leaving: { value: state.value, key: state.key },
    };
    setState(cur);
  }
  const leavingRef = useRef<HTMLSpanElement>(null);
  const leavingKey = cur.leaving?.key;
  const drop = (key: number | undefined) =>
    setState((p) => (p.leaving && p.leaving.key === key ? { ...p, leaving: null } : p));

  useLayoutEffect(() => {
    const el = leavingRef.current;
    if (leavingKey === undefined || !el) return;
    const cs = typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
    if (!cs || !cs.animationName || cs.animationName === "none" || cs.display === "none") {
      drop(leavingKey);
      return;
    }
    // A native listener: no doubt about the event's (vendor) name.
    const done = () => drop(leavingKey);
    el.addEventListener("animationend", done);
    return () => el.removeEventListener("animationend", done);
  }, [leavingKey]);

  return (
    <span className="relative inline-block" style={{ "--ticker-dir": cur.dir } as CSSProperties}>
      {cur.leaving && (
        <span
          key={`out-${cur.leaving.key}`}
          ref={leavingRef}
          aria-hidden
          className="ticker-out pointer-events-none absolute inset-0"
        >
          {cur.leaving.value}
        </span>
      )}
      <span key={cur.key} className={cur.key > 0 ? "ticker-in inline-block" : "inline-block"}>
        {cur.value}
      </span>
    </span>
  );
}
