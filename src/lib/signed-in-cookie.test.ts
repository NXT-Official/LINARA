import { describe, expect, it } from "vitest";

import { hasSignedInCookie, SIGNED_IN_COOKIE, signedOutRedirect } from "./signed-in-cookie";

const get = (path: string, cookie?: string, method = "GET") =>
  new Request(`https://linara.test${path}`, {
    method,
    headers: cookie ? { cookie } : {},
  });

describe("hasSignedInCookie", () => {
  it("finds the marker among other cookies", () => {
    expect(hasSignedInCookie(`a=1; ${SIGNED_IN_COOKIE}=1; b=2`)).toBe(true);
  });

  it("is false with no cookies, a cleared marker, or a lookalike name", () => {
    expect(hasSignedInCookie(null)).toBe(false);
    expect(hasSignedInCookie(`${SIGNED_IN_COOKIE}=`)).toBe(false);
    expect(hasSignedInCookie(`x${SIGNED_IN_COOKIE}=1`)).toBe(false);
  });
});

describe("signedOutRedirect", () => {
  it("sends Today and the bare /manager without the marker to a plain /login with a 307", () => {
    for (const path of ["/manager", "/manager/", "/manager/pass", "/manager/pass?view=board"]) {
      const res = signedOutRedirect(get(path));
      expect(res?.status).toBe(307);
      expect(res?.headers.get("location")).toBe("/login");
      expect(res?.headers.get("cache-control")).toBe("no-store");
    }
  });

  // F6: a cold deep link never reaches the browser's own gate (no marker, so
  // the server answers first), so the page asked for has to ride on this 307.
  it("carries the page asked for, query included, as an encoded next", () => {
    const cases: Array<[string, string]> = [
      ["/manager/people", "/manager/people"],
      ["/manager/money?tab=pay", "/manager/money?tab=pay"],
      [
        "/manager/schedule?tab=events&day=2026-12-03",
        "/manager/schedule?tab=events&day=2026-12-03",
      ],
    ];
    for (const [path, next] of cases) {
      const res = signedOutRedirect(get(path));
      expect(res?.status).toBe(307);
      const location = res?.headers.get("location") ?? "";
      expect(location).toBe(`/login?next=${encodeURIComponent(next)}`);
      // What the login page's router reads back is the same in-app path.
      expect(new URL(location, "https://linara.test").searchParams.get("next")).toBe(next);
    }
  });

  it("never lets the request choose where the 307 goes: hostile paths get a plain /login", () => {
    const hostile = [
      "/manager//evil.com",
      "/manager/%2f%2fevil.com",
      "/manager/..%2f..%2flogin",
      "/manager/%5cevil.com",
      "/manager/pass@evil.com",
      "/manager/x%0d%0aSet-Cookie:%20a=b",
      "/manager/x%0d%0aLocation:%20https://evil.com",
      "/manager/%252f%252fevil.com",
      "/manager/people?next=%0d%0aLocation:https://evil.com",
      "/manager/people?x=%E2%88%95%E2%88%95evil.com",
      `/manager/${"a".repeat(10_000)}`,
      `/manager/people?q=${"a".repeat(10_000)}`,
    ];
    for (const path of hostile) {
      const res = signedOutRedirect(get(path));
      expect(res?.status, path.slice(0, 60)).toBe(307);
      expect(res?.headers.get("location"), path.slice(0, 60)).toBe("/login");
    }
  });

  it("always answers with a same-site /login location and no raw line break", () => {
    for (const path of ["/manager/people", "/manager/money?tab=pay&x=a%20b", "/manager/a?b=c#d"]) {
      const location = signedOutRedirect(get(path))?.headers.get("location") ?? "";
      expect(location === "/login" || location.startsWith("/login?next=%2Fmanager%2F")).toBe(true);
      expect(/\s/.test(location)).toBe(false);
      expect(new URL(location, "https://linara.test").origin).toBe("https://linara.test");
    }
  });

  it("lets a manager page with the marker through", () => {
    expect(signedOutRedirect(get("/manager/pass", `${SIGNED_IN_COOKIE}=1`))).toBeNull();
  });

  it("leaves every other page and request alone", () => {
    expect(signedOutRedirect(get("/"))).toBeNull();
    expect(signedOutRedirect(get("/login"))).toBeNull();
    expect(signedOutRedirect(get("/managers-guide"))).toBeNull();
    // The URL parser resolves encoded dot segments: this request is for /login itself.
    expect(signedOutRedirect(get("/manager/%2e%2e/%2e%2e/login"))).toBeNull();
    expect(signedOutRedirect(get("/_serverFn/abc"))).toBeNull();
    expect(signedOutRedirect(get("/manager/pass", undefined, "POST"))).toBeNull();
  });
});
