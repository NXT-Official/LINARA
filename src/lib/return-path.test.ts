import { describe, expect, it } from "vitest";

import { safeReturnPath } from "./return-path";

// F6: where a signed-out visitor goes after signing in. Every value here is
// what an attacker can put in /login?next=...; anything that is not plainly an
// in-app manager page must come back undefined (the caller then uses Today).
describe("safeReturnPath refuses anything but an in-app manager page", () => {
  it.each([
    // Off-site, protocol-relative and scheme tricks
    ["//evil.com"],
    ["/\\evil.com"],
    ["\\\\evil.com"],
    ["https://evil.com/manager/pass"],
    ["http:/manager/pass"],
    ["javascript:alert(1)"],
    ["JaVaScRiPt:alert(1)"],
    ["data:text/html,<script>alert(1)</script>"],
    ["/manager/pass@evil.com"],
    ["/manager/@evil.com"],
    ["/manager//evil.com"],
    ["/manager/pass//evil.com"],
    ["/manager/\\evil.com"],
    ["/manager/pass\\..\\..\\login"],
    // Traversal, raw and encoded
    ["/manager/../../login"],
    ["/manager/.."],
    ["/manager/./pass"],
    ["/manager/%2e%2e/x"],
    ["/manager/%2E%2E/x"],
    ["/manager/.%2e/login"],
    ["/manager/..%2f..%2flogin"],
    ["/manager/%2f%2fevil.com"],
    ["/manager/%2F%2Fevil.com"],
    ["/manager/%5cevil.com"],
    ["/manager/%5C%5Cevil.com"],
    ["/manager/%252f%252fevil.com"],
    ["/manager/%25252e%25252e/login"],
    ["/manager/%40evil.com"],
    ["/manager/%"],
    ["/manager/%zz"],
    ["/manager/pass?x=%E0%A4%A"],
    // Whitespace and control characters, raw and encoded
    ["\t/manager/pass"],
    [" /manager/pass"],
    ["/manager/pass\n"],
    ["/manager/pass\r\n"],
    ["/manager/pa ss"],
    ["/manager/pass\u0000"],
    ["/manager/pass\u007f"],
    ["/manager/pass%0d%0a"],
    ["/manager/pass%0D%0ASet-Cookie:x=1"],
    ["/manager/pass?x=%0a"],
    ["/manager/pass%00"],
    ["/manager/pass%09"],
    ["/manager/pass%20"],
    ["/manager/people?q=a%20b"],
    ["/manager/pass "],
    ["/manager/pass "],
    // Unicode lookalike slashes and dots, raw and encoded
    ["/manager/∕∕evil.com"],
    ["/manager/／／evil.com"],
    ["/manager/⁄⁄evil.com"],
    ["/manager/＼evil.com"],
    ["／manager/pass"],
    ["/manager/%E2%88%95%E2%88%95evil.com"],
    ["/manager/%EF%BC%8F%EF%BC%8Fevil.com"],
    ["/manager/．．/login"],
    ["/manager/pass?name=Señora"],
    // Prefix lookalikes and loops
    ["/managerevil"],
    ["/managerevil/pass"],
    ["/manager"],
    ["/manager/"],
    ["/manager/?tab=x"],
    ["/manager/#x"],
    ["/Manager/pass"],
    ["manager/pass"],
    ["/login?next=/manager/pass"],
    ["/login"],
    ["/"],
    ["/signup?step=household"],
    ["/x/../manager/pass"],
    // Empty
    [""],
  ])("refuses %j", (value) => {
    expect(safeReturnPath(value)).toBeUndefined();
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a number", 42],
    ["NaN", Number.NaN],
    ["a boolean", true],
    ["an array", ["/manager/people"]],
    ["an object", { pathname: "/manager/people" }],
    ["a String object", new String("/manager/people")],
    ["a function", () => "/manager/people"],
    ["a symbol", Symbol("/manager/people")],
    ["a URL", new URL("https://x.invalid/manager/people")],
  ])("refuses %s", (_name, value) => {
    expect(safeReturnPath(value)).toBeUndefined();
  });

  it("refuses 10,000 characters, and anything over the cap, without throwing", () => {
    expect(safeReturnPath(`/manager/${"a".repeat(10_000)}`)).toBeUndefined();
    expect(safeReturnPath(`/manager/people?x=${"a".repeat(600)}`)).toBeUndefined();
    expect(safeReturnPath(`/manager/${"%25".repeat(3_000)}`)).toBeUndefined();
  });

  it("accepts a path right at the cap and refuses one character over", () => {
    const at = `/manager/people?x=${"a".repeat(512 - "/manager/people?x=".length)}`;
    expect(at).toHaveLength(512);
    expect(safeReturnPath(at)).toBe(at);
    expect(safeReturnPath(`${at}a`)).toBeUndefined();
  });
});

describe("safeReturnPath keeps a real manager page, query and hash intact", () => {
  it.each([
    ["/manager/people"],
    ["/manager/money"],
    ["/manager/schedule"],
    ["/manager/pass"],
    ["/manager/money?helper=6f1c2d3e-0000-4000-8000-000000000001"],
    ["/manager/people?tab=stations"],
    ["/manager/schedule?tab=events&day=2026-12-03"],
    ["/manager/pantry?tab=grocery&view=bought#list"],
    ["/manager/plan?upgrade=plus#top"],
    ["/manager/people/"],
    ["/manager/pass?view=line"],
    ["/manager/people?q=%22ab%22"],
  ])("accepts %j unchanged", (value) => {
    expect(safeReturnPath(value)).toBe(value);
  });

  it("asks the caller whether the page exists, and refuses one that does not", () => {
    const seen: string[] = [];
    const known = (pathname: string) => {
      seen.push(pathname);
      return pathname === "/manager/people";
    };
    expect(safeReturnPath("/manager/people?tab=stations#x", known)).toBe(
      "/manager/people?tab=stations#x",
    );
    expect(safeReturnPath("/manager/nope?tab=stations", known)).toBeUndefined();
    // Only the pathname is offered, never the query or hash.
    expect(seen).toEqual(["/manager/people", "/manager/nope"]);
  });

  it("never asks about a value it has already refused", () => {
    const known = () => true;
    expect(safeReturnPath("//evil.com", known)).toBeUndefined();
    expect(safeReturnPath("/manager/%2e%2e/login", known)).toBeUndefined();
    expect(safeReturnPath("javascript:alert(1)", known)).toBeUndefined();
  });

  it("treats a lookup that throws as unknown", () => {
    expect(
      safeReturnPath("/manager/people", () => {
        throw new Error("router not ready");
      }),
    ).toBeUndefined();
  });
});
