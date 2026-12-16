// A database function (or the column behind it) that a newer web build calls but
// the database may not have yet: the SQL files are applied by hand and lag behind
// the code. The sibling of optional-column.ts for RPC calls and for the part of the
// app that needs to remember "not there" for the whole browser session.
//
// A call to a missing function answers PGRST202 (HTTP 404); Postgres itself says
// 42883. A missing column answers 42703 on a read and PGRST204 on a write.

import { isMissingColumnError } from "./optional-column";

type ErrorLike = { code?: string | null; message?: string | null } | null | undefined;

/** PostgREST PGRST202 (no such function in the schema cache) or Postgres 42883 (undefined function). */
export function isMissingFunctionError(error: ErrorLike): boolean {
  return !!error && (error.code === "PGRST202" || error.code === "42883");
}

/** The function, or the column it needs, is not in this database yet. */
export function isMissingFeatureError(error: ErrorLike): boolean {
  return isMissingFunctionError(error) || isMissingColumnError(error);
}

const STORAGE_PREFIX = "linara:db-lacks:";
const lacking = new Set<string>();

function storage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** Whether `key` was found missing earlier in this browser session. */
export function isKnownMissing(key: string): boolean {
  if (lacking.has(key)) return true;
  if (storage()?.getItem(STORAGE_PREFIX + key) === "1") {
    lacking.add(key);
    return true;
  }
  return false;
}

/** Remember for this browser session (a reload keeps it, a new tab starts fresh). */
export function markMissing(key: string): void {
  lacking.add(key);
  try {
    storage()?.setItem(STORAGE_PREFIX + key, "1");
  } catch {
    // Storage refused: the in-memory memory still holds until a reload.
  }
}

/** The database does have it after all (a read returned the column): forget the answer. */
export function clearMissing(key: string): void {
  lacking.delete(key);
  try {
    storage()?.removeItem(STORAGE_PREFIX + key);
  } catch {
    // Nothing to forget.
  }
}

/** Test hook: forget everything learned. */
export function resetMissing(): void {
  lacking.clear();
  try {
    const s = storage();
    if (!s) return;
    for (const k of Object.keys(s)) if (k.startsWith(STORAGE_PREFIX)) s.removeItem(k);
  } catch {
    // Nothing to forget.
  }
}
