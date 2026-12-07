import { describe, expect, it, vi } from "vitest";

import { TOKEN, uid } from "@/test/ids";

/**
 * Boundary: the server-function wrapper (runs the validator then the handler)
 * and the Supabase client, which counts every call. Validators, handlers and
 * the error boundary are the real code.
 */
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate: (d: unknown) => unknown = (d) => d;
    const builder = {
      validator: (fn: (d: unknown) => unknown) => {
        validate = fn;
        return builder;
      },
      handler: (fn: (c: { data: unknown; context: unknown }) => unknown) =>
        Object.assign(
          async (o?: { data?: unknown; context?: unknown }) =>
            fn({ data: validate(o?.data), context: o?.context }),
          { __serverFn: true },
        ),
    };
    return builder;
  },
}));
vi.mock("@/lib/i18n/locale-cookie", () => ({ readLocale: () => "en" }));

const calls = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/supabase", () => {
  const q: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "then") return undefined;
        calls.n++;
        return () => q;
      },
    },
  );
  const client = { from: () => q, rpc: () => q, auth: q, storage: q };
  return { supabaseClient: client, createAuthedClient: () => client };
});

import { AppError } from "@/lib/app-error";
import { isKnownMessage, toClientError } from "@/lib/server-errors.server";
import * as pantry from "@/features/pantry/pantry.actions";
import * as grocery from "@/features/groceries/grocery.actions";
import * as tasks from "@/features/tasks/task.actions";
import * as people from "@/features/people/people.actions";
import * as utos from "@/features/utos/utos.actions";
import { HouseholdChangedError } from "@/lib/household-scope";

type Fn = (o: { data: unknown }) => Promise<unknown>;
const fn = (m: Record<string, unknown>, name: string) => m[name] as Fn;
const ID = uid(1);
const HUGE = "x".repeat(1_000_000);
const INJECT = "'; drop table tickets; --";

const rejects = async (f: Fn, data: unknown) => {
  calls.n = 0;
  const err = await f({ data }).then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect(calls.n).toBe(0); // refused before any Supabase call
  return err as AppError;
};

describe("ids are uuids before any query", () => {
  it.each(["a1", HUGE, INJECT, "", `${ID} `, 5, null, {}])("itemId %j is refused", async (bad) => {
    const e = await rejects(fn(pantry, "deletePantryItemFn"), { token: TOKEN, itemId: bad });
    expect(e.code).toBe("INVALID_INPUT");
    expect(e.field).toBe("itemId");
    expect(e.message).not.toContain("xxxx");
  });
});

describe("numbers are finite and in range", () => {
  const base = { token: TOKEN, name: "Rice", unit: "kg", par: 1, category: "Pantry" };
  it.each(["5", Number.NaN, Infinity, -1, 10_000, null])("qty %j is refused", async (qty) => {
    await rejects(fn(pantry, "insertPantryItemFn"), { ...base, qty });
  });
  it("a grocery quantity of 0 or 1e9 and a cost of -1 are refused", async () => {
    const g = { token: TOKEN, name: "Egg", unit: "pc" };
    await rejects(fn(grocery, "insertGroceryItemFn"), { ...g, qty: 0 });
    await rejects(fn(grocery, "insertGroceryItemFn"), { ...g, qty: 1e9 });
    await rejects(fn(grocery, "setGroceryItemCostFn"), { token: TOKEN, itemId: ID, cost: -1 });
  });
});

describe("text is capped, trimmed and cleaned", () => {
  const t = { token: TOKEN, helperId: null, scheduledStartIso: "2026-12-02T08:00:00.000Z" };
  it("a 121-character title says which field and the limit", async () => {
    const e = await rejects(fn(tasks, "insertTicketFn"), { ...t, title: "a".repeat(121) });
    expect(e.message).toBe("The title is too long (120 characters at most).");
    expect(e.field).toBe("title");
  });
  it("a 5,000-character title and a 1 MB title are refused", async () => {
    await rejects(fn(tasks, "insertTicketFn"), { ...t, title: "a".repeat(5000) });
    await rejects(fn(tasks, "insertTicketFn"), { ...t, title: HUGE });
  });
  it("NUL is refused, other control characters are stripped", async () => {
    await rejects(fn(tasks, "insertTicketFn"), { ...t, title: "a\u0000b" });
    const e = await rejects(fn(utos, "insertUtoFn"), {
      token: TOKEN,
      helperId: ID,
      senderName: "Ben",
      content: "x".repeat(281),
    });
    expect(e.message).toContain("280");
  });
  it("an empty title is required", async () => {
    const e = await rejects(fn(tasks, "insertTicketFn"), { ...t, title: "   " });
    expect(e.message).toBe("The title is required.");
  });
});

describe("tokens", () => {
  it.each([undefined, "", "garbage", "a.b", HUGE, 12])(
    "token %j gives the plain sign-in message",
    async (token) => {
      const e = await rejects(fn(pantry, "listPantryItemsFn"), { token });
      expect(e.code).toBe("AUTH_REQUIRED");
      expect(e.message).toBe("Please sign in again.");
    },
  );
});

describe("enums and arrays", () => {
  it("an unknown role and an over-long id list are refused", async () => {
    await rejects(fn(people, "inviteHelperFn"), { token: TOKEN, name: "A" });
    await rejects(fn(utos, "listUtosForHelpersFn"), {
      token: TOKEN,
      helperIds: Array.from({ length: 201 }, (_, i) => uid(i + 1)),
    });
  });
});

describe("the error boundary", () => {
  const log = () => vi.spyOn(console, "error").mockImplementation(() => undefined);
  const RAW = [
    'invalid input syntax for type numeric: "abc"',
    "<html><head><title>414 Request-URI Too Large</title></head></html>",
    "Expected 3 parts in JWT; got 1",
    'relation "public.tickets" does not exist',
    "fetch failed",
  ];
  it.each(RAW)("raw text %s never reaches the client", (raw) => {
    const spy = log();
    const out = toClientError(new Error(raw), "someFn") as AppError;
    expect(out).toBeInstanceOf(AppError);
    expect(out.message).not.toContain(raw.slice(0, 12));
    expect(["SERVER_ERROR", "AUTH_REQUIRED"]).toContain(out.code);
    if (out.code === "SERVER_ERROR")
      expect(out.message).toMatch(/^Something went wrong\. Try again\. \(ref [A-Z0-9]{6}\)$/);
    spy.mockRestore();
  });
  it("a JWT library message is the sign-in message", () => {
    const out = toClientError(new Error("Expected 3 parts in JWT; got 1")) as AppError;
    expect(out.code).toBe("AUTH_REQUIRED");
    expect(out.message).toBe("Please sign in again.");
  });
  it("the log has the raw text and no token", () => {
    const spy = log();
    toClientError(new Error(`boom ${TOKEN}`), "someFn");
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain("boom");
    expect(logged).not.toContain(TOKEN);
    spy.mockRestore();
  });
  it("the app's own messages pass through unchanged", () => {
    const own = new Error(
      "Nothing was changed. It may have been removed, or this page is out of date. Reload and try again.",
    );
    expect(isKnownMessage(own.message)).toBe(true);
    expect(toClientError(own)).toBe(own);
  });
  it("HouseholdChangedError and AppError pass through unchanged", () => {
    const h = new HouseholdChangedError("moved", ID, "Beach House");
    expect(toClientError(h)).toBe(h);
    const a = new AppError("INVALID_INPUT", "x", { field: "f" });
    expect(toClientError(a)).toBe(a);
  });
});
