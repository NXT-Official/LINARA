import { dateLocale } from "@/lib/i18n/date-locale";
import { weekdayName } from "@/lib/time";
import { currentT } from "@/lib/i18n/current-t";
import type { HelperSchedule } from "@/features/shifts/shift.types";
import { approvedTimeOffAt, type TimeOff } from "@/features/shifts/time-off";
import {
  shownMinutes,
  shownTime,
  fromHouseholdClock,
  isoToDisplayTime,
  parseHM,
  parseTimeToMinutes,
  toHouseholdClock,
  toISODate,
  weekdayOf,
  type Weekday,
} from "@/lib/time";
import type { ChipStatus } from "@/components/shared/status-chip";
import type { Recurrence, Routine, Status, Task } from "./task.types";
import { SHIFT_SECTION_ENABLED } from "@/lib/shift-section";

/** Presko Haven chip for a task state: blocked = on hold, cancelled reads as grey. */
export function statusChip(status: Status): {
  chip: ChipStatus;
  labelKey:
    "tasks.doing" | "tasks.doneLabel" | "tasks.onHold" | "tasks.cancelled" | "tasks.chipOpen";
} {
  switch (status) {
    case "in_progress":
      return { chip: "onit", labelKey: "tasks.doing" };
    case "done":
      return { chip: "done", labelKey: "tasks.doneLabel" };
    case "blocked":
      return { chip: "onhold", labelKey: "tasks.onHold" };
    case "cancelled":
      return { chip: "todo", labelKey: "tasks.cancelled" };
    default:
      return { chip: "todo", labelKey: "tasks.chipOpen" };
  }
}

export function recurrenceLabel(r?: Recurrence): string | null {
  if (!r || r === "none") return null;
  if (r === "daily") return currentT()("tasks.badgeDaily");
  if (Array.isArray(r) && r.length > 0) return r.map((d) => weekdayName(d)).join(", ");
  return null;
}

/** tickets.recurrence: ['daily'], the weekday codes, or null for a one-off. */
export function encodeRecurrence(r?: Recurrence): string[] | null {
  if (!r || r === "none") return null;
  if (r === "daily") return ["daily"];
  return r;
}

export function decodeRecurrence(r: string[] | null | undefined): Recurrence | undefined {
  if (!r || r.length === 0) return undefined;
  if (r.length === 1 && r[0] === "daily") return "daily";
  return r as Weekday[];
}

export const routineMatches = (r: Pick<Routine, "recurrence">, wd: Weekday): boolean => {
  if (r.recurrence === "daily") return true;
  return r.recurrence.includes(wd);
};

/**
 * Who a routine's task goes to on a day: its helper, or no one (Unassigned)
 * when she has approved time off at its time (leave, or a rest-off window),
 * or, given who still works here, when she no longer does. The work still
 * needs doing, so it lands where a manager will hand it on rather than on the
 * phone of someone who's away (LEAVE_PLAN.md step 4). The database spawns by
 * the same rule (add-repeating-tasks.sql's routine_helper_free).
 */
export const routineAssignee = (
  r: Pick<Routine, "helperId" | "time">,
  dayIso: string,
  timeOff: TimeOff[],
  activeHelperIds?: string[],
): string | null => {
  if (!r.helperId) return null;
  if (activeHelperIds && !activeHelperIds.includes(r.helperId)) return null;
  return approvedTimeOffAt(timeOff, r.helperId, dayIso, parseTimeToMinutes(r.time))
    ? null
    : r.helperId;
};

// The market run is the one task that carries the grocery list and its budget.
export const isPalengke = (t: Task) => /pal[eé]ngke|marketing run/i.test(t.title);

/** Minutes after a task's planned time before it counts as past due. */
export const PAST_DUE_GRACE_MIN = 30;

/**
 * Still To-do and its planned start (plus the grace period) has gone by.
 * Compares instants, so a task carried over from an earlier day counts and the
 * viewer's time zone doesn't matter. Blocked tasks are their own state.
 */
export function isPastDue(t: Task, nowTs: number): boolean {
  if (t.status !== "todo" || t.queued) return false;
  const start = t.scheduledStart ? Date.parse(t.scheduledStart) : Number.NaN;
  if (Number.isNaN(start)) return false;
  return start + PAST_DUE_GRACE_MIN * 60_000 <= nowTs;
}

const startMs = (t: Task): number => {
  const ms = t.scheduledStart ? Date.parse(t.scheduledStart) : Number.NaN;
  return Number.isNaN(ms) ? Number.NaN : ms;
};

/**
 * Orders tasks by their real start, so a carried-over task from Friday sorts
 * before today's and Thursday's sorts after. Falls back to time of day.
 */
export const byStart = (a: Task, b: Task): number => {
  const [x, y] = [startMs(a), startMs(b)];
  if (!Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  return parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time);
};

/**
 * "7:30 PM" for today, "Thu 7:30 PM" within a week either side, "Oct 12,
 * 7:30 PM" beyond that. The board holds every unfinished task whatever its
 * date, so a bare time is ambiguous for anything not today.
 */
/** The lengths offered for a task, in minutes. */
export const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120, 180, 240, 360, 480];

/** "45 min", "1 hr", "1 hr 30 min". */
export function durationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const t = currentT();
  if (h === 0) return t("tasks.lengthMinutes", { m });
  return m === 0 ? t("tasks.lengthHours", { h }) : t("tasks.lengthHoursMinutes", { h, m });
}

