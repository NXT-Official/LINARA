import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN } from "@/test/ids";

/**
 * The six database functions that act on "the household the account is in
 * now" get the household the screen showed (p_household_id), so a switch
 * landing between the server's check and the call is refused by the database
 * (supabase/add-household-changed-guard.sql) instead of acting on the other
 * household. Until a database has the overloads, the call falls back to the
 * old shape.
 *
 * Boundaries only: the server-function wrapper (runs the validator, passes the
 * client's context), the Supabase client (a small fake database below), push
 * notifications and the locale cookie. The handlers, the household check and
 * the guard helper are the real code.
 */

const H1 = "10000000-0000-4000-8000-000000000001"; // the household the screen shows
const H2 = "10000000-0000-4000-8000-000000000002"; // where a switch moved the account
const H3 = "10000000-0000-4000-8000-000000000003";
const USER = "00000000-0000-4000-8000-0000000000aa";
const OTHER = "00000000-0000-4000-8000-0000000000bb";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate: (d: unknown) => unknown = (d) => d;
    const builder = {
      middleware: () => builder,
      validator: (fn: (d: unknown) => unknown) => {
        validate = fn;
        return builder;
      },
      inputValidator: (fn: (d: unknown) => unknown) => builder.validator(fn),
      handler:
        (fn: (ctx: { data: unknown; context: unknown }) => unknown) =>
        async (opts?: { data?: unknown; context?: unknown }) =>
          fn({ data: validate(opts?.data), context: opts?.context }),
    };
    return builder;
  },
}));
vi.mock("@/lib/i18n/locale-cookie", () => ({ readLocale: () => "en" }));
vi.mock("@/features/notifications/push", () => ({ pushToHelper: vi.fn() }));

type PgError = { code: string; message: string; details: string | null; hint: string | null };
type Reply = { data: unknown; error: PgError | null };

const db = vi.hoisted(() => ({
  /** The account's household when the server's check reads it. */
  profileHousehold: null as string | null,
  /** The account's household when the RPC runs (a switch in between); undefined: unchanged. */
  householdAtCall: undefined as string | null | undefined,
  names: {} as Record<string, string>,
  /** Which functions this database has. */
  hasOverload: true,
  hasOld: true,
  /** Data each shape answers with on success, by function. */
  okNew: {} as Record<string, unknown>,
  okOld: {} as Record<string, unknown>,
  /** A forced answer for every call that names p_household_id (or for every call). */
  forceNew: null as Reply | null,
  forceAll: null as Reply | null,
  calls: [] as [string, Record<string, unknown> | undefined][],
}));

vi.mock("@/lib/supabase", () => {
  const missing = (name: string, args?: Record<string, unknown>): PgError => ({
    code: "PGRST202",
    message: `Could not find the function public.${name}(${Object.keys(args ?? {}).join(", ")}) in the schema cache`,
    details:
      "Searched for the function without parameters or with a single unnamed json/jsonb parameter",
    hint: null,
  });

  const answer = (name: string, args?: Record<string, unknown>): Reply => {
    if (db.forceAll) return db.forceAll;
    if (args && "p_household_id" in args) {
      if (db.forceNew) return db.forceNew;
      if (!db.hasOverload) return { data: null, error: missing(name, args) };
      const now = db.householdAtCall === undefined ? db.profileHousehold : db.householdAtCall;
      if (now !== args.p_household_id) {
        return {
          data: null,
          error: {
            code: "P0001",
            message: "HOUSEHOLD_CHANGED",
            details: now ?? "",
            hint: "household_changed",
          },
        };
      }
      return { data: db.okNew[name] ?? null, error: null };
    }
    if (!db.hasOld) return { data: null, error: missing(name, args) };
    return { data: db.okOld[name] ?? null, error: null };
  };

  const table = (name: string) => {
    let id: unknown;
    const row = () => {
      if (name === "user_profiles") {
        return {
          household_id: db.profileHousehold,
          user_type: "primary_manager",
          full_name: "Ben",
        };
      }
      if (name === "households") {
        const key = String(id);
        return key in db.names ? { name: db.names[key], timezone: "Asia/Manila" } : null;
      }
      return null;
    };
    const q = {
      select: () => q,
      eq: (_col: string, value: unknown) => {
        id = value;
        return q;
      },
      single: async () => ({ data: row(), error: null }),
      maybeSingle: async () => ({ data: row(), error: null }),
    };
    return q;
  };

  const client = {
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
    from: table,
    rpc: (name: string, args?: Record<string, unknown>) => {
      // Recorded exactly as called: no second argument stays undefined.
      db.calls.push(args === undefined ? [name, undefined] : [name, args]);
      const reply = answer(name, args);
      return {
        maybeSingle: async () => reply,
        then: (resolve: (v: Reply) => unknown, reject?: (e: unknown) => unknown) =>
          Promise.resolve(reply).then(resolve, reject),
      };
    },
  };
  return { supabaseClient: client, createAuthedClient: () => client };
});

