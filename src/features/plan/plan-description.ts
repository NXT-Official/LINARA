import type { MessageKey } from "@/lib/i18n/instance";

/** The descriptions Linara ships, as the database and the built-in catalog hold them. */
const KNOWN = new Map<string, MessageKey>([
  ["For one household getting started.", "plan.descFree"],
  ["All the essentials for a household and its members.", "plan.descPro"],
  ["All the essentials for a household and its staff.", "plan.descPro"],
  ["Everything in Pro, plus the advanced features.", "plan.descPremium"],
]);

/**
 * A plan's description in the reader's language. The console can rewrite it,
 * in English only: wording it doesn't know is shown as written, never an old
 * translation that says something else.
 */
export function planDescription(description: string, t: (key: MessageKey) => string): string {
  const key = KNOWN.get(description);
  return key ? t(key) : description;
}
