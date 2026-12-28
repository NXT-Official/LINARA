import { describe, expect, it } from "vitest";

import { groupByStation, normalizePeopleTab } from "../people-tabs";

describe("normalizePeopleTab", () => {
  it("folds every old tab value onto the three drawn tabs", () => {
    for (const v of ["staff", "managers", "invites", "past", "account", "members"]) {
      expect(normalizePeopleTab(v)).toBe("members");
    }
    for (const v of ["teams", "stations", "labels", "places", "shared"]) {
      expect(normalizePeopleTab(v)).toBe("stations");
    }
  });

  it("opens Members for an old Leave link while HR is hidden, and Leave when it is back", () => {
    expect(normalizePeopleTab("leave")).toBe("members");
    expect(normalizePeopleTab("leave", false)).toBe("members");
    expect(normalizePeopleTab("leave", true)).toBe("leave");
  });

  it("ignores junk, including object prototype names", () => {
    for (const v of [undefined, null, 5, "", "LEAVE", "constructor", "__proto__", "toString", {}]) {
      expect(normalizePeopleTab(v)).toBeUndefined();
    }
  });
});

describe("groupByStation", () => {
  const m = (id: string, station: string) => ({ id, station });
  it("follows the household's station order, then others, then no station last", () => {
    const g = groupByStation(
      [m("a", ""), m("b", "Gardener"), m("c", "Cook"), m("d", "Yaya"), m("e", "Cook")],
      ["Yaya", "Cook", "Driver"],
    );
    expect(g.map((x) => x.station)).toEqual(["Yaya", "Cook", "Gardener", ""]);
    expect(g[1].items.map((x) => x.id)).toEqual(["c", "e"]);
  });
  it("returns nothing for nobody", () => {
    expect(groupByStation([], ["Yaya"])).toEqual([]);
  });
});
