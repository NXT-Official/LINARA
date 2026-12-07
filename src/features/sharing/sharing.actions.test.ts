import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN, uid } from "@/test/ids";

const client = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/lib/supabase", () => ({ createAuthedClient: () => client.current }));
// The framework's request plumbing is the boundary: run validator then handler directly.
vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start")>()),
  createServerFn: () => {
    let validate = (d: unknown) => d;
    const builder = {
      validator: (v: (d: unknown) => unknown) => {
        validate = v;
        return builder;
      },
      handler: (h: (a: { data: unknown }) => unknown) => (arg: { data: unknown }) =>
        Promise.resolve().then(() => h({ data: validate(arg.data) })),
    };
    return builder;
  },
}));

import { resetOptionalColumns } from "@/lib/optional-column";

import { createPlaceFn, listSharingFn, updatePlaceFn } from "./sharing.actions";

type Reply = { data?: unknown; error?: { code?: string; message?: string } | null };
type Op = { op: string; payload?: unknown; select?: string };

/** A Supabase stand-in at the network edge: household_places answers are scripted, everything else is empty. */
function fakeDb(places: Reply[]) {
  const ops: Op[] = [];
  const script = [...places];
  client.current = {
    rpc: async () => ({ data: [], error: null }),
    // Who is writing, for the household check every write makes first
    // (lib/household-scope.server.ts). No household is sent here: a legacy tab.
    auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
    from: (table: string) => {
      const op: Op = { op: "read" };
      const b: Record<string, unknown> = {};
      for (const m of ["order", "eq", "single"]) b[m] = () => b;
      b.insert = (payload: unknown) => {
        op.op = "insert";
        op.payload = payload;
        return b;
      };
      b.update = (payload: unknown) => {
        op.op = "update";
        op.payload = payload;
        return b;
      };
      b.select = (cols: string) => {
        op.select = cols;
        return b;
      };
      b.then = (resolve: (v: unknown) => unknown) => {
        if (table === "user_profiles") {
          return resolve({
            data: { household_id: "h1", user_type: "primary_manager" },
            error: null,
          });
        }
        if (table !== "household_places") return resolve({ data: [], error: null });
        ops.push(op);
        const next = script.shift();
        if (!next) throw new Error("unscripted household_places " + op.op);
        return resolve({ data: null, error: null, ...next });
      };
      return b;
    },
  };
  return ops;
}

const missingRead = { code: "42703", message: "column household_places.detail does not exist" };
const missingWrite = { code: "PGRST204", message: "Could not find the 'detail' column" };

beforeEach(() => resetOptionalColumns());

const HH = uid(1);
const P1 = uid(2);

describe("listSharingFn places", () => {
  it("reads the detail and says the field is available", async () => {
    fakeDb([
      {
        data: [
          { id: "1", name: "School", detail: "Katipunan" },
          { id: "2", name: "Office", detail: null },
        ],
      },
    ]);
    const out = await listSharingFn({ data: { token: TOKEN } });
    expect(out.places).toEqual([
      { id: "1", name: "School", detail: "Katipunan" },
      { id: "2", name: "Office", detail: null },
    ]);
    expect(out.placeDetailAvailable).toBe(true);
  });

  it("without the column: falls back, no throw, no detail, field unavailable, and never retried", async () => {
    const ops = fakeDb([
      { error: missingRead },
      { data: [{ id: "1", name: "School" }] },
      { data: [{ id: "1", name: "School" }] },
    ]);
    const first = await listSharingFn({ data: { token: TOKEN } });
    expect(first.available).toBe(true);
    expect(first.places).toEqual([{ id: "1", name: "School", detail: null }]);
    expect(first.placeDetailAvailable).toBe(false);
    await listSharingFn({ data: { token: TOKEN } });
    expect(ops.map((o) => o.select)).toEqual(["id, name, detail", "id, name", "id, name"]);
  });

  it("a real read failure still throws and isn't mistaken for a missing column", async () => {
    fakeDb([{ error: { code: "57014", message: "statement timeout" } }]);
    await expect(listSharingFn({ data: { token: TOKEN } })).rejects.toThrow("statement timeout");
  });
});

