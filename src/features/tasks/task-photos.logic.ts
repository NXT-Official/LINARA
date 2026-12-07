import { TASK_PHOTO_DAYS } from "@/lib/evidence-photo";

/**
 * Photos on a task, kept one week (documentation/specs/task-photos-contract.md).
 * Pure: no React, no network, so the rules that decide what a manager sees and
 * can do are tested on their own.
 */

/** Photos a person adds to one task. The completion photo does not count. */
export const TASK_PHOTO_LIMIT = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whole days left before a photo is deleted: `ceil((created + 7 days - now) /
 * 1 day)`, never below 0 and never above 7 (a created time slightly in the
 * future, from a skewed clock, does not promise more than a week). A created
 * time or clock that cannot be read counts as 0: the safe thing to tell
 * someone is "save it now".
 */
export function daysLeft(createdAtIso: string, nowMs: number): number {
  if (typeof createdAtIso !== "string" || typeof nowMs !== "number" || !Number.isFinite(nowMs)) {
    return 0;
  }
  const created = createdAtIso.trim() === "" ? NaN : Date.parse(createdAtIso);
  if (!Number.isFinite(created)) return 0;
  const left = Math.ceil((created + TASK_PHOTO_DAYS * DAY_MS - nowMs) / DAY_MS);
  return Math.min(TASK_PHOTO_DAYS, Math.max(0, left));
}

/** The catalog key for a countdown; the number goes in as `{days}` for the last one. */
export function countdownKey(
  days: number,
): "tasks.photoDeletedToday" | "tasks.photoDeletedTomorrow" | "tasks.photoDeletedInDays" {
  if (!(days >= 1)) return "tasks.photoDeletedToday";
  if (days < 2) return "tasks.photoDeletedTomorrow";
  return "tasks.photoDeletedInDays";
}

/**
 * Whether the add control is live: room left (of the photos people added),
 * online, and no upload already on its way. A count that is not a sane number
 * never opens the door.
 */
export function canAddPhoto(addedCount: number, online: boolean, uploading = false): boolean {
  return (
    Number.isInteger(addedCount) &&
    addedCount >= 0 &&
    addedCount < TASK_PHOTO_LIMIT &&
    online &&
    !uploading
  );
}

export type PhotoRefusal = "limit" | "path" | "missing";

function textOf(error: unknown): string {
  const parts: string[] = [];
  const push = (v: unknown) => {
    if (typeof v === "string") parts.push(v);
  };
  try {
    if (typeof error === "string") push(error);
    else if (error && typeof error === "object") {
      const e = error as Record<string, unknown>;
      push(e.hint);
      push(e.details);
      push(e.message);
      push(e.code);
    }
  } catch {
    // A getter that throws is not a reason to lose the real error.
  }
  return parts.join("\n");
}

/**
 * What a failed photo insert or list means, from the HINT the database raises
 * (`ticket_photos_limit`: a sixth added photo; `ticket_photos_path`: a path
 * that is not this task's) or from a table that does not exist yet (the SQL
 * is not applied). Anything else is null: the caller shows its own message.
 */
export function photoRefusal(error: unknown): PhotoRefusal | null {
  const text = textOf(error);
  if (text.includes("ticket_photos_limit")) return "limit";
  if (text.includes("ticket_photos_path")) return "path";
  const mentionsTable = /\bticket_photos\b/.test(text);
  const missing =
    /\b(42P01|PGRST205)\b/.test(text) ||
    /does not exist/i.test(text) ||
    /could not find the table/i.test(text);
  return mentionsTable && missing ? "missing" : null;
}
