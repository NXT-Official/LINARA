import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TOKEN } from "@/test/ids";

/**
 * What a server function's failure becomes before it leaves the server
 * (server-errors.server.ts), what the request guard does with a body the
 * framework can't read or an answer the framework itself failed
 * (request-guard.ts), and what supabase-fetch.ts remembers from the API.
 *
 * Boundaries only: fetch (the Supabase API's answers) and console.error (the
 * server log). Everything else is the real code and the real catalogs.
 */

vi.mock("@/lib/i18n/locale-cookie", () => ({ readLocale: () => "en" }));

import { AppError } from "@/lib/app-error";
import { RESOURCES } from "@/lib/i18n/resources";
import { HouseholdChangedError } from "@/lib/household-scope";
import {
  MAX_BODY_BYTES,
  guardRequestBody,
  guardServerFnResponse,
  SERVER_FN_PREFIX,
} from "@/lib/request-guard";
import { isAuthMessage, toClientError } from "@/lib/server-errors.server";
import { observingFetch, resetObservedErrors } from "@/lib/supabase-fetch";

const GENERIC = /^Something went wrong\. Try again\. \(ref [A-HJ-NP-Z2-9]{6}\)$/;
const PASSWORD = "Hunter2-very-secret";

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetObservedErrors();
  log = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  log.mockRestore();
  vi.unstubAllGlobals();
});
const logged = () => JSON.stringify(log.mock.calls);

/** The Supabase API answering once with `body` (as its fetch would). */
async function apiAnswers(status: number, body: string, type = "application/json") {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body, { status, headers: { "content-type": type } })),
  );
  return observingFetch("https://db.example/rest/v1/x", { method: "POST" });
}

function flatCatalog(): { key: string; text: string; locale: string }[] {
  const out: { key: string; text: string; locale: string }[] = [];
  const walk = (node: unknown, locale: string, prefix = "") => {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (typeof v === "string") out.push({ key, text: v, locale });
      else if (v && typeof v === "object") walk(v, locale, key);
    }
  };
  for (const [locale, res] of Object.entries(RESOURCES)) walk(res.translation, locale);
  return out;
}

describe("the app's own words reach the screen unchanged", () => {
  it.each([
    ["a catalog message", "The pantry item wasn't added."],
    ["a catalog message (station already exists)", "There's already a station with that name"],
    [
      "a filled template (wage note)",
      "Base wage of ₱5000 is below the regional minimum wage limit of ₱6000.",
    ],
    [
      "a validation-shaped catalog text",
      "Nothing was changed. It may have been removed, or this page is out of date. Reload and try again.",
    ],
    ["an invite code message", "That code isn't valid any more. Ask for a new one."],
  ])("%s", (_kind, text) => {
    const err = new Error(text);
    expect(toClientError(err, "fn")).toBe(err);
    expect(log).not.toHaveBeenCalled();
  });

  it("a translated message passes too (Filipino catalog)", () => {
    const fil = flatCatalog().find((m) => m.locale === "fil" && m.key === "pantry.errAddItem")!;
    expect(fil.text).not.toBe("The pantry item wasn't added.");
    const err = new Error(fil.text);
    expect(toClientError(err)).toBe(err);
  });

  it("every catalog message that mentions a code, a token, a link or a session passes as itself", () => {
    const authKeys = new Set([
      "common.errors.invalidToken",
      "common.errors.profileNotFound",
      "common.errors.sessionExpired",
      "common.errors.notAuthenticated",
      "common.errors.notSignedIn",
      "common.errors.signInToUse",
      "common.errors.loginFailed",
    ]);
    const wordy = flatCatalog().filter(
      (m) =>
        !authKeys.has(m.key) &&
        !/\{\w+\}/.test(m.text) &&
        /\b(code|codes|token|link|session|jwt|invalid|expired)\b/i.test(m.text),
    );
    expect(wordy.length).toBeGreaterThan(20);
    const turned = wordy.filter((m) => {
      const out = toClientError(new Error(m.text));
      return !(out instanceof Error) || out.message !== m.text || out instanceof AppError;
    });
    expect(turned.map((m) => `${m.locale} ${m.key}`)).toEqual([]);
  });

  it("a plan limit the database raised (P0001) passes, remembered from the API's answer", async () => {
    const text = "The Normal plan allows 3 teams, and you have 3.";
    await apiAnswers(400, JSON.stringify({ code: "P0001", message: text, details: null }));
    const err = new Error(text);
    expect(toClientError(err, "createTeamFn")).toBe(err);
  });

  it("a coded message the database raised on purpose passes; Postgres's own text with that code does not", async () => {
    await apiAnswers(
      409,
      JSON.stringify({ code: "23505", message: "A payslip already exists for this cutoff" }),
    );
    const own = new Error("A payslip already exists for this cutoff");
    expect(toClientError(own)).toBe(own);

    const raw = 'duplicate key value violates unique constraint "household_stations_name_key"';
    await apiAnswers(409, JSON.stringify({ code: "23505", message: raw }));
    const out = toClientError(new Error(raw)) as AppError;
    expect(out.code).toBe("SERVER_ERROR");
    expect(out.message).toMatch(GENERIC);
  });

  it("a P0001 message over 300 characters is not trusted", async () => {
    const long = `Plan ${"x".repeat(320)}`;
    await apiAnswers(400, JSON.stringify({ code: "P0001", message: long }));
    expect((toClientError(new Error(long)) as AppError).code).toBe("SERVER_ERROR");
  });

  it("HouseholdChangedError, AppError, redirects and Responses pass as themselves", () => {
    const moved = new HouseholdChangedError("moved", null, null);
    expect(toClientError(moved)).toBe(moved);
    const invalid = new AppError("INVALID_INPUT", "x", { field: "name" });
    expect(toClientError(invalid)).toBe(invalid);
    const redirect = { isRedirect: true, to: "/login" };
    expect(toClientError(redirect)).toBe(redirect);
    const res = new Response(null, { status: 302 });
    expect(toClientError(res)).toBe(res);
  });
});

