import { householdTimeZone } from "@/lib/time";

/**
 * File names for photos a manager saves from Linara:
 * `linara-receipt-2026-12-02-weekly-palengke.jpg`,
 * `linara-task-2026-12-02-clean-the-kitchen.jpg`.
 *
 * The label part is a slug: ASCII letters, digits and single hyphens only, so
 * the name is safe on Windows, macOS, Android and in a zip or a URL whatever a
 * member typed (emoji, Japanese, slashes, "CON", a 5,000 character title).
 */

export const SLUG_MAX = 40;

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;

/** "Café Ñandú / SM #2" -> "cafe-nandu-sm-2". Empty when nothing ASCII is left. */
export function slugify(text: string | null | undefined, max = SLUG_MAX): string {
  const base = String(text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const cut = base.slice(0, Math.max(1, max)).replace(/-+$/g, "");
  // A bare device name ("con", "nul") is not a legal Windows file name.
  return WINDOWS_RESERVED.test(cut) ? `${cut}-1` : cut;
}

/** YYYY-MM-DD in the household's time zone; today when `when` is missing or not a date. */
export function dayInZone(when: number | string | Date | undefined, timeZone?: string): string {
  const parsed = when === undefined ? new Date() : new Date(when);
  const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return date.toLocaleDateString("en-CA", { timeZone: timeZone ?? householdTimeZone() });
}

export type EvidenceKind = "receipt" | "task";

/** The file name for one saved photo. Never empty, never contains a path separator. */
export function evidenceFileName(opts: {
  kind: EvidenceKind;
  when?: number | string | Date;
  label?: string | null;
  timeZone?: string;
}): string {
  const slug = slugify(opts.label) || opts.kind;
  return `linara-${opts.kind}-${dayInZone(opts.when, opts.timeZone)}-${slug}.jpg`;
}

/**
 * Makes names unique within one batch ("a.jpg", "a-2.jpg", "a-3.jpg"), so
 * saving a month of receipts from one store on one day doesn't depend on the
 * browser renaming duplicates.
 */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    let candidate = name;
    for (let n = 2; used.has(candidate); n++) candidate = name.replace(/\.jpg$/, `-${n}.jpg`);
    used.add(candidate);
    return candidate;
  });
}
