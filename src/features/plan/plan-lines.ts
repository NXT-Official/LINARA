import type { Translate } from "@/lib/i18n/instance";

import { limitName, limitText } from "./plan.logic";
import { SHOWN_FEATURES } from "./plan.sample";
import type { CatalogPlan, LimitKey } from "./plan.types";

const LIMIT_ORDER: LimitKey[] = ["households", "kasambahay", "co_managers"];

/** "15 photos on each task, kept 30 days"; null when the catalog doesn't say. */
export function photosText(plan: CatalogPlan, t: Translate): string | null {
  if (!plan.photos) return null;
  const { perTask, keepDays } = plan.photos;
  return perTask === 0
    ? t("plan.photosNone")
    : t("plan.photosLine", { count: perTask, days: keepDays });
}

/**
 * The short lines on a plan's card, made from the plan's own data. The first
 * plan lists every limit; each next plan lists the limits that differ from the
 * plan before it, and the features it adds (not the ones on every plan).
 */
export function planLines(
  plans: CatalogPlan[],
  index: number,
  t: Translate,
): { limits: string[]; adds: string[] } {
  const plan = plans[index];
  const prev = index > 0 ? plans[index - 1] : undefined;
  if (!plan) return { limits: [], adds: [] };
  // Zero reads "No co-managers", not "0 co-managers" (a plural rule cannot say that).
  const limits = LIMIT_ORDER.filter((k) => !prev || plan.limits[k] !== prev.limits[k]).map((k) =>
    plan.limits[k] === 0
      ? t("plan.noneOfLimit", { what: limitName(k, t) })
      : limitText(k, plan.limits[k], t),
  );
  const adds = prev
    ? SHOWN_FEATURES.filter(
        (f) => !f.everyPlan && !f.offForEveryone && plan.features[f.key] && !prev.features[f.key],
      ).map((f) => t("plan.addsFeature", { name: f.name }))
    : [];
  const photos = photosText(plan, t);
  if (photos && (!prev || photos !== photosText(prev, t))) limits.push(photos);
  return { limits, adds };
}