/** "2:00 PM – 3:30 PM" for a task with a length; just its time without one. */
export function timeSpan(t: Pick<Task, "time" | "durationMinutes">): string {
  if (!t.durationMinutes) return shownTime(t.time);
  const end = (parseTimeToMinutes(t.time) + t.durationMinutes) % (24 * 60);
  return `${shownTime(t.time)} – ${shownMinutes(end)}`;
}

export function taskWhen(t: Task, nowTs: number): string {
  const ms = startMs(t);
  if (Number.isNaN(ms)) return timeSpan(t);
  const start = toHouseholdClock(ms);
  const now = toHouseholdClock(nowTs);
  if (toISODate(start) === toISODate(now)) return timeSpan(t);
  // Calendar days apart on the household's clock. A bare weekday read the same
  // for last Friday and next Friday ("Next up · Fri 7:30 PM · Late"), so a
  // nearby day carries its date too.
  const dayDiff = Math.round(
    (new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime() -
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) /
      86_400_000,
  );
  const time = shownTime(t.time);
  if (dayDiff === 1) return currentT()("tasks.tomorrowAt", { time });
  if (dayDiff === -1) return currentT()("tasks.yesterdayAt", { time });
  const date = start.toLocaleDateString(dateLocale(), { month: "short", day: "numeric" });
  if (Math.abs(dayDiff) < 7) return `${weekdayName(weekdayOf(start))} ${date}, ${time}`;
  return `${date}, ${time}`;
}

/**
 * Scheduled for a later day than today. The Pass is day-by-day: these sit in
 * "Coming up" and count toward none of today's numbers. A task already in
 * progress is today's whatever its date.
 */
export function isLaterThanToday(t: Task, nowTs: number): boolean {
  if (t.status === "in_progress") return false;
  const ms = startMs(t);
  if (Number.isNaN(ms)) return false;
  const today = toHouseholdClock(nowTs);
  const tomorrow = fromHouseholdClock(
    today.getFullYear(),
    today.getMonth() + 1,
    today.getDate() + 1,
  );
  return ms >= tomorrow.getTime();
}

/**
 * Where a moved task used to be, relative to where it is now: just the time
 * when the day didn't change, otherwise the day too ("Thu 6:00 PM", or
 * "Oct 3, 6:00 PM" a week or more away).
 */
export function movedFromLabel(oldIso: string, newIso: string): string {
  const before = toHouseholdClock(oldIso);
  const after = toHouseholdClock(newIso);
  const time = shownTime(isoToDisplayTime(oldIso));
  if (toISODate(before) === toISODate(after)) return time;
  const days = Math.abs(after.getTime() - before.getTime()) / 86_400_000;
  if (days < 6.5) return `${weekdayName(weekdayOf(before))} ${time}`;
  return `${before.toLocaleDateString(dateLocale(), { month: "short", day: "numeric" })}, ${time}`;
}

/** Match LIMITS.title and LIMITS.note (lib/input-rules.ts), which the server checks. */
export const MAX_TITLE = 120;
export const MAX_NOTE = 500;

/**
 * What's missing from a new or edited task, per field; empty when it can be
 * saved. Shown under each field once Save is pressed (QA, 2026-10-02: an
 * empty title just left the dialog sitting there).
 */
export function taskFormErrors(
  form: { title: string; date: string; time: string; note?: string },
  /** An edit's text as it was: left alone it isn't sent, so it isn't measured either. */
  before: { title?: string; note?: string } = {},
): Partial<Record<"title" | "date" | "time" | "note", string>> {
  const errors: Partial<Record<"title" | "date" | "time" | "note", string>> = {};
  const tooLong = (key: "title" | "note", max: number) => {
    const text = (form[key] ?? "").trim();
    // Characters as the server counts them: an emoji is one.
    if (text === (before[key] ?? "").trim() || [...text].length <= max) return;
    const t = currentT();
    errors[key] = t("common.validation.tooLong", { field: t(`common.fields.${key}`), max });
  };
  tooLong("title", MAX_TITLE);
  tooLong("note", MAX_NOTE);
  if (!form.title.trim()) errors.title = currentT()("tasks.giveTaskName");
  if (!form.date) errors.date = currentT()("tasks.pickDay");
  if (!form.time) errors.time = currentT()("tasks.pickTime");
  return errors;
}

const toHHMM = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * The time a new task form opens on. A fixed 8:00 sat outside many shifts, so
 * the form opened with an out-of-shift warning before anything was typed.
 * Today: the next whole hour, no earlier than the shift starts. Another day:
 * when the shift starts. Out of the break either way. When nothing fits (the
 * shift is over for today), the next hour stands and the warning is true.
 * While shifts are hidden her saved hours count for nothing.
 */
export function defaultTaskTime(
  date: string,
  todayIso: string,
  nowMinutes: number,
  savedSchedule?: HelperSchedule,
): string {
  const schedule = SHIFT_SECTION_ENABLED ? savedSchedule : undefined;
  const start = schedule ? parseHM(schedule.shiftStart) : 8 * 60;
  const nextHour = Math.min(23 * 60, Math.floor(nowMinutes / 60) * 60 + 60);
  let t = date === todayIso ? Math.max(nextHour, start) : start;
  if (schedule?.breakStart && schedule.breakEnd) {
    const bs = parseHM(schedule.breakStart);
    const be = parseHM(schedule.breakEnd);
    if (t >= bs && t < be) t = be;
  }
  return toHHMM(t);
}
