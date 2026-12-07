import { parseISODate } from "@/lib/time";

/**
 * KNOWN_GAPS.md O2's sanity bound on the automatic day rollover. A bigger jump
 * waits for a manager to confirm it on the Pass (StaleDayNotice); there used
 * to be a manual "Start new day" for that, removed 2026-10-02, which left a
 * board more than two weeks behind stuck on its old day (found 2026-10-29).
 */
export const MAX_PLAUSIBLE_ROLLOVER_DAYS = 14;

export type RolloverDecision =
  | { kind: "device_wrong" }
  | { kind: "roll"; days: number }
  | { kind: "too_far"; today: string; days: number };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * True from the moment the stored board day is known to be behind the device's
 * day until the automatic rollover has moved it or given up. A screen that
 * prints the board's day waits for this, or the first load of a new day shows
 * yesterday and then jumps (found on the dev link, 3 December 2026).
 * `settledForDay`: the device day whose attempt ended without moving the
 * board (device clock wrong, more than two weeks behind, or the call failed).
 */
export function autoRolloverPending(state: {
  boardDateKnown: boolean;
  canAutoRollover: boolean;
  deviceTodayIso: string;
  boardDayIso: string;
  settledForDay: string | null;
}): boolean {
  const { boardDateKnown, canAutoRollover, deviceTodayIso, boardDayIso, settledForDay } = state;
  if (!boardDateKnown || !canAutoRollover) return false;
  if (!ISO_DAY.test(deviceTodayIso) || !ISO_DAY.test(boardDayIso)) return false;
  return deviceTodayIso > boardDayIso && settledForDay !== deviceTodayIso;
}

/** What to do once the server has said which day it is in the household. */
export function rolloverDecision(serverTodayIso: string, boardDayIso: string): RolloverDecision {
  if (serverTodayIso <= boardDayIso) return { kind: "device_wrong" };
  const days = Math.round(
    (parseISODate(serverTodayIso).getTime() - parseISODate(boardDayIso).getTime()) / 86_400_000,
  );
  return days > MAX_PLAUSIBLE_ROLLOVER_DAYS
    ? { kind: "too_far", today: serverTodayIso, days }
    : { kind: "roll", days };
}
