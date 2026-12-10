import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "@/lib/app-error";
import { toClientError } from "@/lib/server-errors.server";
import en from "@/locales/en/tasks.json";
import { TOKEN, uid } from "@/test/ids";

/**
 * Audit EXP-01: a save from a stale screen (a tab opened before another
 * manager's change, or a second manager's dialog) put the old values back over
 * the newer ones, without a word. An edit now says what each field it changes
 * was when the screen read it (`expected`). The server compares that with the
 * row and refuses a field someone else has changed since, unless the row
 * already holds the new value. Fields the edit leaves alone are not sent.
 *
 * Boundaries only: the server-function wrapper (runs the validator, as the
 * real one does), the Supabase client (one ticket row, kept here, which an
 * update really changes) and the locale cookie. The handler is the real code.
 */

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
      handler: (fn: (ctx: { data: unknown; context: unknown }) => unknown) =>
        Object.assign(
          async (opts?: { data?: unknown; context?: unknown }) =>
            fn({ data: validate(opts?.data), context: opts?.context }),
          { __serverFn: true },
        ),
    };
    return builder;
  },
}));
vi.mock("@/lib/i18n/locale-cookie", () => ({ readLocale: () => "en" }));

const USER = uid(90);
const H1 = uid(1);
const TICKET = uid(50);
const ROSA = uid(10);
const LIZA = uid(11);
const MAY = uid(12);
const HOUSE2 = uid(2);
const MARKET = uid(70);

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  row: {} as Row,
  /** Each update the handler sent, as sent. */
  updates: [] as Row[],
  /** The column lists the handler read from tickets. */
  ticketReads: [] as string[],
}));

vi.mock("@/lib/supabase", () => {
  const query = (table: string) => {
    let columns = "*";
    let patch: Row | null = null;
    const ids: unknown[] = [];
    const rows = (): Row[] => {
      if (table === "user_profiles") {
        return [{ id: USER, household_id: H1, user_type: "primary_manager", full_name: "Ben" }];
      }
      if (table === "tickets") return ids.every((id) => id === db.row.id) ? [db.row] : [];
      return [];
    };
    const pick = (r: Row): Row =>
      columns === "*"
        ? { ...r }
        : Object.fromEntries(
            columns
              .split(",")
              .map((c) => c.trim())
              .map((c) => [c, r[c]]),
          );
    const q: Record<string, unknown> = {
      select: (c = "*") => {
        if (!patch) {
          columns = c;
          if (table === "tickets") db.ticketReads.push(c);
        }
        return q;
      },
      update: (p: Row) => {
        patch = p;
        return q;
      },
      eq: (column: string, value: unknown) => {
        if (column === "id") ids.push(value);
        return q;
      },
      single: async () => {
        const r = rows()[0];
        return r
          ? { data: pick(r), error: null }
          : { data: null, error: { code: "PGRST116", message: "no rows" } };
      },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
        const found = rows();
        if (patch) {
          for (const r of found) {
            db.updates.push(patch);
            Object.assign(r, patch);
          }
          return Promise.resolve({ data: found.map((r) => ({ id: r.id })), error: null }).then(
            resolve,
            reject,
          );
        }
        return Promise.resolve({ data: found.map(pick), error: null }).then(resolve, reject);
      },
    };
    return q;
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
    from: query,
  };
  return { supabaseClient: client, createAuthedClient: () => client };
});

import { updateTicketFn } from "./task.actions";

type Call = (opts: { data: unknown; context?: unknown }) => Promise<unknown>;

/** The task as both screens first read it: Rosa's, 8 PM Manila, no trip or repeat. */
const ROW: Row = {
  id: TICKET,
  household_id: H1,
  status: "todo",
  title: "Water the plants",
  notes: "Use the blue can",
  scheduled_start: "2026-12-10T12:00:00+00:00",
  helper_id: ROSA,
  duration_minutes: null,
  recurrence: null,
  from_household_id: null,
  from_place_id: null,
  to_household_id: null,
  to_place_id: null,
};

beforeEach(() => {
  db.row = { ...ROW };
  db.updates = [];
  db.ticketReads = [];
});

const save = (patch: Row, expected?: Row) =>
  (updateTicketFn as unknown as Call)({
    data: { token: TOKEN, ticketId: TICKET, patch, ...(expected ? { expected } : {}) },
    context: { shownHouseholdId: H1 },
  });
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e,
  );

