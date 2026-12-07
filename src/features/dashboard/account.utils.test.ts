import { describe, expect, it } from "vitest";

import { accountInitials, dateLine, emailFromToken } from "./account.utils";

const jwt = (payload: unknown) =>
  `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.s`;

describe("accountInitials", () => {
  it("takes two letters from a two-word name, in capitals", () => {
    expect(accountInitials("Hal Rosa")).toBe("HR");
    expect(accountInitials("hal rosa")).toBe("HR");
  });
  it("uses one letter for one name and stops at two words", () => {
    expect(accountInitials("Hal")).toBe("H");
    expect(accountInitials("Maria Clara de los Santos")).toBe("MC");
  });
  it("ignores stray spaces", () => {
    expect(accountInitials("   Hal    Rosa  ")).toBe("HR");
  });
  it("falls back to the email's first letter when there is no name", () => {
    expect(accountInitials("", "hal.rosa@gmail.com")).toBe("H");
    expect(accountInitials(null, "  zed@x.com")).toBe("Z");
    expect(accountInitials("   ", "_9lives@x.com")).toBe("9");
  });
  it("gives a placeholder, never an empty circle, when nothing is known", () => {
    expect(accountInitials("", "")).toBe("?");
    expect(accountInitials(undefined, undefined)).toBe("?");
    expect(accountInitials("--- ...", "@@@")).toBe("?");
  });
  it("keeps an emoji whole instead of splitting its surrogate pair", () => {
    expect(accountInitials("😀 Hal")).toBe("😀H");
    expect(accountInitials("👩‍👩‍👧 Family")).toBe("👩‍👩‍👧F");
  });
  it("handles CJK names, which have no spaces", () => {
    expect(accountInitials("李小龍")).toBe("李");
    expect(accountInitials("山田 太郎")).toBe("山太");
  });
  it("copes with a huge name", () => {
    expect(accountInitials("A".repeat(10_000) + " " + "B".repeat(10_000))).toBe("AB");
  });
});

describe("emailFromToken", () => {
  it("reads the email claim", () => {
    expect(emailFromToken(jwt({ email: "hal.rosa@gmail.com" }))).toBe("hal.rosa@gmail.com");
  });
  it("reads a non-ASCII address", () => {
    expect(emailFromToken(jwt({ email: "josé@ejemplo.es" }))).toBe("josé@ejemplo.es");
  });
  it("returns null for anything unreadable, never throws", () => {
    expect(emailFromToken(null)).toBeNull();
    expect(emailFromToken("")).toBeNull();
    expect(emailFromToken("not-a-jwt")).toBeNull();
    expect(emailFromToken("a.%%%.c")).toBeNull();
    expect(emailFromToken(jwt({ email: 42 }))).toBeNull();
    expect(emailFromToken(jwt({ email: "  " }))).toBeNull();
    expect(emailFromToken(jwt({}))).toBeNull();
  });
});

describe("dateLine", () => {
  const day = new Date(2026, 11, 1);
  it("writes English as weekday, day, month", () => {
    expect(dateLine(day, "en-PH")).toBe("Tuesday, 1 December");
  });
  it("uses the language's own order elsewhere", () => {
    expect(dateLine(day, "es")).toContain("diciembre");
    expect(dateLine(day, "ja-JP")).toContain("12月1日");
    expect(dateLine(day, "zh-CN")).toContain("12月1日");
  });
});
