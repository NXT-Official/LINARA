import { currentT } from "@/lib/i18n/current-t";
import type { createAuthedClient } from "@/lib/supabase";

import {
  HOUSEHOLD_ID_RE,
  HouseholdChangedError,
  SHOWN_HOUSEHOLD_FIELD,
  householdChangedMessage,
} from "./household-scope";

export { HouseholdChangedError };

/**
 * The server's half of the stale-tab fix (household-scope.ts has the
 * browser's). Every server function that writes a household's rows calls
 * `requireShownHousehold` first, with its authenticated client and the context
 * the client sent. Enforced by src/lib/household-scope.coverage.test.ts, which
 * fails for an exported server function that isn't classified.
 */

type Client = ReturnType<typeof createAuthedClient>;

export type HouseholdScope = {
  userId: string;
  /**
   * The household to write into: the one the screen showed, which is also the
   * account's current one (a mismatch never gets this far). For a tab from
   * before this release, the account's current one.
   */
  householdId: string;
  /**
   * True for a tab from before this release, which sent no household: its
   * writes go where they always did, and database calls keep their old shape
   * (household-rpc.server.ts).
   */
  legacy: boolean;
  userType: string;
  fullName: string | null;
};

/**
 * The refusal for an account that is in `current` now (null: in none), with
 * the household's name when it can be read, so the notice can say where.
 */
export async function householdChangedError(
  client: Client,
  current: string | null,
): Promise<HouseholdChangedError> {
  const { data: household } = current
    ? await client.from("households").select("name").eq("id", current).maybeSingle()
    : { data: null };
  const name = (household?.name as string | undefined) ?? null;
  return new HouseholdChangedError(householdChangedMessage(name), current, name);
}

/** The household id the client sent, checked; null when it sent none. */
function shownHouseholdOf(context: unknown): string | null {
  const value =
    context && typeof context === "object"
      ? (context as Record<string, unknown>)[SHOWN_HOUSEHOLD_FIELD]
      : undefined;
  // Backward compatibility, the one place it is allowed: a tab loaded before
  // this release sends no household, and its writes go where they always did
  // (the account's current household). Becomes required in the next release:
  // then this throws like an invalid value does.
  if (value === undefined) return null;
  if (typeof value !== "string" || !HOUSEHOLD_ID_RE.test(value)) {
    throw new Error(currentT()("common.errors.invalidHousehold"));
  }
  return value.toLowerCase();
}

/**
 * Who is writing, and into which household. Throws HouseholdChangedError
 * (carrying the household the account is in now, by id and name) when the
 * screen showed another one; before anything is written.
 */
export async function requireShownHousehold(
  client: Client,
  context: unknown,
): Promise<HouseholdScope> {
  const shown = shownHouseholdOf(context);

  const {
    data: { user },
    error: authError,
  } = await client.auth.getUser();
  if (authError || !user) throw new Error(currentT()("common.errors.invalidToken"));

  const { data: profile } = await client
    .from("user_profiles")
    .select("household_id, user_type, full_name")
    .eq("id", user.id)
    .single();
  const current = (profile?.household_id as string | null | undefined) ?? null;

  if (shown && shown !== current?.toLowerCase()) {
    throw await householdChangedError(client, current);
  }
  if (!profile || !current) throw new Error(currentT()("common.errors.profileNotFound"));

  return {
    userId: user.id,
    householdId: shown ?? current,
    legacy: shown === null,
    userType: profile.user_type as string,
    fullName: (profile.full_name as string | null) ?? null,
  };
}

/** For an edit or delete by id: 0 rows means it isn't there (gone, or not this household's). */
export function assertChanged(rows: unknown[] | null | undefined, message?: string): void {
  if (!rows || rows.length === 0) {
    throw new Error(message ?? currentT()("common.errors.nothingChanged"));
  }
}