import { createAppointmentFn, prepsToRpc } from "@/features/appointments/appointment.actions";
import {
  createManagerInviteFn,
  leaveHouseholdFn,
  removeManagerFn,
  setManagerRoleFn,
} from "@/features/people/household.actions";
import { spawnRoutineTasksFn } from "@/features/tasks/task.actions";

import { HOUSEHOLD_CHANGED, HouseholdChangedError } from "./household-scope";
import { isHouseholdChangedError } from "./household-rpc.server";
import { resetMissing } from "./optional-rpc";

type Run = (opts: { data: unknown; context?: unknown }) => Promise<unknown>;

const ISO = "2026-12-04T01:00:00.000Z";
const PREP = {
  title: "Pack bags",
  helperId: "",
  scheduledStartIso: "2026-12-04T00:00:00.000Z",
  leadMinutes: 60,
};

type Spec = {
  fn: Run;
  rpc: string;
  input: Record<string, unknown>;
  /** Today's arguments; undefined: called with none. */
  oldArgs: Record<string, unknown> | undefined;
  okNew: unknown;
  okOld: unknown;
  /** What the server function returns for each answer. */
  resultNew: unknown;
  resultOld: unknown;
  /** The function's own error, for an error it doesn't recognise. */
};

const SPECS: Record<string, Spec> = {
  leaveHouseholdFn: {
    fn: leaveHouseholdFn as unknown as Run,
    rpc: "leave_household",
    input: { token: TOKEN },
    oldArgs: undefined,
    okNew: { household_id: H2, user_type: "co_manager" },
    okOld: { household_id: H3, user_type: "primary_manager" },
    resultNew: { householdId: H2, userType: "co_manager", timeZone: "Asia/Manila" },
    resultOld: { householdId: H3, userType: "primary_manager", timeZone: "Asia/Manila" },
  },
  setManagerRoleFn: {
    fn: setManagerRoleFn as unknown as Run,
    rpc: "set_manager_role",
    input: { token: TOKEN, userId: OTHER, role: "co_manager" },
    oldArgs: { p_user_id: OTHER, p_role: "co_manager" },
    okNew: null,
    okOld: null,
    resultNew: { ok: true },
    resultOld: { ok: true },
  },
  removeManagerFn: {
    fn: removeManagerFn as unknown as Run,
    rpc: "remove_manager",
    input: { token: TOKEN, userId: OTHER },
    oldArgs: { p_user_id: OTHER },
    okNew: null,
    okOld: null,
    resultNew: { ok: true },
    resultOld: { ok: true },
  },
  createManagerInviteFn: {
    fn: createManagerInviteFn as unknown as Run,
    rpc: "create_manager_invite",
    input: { token: TOKEN, role: "co_manager" },
    oldArgs: { p_role: "co_manager" },
    okNew: { id: "inv-new", code: "NEWCODE1", role: "co_manager", expires_at: ISO },
    okOld: { id: "inv-old", code: "OLDCODE1", role: "co_manager", expires_at: ISO },
    resultNew: { id: "inv-new", code: "NEWCODE1", role: "co_manager", expiresAt: ISO },
    resultOld: { id: "inv-old", code: "OLDCODE1", role: "co_manager", expiresAt: ISO },
  },
  createAppointmentFn: {
    fn: createAppointmentFn as unknown as Run,
    rpc: "create_appointment_with_preps",
    input: { token: TOKEN, title: "Dentist", scheduledTimeIso: ISO, preps: [PREP] },
    oldArgs: {
      p_title: "Dentist",
      p_scheduled_time: ISO,
      p_recipe_type: null,
      p_preps: prepsToRpc([PREP]),
    },
    okNew: "appt-new",
    okOld: "appt-old",
    resultNew: { id: "appt-new" },
    resultOld: { id: "appt-old" },
  },
  spawnRoutineTasksFn: {
    fn: spawnRoutineTasksFn as unknown as Run,
    rpc: "spawn_routine_tasks",
    input: { token: TOKEN },
    oldArgs: undefined,
    okNew: 5,
    okOld: 3,
    resultNew: { spawned: 5 },
    resultOld: { spawned: 3 },
  },
};

