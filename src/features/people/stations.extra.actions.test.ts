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

type Result = { data: unknown; error: { message: string; code?: string } | null };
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

import { setHelperExtraStationsFn } from "./stations.actions";

const call = (extraStations: unknown, helperId = M1) =>
  setHelperExtraStationsFn({
    data: { token: TOKEN, helperId, extraStations: extraStations as string[] },
  } as Parameters<typeof setHelperExtraStationsFn>[0]);

beforeEach(() => {
  db.user = { id: "u1" };
  db.profile = { household_id: "h1", user_type: "primary_manager" };
  db.update = { data: [{ id: M1 }], error: null };
  db.updates = [];
  db.filters = [];
});

describe("setHelperExtraStationsFn", () => {
  it.each(["primary_manager", "co_manager"])(
    "lets a %s save the tags, scoped to her household",
    async (role) => {
      db.profile = { household_id: "h1", user_type: role };
      await expect(call(["Driver", "Cook"])).resolves.toEqual({ ok: true });
      expect(db.updates).toEqual([{ extra_stations: ["Driver", "Cook"] }]);
      expect(db.filters).toEqual([
        ["id", M1],
        ["household_id", "h1"],
      ]);
    },
  );

  it("accepts none, and exactly four", async () => {
    await expect(call([])).resolves.toEqual({ ok: true });
    await expect(call(["A", "B", "C", "D"])).resolves.toEqual({ ok: true });
    expect(db.updates).toEqual([{ extra_stations: [] }, { extra_stations: ["A", "B", "C", "D"] }]);
  });

  it("tidies spacing the way station names are tidied", async () => {
    await call(["  Night   Guard "]);
    expect(db.updates).toEqual([{ extra_stations: ["Night Guard"] }]);
  });

  it.each(["remote_admin", "helper", "", "PRIMARY_MANAGER"])(
    "refuses %j and writes nothing",
    async (role) => {
      db.profile = { household_id: "h1", user_type: role };
      await expect(call(["Driver"])).rejects.toThrow(/Only the main manager or a co-manager/);
      expect(db.updates).toEqual([]);
    },
  );

  it("refuses a bad token or a caller with no household, writing nothing", async () => {
    db.user = null;
    await expect(call(["Driver"])).rejects.toThrow();
    db.user = { id: "u1" };
    db.profile = { household_id: null, user_type: "primary_manager" };
    await expect(call(["Driver"])).rejects.toThrow();
    expect(db.updates).toEqual([]);
  });

  it.each([
    ["five tags", ["A", "B", "C", "D", "E"]],
    ["a hundred tags", Array.from({ length: 100 }, (_, i) => `S${i}`)],
    ["a string, not a list", "Driver"],
    ["null", null],
    ["undefined", undefined],
    ["an object", { 0: "Driver" }],
    ["a number in the list", [1]],
    ["null in the list", ["Driver", null]],
    ["a blank name", [""]],
    ["a whitespace-only name", ["   "]],
    ["a 31-character name", ["x".repeat(31)]],
    ["a name with a NUL", ["Dri\u0000ver"]],
    ["a nested list", [["Driver"]]],
  ])("rejects %s before the database is touched", async (_label, value) => {
    await expect(call(value)).rejects.toThrow();
    expect(db.updates).toEqual([]);
  });

  it("rejects a non-uuid helper id", async () => {
    await expect(call(["Driver"], "not-a-uuid")).rejects.toThrow();
    expect(db.updates).toEqual([]);
  });

  it("says so when no row changed (another household's member, or gone)", async () => {
    db.update = { data: [], error: null };
    await expect(call(["Driver"], uid(99))).rejects.toThrow("Couldn't change");
  });

  it("passes on the database's refusal, e.g. an unknown station or the own-update guard", async () => {
    db.update = {
      data: null,
      error: { message: 'There\'s no station called "Pilot" in this household' },
    };
    await expect(call(["Pilot"])).rejects.toThrow('no station called "Pilot"');
  });
});
