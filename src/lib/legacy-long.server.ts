import { AppError } from "@/lib/app-error";
import { currentT } from "@/lib/i18n/current-t";
import { legacyLongFields } from "@/lib/input-validation";
import type { createAuthedClient } from "@/lib/supabase";

/**
 * Rows saved before the length limits may hold a title or name longer than
 * today's limit (no database CHECK ever stopped it: security finding F8). The
 * edit validators let such a text through up to the legacy ceiling and flag it
 * (input-validation.ts, `legacyCeiling`); this accepts it only when it is
 * exactly what the row holds now, so opening and saving an old row, or
 * changing another field of it, still works, and shortening it works, but
 * nobody can write a new over-long text with an edit.
 *
 * Costs one read, and only when a flagged field is present.
 */

type Client = ReturnType<typeof createAuthedClient>;

export type LegacyColumn = {
  /** The column that holds it now. */
  column: string;
  /** Which field the message names (`common.fields.<label>`). */
  label: string;
  /** The limit shown in the message. */
  max: number;
};

/** The same text as stored, ignoring the whitespace the validator tidies. */
// eslint-disable-next-line no-control-regex
const tidy = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\s]+/g, " ").trim();

function valueAt(data: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (obj, key) =>
        obj && typeof obj === "object" ? (obj as Record<string, unknown>)[key] : undefined,
      data,
    );
}

export async function guardLegacyLong(
  client: Client,
  table: string,
  id: string,
  data: object,
  fields: Record<string, LegacyColumn>,
): Promise<void> {
  const flagged = legacyLongFields(data).filter((path) => path in fields);
  if (flagged.length === 0) return;

  const columns = [...new Set(flagged.map((path) => fields[path].column))];
  const { data: row } = await client
    .from(table)
    .select(columns.join(","))
    .eq("id", id)
    .maybeSingle();
  const current = (row ?? {}) as unknown as Record<string, unknown>;

  for (const path of flagged) {
    const { column, label, max } = fields[path];
    const stored = current[column];
    const sent = valueAt(data, path);
    if (typeof stored === "string" && typeof sent === "string" && tidy(stored) === tidy(sent)) {
      continue;
    }
    const t = currentT() as unknown as (key: string, vars?: unknown) => string;
    throw new AppError(
      "INVALID_INPUT",
      t("common.validation.tooLong", { field: t(`common.fields.${label}`), max }),
      { field: path },
    );
  }
}
