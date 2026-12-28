import { currentT } from "@/lib/i18n/current-t";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";

import type { CatalogAddon, CatalogPlan, Feature, FeatureKey, MySubscription } from "./plan.types";

/**
 * The features a plan can unlock, as the Business Console lists them. Staff
 * pay & HR is off for everyone while it's brought in line with the law
 * (KNOWN_GAPS O72), whatever the plan. A kasambahay's leave, rest owed and
 * record are on every plan.
 */
export const FEATURES: Feature[] = [
  {
    key: "tasks",
    get name() {
      return currentT()("plan.feat.tasks.name");
    },
    get description() {
      return currentT()("plan.feat.tasks.desc");
    },
  },
  {
    key: "quick_utos",
    get name() {
      return currentT()("plan.feat.quick_utos.name");
    },
    get description() {
      return currentT()("plan.feat.quick_utos.desc");
    },
  },
  {
    key: "schedule",
    get name() {
      return currentT()("plan.feat.schedule.name");
    },
    get description() {
      return currentT()("plan.feat.schedule.desc");
    },
  },
  {
    key: "pantry",
    get name() {
      return currentT()("plan.feat.pantry.name");
    },
    get description() {
      return currentT()("plan.feat.pantry.desc");
    },
  },
  {
    key: "time_off",
    get name() {
      return currentT()("plan.feat.time_off.name");
    },
    get description() {
      return currentT()("plan.feat.time_off.desc");
    },
    get everyPlan() {
      return currentT()("plan.feat.time_off.every");
    },
  },
  {
    key: "after_hours",
    get name() {
      return currentT()("plan.feat.after_hours.name");
    },
    get description() {
      return currentT()("plan.feat.after_hours.desc");
    },
    get everyPlan() {
      return currentT()("plan.feat.after_hours.every");
    },
  },
  {
    key: "teams_labels",
    get name() {
      return currentT()("plan.feat.teams_labels.name");
    },
    get description() {
      return currentT()("plan.feat.teams_labels.desc");
    },
  },
  {
    key: "work_record",
    get name() {
      return currentT()("plan.feat.work_record.name");
    },
    get description() {
      return currentT()("plan.feat.work_record.desc");
    },
    get everyPlan() {
      return currentT()("plan.feat.work_record.every");
    },
  },
];

/** Hidden with the rest of HR (lib/hr-section.ts). */
const HR_FEATURES: FeatureKey[] = ["time_off", "after_hours", "work_record"];

/** The features shown to a manager: every one, without the HR ones while those are hidden. */
export const SHOWN_FEATURES: Feature[] = FEATURES.filter(
  (f) => HR_SECTION_ENABLED || !HR_FEATURES.includes(f.key),
);

/** A plan's features: the ones named, plus every one that's on every plan. */
const on = (keys: FeatureKey[]): Record<FeatureKey, boolean> =>
  Object.fromEntries(FEATURES.map((f) => [f.key, !!f.everyPlan || keys.includes(f.key)])) as Record<
    FeatureKey,
    boolean
  >;

const ESSENTIAL: FeatureKey[] = ["tasks", "quick_utos", "schedule", "pantry", "time_off"];

/** The console's plans and limits, at the landing page's prices (PRICES, from marketing). */
export const CATALOG: CatalogPlan[] = [
  {
    id: "free",
    name: "Free",
    description: "For one household getting started.",
    prices: { monthly: 0, annual: null, one_time: null },
    trialDays: 0,
    features: on(["tasks", "quick_utos", "schedule"]),
    limits: { households: 1, kasambahay: 1, co_managers: 0 },
    photos: { perTask: 0, keepDays: 7 },
    version: 1,
    pricePlaceholder: false,
  },
  {
    id: "normal",
    name: "Pro",
    description: "All the essentials for a household and its staff.",
    prices: { monthly: 19_900, annual: 149_900, one_time: null },
    trialDays: 14,
    features: on(ESSENTIAL),
    limits: { households: 1, kasambahay: 3, co_managers: 1 },
    photos: { perTask: 5, keepDays: 7 },
    version: 1,
    pricePlaceholder: false,
  },
  {
    id: "premium",
    name: "Premium",
    description: "Everything in Pro, plus the advanced features.",
    prices: { monthly: 34_900, annual: 249_900, one_time: null },
    trialDays: 14,
    features: on(FEATURES.map((f) => f.key)),
    limits: { households: 3, kasambahay: 12, co_managers: 3 },
    photos: { perTask: 15, keepDays: 30 },
    version: 1,
    pricePlaceholder: false,
  },
];

export const ADDONS: CatalogAddon[] = [
  {
    id: "extra_household",
    get name() {
      return currentT()("plan.addonExtraHousehold");
    },
    limitKey: "households",
    step: 1,
    monthlyPrice: 14_900,
  },
  {
    id: "extra_kasambahay",
    get name() {
      return currentT()("plan.addonExtraKasambahay");
    },
    limitKey: "kasambahay",
    step: 1,
    monthlyPrice: 4_900,
  },
];

/**
 * The sample starts on Premium, so every feature the app has today stays
 * open while billing is a preview; the preview controls on My plan switch it.
 */
export const SAMPLE_SUBSCRIPTION: MySubscription = {
  planId: "premium",
  planVersion: 1,
  cycle: "monthly",
  addons: [],
  status: "active",
  cancelAtPeriodEnd: false,
  periodEnd: "2026-11-26T02:00:00.000Z",
};

/** The built-in catalog, kept for when billing isn't set up in a database yet. */
const BUILT_IN = { plans: [...CATALOG], addons: [...ADDONS] };

/**
 * Swaps in the catalog the database sells (billing_catalog), in place, so
 * everything reading CATALOG and ADDONS follows. Called by the plan store
 * as it loads; null puts the built-in one back.
 */
export function setCatalog(next: { plans: CatalogPlan[]; addons: CatalogAddon[] } | null) {
  const plans = next?.plans.length ? next.plans : BUILT_IN.plans;
  const addons = next ? next.addons : BUILT_IN.addons;
  CATALOG.splice(0, CATALOG.length, ...plans);
  ADDONS.splice(0, ADDONS.length, ...addons);
}
