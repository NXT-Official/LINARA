import { describe, expect, it } from "vitest";

import { MONEY_SECTION_ENABLED } from "@/lib/money-section";

import { MANAGER_NAV, SCREEN_INFO, managerNav, screenInfoFor } from "./nav.constants";

describe("managerNav", () => {
  it("is Today, Schedule, Pantry, Money, People, in that order, when Money is on", () => {
    expect(managerNav(true).map((i) => [i.to, i.label])).toEqual([
      ["/manager/pass", "Today"],
      ["/manager/schedule", "Schedule"],
      ["/manager/pantry", "Pantry"],
      ["/manager/money", "Money"],
      ["/manager/people", "People"],
    ]);
  });

  it("drops only Money, and keeps the order, when Money is off", () => {
    expect(managerNav(false).map((i) => [i.to, i.label])).toEqual([
      ["/manager/pass", "Today"],
      ["/manager/schedule", "Schedule"],
      ["/manager/pantry", "Pantry"],
      ["/manager/people", "People"],
    ]);
  });

  it("returns a fresh list each time, so a caller cannot change the next one", () => {
    managerNav(true).pop();
    expect(managerNav(true)).toHaveLength(5);
  });
});

describe("MANAGER_NAV", () => {
  // The client asked for the Money section to be hidden (2026-12-03). The page is kept.
  it("follows the Money switch, which is off", () => {
    expect(MONEY_SECTION_ENABLED).toBe(false);
    expect(MANAGER_NAV.map((i) => i.to)).toEqual(managerNav(false).map((i) => i.to));
    expect(MANAGER_NAV.some((i) => i.to === "/manager/money")).toBe(false);
  });
});

describe("screenInfoFor", () => {
  it("finds every known screen, with a trailing slash or a sub-path", () => {
    for (const path of Object.keys(SCREEN_INFO)) {
      expect(screenInfoFor(path)).toBe(SCREEN_INFO[path]);
      expect(screenInfoFor(`${path}/`)).toBe(SCREEN_INFO[path]);
      expect(screenInfoFor(`${path}/deep/er`)).toBe(SCREEN_INFO[path]);
    }
  });
  it("does not match look-alike paths", () => {
    expect(screenInfoFor("/manager/passport")).toBeNull();
    expect(screenInfoFor("/manager/plans")).toBeNull();
    expect(screenInfoFor("/")).toBeNull();
    expect(screenInfoFor("")).toBeNull();
  });
});