const NAMES = Object.keys(SPECS);
const shown = (id: unknown) => ({ shownHouseholdId: id });
const guardedArgs = (s: Spec, household = H1) => ({
  ...(s.oldArgs ?? {}),
  p_household_id: household,
});
const run = (name: string, context?: unknown) =>
  SPECS[name].fn({ data: SPECS[name].input, context });
const failure = (p: Promise<unknown>) =>
  p.then(
    () => {
      throw new Error("expected the call to fail");
    },
    (e: unknown) => e,
  );

beforeEach(() => {
  resetMissing();
  db.profileHousehold = H1;
  db.householdAtCall = undefined;
  db.names = { [H1]: "Main House", [H2]: "Beach House", [H3]: "City Flat" };
  db.hasOverload = true;
  db.hasOld = true;
  db.forceNew = null;
  db.forceAll = null;
  db.calls = [];
  db.okNew = Object.fromEntries(Object.values(SPECS).map((s) => [s.rpc, s.okNew]));
  db.okOld = Object.fromEntries(Object.values(SPECS).map((s) => [s.rpc, s.okOld]));
});

describe.each(NAMES)("%s", (name) => {
  const s = SPECS[name];

  it("sends the shown household as p_household_id and returns the guarded call's result", async () => {
    await expect(run(name, shown(H1))).resolves.toEqual(s.resultNew);
    expect(db.calls).toEqual([[s.rpc, guardedArgs(s)]]);
  });

  it("sends the shown household in its canonical (lower-case) form", async () => {
    await expect(run(name, shown(H1.toUpperCase()))).resolves.toEqual(s.resultNew);
    expect(db.calls).toEqual([[s.rpc, guardedArgs(s)]]);
  });

  it("a legacy tab (no shown household) calls today's shape, with no household invented", async () => {
    db.profileHousehold = H2;
    await expect(run(name, undefined)).resolves.toEqual(s.resultOld);
    expect(db.calls).toEqual([[s.rpc, s.oldArgs]]);
  });

  it("a database without the overload: one retry in today's shape, its result returned; the next call skips the overload", async () => {
    db.hasOverload = false;
    await expect(run(name, shown(H1))).resolves.toEqual(s.resultOld);
    expect(db.calls).toEqual([
      [s.rpc, guardedArgs(s)],
      [s.rpc, s.oldArgs],
    ]);

    db.calls = [];
    await expect(run(name, shown(H1))).resolves.toEqual(s.resultOld);
    expect(db.calls).toEqual([[s.rpc, s.oldArgs]]);
  });

  it("42883 (Postgres' own undefined function) is a missing overload too", async () => {
    db.forceNew = {
      data: null,
      error: { code: "42883", message: "function does not exist", details: null, hint: null },
    };
    await expect(run(name, shown(H1))).resolves.toEqual(s.resultOld);
    expect(db.calls).toEqual([
      [s.rpc, guardedArgs(s)],
      [s.rpc, s.oldArgs],
    ]);
  });

  it("a switch between the check and the call: HouseholdChangedError naming the household, no unguarded retry", async () => {
    db.householdAtCall = H2;
    const err = await failure(run(name, shown(H1)));
    expect(err).toBeInstanceOf(HouseholdChangedError);
    expect(err).toMatchObject({
      code: HOUSEHOLD_CHANGED,
      householdId: H2,
      householdName: "Beach House",
      message: "You switched to Beach House on another device. This page will reload.",
    });
    expect(db.calls).toEqual([[s.rpc, guardedArgs(s)]]);
  });

  it("switched out of every household (empty DETAIL): the no-household form", async () => {
    db.householdAtCall = null;
    const err = await failure(run(name, shown(H1)));
    expect(err).toBeInstanceOf(HouseholdChangedError);
    expect(err).toMatchObject({ code: HOUSEHOLD_CHANGED, householdId: null, householdName: null });
    expect(db.calls).toHaveLength(1);
  });

  it("a household whose name can't be read: the id, no name", async () => {
    db.householdAtCall = H2;
    delete db.names[H2];
    const err = await failure(run(name, shown(H1)));
    expect(err).toMatchObject({ code: HOUSEHOLD_CHANGED, householdId: H2, householdName: null });
  });

  it("the function's own P0001 (another message) passes through unchanged, not retried", async () => {
    const own = "Only the main manager can do that.";
    db.forceNew = { data: null, error: { code: "P0001", message: own, details: null, hint: null } };
    const err = await failure(run(name, shown(H1)));
    expect(err).not.toBeInstanceOf(HouseholdChangedError);
    expect((err as { code?: string }).code).toBeUndefined();
    expect((err as Error).message).toBe(own);
    expect(db.calls).toEqual([[s.rpc, guardedArgs(s)]]);
  });

  it("the text HOUSEHOLD_CHANGED in a non-P0001 error is not taken for the refusal", async () => {
    db.forceNew = {
      data: null,
      error: { code: "XX000", message: "HOUSEHOLD_CHANGED", details: H2, hint: null },
    };
    const err = await failure(run(name, shown(H1)));
    expect(err).not.toBeInstanceOf(HouseholdChangedError);
    expect((err as Error).message).toBe("HOUSEHOLD_CHANGED");
    expect(db.calls).toHaveLength(1);
  });

  it("a network failure is not retried in the old shape, and is not remembered as a missing overload", async () => {
    db.forceNew = {
      data: null,
      error: { code: "", message: "TypeError: fetch failed", details: null, hint: "" },
    };
    const err = await failure(run(name, shown(H1)));
    expect((err as Error).message).toBe("TypeError: fetch failed");
    expect(db.calls).toEqual([[s.rpc, guardedArgs(s)]]);

    db.forceNew = null;
    db.calls = [];
    await expect(run(name, shown(H1))).resolves.toEqual(s.resultNew);
    expect(db.calls).toEqual([[s.rpc, guardedArgs(s)]]);
  });

  it("the server's own check still refuses before any call", async () => {
    db.profileHousehold = H2;
    const err = await failure(run(name, shown(H1)));
    expect(err).toMatchObject({ code: HOUSEHOLD_CHANGED, householdId: H2 });
    expect(db.calls).toEqual([]);
  });
});

