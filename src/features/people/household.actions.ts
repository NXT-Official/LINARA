import { currentT } from "@/lib/i18n/current-t";
import { createServerFn } from "@tanstack/react-start";

import { createAuthedClient } from "@/lib/supabase";
import { requireShownHousehold } from "@/lib/household-scope.server";
import { rpcInShownHousehold } from "@/lib/household-rpc.server";

import { householdTimeZoneOf } from "./people.actions";
import type { HouseholdSummary, ManagerInvite, ManagerMember, ManagerRole } from "./people.types";
import { R } from "@/lib/input-rules";
import { input, oneOf, optional } from "@/lib/input-validation";

/**
 * Several managers per household, several households per manager
 * (supabase/add-household-managers.sql, KNOWN_GAPS O2). Every write is one of
 * that file's SECURITY DEFINER functions, which check the caller's role
 * themselves; these only pass the token through and shape the rows.
 *
 * Until the SQL is applied the functions don't exist (PGRST202 / 42883):
 * the reads say `available: false` and the web carries on with one manager
 * and one household, as before.
 */
const missingFunction = (error: { code?: string } | null) =>
  error?.code === "PGRST202" || error?.code === "42883";

/** The function's own message ("Only the primary manager can do that"), for the toast. */
function fail(error: { message?: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback);
}

/** Where a switch, a new household or a claimed code left the account. */
export type ActiveHousehold = {
  householdId: string | null;
  userType: string;
  timeZone: string | null;
};

async function activeResult(
  client: ReturnType<typeof createAuthedClient>,
  row: { household_id: string | null; user_type: string } | null,
): Promise<ActiveHousehold> {
  return {
    householdId: row?.household_id ?? null,
    userType: row?.user_type ?? "",
    timeZone: await householdTimeZoneOf(client, row?.household_id ?? null),
  };
}

export const listMyHouseholdsFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }): Promise<{ available: boolean; households: HouseholdSummary[] }> => {
    const client = createAuthedClient(data.token);
    const { data: rows, error } = await client.rpc("my_households");
    if (missingFunction(error)) return { available: false, households: [] };
    if (error) fail(error, currentT()("people.errCouldntLoadHouseholds"));
    return {
      available: true,
      households: (
        (rows ?? []) as {
          household_id: string;
          name: string;
          role: ManagerRole;
          is_current: boolean;
        }[]
      ).map((r) => ({ id: r.household_id, name: r.name, role: r.role, isCurrent: r.is_current })),
    };
  });

export const switchHouseholdFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; householdId: string }>({
      token: R.token,
      householdId: R.id,
    }),
  )
  .handler(async ({ data }) => {
    const client = createAuthedClient(data.token);
    const { data: row, error } = await client
      .rpc("switch_household", { p_household_id: data.householdId })
      .maybeSingle();
    if (error) fail(error, currentT()("people.errSwitchHousehold"));
    return activeResult(client, row as { household_id: string; user_type: string } | null);
  });

export const createHouseholdFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; name: string }>({
      token: R.token,
      name: R.householdName,
    }),
  )
  .handler(async ({ data }) => {
    const client = createAuthedClient(data.token);
    const { data: row, error } = await client
      .rpc("create_household", { p_name: data.name })
      .maybeSingle();
    if (error) fail(error, currentT()("people.errCreateHousehold"));
    return activeResult(client, row as { household_id: string; user_type: string } | null);
  });

export const leaveHouseholdFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data, context }) => {
    const client = createAuthedClient(data.token);
    // leave_household() leaves the household the account is in now: from a
    // stale screen that could be the other one.
    const scope = await requireShownHousehold(client, context);
    const { data: row, error } = await rpcInShownHousehold(
      client,
      scope,
      "leave_household",
      {},
      { maybeSingle: true },
    );
    if (error) fail(error, currentT()("people.errLeaveHousehold"));
    return activeResult(client, row as { household_id: string | null; user_type: string } | null);
  });

export const managerRosterFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }): Promise<{ available: boolean; managers: ManagerMember[] }> => {
    const client = createAuthedClient(data.token);
    const { data: rows, error } = await client.rpc("household_manager_roster");
    if (missingFunction(error)) return { available: false, managers: [] };
    if (error) fail(error, currentT()("people.errLoadManagers"));
    return {
      available: true,
      managers: (
        (rows ?? []) as {
          user_id: string;
          full_name: string;
          role: ManagerRole;
          added_at: string;
          is_you: boolean;
        }[]
      ).map((r) => ({
        userId: r.user_id,
        fullName: r.full_name,
        role: r.role,
        addedAt: r.added_at,
        isYou: r.is_you,
      })),
    };
  });