describe("raw upstream text never reaches the screen", () => {
  it.each([
    ["Postgres type error (string for a number)", 'invalid input syntax for type numeric: "abc"'],
    ["Postgres uuid error", 'invalid input syntax for type uuid: "xxxx"'],
    [
      "a gateway's HTML",
      "<html><head><title>414 Request-URI Too Large</title></head><body>nginx</body></html>",
    ],
    ["a missing relation", 'relation "public.tickets" does not exist'],
    [
      "a check violation",
      'new row for relation "tickets" violates check constraint "tickets_status_check"',
    ],
    ["a network failure", "fetch failed"],
    ["a template-shaped impostor", "Base wage of <script>alert(1)</script>"],
    ["an unknown message about an invite code", "Invalid invite code format"],
    ["an unknown message about a token", "invalid token in cache"],
  ])("%s becomes the generic message with a reference", (_kind, raw) => {
    const out = toClientError(new Error(raw), "someFn") as AppError;
    expect(out).toBeInstanceOf(AppError);
    expect(out.code).toBe("SERVER_ERROR");
    expect(out.message).toMatch(GENERIC);
    expect(logged()).toContain(out.ref!);
    expect(logged()).toContain("someFn");
  });

  it.each([
    "Expected 3 parts in JWT; got 1",
    "JWT expired",
    "invalid JWT: unable to parse or verify signature, token is malformed",
    "JWSInvalidSignature",
    "PGRST301",
    "Auth session missing!",
  ])("JWT-library text %j is the plain sign-in message", (raw) => {
    const out = toClientError(new Error(raw)) as AppError;
    expect(out.code).toBe("AUTH_REQUIRED");
    expect(out.message).toBe("Please sign in again.");
    expect(out.message).not.toContain(raw);
  });

  it("an API's 401 answer marks its exact text as a sign-in failure, whatever the words", async () => {
    await apiAnswers(401, JSON.stringify({ code: "PGRST303", message: "Session no longer valid" }));
    expect(isAuthMessage("Session no longer valid")).toBe(true);
    expect((toClientError(new Error("Session no longer valid")) as AppError).code).toBe(
      "AUTH_REQUIRED",
    );
  });

  it("the words token, code or invalid alone never mean 'sign in again'", () => {
    for (const raw of ["Invalid invite code", "token bucket exhausted", "Invalid claim code"]) {
      expect(isAuthMessage(raw)).toBe(false);
    }
  });

  it("an HTML error page from upstream is swapped for a short JSON error before anyone reads it", async () => {
    const res = await apiAnswers(
      414,
      "<html><head><title>414 Request-URI Too Large</title></head></html>",
      "text/html",
    );
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.json()).toEqual({ code: "UPSTREAM", message: "upstream 414" });
  });
});

describe("the server log has enough to debug and no secrets", () => {
  it("names the function, the reference, the message and code; never a token, password or the typed row", () => {
    const err = Object.assign(
      new Error(`new row violates check constraint; token ${TOKEN} password: ${PASSWORD}`),
      {
        code: "23514",
        details: `Failing row contains (1, ${PASSWORD}, Rice, ${TOKEN}).`,
        hint: `bearer ${TOKEN}`,
      },
    );
    const out = toClientError(err, "insertPantryItemFn") as AppError;
    const text = logged();
    expect(text).toContain("insertPantryItemFn");
    expect(text).toContain(out.ref!);
    expect(text).toContain("new row violates check constraint");
    expect(text).toContain("23514");
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(TOKEN.split(".")[1]);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain("Rice");
  });
});