describe("a missing overload is remembered per function", () => {
  it("one function's missing overload doesn't send another down the old path", async () => {
    db.hasOverload = false;
    await run("removeManagerFn", shown(H1));
    db.hasOverload = true;
    db.calls = [];
    await run("setManagerRoleFn", shown(H1));
    expect(db.calls).toEqual([["set_manager_role", guardedArgs(SPECS.setManagerRoleFn)]]);
  });
});

describe("spawnRoutineTasksFn on three databases", () => {
  it("overload present: the guarded call, its count", async () => {
    await expect(run("spawnRoutineTasksFn", shown(H1))).resolves.toEqual({ spawned: 5 });
    expect(db.calls).toEqual([["spawn_routine_tasks", { p_household_id: H1 }]]);
  });

  it("only the old function: the old RPC's count, never null (null sends the board to insertRoutineTasksFn)", async () => {
    db.hasOverload = false;
    await expect(run("spawnRoutineTasksFn", shown(H1))).resolves.toEqual({ spawned: 3 });
    expect(db.calls).toEqual([
      ["spawn_routine_tasks", { p_household_id: H1 }],
      ["spawn_routine_tasks", undefined],
    ]);
  });

  it("neither: null (the insert fallback), and the next call asks only for the old function", async () => {
    db.hasOverload = false;
    db.hasOld = false;
    await expect(run("spawnRoutineTasksFn", shown(H1))).resolves.toBeNull();
    expect(db.calls).toEqual([
      ["spawn_routine_tasks", { p_household_id: H1 }],
      ["spawn_routine_tasks", undefined],
    ]);
    db.calls = [];
    await expect(run("spawnRoutineTasksFn", shown(H1))).resolves.toBeNull();
    expect(db.calls).toEqual([["spawn_routine_tasks", undefined]]);
  });
});

describe("isHouseholdChangedError", () => {
  // What supabase-js surfaces for the database's refusal (checked against linara dev).
  const refusal = {
    code: "P0001",
    message: "HOUSEHOLD_CHANGED",
    details: H2,
    hint: "household_changed",
  };

  it.each([
    ["the refusal", refusal, true],
    ["the refusal, no household now", { ...refusal, details: "" }, true],
    ["P0001 with the hint only", { ...refusal, message: "Household changed" }, true],
    ["P0001 with the message only", { ...refusal, hint: null }, true],
    [
      "another P0001",
      { code: "P0001", message: "Only the main manager can do that.", hint: null },
      false,
    ],
    ["P0001 with an empty message", { code: "P0001", message: "", hint: "" }, false],
    ["the message without P0001", { ...refusal, code: "XX000" }, false],
    ["the message without a code", { ...refusal, code: undefined }, false],
    ["lower-case message", { ...refusal, message: "household_changed", hint: null }, false],
    ["PGRST202", { code: "PGRST202", message: "Could not find the function" }, false],
    ["null", null, false],
    ["undefined", undefined, false],
  ])("%s -> %s", (_label, error, expected) => {
    expect(isHouseholdChangedError(error as never)).toBe(expected);
  });
});
