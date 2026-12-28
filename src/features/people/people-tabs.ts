import { HR_SECTION_ENABLED } from "@/lib/hr-section";

import type { Station } from "./people.types";

export type PeopleTab = "members" | "stations" | "leave";

/**
 * Every `tab` value People has ever taken, mapped onto the three drawn tabs
 * (hm-47, hm-36), so an old link or bookmark still lands in the right place.
 */
const TAB_ALIASES: Record<string, PeopleTab> = {
  members: "members",
  staff: "members",
  managers: "members",
  invites: "members",
  past: "members",
  account: "members",
  stations: "stations",
  teams: "stations",
  labels: "stations",
  places: "stations",
  shared: "stations",
  leave: "leave",
};

/** The tab a `tab` search value means, or undefined when it means none. */
export function normalizePeopleTab(
  value: unknown,
  hrEnabled: boolean = HR_SECTION_ENABLED,
): PeopleTab | undefined {
  if (typeof value !== "string" || !Object.hasOwn(TAB_ALIASES, value)) return undefined;
  const tab = TAB_ALIASES[value];
  // Leave is hidden (lib/hr-section.ts): an old link lands on Members.
  return tab === "leave" && !hrEnabled ? "members" : tab;
}

/** Members by station: the household's own order first, anyone on another station after, no station last. */
export function groupByStation<T extends { station: Station }>(
  items: T[],
  order: readonly Station[],
): { station: Station; items: T[] }[] {
  const by = new Map<Station, T[]>();
  for (const it of items) by.set(it.station, [...(by.get(it.station) ?? []), it]);
  const known = order.filter((n) => by.has(n));
  const extra = [...by.keys()].filter((n) => n !== "" && !order.includes(n));
  const names = [...known, ...extra, ...(by.has("") ? [""] : [])];
  return names.map((station) => ({ station, items: by.get(station) ?? [] }));
}
