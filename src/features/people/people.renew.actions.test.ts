import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN, uid } from "@/test/ids";

// Boundaries only: the server-function wrapper, the Supabase client and the locale cookie.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate: (d: unknown) => unknown = (d) => d;
    const builder = {
      validator: (fn: (d: unknown) => unknown) => {
        validate = fn;
        return builder;
      },
      handler: (fn: (ctx: { data: unknown }) => unknown) => async (ctx: { data: unknown }) =>
        fn({ data: validate(ctx.data) }),
    };
    return builder;
  },
}));
vi.mock("@/lib/i18n/locale-cookie", () => ({ readLocale: () => "en" }));

type Reply = { data: unknown; error: { code?: string; message: string } | null };
const db = vi.hoisted(() => ({
  reply: { data: null, error: null } as Reply,
  calls: [] as [string, Record<string, unknown>][],
  singles: 0,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseClient: {},
  createAuthedClient: () => ({
    // Who is writing, for the household check every write makes first
    // (lib/household-scope.server.ts). No household is sent here: a legacy tab.
    auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        single: async () => ({ data: { household_id: "hh1", user_type: "primary_manager" } }),
      };
      return q;
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      db.calls.push([name, args]);
      return {
        single: async () => {
          db.singles += 1;
          return db.reply;
        },
      };
    },
  }),
}));

import { renewHelperInviteFn } from "./people.actions";

const HP = uid(2);
const renew = (helperId = HP) =>
  renewHelperInviteFn({ data: { token: TOKEN, helperId } } as Parameters<
    typeof renewHelperInviteFn
  >[0]);

beforeEach(() => {
  db.reply = { data: null, error: null };
  db.calls = [];
  db.singles = 0;
});

describe("renewHelperInviteFn", () => {
  it("calls renew_helper_invite with the member's id and reads the one row it returns", async () => {
    db.reply = {
      data: { helper_id: HP, code: "NEWCDE", expires_at: "2026-12-09T00:00:00Z" },
      error: null,
    };
    expect(await renew()).toEqual({
      status: "renewed",
      helperId: HP,
      code: "NEWCDE",
      expiresAt: "2026-12-09T00:00:00Z",
    });
    expect(db.calls).toEqual([["renew_helper_invite", { p_helper_id: HP }]]);
    expect(db.singles).toBe(1);
  });

  it("reports unsupported, without throwing, when the function is missing (PGRST202, HTTP 404)", async () => {
    db.reply = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    expect(await renew()).toEqual({ status: "unsupported" });
  });

  it("reports unsupported for a missing column (42703 or PGRST204) too", async () => {
    db.reply = { data: null, error: { code: "42703", message: "column does not exist" } };
    expect(await renew()).toEqual({ status: "unsupported" });
    db.reply = { data: null, error: { code: "PGRST204", message: "no column" } };
    expect(await renew()).toEqual({ status: "unsupported" });
  });

  it.each([
    "Not authenticated",
    "Forbidden: only the main manager or a co-manager can renew an invite",
    "Invite not found",
    "Only an invite nobody has claimed yet can be renewed",
    "Couldn't make a new code. Try again.",
  ])("throws the database's own message: %s", async (message) => {
    db.reply = { data: null, error: { code: "P0001", message } };
    await expect(renew()).rejects.toThrow(message);
  });

  it("throws, not 'unsupported', on a failure that carries no code (a dropped connection)", async () => {
    db.reply = { data: null, error: { message: "fetch failed" } };
    await expect(renew()).rejects.toThrow("fetch failed");
  });

  it("throws the plain fallback when the database answers with nothing at all", async () => {
    db.reply = { data: null, error: null };
    await expect(renew()).rejects.toThrow("Couldn't make a new code. Try again.");
  });
});
