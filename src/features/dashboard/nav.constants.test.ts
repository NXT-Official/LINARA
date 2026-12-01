import { describe, expect, it } from "vitest";

import { MANAGER_NAV, SCREEN_INFO, screenInfoFor } from "./nav.constants";

describe("MANAGER_NAV", () => {
  it("is Today, Schedule, Pantry, Money, People, in that order, with Today on /manager/pass", () => {
    expect(MANAGER_NAV.map((i) => [i.to, i.label])).toEqual([
      ["/manager/pass", "Today"],
      ["/manager/schedule", "Schedule"],
      ["/manager/pantry", "Pantry"],
      ["/manager/money", "Money"],
      ["/manager/people", "People"],
    ]);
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
