import { dateLocale } from "@/lib/i18n/date-locale";
import { currentT } from "@/lib/i18n/current-t";
import { weekdayName, type Weekday } from "@/lib/time";
import type { GroceryItem, GroceryRun, GroceryTemplate, RunStatus } from "./grocery.types";
import { shortNameOf } from "@/features/people/people.utils";

export const fmtPeso = (n: number) => `₱${Math.round(n).toLocaleString()}`;

/** "1 pc", "2 pcs", "1 stalk". Units are free text; only the default "pcs" needs a singular. */
export const fmtQty = (qty: number, unit: string) =>
  `${qty} ${qty === 1 && unit === "pcs" ? "pc" : unit}`;

/** A run status in the reader's language; read when shown, so it follows a language change. */
export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  get draft() {
    return currentT()("groceries.statusDraft");
  },
  get pending() {
    return currentT()("groceries.statusPending");
  },
  get ready() {
    return currentT()("groceries.statusReady");
  },
  get done() {
    return currentT()("groceries.statusDone");
  },
  get cancelled() {
    return currentT()("groceries.statusCancelled");
  },
};

export const OPEN_STATUSES: RunStatus[] = ["draft", "pending", "ready"];

/** Sunday first (Date.getDay()). Names are read when shown, so they follow the language. */
export const WEEKDAYS: string[] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
  (code) => code,
);
for (let i = 0; i < WEEKDAYS.length; i++) {
  const code = WEEKDAYS[i] as Weekday;
  Object.defineProperty(WEEKDAYS, i, {
    enumerable: true,
    get: () => weekdayName(code, "long"),
  });
}

/** What the lines that were bought cost. */
export function spentOn(items: GroceryItem[]): number {
  return items.reduce((sum, g) => sum + (g.bought ? (g.costPHP ?? 0) : 0), 0);
}

/**
 * Lines ticked bought with no cost entered. `spentOn` counts them as ₱0, so
 * while any are left the spend is short and a petty-cash gap may just be
 * these, not missing money.
 */
export function unpricedCount(items: GroceryItem[]): number {
  return items.filter((g) => g.bought && g.costPHP == null).length;
}

export function progress(items: GroceryItem[]): { bought: number; total: number } {
  return { bought: items.filter((g) => g.bought).length, total: items.length };
}

/**
 * Petty cash for one run: cash handed over, minus what was spent, minus the
 * change that came back. `gap` is what's unaccounted for (positive: missing;
 * negative: more came back than should have), or null until there's cash
 * and change to compare.
 */
export function reconcile(
  run: Pick<GroceryRun, "cashGiven" | "changeReturned">,
  spent: number,
): { cash: number | null; spent: number; change: number | null; gap: number | null } {
  const { cashGiven: cash, changeReturned: change } = run;
  const gap = cash === null || change === null ? null : round2(cash - spent - change);
  return { cash, spent, change, gap };
}

/** The change that should come back: cash minus spent, never below zero. */
export function expectedChange(cash: number | null, spent: number): number | null {
  return cash === null ? null : Math.max(0, round2(cash - spent));
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The first and last instant of the month `at` falls in (local time), and its name. */
export function monthBounds(at: Date): { start: Date; end: Date; label: string } {
  const start = new Date(at.getFullYear(), at.getMonth(), 1);
  const end = new Date(at.getFullYear(), at.getMonth() + 1, 1);
  return {
    start,
    end,
    label: start.toLocaleDateString(dateLocale(), { month: "long", year: "numeric" }),
  };
}

export function startOfDay(at: Date): Date {
  return new Date(at.getFullYear(), at.getMonth(), at.getDate());
}

/** YYYY-MM-DD in local time. */
export function isoDate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

/** "Sat, Oct 10" for a YYYY-MM-DD. */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(dateLocale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/**
 * When a repeat is next due: the next day on its weekday (today counts),
 * unless a run was started from it in the six days before that. Null for a
 * repeat with no fixed day, or one already started for this week.
 */
export function nextDue(
  template: Pick<GroceryTemplate, "weekday" | "lastStartedAt">,
  now: Date,
): { date: string; daysAway: number } | null {
  if (template.weekday === null) return null;
  const today = startOfDay(now);
  const daysAway = (template.weekday - today.getDay() + 7) % 7;
  const due = new Date(today.getFullYear(), today.getMonth(), today.getDate() + daysAway);
  if (template.lastStartedAt) {
    const windowStart = new Date(due.getFullYear(), due.getMonth(), due.getDate() - 6);
    if (new Date(template.lastStartedAt) >= windowStart) return null;
  }
  return { date: isoDate(due), daysAway };
}

/** Open runs in the order they need someone: waiting for approval, ready, then drafts; soonest first. */
export function sortOpenRuns(runs: GroceryRun[]): GroceryRun[] {
  const rank: Record<RunStatus, number> = { pending: 0, ready: 1, draft: 2, done: 3, cancelled: 4 };
  return [...runs].sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      (a.shopOn ?? "9999").localeCompare(b.shopOn ?? "9999") ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

/** The parts of the Grocery list tab, in the order of its pills; "history" opens from the spend card. */
export const GROCERY_VIEWS = ["needed", "runs", "repeats", "history"] as const;
export type GroceryView = (typeof GROCERY_VIEWS)[number];

/** What the Needed add row offers for a unit. Units are stored as typed, so a line's own unit is always kept. */
export const UNITS = [
  "pcs",
  "kg",
  "g",
  "L",
  "ml",
  "pack",
  "bundle",
  "tray",
  "dozen",
  "bottle",
  "can",
  "box",
  "gal",
  "tank",
];

/** Who can be named on a line: the signed-in manager, and people whose user id and name are already loaded. */
export type AuthorDirectory = {
  meId: string | null;
  people: { userId: string | null | undefined; name: string }[];
};

/**
 * Who added a line (hm-26): `{ you: true }` for the signed-in manager,
 * `{ name }` (first name) for someone the loaded data can name, null when it
 * is unknown (NULL, an old line, a deleted account) or the id names nobody we
 * can see. Never guesses.
 */
export function resolveAuthor(
  addedBy: string | null | undefined,
  dir: AuthorDirectory,
): { you: true } | { name: string } | null {
  if (!addedBy) return null;
  if (dir.meId && addedBy === dir.meId) return { you: true };
  const person = dir.people.find((p) => p.userId === addedBy);
  const name = person ? shortNameOf(person.name) : "";
  return name ? { name } : null;
}

/**
 * The largest quantity a line can hold. The column is NUMERIC(6,2), which
 * stops at 9999.99; 9,999 keeps well inside it, even after rounding to cents.
 */
export const MAX_GROCERY_QTY = 9999;

export type GroceryQtyCheck =
  { ok: true; qty: number } | { ok: false; problem: "number" | "above-zero" | "too-big" };

/** Checks a typed quantity: a number, above zero (one cent or more), up to the maximum. */
export function checkGroceryQty(raw: string): GroceryQtyCheck {
  const text = raw.trim();
  if (text === "") return { ok: false, problem: "number" };
  const n = Number(text);
  if (Number.isNaN(n)) return { ok: false, problem: "number" };
  if (n > MAX_GROCERY_QTY) return { ok: false, problem: "too-big" };
  if (n < 0.01) return { ok: false, problem: "above-zero" };
  return { ok: true, qty: n };
}
