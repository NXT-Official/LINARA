import { TASK_PHOTO_DAYS } from "@/lib/evidence-photo";

/**
 * Photos on a task: how many and for how long is the plan's rule
 * (documentation/specs/2026-12-21-plan-photos-and-limits.md).
 * Pure: no React, no network, so the rules that decide what a manager sees and
 * can do are tested on their own.
 */

/**
 * What the household's plan allows (the database's ticket_photo_rule).
 * `perTask` counts photos people add, not the one a task was finished with;
 * 0 means the plan has no photos.
 */
export type PhotoRule = { perTask: number; keepDays: number };

/** Where the database has no plan rule yet: what every plan had before it. */
export const DEFAULT_PHOTO_RULE: PhotoRule = { perTask: 5, keepDays: TASK_PHOTO_DAYS };

/** The rule from the database's answer; null when it isn't one. */
export function photoRule(value: unknown): PhotoRule | null {
  if (!value || typeof value !== "object") return null;
  const { perTask, keepDays } = value as Record<string, unknown>;
  if (!Number.isInteger(perTask) || (perTask as number) < 0) return null;
  if (!Number.isInteger(keepDays) || (keepDays as number) < 1) return null;
  return { perTask: perTask as number, keepDays: keepDays as number };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days this photo is kept, from its own delete date; 7 for one without. */
export function keptDays(createdAtIso: string, expiresAtIso?: string | null): number {
  const days = Math.round((Date.parse(expiresAtIso ?? "") - Date.parse(createdAtIso)) / DAY_MS);
  return days >= 1 ? days : TASK_PHOTO_DAYS;
}

/**
 * Whole days left before a photo is deleted: `ceil((created + days kept - now)
 * / 1 day)`, never below 0 and never above the days it is kept (a created time
 * slightly in the future, from a skewed clock, does not promise more). A
 * created time or clock that cannot be read counts as 0: the safe thing to
 * tell someone is "save it now".
 */
export function daysLeft(
  createdAtIso: string,
  nowMs: number,
  expiresAtIso?: string | null,
): number {
  if (typeof createdAtIso !== "string" || typeof nowMs !== "number" || !Number.isFinite(nowMs)) {
    return 0;
  }
  const created = createdAtIso.trim() === "" ? NaN : Date.parse(createdAtIso);
  if (!Number.isFinite(created)) return 0;
  const kept = keptDays(createdAtIso, expiresAtIso);
  const left = Math.ceil((created + kept * DAY_MS - nowMs) / DAY_MS);
  return Math.min(kept, Math.max(0, left));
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
export function canAddPhoto(
  addedCount: number,
  online: boolean,
  uploading = false,
  max = DEFAULT_PHOTO_RULE.perTask,
): boolean {
  return (
    Number.isInteger(addedCount) && addedCount >= 0 && addedCount < max && online && !uploading
  );
}

export type PhotoRefusal = "plan" | "limit" | "path" | "missing";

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
 * (`ticket_photos_limit`: one more than the plan allows; `ticket_photos_plan`:
 * the plan has no photos; `ticket_photos_path`: a path that is not this task's) or from a table that does not exist yet (the SQL
 * is not applied). Anything else is null: the caller shows its own message.
 */
export function photoRefusal(error: unknown): PhotoRefusal | null {
  const text = textOf(error);
  if (text.includes("ticket_photos_limit")) return "limit";
  if (text.includes("ticket_photos_plan")) return "plan";
  if (text.includes("ticket_photos_path")) return "path";
  const mentionsTable = /\bticket_photos\b/.test(text);
  const missing =
    /\b(42P01|PGRST205)\b/.test(text) ||
    /does not exist/i.test(text) ||
    /could not find the table/i.test(text);
  return mentionsTable && missing ? "missing" : null;
}
