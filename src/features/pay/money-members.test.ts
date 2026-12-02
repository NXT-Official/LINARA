import { describe, expect, it } from "vitest";

import { formatRequestDate, maskAccountNumber, memberStatus, searchMembers } from "./money-members";

describe("memberStatus", () => {
  it("a pending request wins over a missing pay account (both are still counted elsewhere)", () => {
    expect(memberStatus(1, true)).toBe("request");
    expect(memberStatus(3, true)).toBe("request");
  });
  it("a missing account shows when nothing is pending", () => {
    expect(memberStatus(0, true)).toBe("noAccount");
  });
  it("all set only when neither applies", () => {
    expect(memberStatus(0, false)).toBe("allSet");
    expect(memberStatus(2, false)).toBe("request");
  });
  it("a corrupt negative count is not a request", () => {
    expect(memberStatus(-1, false)).toBe("allSet");
  });
});

describe("searchMembers", () => {
  const people = [
    { name: "Lourdes Santos", short: "Lourdes", station: "Yaya" },
    { name: "Mang Rudy", short: "Mang Rudy", station: "Driver" },
    { name: "田中 花子", short: "花子", station: "料理" },
  ];
  it("an empty or blank query keeps everyone, in order", () => {
    expect(searchMembers(people, "")).toEqual(people);
    expect(searchMembers(people, "   ")).toEqual(people);
  });
  it("matches name, short name or role, ignoring case", () => {
    expect(searchMembers(people, "LOUR").map((p) => p.short)).toEqual(["Lourdes"]);
    expect(searchMembers(people, "driver").map((p) => p.short)).toEqual(["Mang Rudy"]);
    expect(searchMembers(people, "santos")).toHaveLength(1);
  });
  it("no match is an empty list, not an error", () => {
    expect(searchMembers(people, "zzz")).toEqual([]);
  });
  it("matches CJK, including full-width input", () => {
    expect(searchMembers(people, "花子")).toHaveLength(1);
    expect(searchMembers(people, "料理")).toHaveLength(1);
    expect(searchMembers(people, "ＹＡＹＡ")).toHaveLength(1);
  });
  it("regex characters in the query are plain text", () => {
    expect(searchMembers(people, ".*")).toEqual([]);
    expect(searchMembers(people, "(")).toEqual([]);
  });
  it("does not reorder or mutate its input", () => {
    const copy = [...people];
    searchMembers(people, "a");
    expect(people).toEqual(copy);
  });
});

describe("maskAccountNumber", () => {
  it("hides the middle of a mobile number", () => {
    expect(maskAccountNumber("09171234567")).toBe("0917 •••• 567");
  });
  it("shows a short value whole and handles empty", () => {
    expect(maskAccountNumber("0917")).toBe("0917");
    expect(maskAccountNumber("")).toBe("");
    expect(maskAccountNumber("1234567")).toBe("1234567");
  });
  it("ignores spaces and never leaves the middle digits in", () => {
    const masked = maskAccountNumber("0917 123 4567");
    expect(masked).toBe("0917 •••• 567");
    expect(masked).not.toContain("1234");
  });
});

describe("formatRequestDate", () => {
  it("writes the weekday, month and day without shifting across time zones", () => {
    expect(formatRequestDate("2026-11-21", "en-PH")).toBe("Sat, Nov 21");
    expect(formatRequestDate("2026-12-01T00:00:00Z", "en-PH")).toBe("Tue, Dec 1");
  });
  it("gives back text that is not a date, and an impossible date", () => {
    expect(formatRequestDate("soon", "en-PH")).toBe("soon");
    expect(formatRequestDate("", "en-PH")).toBe("");
  });
});
