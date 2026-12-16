import { useEffect, useState } from "react";

import { getPlanState, refreshPlan } from "../plan.store";

/**
 * How long to wait for Xendit's callback after coming back from its page:
 * every 2 seconds for the first minute and a half, then every 15 seconds up
 * to 10 minutes (on dev, 2026-10-28, one callback took 2 minutes).
 */
const CONFIRM_FAST_MS = 2_000;
const CONFIRM_FAST_FOR_MS = 90_000;
const CONFIRM_SLOW_MS = 15_000;
export const CONFIRM_GIVE_UP_MS = 10 * 60_000;

/** Reads the plan again whenever the tab comes back, while `active`. */
export function usePlanRecheckOnReturn(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const again = () => {
      if (document.visibilityState !== "hidden") void refreshPlan();
    };
    window.addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [active]);
}

/** Reads the plan again until a payment being confirmed is settled, and says how long it's been. */
export function usePaymentConfirm(waiting: boolean): "fast" | "slow" | "gave_up" {
  const [phase, setPhase] = useState<"fast" | "slow" | "gave_up">("fast");
  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    let t = 0;
    const tick = () => {
      const waited = Date.now() - started;
      if (waited >= CONFIRM_GIVE_UP_MS) {
        setPhase("gave_up");
        return;
      }
      const slow = waited >= CONFIRM_FAST_FOR_MS;
      setPhase(slow ? "slow" : "fast");
      void refreshPlan();
      t = window.setTimeout(tick, slow ? CONFIRM_SLOW_MS : CONFIRM_FAST_MS);
    };
    t = window.setTimeout(tick, CONFIRM_FAST_MS);
    return () => window.clearTimeout(t);
  }, [waiting]);
  usePlanRecheckOnReturn(waiting);
  return phase;
}

/**
 * Keeps a locked screen honest: the plan is read once when the lock opens, when
 * the tab comes back, and while a payment just made is being confirmed, so the
 * screen opens by itself. A payment page left unpaid long ago isn't waited for.
 */
export function useUnlockWhenPaid(locked: boolean) {
  const { live, payments } = getPlanState();
  const [openedAt] = useState(() => Date.now());
  // Already loaded when the lock opened: what it was read from may be old.
  useEffect(() => {
    if (locked) void refreshPlan();
    // Only as the lock opens; a lock that follows a fresh read needs no second one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  usePlanRecheckOnReturn(locked && live);
  usePaymentConfirm(
    locked &&
      live &&
      payments.some(
        (p) => p.status === "pending" && openedAt - Date.parse(p.at) < CONFIRM_GIVE_UP_MS,
      ),
  );
}
