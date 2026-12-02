// A column that a newer web build reads or writes but the database may not have
// yet (the SQL files are applied by hand and lag behind the code). Ask once; if
// Postgres says the column doesn't exist, run the old query instead and
// remember that for a while so every later call goes straight to the old query.

type ErrorLike = { code?: string | null; message?: string | null } | null | undefined;

/** Postgres 42703 (undefined column, on a read) or PostgREST PGRST204 (column not in the schema cache, on a write). */
export function isMissingColumnError(error: ErrorLike): boolean {
  return !!error && (error.code === "42703" || error.code === "PGRST204");
}

/** How long a "column is missing" answer is trusted, so the SQL being applied later is noticed. */
export const MISSING_COLUMN_MEMORY_MS = 10 * 60_000;

const missingSince = new Map<string, number>();

/** Whether `key` is currently known to be missing (answered without asking the database). */
export function isColumnKnownMissing(key: string): boolean {
  const at = missingSince.get(key);
  if (at === undefined) return false;
  if (Date.now() - at >= MISSING_COLUMN_MEMORY_MS) {
    missingSince.delete(key);
    return false;
  }
  return true;
}

/** Test hook: forget everything learned. */
export function resetOptionalColumns(): void {
  missingSince.clear();
}

/**
 * Runs `attempt(true)` (the query that names the column). If it fails because
 * the column doesn't exist, remembers that under `key` and runs `attempt(false)`
 * (the old query). While `key` is remembered, only `attempt(false)` runs.
 * Any other error is returned as it is, never retried. `columnPresent` says
 * which query produced the result.
 */
export async function withOptionalColumn<R extends { error: ErrorLike }>(
  key: string,
  attempt: (withColumn: boolean) => PromiseLike<R>,
): Promise<R & { columnPresent: boolean }> {
  if (isColumnKnownMissing(key)) {
    return { ...(await attempt(false)), columnPresent: false };
  }
  const first = await attempt(true);
  if (!isMissingColumnError(first.error)) return { ...first, columnPresent: true };
  missingSince.set(key, Date.now());
  return { ...(await attempt(false)), columnPresent: false };
}
