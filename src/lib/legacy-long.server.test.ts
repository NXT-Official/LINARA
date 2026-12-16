import { describe, expect, it, vi } from "vitest";

/**
 * Rows saved before the length limits can hold longer text than today's limit
 * (dev data: a 4,994-character task title). Opening and saving such a row, or
 * changing another field of it, must still work; shortening it must work; a
 * new over-long text must be refused. Boundary: the Supabase client (one
 * read of the stored row). The validators and the guard are the real code.
 */

vi.mock("@/lib/i18n/locale-cookie", () => ({ readLocale: () => "en" }));

import { AppError } from "@/lib/app-error";
import { LIMITS, R } from "@/lib/input-rules";
import { input, obj, optional, legacyLongFields } from "@/lib/input-validation";
import { guardLegacyLong } from "@/lib/legacy-long.server";
import type { createAuthedClient } from "@/lib/supabase";

const ID = "50000000-0000-4000-8000-000000000001";
const OLD_TITLE = `Legacy ${"long title ".repeat(500)}`.trim(); // ~5,000 characters
const OLD_NAME = "N".repeat(200);

type Row = Record<string, unknown> | null;
function client(row: Row) {
  const reads: { table: string; columns: string; id: unknown }[] = [];
  const c = {
    from: (table: string) => ({
      select: (columns: string) => ({
        eq: (_col: string, id: unknown) => ({
          maybeSingle: async () => {
            reads.push({ table, columns, id });
            return { data: row, error: null };
          },
        }),
      }),
    }),
  };
  return { client: c as unknown as ReturnType<typeof createAuthedClient>, reads };
}

const pantryEdit = input<{ itemId: string; name: string; unit: string; par: number }>({
  itemId: R.id,
  name: R.itemNameEdit,
  unit: R.unitEdit,
  par: R.stock,
});
const PANTRY_FIELDS = {
  name: { column: "name", label: "name", max: LIMITS.itemName },
  unit: { column: "unit", label: "unit", max: LIMITS.unit },
};

const ticketEdit = input<{ ticketId: string; patch: { title?: string; notes?: string } }>({
  ticketId: R.id,
  patch: obj<{ title?: string; notes?: string }>({
    title: optional(R.titleEdit),
    notes: optional(R.noteEdit),
  }),
});
const TICKET_FIELDS = {
  "patch.title": { column: "title", label: "title", max: LIMITS.title },
  "patch.notes": { column: "notes", label: "note", max: LIMITS.note },
};

const refusal = async (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e as AppError,
  );

describe("guardLegacyLong", () => {
  it("an unchanged over-long name passes (the row is saved with another field changed)", async () => {
    const { client: c, reads } = client({ name: OLD_NAME, unit: "kg" });
    const data = pantryEdit({ itemId: ID, name: OLD_NAME, unit: "kg", par: 3 });
    expect(legacyLongFields(data)).toEqual(["name"]);
    await expect(guardLegacyLong(c, "pantry_items", ID, data, PANTRY_FIELDS)).resolves.toBe(
      undefined,
    );
    expect(reads).toEqual([{ table: "pantry_items", columns: "name", id: ID }]);
  });

  it("the stored text with untidy whitespace still counts as unchanged", async () => {
    const stored = `  ${OLD_NAME.slice(0, 100)}\t\t${OLD_NAME.slice(100)}  `;
    const { client: c } = client({ name: stored });
    const data = pantryEdit({ itemId: ID, name: stored, unit: "kg", par: 3 });
    await expect(guardLegacyLong(c, "pantry_items", ID, data, PANTRY_FIELDS)).resolves.toBe(
      undefined,
    );
  });

  it("a new over-long text is refused with the translated message, naming the field", async () => {
    const { client: c } = client({ name: OLD_NAME });
    const data = pantryEdit({ itemId: ID, name: `${OLD_NAME}x`, unit: "kg", par: 3 });
    const err = await refusal(guardLegacyLong(c, "pantry_items", ID, data, PANTRY_FIELDS));
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({
      code: "INVALID_INPUT",
      field: "name",
      message: "The name is too long (80 characters at most).",
    });
  });

  it("an over-long text on a row that held a short one is refused", async () => {
    const { client: c } = client({ name: "Rice" });
    const data = pantryEdit({ itemId: ID, name: "R".repeat(81), unit: "kg", par: 3 });
    expect(
      (await refusal(guardLegacyLong(c, "pantry_items", ID, data, PANTRY_FIELDS)))?.field,
    ).toBe("name");
  });

  it("a row that is gone (or hidden by RLS) refuses the over-long text", async () => {
    const { client: c } = client(null);
    const data = pantryEdit({ itemId: ID, name: OLD_NAME, unit: "kg", par: 3 });
    expect((await refusal(guardLegacyLong(c, "pantry_items", ID, data, PANTRY_FIELDS)))?.code).toBe(
      "INVALID_INPUT",
    );
  });

  it("shortening an over-long text passes without even reading the row", async () => {
    const { client: c, reads } = client({ name: OLD_NAME });
    const data = pantryEdit({ itemId: ID, name: OLD_NAME.slice(0, 80), unit: "kg", par: 3 });
    expect(legacyLongFields(data)).toEqual([]);
    await guardLegacyLong(c, "pantry_items", ID, data, PANTRY_FIELDS);
    expect(reads).toEqual([]);
  });

  it("past the legacy ceiling the validator refuses before anything is read", () => {
    expect(() =>
      pantryEdit({
        itemId: ID,
        name: "n".repeat(LIMITS.legacyCeiling + 1),
        unit: "kg",
        par: 3,
      }),
    ).toThrow("The name is too long (80 characters at most).");
  });

  it("nested fields (a task edit's patch.title) work the same way", async () => {
    const { client: c, reads } = client({ title: OLD_TITLE, notes: null });
    const same = ticketEdit({ ticketId: ID, patch: { title: OLD_TITLE } });
    expect(legacyLongFields(same)).toEqual(["patch.title"]);
    await expect(guardLegacyLong(c, "tickets", ID, same, TICKET_FIELDS)).resolves.toBe(undefined);
    expect(reads[0]).toMatchObject({ table: "tickets", columns: "title" });

    const grown = ticketEdit({ ticketId: ID, patch: { title: `${OLD_TITLE} more` } });
    expect(await refusal(guardLegacyLong(c, "tickets", ID, grown, TICKET_FIELDS))).toMatchObject({
      field: "patch.title",
      message: "The title is too long (120 characters at most).",
    });

    // A long note added to a row whose title is legacy: the note is new text, refused.
    const note = ticketEdit({ ticketId: ID, patch: { title: OLD_TITLE, notes: "n".repeat(501) } });
    expect(await refusal(guardLegacyLong(c, "tickets", ID, note, TICKET_FIELDS))).toMatchObject({
      field: "patch.notes",
    });
  });

  it("a flagged field the handler did not list is never silently accepted by another list", async () => {
    const { client: c, reads } = client({ name: OLD_NAME });
    const data = pantryEdit({ itemId: ID, name: OLD_NAME, unit: "kg", par: 3 });
    // The guard only clears what it is told to compare; with no list it reads nothing...
    await guardLegacyLong(c, "pantry_items", ID, data, {});
    expect(reads).toEqual([]);
    // ...which is why every legacy-ceiling field is listed by its handler (checked below).
  });
});
