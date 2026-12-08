import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN, uid } from "@/test/ids";

// Boundaries only: the server-function wrapper (which here also runs the
// validator, as the real one does), the Supabase client and the locale cookie.
// The handler and the guards are the real code.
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

const M1 = uid(1);

type Result = { data: unknown; error: { message: string } | null };
const db = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  profile: { household_id: "h1", user_type: "primary_manager" } as {
    household_id: string | null;
    user_type: string;
  } | null,
  update: { data: [{ id: "00000000-0000-4000-8000-000000000001" }], error: null } as Result,
  updates: [] as unknown[],
  filters: [] as [string, unknown][],
}));
vi.mock("@/lib/supabase", () => ({
  supabaseClient: {},
  createAuthedClient: () => ({
    auth: { getUser: async () => ({ data: { user: db.user }, error: null }) },
    from: (table: string) => {
      if (table === "user_profiles") {
        const q = { select: () => q, eq: () => q, single: async () => ({ data: db.profile }) };
        return q;
      }
      const q = {
        update: (patch: unknown) => {
          db.updates.push(patch);
          return q;
        },
        eq: (col: string, val: unknown) => {
          db.filters.push([col, val]);
          return q;
        },
        select: async () => db.update,
      };
      return q;
    },
  }),
}));

import { setHelperEmploymentFn } from "./stations.actions";

const call = (employment: unknown, helperId = M1) =>
  setHelperEmploymentFn({
    data: { token: TOKEN, helperId, employment: employment as "live-in" },
  } as Parameters<typeof setHelperEmploymentFn>[0]);

beforeEach(() => {
  db.user = { id: "u1" };
  db.profile = { household_id: "h1", user_type: "primary_manager" };
  db.update = { data: [{ id: M1 }], error: null };
  db.updates = [];
  db.filters = [];
});

describe("setHelperEmploymentFn", () => {
  it.each(["primary_manager", "co_manager"])(
    "lets a %s change it, in her own household",
    async (role) => {
      db.profile = { household_id: "h1", user_type: role };
      await expect(call("live-out")).resolves.toEqual({ ok: true });
      expect(db.updates).toEqual([{ employment: "live-out" }]);
      expect(db.filters).toEqual([
        ["id", M1],
        ["household_id", "h1"],
      ]);
    },
  );

  it.each(["remote_admin", "helper", "", "PRIMARY_MANAGER"])(
    "refuses %j and writes nothing",
    async (role) => {
      db.profile = { household_id: "h1", user_type: role };
      await expect(call("live-out")).rejects.toThrow(/Only the primary manager or a co-manager/);
      expect(db.updates).toEqual([]);
    },
  );

  it("refuses a caller with no profile or no household, writing nothing", async () => {
    db.profile = null;
    await expect(call("live-in")).rejects.toThrow();
    db.profile = { household_id: null, user_type: "primary_manager" };
    await expect(call("live-in")).rejects.toThrow();
    expect(db.updates).toEqual([]);
  });

  it("refuses an invalid token", async () => {
    db.user = null;
    await expect(call("live-in")).rejects.toThrow();
    expect(db.updates).toEqual([]);
  });

  it.each([
    "",
    "live_in",
    "LIVE-IN",
    " live-in",
    "live-in ",
    "on-site",
    "stay-out",
    null,
    undefined,
    0,
    {},
    ["live-in"],
    "live-in'; drop table helper_profiles;--",
  ])("rejects the invalid value %j before the database is touched", async (value) => {
    await expect(call(value)).rejects.toThrow("Choose On-site or Stay-out.");
    expect(db.updates).toEqual([]);
  });

  it("says so when no row changed (another household's member, or gone)", async () => {
    db.update = { data: [], error: null };
    await expect(call("live-out", uid(99))).rejects.toThrow(
      "Couldn't change where that person lives",
    );
  });

  it("passes on a refusal from the database, e.g. the member-own-update guard", async () => {
    db.update = {
      data: null,
      error: { message: "Only your availability can be changed from your app" },
    };
    await expect(call("live-out")).rejects.toThrow("Only your availability can be changed");
  });
});
