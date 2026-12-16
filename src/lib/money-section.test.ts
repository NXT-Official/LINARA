import { describe, expect, it } from "vitest";

import { MONEY_SECTION_ENABLED, memberMoneyLink } from "./money-section";

describe("memberMoneyLink", () => {
  it("opens Money on that member when the section is on", () => {
    expect(memberMoneyLink("h-1", true)).toEqual({
      to: "/manager/money",
      search: { helper: "h-1" },
    });
  });

  it("opens People, with nothing about Money in it, when the section is off", () => {
    expect(memberMoneyLink("h-1", false)).toEqual({ to: "/manager/people" });
    expect(JSON.stringify(memberMoneyLink("h-1", false))).not.toContain("money");
  });

  it("follows the switch when not told otherwise", () => {
    expect(memberMoneyLink("h-1")).toEqual(memberMoneyLink("h-1", MONEY_SECTION_ENABLED));
  });

  it("keeps an odd id as it is, and never invents one", () => {
    expect(memberMoneyLink("", true)).toEqual({ to: "/manager/money", search: { helper: "" } });
    expect(memberMoneyLink("a b/ñ", true).to).toBe("/manager/money");
  });
});
