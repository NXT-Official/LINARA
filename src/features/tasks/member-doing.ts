import type { Task } from "./task.types";

/** What one member is doing on the shown day: the task she is on, and the one she does next. */
export type MemberDoing = {
  /** The task she has started, or null. */
  now: Task | null;
  /** The earliest task still to do (not started, not on hold), or null. */
  next: Task | null;
};

/** "7:30 PM" to minutes after midnight; null for anything that is not a real time of day. */
function minutesOf(time: unknown): number | null {
  if (typeof time !== "string") return null;
  const m = time.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const pm = m[3].toUpperCase() === "PM";
  return ((hour % 12) + (pm ? 12 : 0)) * 60 + minute;
}

/**
 * Where a task sits in the day, as a sortable pair. A real start instant comes
 * first (so a late task carried over from an earlier day leads), then a task
 * that only has a readable time of day, then a task with neither.
 */
function scheduleKey(t: Task): [number, number] {
  const ms = t.scheduledStart ? Date.parse(t.scheduledStart) : Number.NaN;
  if (!Number.isNaN(ms)) return [0, ms];
  const minutes = minutesOf(t.time);
  if (minutes !== null) return [1, minutes];
  return [2, 0];
}

function bySchedule(a: Task, b: Task): number {
  const [ta, va] = scheduleKey(a);
  const [tb, vb] = scheduleKey(b);
  return ta - tb || va - vb;
}

/** When she started it, or Infinity when that is not known (those sort last). */
function startedKey(t: Task): number {
  return typeof t.startedAt === "number" && Number.isFinite(t.startedAt)
    ? t.startedAt
    : Number.POSITIVE_INFINITY;
}

/**
 * The one line on a member's card: what she is on now, and what comes next.
 *
 * - Only tasks whose helperId is `helperId` count.
 * - now: a task "in_progress". With several, the one started first (startedAt);
 *   a missing startedAt sorts last; ties go to the earlier scheduled one, then
 *   to the first in the list.
 * - next: the earliest "todo" task by scheduled time. Tasks with no readable
 *   time sort last; equal times keep the order given (stable). A late task still
 *   counts. Done, cancelled and blocked (on hold) tasks never count, and
 *   neither does an in-progress one.
 */
export function memberDoing(tasks: readonly Task[], helperId: string): MemberDoing {
  const mine = tasks.filter((t) => t.helperId === helperId);
  // Array.prototype.sort is stable, so equal keys keep the given order.
  const now =
    mine
      .filter((t) => t.status === "in_progress")
      .sort((a, b) => {
        const sa = startedKey(a);
        const sb = startedKey(b);
        if (sa !== sb) return sa < sb ? -1 : 1;
        return bySchedule(a, b);
      })[0] ?? null;
  const next = mine.filter((t) => t.status === "todo").sort(bySchedule)[0] ?? null;
  return { now, next };
}