describe("request guard", () => {
  const fnUrl = `http://localhost:8080${SERVER_FN_PREFIX}abc123`;
  const post = (body: string, headers: Record<string, string> = {}, url = fnUrl) =>
    new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tsr-serverFn": "true", ...headers },
      body,
    });

  it.each([
    ["truncated", '{"t":10,"i":0,"p":{"k":["data"]'],
    ["garbage", "{bad"],
    ["empty", ""],
    ["with a token and a password in it", `{"token":"${TOKEN}","password":"${PASSWORD}"`],
  ])("a %s JSON body gets the generic message, not the parser's", async (_k, body) => {
    const out = await guardRequestBody(post(body), "n0nce");
    expect(out).toBeInstanceOf(Response);
    const res = out as Response;
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const text = await res.text();
    expect(text).toMatch(GENERIC);
    expect(text).not.toMatch(/JSON|position|Unexpected|token/i);
    expect(logged()).toContain("malformed JSON body");
    expect(logged()).not.toContain(TOKEN.slice(0, 12));
    expect(logged()).not.toContain(PASSWORD);
  });

  it("a well-formed body passes, still readable by the framework after the check", async () => {
    const body = JSON.stringify({ t: 10, i: 0, p: { k: [], v: [] }, o: 0 });
    const req = post(body);
    const out = await guardRequestBody(req, "n0nce");
    expect(out).toBe(req);
    expect(await (out as Request).json()).toEqual(JSON.parse(body));
    expect((out as Request).headers.get("x-csp-nonce")).toBe("n0nce");
  });

  it("only server function calls are parsed (a page or a form post is left alone)", async () => {
    const req = post("{bad", {}, "http://localhost:8080/login");
    expect(await guardRequestBody(req, "n")).toBe(req);
    const form = post("{bad", { "content-type": "application/x-www-form-urlencoded" });
    expect(await guardRequestBody(form, "n")).toBe(form);
  });

  it("a declared body over the limit is refused with 413 before it is read", async () => {
    const req = post("{}", { "content-length": String(MAX_BODY_BYTES + 1) });
    const res = (await guardRequestBody(req, "n")) as Response;
    expect(res.status).toBe(413);
    expect(await res.text()).toBe("That request is too large to send.");
  });

  it("a runtime with read-only request headers is not an error (server.ts then only reports scripts)", async () => {
    const req = post("{}");
    const frozen = new Proxy(req.headers, {
      get: (target, prop) =>
        prop === "set" || prop === "delete"
          ? () => {
              throw new TypeError("immutable");
            }
          : (Reflect.get(target, prop, target).bind?.(target) ?? Reflect.get(target, prop, target)),
    });
    Object.defineProperty(req, "headers", { value: frozen });
    const out = (await guardRequestBody(req, "fresh")) as Request;
    expect(out).toBe(req);
    expect(out.headers.get("x-csp-nonce")).toBeNull();
  });

  it("a client-sent nonce header is replaced", async () => {
    const req = post("{}", { "x-csp-nonce": "attacker" });
    const out = (await guardRequestBody(req, "fresh")) as Request;
    expect(out.headers.get("x-csp-nonce")).toBe("fresh");
  });

  describe("an answer the framework itself failed", () => {
    it.each([
      [
        "a decoder error",
        'Seroval caught an error during the deserialization process. Unsupported node type "undefined".',
        "application/json",
      ],
      [
        "an HTML page (unknown function id)",
        "<!doctype html><title>This page didn't load</title>",
        "text/html",
      ],
    ])("%s becomes the generic message", async (_k, body, type) => {
      const res = await guardServerFnResponse(
        post("{}"),
        new Response(body, { status: 500, headers: { "content-type": type } }),
      );
      expect(res.status).toBe(500);
      expect(res.headers.get("content-type")).toContain("text/plain");
      expect(await res.text()).toMatch(GENERIC);
      expect(logged()).toContain("failed before it ran");
    });

    it("a function's own error answer (status 200) and a page's 500 are left alone", async () => {
      const ok = new Response("{}", { status: 200 });
      expect(await guardServerFnResponse(post("{}"), ok)).toBe(ok);
      const page = new Response("<html/>", { status: 500 });
      expect(
        await guardServerFnResponse(new Request("http://localhost:8080/manager/pass"), page),
      ).toBe(page);
    });
  });
});