describe("createPlaceFn", () => {
  const create = (name: string, detail?: string) =>
    createPlaceFn({ data: { token: TOKEN, householdId: HH, name, detail } });

  it("sends the trimmed detail when there is one", async () => {
    const ops = fakeDb([{ data: { id: "9", name: "School", detail: "Katipunan" } }]);
    const out = await create("  School ", "  Katipunan  ");
    expect(ops[0].payload).toEqual({ household_id: HH, name: "School", detail: "Katipunan" });
    expect(out).toEqual({ id: "9", name: "School", detail: "Katipunan" });
  });

  it("sends no detail at all when none, or only spaces and line breaks", async () => {
    for (const detail of [undefined, "", "   ", "\n\t "]) {
      const ops = fakeDb([{ data: { id: "9", name: "School", detail: null } }]);
      await create("School", detail);
      expect(ops[0].payload).toEqual({ household_id: HH, name: "School" });
    }
  });

  it("accepts 80 characters (80 emoji count as 80) and refuses 81 before asking the database", async () => {
    const ops = fakeDb([{ data: { id: "9", name: "A", detail: "x" } }]);
    await create("A", "😀".repeat(80));
    expect((ops[0].payload as { detail: string }).detail).toBe("😀".repeat(80));
    const ops2 = fakeDb([]);
    await expect(create("A", "😀".repeat(81))).rejects.toThrow(/80 characters/);
    await expect(create("A", "x".repeat(81))).rejects.toThrow(/80 characters/);
    expect(ops2).toHaveLength(0);
  });

  it("a CJK detail and name pass through unchanged", async () => {
    const ops = fakeDb([{ data: { id: "9", name: "学校", detail: "马尼拉市" } }]);
    await create("学校", "马尼拉市");
    expect(ops[0].payload).toMatchObject({ name: "学校", detail: "马尼拉市" });
  });

  it("a duplicate name is a friendly message, not a database code", async () => {
    fakeDb([{ error: { code: "23505", message: 'duplicate key "household_places_name_key"' } }]);
    await expect(create("School")).rejects.toThrow("There's already a place with that name");
  });

  it("when the database refuses the detail (23514) it says so", async () => {
    fakeDb([
      {
        error: {
          code: "23514",
          message: 'violates check constraint "household_places_detail_check"',
        },
      },
    ]);
    await expect(create("School", "x")).rejects.toThrow(/80 characters/);
  });

  it("without the column: the place is added by name only", async () => {
    const ops = fakeDb([
      { error: missingWrite },
      { data: { id: "9", name: "School" } },
      { data: { id: "10", name: "Office" } },
    ]);
    const out = await create("School", "Katipunan");
    expect(out).toEqual({ id: "9", name: "School", detail: null });
    expect(ops[1].payload).toEqual({ household_id: HH, name: "School" });
    expect(ops[1].select).toBe("id, name");
    await create("Office", "Somewhere");
    // Remembered: the next add didn't try the detail again.
    expect(ops[2].payload).toEqual({ household_id: HH, name: "Office" });
    expect(ops).toHaveLength(3);
  });
});

describe("updatePlaceFn", () => {
  const update = (name: string, detail?: string) =>
    updatePlaceFn({ data: { token: TOKEN, placeId: P1, name, detail } });

  it("renames and sets the detail in one write", async () => {
    const ops = fakeDb([{ data: [{ id: P1, name: "School", detail: "Katipunan" }] }]);
    const out = await update("  School  ", " Katipunan ");
    expect(ops[0]).toMatchObject({
      op: "update",
      payload: { name: "School", detail: "Katipunan" },
    });
    expect(out.detail).toBe("Katipunan");
  });

  it("clearing the detail (blank or only spaces) sends null, never an empty string", async () => {
    for (const blank of ["", "   ", "\n"]) {
      const ops = fakeDb([{ data: [{ id: P1, name: "School", detail: null }] }]);
      await update("School", blank);
      expect(ops[0].payload).toEqual({ name: "School", detail: null });
    }
  });

  it("leaves the detail alone when none is passed (rename only)", async () => {
    const ops = fakeDb([{ data: [{ id: P1, name: "Office", detail: "Keep" }] }]);
    await update("Office");
    expect(ops[0].payload).toEqual({ name: "Office" });
  });

  it("80 characters pass, 81 are refused before the database is asked", async () => {
    const ops = fakeDb([{ data: [{ id: P1, name: "A", detail: "x" }] }]);
    await update("A", "x".repeat(80));
    expect((ops[0].payload as { detail: string }).detail).toHaveLength(80);
    const none = fakeDb([]);
    await expect(update("A", "x".repeat(81))).rejects.toThrow(/80 characters/);
    expect(none).toHaveLength(0);
  });

  it("an empty or 41-character name is refused before the database is asked", async () => {
    const none = fakeDb([]);
    await expect(update("   ")).rejects.toThrow("The name is required.");
    await expect(update("n".repeat(41))).rejects.toThrow(/40 characters/);
    expect(none).toHaveLength(0);
  });

  it("a duplicate name on rename is the friendly message", async () => {
    fakeDb([{ error: { code: "23505", message: "duplicate key" } }]);
    await expect(update("School")).rejects.toThrow("There's already a place with that name");
  });

  it("a refused role (zero rows updated) is an error, not a silent success", async () => {
    fakeDb([{ data: [] }]);
    await expect(update("School", "x")).rejects.toThrow(/main or co-manager/);
  });

  it("surfaces other database errors", async () => {
    fakeDb([{ error: { code: "XX000", message: "connection reset" } }]);
    await expect(update("School")).rejects.toThrow("connection reset");
  });

  it("without the column: still renames, silently without the detail, and doesn't retry later", async () => {
    const ops = fakeDb([
      { error: missingWrite },
      { data: [{ id: P1, name: "School" }] },
      { data: [{ id: P1, name: "Office" }] },
    ]);
    const out = await update("School", "Katipunan");
    expect(out).toEqual({ id: P1, name: "School", detail: null });
    expect(ops[1].payload).toEqual({ name: "School" });
    expect(ops[1].select).toBe("id, name");
    await update("Office", "Elsewhere");
    expect(ops[2].payload).toEqual({ name: "Office" });
    expect(ops).toHaveLength(3);
  });
});
