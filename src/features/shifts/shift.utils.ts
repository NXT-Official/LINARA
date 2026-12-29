import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { currentT } from "@/lib/i18n/current-t";
import { SHIFT_SECTION_ENABLED } from "@/lib/shift-section";
import { parseHM, shownHM, type Weekday } from "@/lib/time";
import type { HelperSchedule } from "./shift.types";

// weekly_rest_day's convention (0-6, Sunday = 0) vs. @/lib/time's 3-letter,
// Monday-first Weekday codes -- these are two different day-of-week
// vocabularies already in use across this codebase; this is the mapping
// between them.
const WEEKDAY_TO_REST_DAY_INDEX: Record<Weekday, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/** Never while HR is hidden (lib/hr-section.ts): every day is an ordinary shift day. */
export const isRestDay = (weekday: Weekday, schedule: HelperSchedule): boolean =>
  HR_SECTION_ENABLED && WEEKDAY_TO_REST_DAY_INDEX[weekday] === schedule.weeklyRestDay;

/** 0 if `weekday` is already the rest day, else how many days until it. */
export const daysUntilRestDay = (weekday: Weekday, weeklyRestDay: number): number =>
  (weeklyRestDay - WEEKDAY_TO_REST_DAY_INDEX[weekday] + 7) % 7;

/** "6:00 AM – 7:00 PM"; `compact` gives the drawn "6 AM - 7 PM" for tight cells. */
export const summarizeSchedule = (schedule: HelperSchedule, compact = false): string => {
  const f = (hm: string) => shownHM(hm, compact);
  const shift = `${f(schedule.shiftStart)}${compact ? " - " : " – "}${f(schedule.shiftEnd)}`;
  const brk =
    schedule.breakStart && schedule.breakEnd
      ? ` · ${currentT()("shifts.breakSpan", { start: f(schedule.breakStart), end: f(schedule.breakEnd) })}`
      : "";
  return shift + brk;
};

/** Is this minute-of-day, on this weekday, inside the shift and outside any break? Always, while shifts are hidden. */
export const isMinuteInShift = (
  minutes: number,
  weekday: Weekday,
  schedule: HelperSchedule,
): boolean => {
  if (isRestDay(weekday, schedule)) return false;
  if (!SHIFT_SECTION_ENABLED) return true;
  const inShift = minutes >= parseHM(schedule.shiftStart) && minutes < parseHM(schedule.shiftEnd);
  if (!inShift) return false;
  if (schedule.breakStart && schedule.breakEnd) {
    if (minutes >= parseHM(schedule.breakStart) && minutes < parseHM(schedule.breakEnd)) {
      return false;
    }
  }
  return true;
};

/**
 * The rest day nobody in a group covers: when everyone in it (two or more)
 * rests the same day, that day the team has no one. One person's rest day
 * isn't a gap, and two people off the same day in a larger group aren't
 * either, however it reads.
 */
export const uncoveredRestDay = (restDays: number[]): number | null =>
  HR_SECTION_ENABLED && restDays.length >= 2 && restDays.every((d) => d === restDays[0])
    ? restDays[0]
    : null;
