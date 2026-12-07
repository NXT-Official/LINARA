import type { PostgrestError } from "@supabase/supabase-js";

import type { createAuthedClient } from "@/lib/supabase";

import { HOUSEHOLD_CHANGED, HOUSEHOLD_ID_RE } from "./household-scope";
import { householdChangedError, type HouseholdScope } from "./household-scope.server";
import { isKnownMissing, isMissingFunctionError, markMissing } from "./optional-rpc";

/**
 * A database function that acts on "the household the account is in now"
 * (current_household_id()), called so that a household switch landing between
 * requireShownHousehold's check and the call can't make it act on the other
 * household. supabase/add-household-changed-guard.sql gives each such function
 * an overload with a required trailing p_household_id, which locks the
 * account's profile row and refuses in the same transaction when the account
 * is no longer in that household.
 *
 * - A tab from before this release (scope.legacy) calls the old shape, as before.
 * - A database without the overload (PGRST202 / 42883: the SQL is applied by
 *   hand and the live database lags) gets one retry in the old shape, and the
 *   process remembers it so later calls go straight there.
 * - The database's refusal becomes HouseholdChangedError, carrying the
 *   household the account is in now (and its name), like the server's own check.
 * - Anything else comes back as the call's error, for the caller to handle as
 *   it always has.
 */

type Client = ReturnType<typeof createAuthedClient>;

export type HouseholdRpcResult = { data: unknown; error: PostgrestError | null };

type ErrorLike =
  { code?: string | null; message?: string | null; hint?: string | null } | null | undefined;

/** The guard's refusal: SQLSTATE P0001 with message HOUSEHOLD_CHANGED or hint household_changed. */
export function isHouseholdChangedError(error: ErrorLike): boolean {
  return (
    !!error &&
    error.code === "P0001" &&
    (error.message === HOUSEHOLD_CHANGED || error.hint === "household_changed")
  );
}

/** What optional-rpc remembers when this database lacks `fn`'s guarded overload. */
export const guardedOverloadKey = (fn: string) => `household-guard:${fn}`;

/**
 * Calls `fn` with `args` (today's arguments) plus p_household_id = the
 * household the screen showed. `maybeSingle` reads the one row, as
 * `.rpc(...).maybeSingle()` does. Throws HouseholdChangedError on the
 * database's refusal; every other error is returned, not thrown.
 */
export async function rpcInShownHousehold(
  client: Client,
  scope: HouseholdScope,
  fn: string,
  args: Record<string, unknown> = {},
  options: { maybeSingle?: boolean } = {},
): Promise<HouseholdRpcResult> {
  const call = async (a: Record<string, unknown> | undefined): Promise<HouseholdRpcResult> => {
    const builder = a ? client.rpc(fn, a) : client.rpc(fn);
    return options.maybeSingle ? await builder.maybeSingle() : await builder;
  };
  // Today's call, exactly: a function with no arguments gets none.
  const oldShape = () => call(Object.keys(args).length > 0 ? args : undefined);
  const key = guardedOverloadKey(fn);

  if (scope.legacy || isKnownMissing(key)) return oldShape();

  const guarded = await call({ ...args, p_household_id: scope.householdId });
  if (isMissingFunctionError(guarded.error)) {
    markMissing(key);
    return oldShape();
  }
  if (isHouseholdChangedError(guarded.error)) {
    // DETAIL: the household the account is in now; '' when it is in none.
    const now = guarded.error?.details?.trim() ?? "";
    throw await householdChangedError(client, HOUSEHOLD_ID_RE.test(now) ? now.toLowerCase() : null);
  }
  return guarded;
}