describe("a task edit from a screen that is out of date", () => {
  it("refuses a time change when someone else moved the task since, and writes nothing", async () => {
    // Someone else moved it from 8 PM to 9 PM; this screen still showed 8 PM.
    db.row.scheduled_start = "2026-12-10T13:00:00+00:00";
    const err = await refusal(
      save(
        { scheduledStartIso: "2026-12-10T12:30:00.000Z" },
        { scheduledStartIso: "2026-12-10T12:00:00+00:00" },
      ),
    );
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "CONFLICT", message: en.tasks.errChangedElsewhere });
    // It reaches the browser as itself, not as a logged "something went wrong".
    expect(toClientError(err)).toBe(err);
    expect(db.updates).toEqual([]);
    expect(db.row.scheduled_start).toBe("2026-12-10T13:00:00+00:00");
  });

  it.each([
    [
      "title",
      { title: "Water the herbs" },
      { title: "Water the plants too" },
      { title: ROW.title },
    ],
    ["note, cleared elsewhere", { notes: null }, { notes: "Mine" }, { notes: ROW.notes }],
    ["note, written elsewhere", { notes: "Theirs" }, { notes: null }, { notes: ROW.notes }],
    ["helper", { helper_id: LIZA }, { helperId: MAY }, { helperId: ROSA }],
    ["helper, unassigned elsewhere", { helper_id: null }, { helperId: MAY }, { helperId: ROSA }],
    ["duration", { duration_minutes: 45 }, { durationMinutes: 30 }, { durationMinutes: null }],
    [
      "trip start",
      { from_place_id: MARKET },
      { from: { kind: "house", id: HOUSE2 } },
      { from: null },
    ],
    ["trip end", { to_household_id: HOUSE2 }, { to: { kind: "place", id: MARKET } }, { to: null }],
    ["repeat days", { recurrence: ["Mon", "Wed"] }, { recurrence: ["Fri"] }, { recurrence: null }],
  ])(
    "refuses a %s change over someone else's newer value, and writes nothing",
    async (_field, theirs, patch, expected) => {
      Object.assign(db.row, theirs);
      const before = { ...db.row };
      const err = await refusal(save(patch, expected));
      expect(err).toMatchObject({ code: "CONFLICT", message: en.tasks.errChangedElsewhere });
      expect(db.updates).toEqual([]);
      expect(db.row).toEqual(before);
    },
  );

  it("lets a change to another field through, and keeps the newer time", async () => {
    // The stale screen changed only the title; the time someone else set stays.
    db.row.scheduled_start = "2026-12-10T13:00:00+00:00";
    await save({ title: "Water the herbs" }, { title: "Water the plants" });
    expect(db.updates).toEqual([{ title: "Water the herbs" }]);
    expect(db.row).toMatchObject({
      title: "Water the herbs",
      scheduled_start: "2026-12-10T13:00:00+00:00",
    });
  });

  it("is no conflict when the row already holds the new value (the same change, twice)", async () => {
    db.row.scheduled_start = "2026-12-10T12:30:00+00:00";
    await save(
      { scheduledStartIso: "2026-12-10T12:30:00.000Z" },
      { scheduledStartIso: "2026-12-10T12:00:00+00:00" },
    );
    expect(db.updates).toHaveLength(1);
  });

  it("saves when every field it changes still holds what the screen read (no false conflict)", async () => {
    // The row's own spelling of each value: a time with microseconds and an
    // offset, a trip end in two columns, repeat days as an array.
    Object.assign(db.row, {
      scheduled_start: "2026-12-10T12:00:00.123456+00:00",
      duration_minutes: 30,
      recurrence: ["Mon", "Wed"],
      from_place_id: MARKET,
      to_household_id: HOUSE2,
    });
    await save(
      {
        title: "Water the herbs",
        notes: null,
        scheduledStartIso: "2026-12-10T13:00:00.000Z",
        helperId: null,
        durationMinutes: 45,
        from: { kind: "house", id: HOUSE2 },
        to: null,
        recurrence: ["Fri"],
      },
      {
        title: "Water the plants",
        notes: "Use the blue can",
        scheduledStartIso: "2026-12-10T12:00:00.123456+00:00",
        helperId: ROSA,
        durationMinutes: 30,
        from: { kind: "place", id: MARKET },
        to: { kind: "house", id: HOUSE2 },
        recurrence: ["Mon", "Wed"],
      },
    );
    expect(db.updates).toHaveLength(1);
    expect(db.row).toMatchObject({
      title: "Water the herbs",
      notes: null,
      scheduled_start: "2026-12-10T13:00:00.000Z",
      helper_id: null,
      duration_minutes: 45,
      from_household_id: HOUSE2,
      from_place_id: null,
      to_household_id: null,
      to_place_id: null,
      recurrence: ["Fri"],
    });
  });

  it("still calls a finished task finished, ahead of any conflict", async () => {
    Object.assign(db.row, { status: "done", title: "Someone else's title" });
    const err = await refusal(save({ title: "Mine" }, { title: "Water the plants" }));
    expect((err as Error).message).toBe(en.tasks.errFinishedTask);
    expect(db.updates).toEqual([]);
  });

  it("reads only the columns it compares, so a plain edit needs no trip or repeat columns", async () => {
    await save({ title: "Water the herbs" }, { title: "Water the plants" });
    expect(db.ticketReads).toHaveLength(1);
    expect(
      db.ticketReads[0]
        .split(",")
        .map((c) => c.trim())
        .sort(),
    ).toEqual(["status", "title"]);
  });

  it("a tab from before this release (no expected values) saves as before, unchecked", async () => {
    db.row.title = "Someone else's title";
    await save({ title: "Mine" });
    expect(db.row.title).toBe("Mine");
  });

  it.each([
    ["a number for the title", { title: 5 }],
    ["an object for the note", { notes: {} }],
    ["a megabyte of title", { title: "x".repeat(1_000_000) }],
    ["a NUL in the note", { notes: "a\u0000b" }],
    ["a time that is not one", { scheduledStartIso: "tomorrow" }],
    ["a helper id that is not one", { helperId: "rosa" }],
  ])("refuses %s in the expected values before touching the database", async (_why, expected) => {
    const err = await refusal(save({ title: "Water the herbs" }, expected));
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "INVALID_INPUT" });
    expect(db.ticketReads).toEqual([]);
    expect(db.updates).toEqual([]);
  });
});