export const setManagerRoleFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; userId: string; role: ManagerRole }>({
      token: R.token,
      userId: R.id,
      role: oneOf(["primary_manager", "co_manager", "remote_admin"] as const),
    }),
  )
  .handler(async ({ data, context }) => {
    const client = createAuthedClient(data.token);
    const scope = await requireShownHousehold(client, context);
    const { error } = await rpcInShownHousehold(client, scope, "set_manager_role", {
      p_user_id: data.userId,
      p_role: data.role,
    });
    if (error) fail(error, currentT()("people.errChangeRole"));
    return { ok: true };
  });

export const removeManagerFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; userId: string }>({
      token: R.token,
      userId: R.id,
    }),
  )
  .handler(async ({ data, context }) => {
    const client = createAuthedClient(data.token);
    const scope = await requireShownHousehold(client, context);
    const { error } = await rpcInShownHousehold(client, scope, "remove_manager", {
      p_user_id: data.userId,
    });
    if (error) fail(error, currentT()("people.errRemoveThem"));
    return { ok: true };
  });

/** Open codes only; RLS shows them to the household's primary manager alone. */
export const listManagerInvitesFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }): Promise<ManagerInvite[]> => {
    const client = createAuthedClient(data.token);
    const { data: rows, error } = await client
      .from("manager_invites")
      .select("id, code, role, expires_at, created_at")
      .is("claimed_at", null)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false });
    // 42P01: the table isn't there yet.
    if (error?.code === "42P01" || error?.code === "PGRST205") return [];
    if (error) fail(error, currentT()("people.errLoadCodes"));
    return (
      (rows ?? []) as {
        id: string;
        code: string;
        role: Exclude<ManagerRole, "primary_manager">;
        expires_at: string;
      }[]
    ).map((r) => ({ id: r.id, code: r.code, role: r.role, expiresAt: r.expires_at }));
  });

export const createManagerInviteFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; role: Exclude<ManagerRole, "primary_manager"> }>({
      token: R.token,
      role: oneOf(["co_manager", "remote_admin"] as const),
    }),
  )
  .handler(async ({ data, context }): Promise<ManagerInvite> => {
    const client = createAuthedClient(data.token);
    const scope = await requireShownHousehold(client, context);
    const { data: row, error } = await rpcInShownHousehold(
      client,
      scope,
      "create_manager_invite",
      { p_role: data.role },
      { maybeSingle: true },
    );
    if (error || !row) fail(error, currentT()("people.errMakeCode"));
    const r = row as {
      id: string;
      code: string;
      role: Exclude<ManagerRole, "primary_manager">;
      expires_at: string;
    };
    return { id: r.id, code: r.code, role: r.role, expiresAt: r.expires_at };
  });

export const revokeManagerInviteFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; inviteId: string }>({
      token: R.token,
      inviteId: R.id,
    }),
  )
  .handler(async ({ data, context }) => {
    const client = createAuthedClient(data.token);
    await requireShownHousehold(client, context);
    const { error } = await client.rpc("revoke_manager_invite", { p_invite_id: data.inviteId });
    if (error) fail(error, currentT()("people.errCancelCode"));
    return { ok: true };
  });

/** What a code would join, for the join screen. Null: not a usable code. */
export const lookupManagerInviteFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; code: string }>({
      token: R.token,
      code: R.code,
    }),
  )
  .handler(async ({ data }) => {
    const client = createAuthedClient(data.token);
    const { data: row, error } = await client
      .rpc("lookup_manager_invite", { p_code: data.code })
      .maybeSingle();
    if (error) fail(error, currentT()("people.errCheckCode"));
    if (!row) return null;
    const r = row as {
      household_name: string;
      role: Exclude<ManagerRole, "primary_manager">;
      invited_by: string | null;
    };
    return { householdName: r.household_name, role: r.role, invitedBy: r.invited_by };
  });

export const claimManagerInviteFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; code: string; fullName?: string }>({
      token: R.token,
      code: R.code,
      fullName: optional(R.personName),
    }),
  )
  .handler(async ({ data }) => {
    const client = createAuthedClient(data.token);
    const { data: row, error } = await client
      .rpc("claim_manager_invite", { p_code: data.code, p_full_name: data.fullName ?? null })
      .maybeSingle();
    if (error) fail(error, currentT()("people.errJoinCode"));
    return activeResult(client, row as { household_id: string; user_type: string } | null);
  });
