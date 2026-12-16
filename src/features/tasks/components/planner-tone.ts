import type { TaskTone } from "../planner.utils";

// Tailwind needs these spelled out whole. Colour is never the only signal:
// every tone but "planned" also has its word (StatusTag) on the row.

/** A task's dot in Month. Planned is hollow, so it reads as "nothing yet". */
export const TONE_DOT: Record<TaskTone, string> = {
  late: "bg-rose-ink",
  held: "bg-apricot",
  doing: "bg-header-green",
  done: "bg-ring-track",
  // A struck-out ring: there was a task, and it isn't happening.
  cancelled: "ring-1 ring-inset ring-ring-track opacity-60",
  planned: "ring-1 ring-inset ring-faint",
};

/** The hatched fill of a day off (Members, and Week's "X off" block). Lines only: put a background colour under it. */
export const HATCH =
  "bg-[repeating-linear-gradient(135deg,var(--color-neutral-tint)_0_2px,transparent_2px_6px)]";
