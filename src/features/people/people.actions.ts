import { currentT } from "@/lib/i18n/current-t";
import { createServerFn } from "@tanstack/react-start";
import { createClient, isAuthApiError } from "@supabase/supabase-js";
import crypto from "node:crypto";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { assertPayHrEnabled } from "@/lib/pay-hr";
import { createAuthedClient } from "@/lib/supabase";
import { assertChanged, requireShownHousehold } from "@/lib/household-scope.server";
import { isMissingFeatureError } from "@/lib/optional-rpc";
import { rateForCutoff } from "@/features/pay/wage-rate";
import { R } from "@/lib/input-rules";
import { check, input, maybe, oneOf, optional } from "@/lib/input-validation";

// The Supabase client here isn't generated against a Database type, so
// .rpc() calls resolve to `{}` instead of the function's actual return
// row. These describe the SECURITY DEFINER functions in
// supabase/fix-claim-flow-rls-gaps.sql closely enough to type their
// results.
interface ManagerBootstrapRow {
  user_id: string;
  household_id: string;
  full_name: string;
  user_type: string;
}

interface UserProfileRow {
  id: string;
  /** NULL: a manager who left (or was removed from) their last household. */
  household_id: string | null;
  full_name: string;
  user_type: "primary_manager" | "co_manager" | "remote_admin" | "helper";
}

interface HelperProfileRow {
  id: string;
  user_id: string | null;
  household_id: string;
  name: string;
  station: string;
  monthly_rate: number;
  payday_interval: "semi_monthly" | "monthly";
  shift_start: string;
  shift_end: string;
  daily_break_duration: number;
  weekly_rest_day: number;
  break_start: string | null;
  break_end: string | null;
  invite_code: string | null;
  status: "PENDING_CLAIM" | "ACTIVE" | "INACTIVE";
  employment: "live-in" | "live-out" | null;
  phone: string | null;
  manual_status: "available" | "off" | null;
  manual_available_until: string | null;
  /** Per-helper rest/premium default (Session E / E2). `default_resolution` is
   * the manager's explicit choice, NULL meaning "not set" (rest owed, whatever she lives);
   * `effective_resolution` is the generated column that resolves the two and is
   * what callers should read. supabase/add-helper-default-resolution.sql. */
  default_resolution: "rest_owed" | "premium_pay" | null;
  effective_resolution: "rest_owed" | "premium_pay" | null;
  created_at: string;
}

// Helper function to generate a legible 6-digit invite code
function generateInviteCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // High legibility alphabet
  let code = "";
  const randomBytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    code += chars[randomBytes[i] % chars.length];
  }
  return code;
}

/**
 * 1. Invite Endpoint (Server Function)
 * Generates a cryptographically secure 6-digit invitation code.
 * Creates a PENDING_CLAIM entry in helper_profiles storing the baseline wage, shift hours, and rest day.
 */
export const inviteHelperFn = createServerFn({ method: "POST" })
  .validator(
    input<{
      name: string;
      station: string;
      monthlyRate: number;
      paydayInterval: "semi_monthly" | "monthly";
      shiftStart: string;
      shiftEnd: string;
      dailyBreakDuration?: number;
      weeklyRestDay: number;
      employment?: "live-in" | "live-out";
      phone?: string;
      /** Her first working day, "YYYY-MM-DD"; defaults to today in Postgres. */
      startedOn?: string;
      /** add-teams-and-labels.sql: her team, and any labels. */
      teamId?: string | null;
      labelIds?: string[];
      token: string;
    }>({
      name: R.personName,
      station: R.station,
      monthlyRate: R.wage,
      paydayInterval: oneOf(["semi_monthly", "monthly"] as const),
      shiftStart: R.clock,
      shiftEnd: R.clock,
      dailyBreakDuration: optional(R.breakMinutes),
      weeklyRestDay: R.weekday,
      employment: optional(oneOf(["live-in", "live-out"] as const)),
      phone: optional(R.phone),
      startedOn: R.optionalDay,
      teamId: maybe(R.id),
      labelIds: optional(R.ids(50)),
      token: R.token,
    }),
  )
  .handler(async ({ data, context }) => {
    const {
      name,
      station,
      monthlyRate,
      paydayInterval,
      shiftStart,
      shiftEnd,
      dailyBreakDuration = 60,
      weeklyRestDay,
      employment,
      phone,
      token,
    } = data;

    // A. Authenticate caller, check the screen's household, verify they are a manager
    const authedClient = createAuthedClient(token);
    const scope = await requireShownHousehold(authedClient, context);

    if (scope.userType !== "primary_manager" && scope.userType !== "co_manager") {
      throw new Error(currentT()("people.errManagersOnlyInvites"));
    }

    // B. Generate 6-digit alphanumeric invite code
    const inviteCode = generateInviteCode();

    // C. Create pending helper profile entry
    const { data: helperProfile, error: insertError } = await authedClient
      .from("helper_profiles")
      .insert({
        household_id: scope.householdId,
        name,
        station,
        monthly_rate: monthlyRate,
        payday_interval: paydayInterval,
        shift_start: shiftStart,
        shift_end: shiftEnd,
        daily_break_duration: dailyBreakDuration,
        weekly_rest_day: weeklyRestDay,
        invite_code: inviteCode,
        status: "PENDING_CLAIM",
        employment: employment ?? null,
        phone: phone ?? null,
        ...(data.startedOn ? { started_on: data.startedOn } : {}),
        // Only sent when chosen, so an invite still works before
        // add-teams-and-labels.sql is applied.
        ...(data.teamId ? { team_id: data.teamId } : {}),
        created_by: scope.userId,
      })
      .select()
      .single();

    if (insertError || !helperProfile) {
      throw new Error(insertError?.message || currentT()("people.errCreateProfile"));
    }

    if (data.labelIds && data.labelIds.length > 0) {
      const { error: labelError } = await authedClient
        .from("helper_labels")
        .insert(
          data.labelIds.map((labelId) => ({ helper_id: helperProfile.id, label_id: labelId })),
        );
      // The invite stands without them; People can add them again.
      if (labelError) {
        console.error("[inviteHelperFn] Failed to add labels:", labelError.message);
      }
    }

    // D. Batas Kasambahay compliance minimum wage check
    const minWage = Number(process.env.REGIONAL_MINIMUM_WAGE || "6000.00");
    if (HR_SECTION_ENABLED && monthlyRate < minWage) {
      // Log warning in invite_flags for manager transparency audit
      const { error: wageFlagError } = await authedClient.from("invite_flags").insert({
        invite_id: helperProfile.id,
        // Its own field so Needs You can tell this system check from a
        // helper flagging her wage ("wage").
        field: "wage_below_minimum",
        note: currentT()("people.noteBelowMinimum", { wage: monthlyRate, min: minWage }),
      });
      if (wageFlagError) {
        console.error(
          "[inviteHelperFn] Failed to log wage compliance flag:",
          wageFlagError.message,
        );
      }
    }

    return {
      helperId: helperProfile.id,
      inviteCode,
      status: "PENDING_CLAIM",
      // The database's default (7 days); absent before add-helper-invite-expiry.sql.
      expiresAt:
        "invite_expires_at" in helperProfile
          ? ((helperProfile.invite_expires_at as string | null) ?? null)
          : undefined,
    };
  });

/**
 * Renews an invite nobody has claimed: a new code and a fresh expiry; the old code stops
 * working (renew_helper_invite, add-helper-invite-expiry.sql). The database answers with
 * its own message when it refuses. "unsupported": no such function (or column) yet, so
 * the caller keeps the app as it was.
 */
export const renewHelperInviteFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string }>({
      token: R.token,
      helperId: R.id,
    }),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<
      | { status: "renewed"; helperId: string; code: string; expiresAt: string }
      | { status: "unsupported" }
    > => {
      const authedClient = createAuthedClient(data.token);
      await requireShownHousehold(authedClient, context);
      const { data: row, error } = await authedClient
        .rpc("renew_helper_invite", { p_helper_id: data.helperId })
        .single();

      if (isMissingFeatureError(error)) return { status: "unsupported" };
      if (error || !row) throw new Error(error?.message || currentT()("people.errRenewInvite"));
      const r = row as { helper_id: string; code: string; expires_at: string };
      return { status: "renewed", helperId: r.helper_id, code: r.code, expiresAt: r.expires_at };
    },
  );

/**
 * The household's IANA time zone (households.timezone), so the dashboard
 * shows and enters task times in the house's time wherever the manager is
 * (KNOWN_GAPS.md O9). null if it can't be read; the client then keeps using
 * the device's zone.
 */
export async function householdTimeZoneOf(
  client: ReturnType<typeof createAuthedClient>,
  householdId: string | null,
): Promise<string | null> {
  if (!householdId) return null;
  const { data } = await client
    .from("households")
    .select("timezone")
    .eq("id", householdId)
    .maybeSingle();
  return (data?.timezone as string | undefined) ?? null;
}

/**
 * 6. Manager Log-In, after Supabase Auth (Server Function)
 * The browser signs in itself (people.auth.ts), straight with Supabase Auth,
 * so Auth's per-IP limits see the visitor rather than this server (QA
 * LM-A7). With the session it got, this says who that is: a manager to let
 * in, one who hasn't set up a household yet (first login after confirming
 * their email, or left their last one), or a kasambahay, whose Linara is the
 * app.
 */
export const resolveManagerLoginFn = createServerFn({ method: "POST" })
  .validator(
    input<{ accessToken: string }>({
      accessToken: R.token,
    }),
  )
  .handler(async ({ data }) => {
    const authedClient = createAuthedClient(data.accessToken);
    const { data: user, error: userError } = await authedClient.auth.getUser(data.accessToken);
    if (userError || !user.user) throw new Error(currentT()("common.errors.loginFailed"));

    const { data: profileData, error: profileError } = await authedClient
      .from("user_profiles")
      .select("*")
      .eq("id", user.user.id)
      .maybeSingle();
    const profile = profileData as UserProfileRow | null;

    if (profileError) {
      throw new Error(profileError.message);
    }

    // No profile, or a manager in no household now: set one up or join one.
    if (!profile || (profile.user_type !== "helper" && !profile.household_id)) {
      return { status: "needs_bootstrap" as const, userId: user.user.id };
    }

    // One sign-in for everyone: a kasambahay is told her Linara is in the
    // app, rather than refused. The browser keeps no web session for her.
    if (profile.user_type === "helper") {
      return { status: "helper" as const };
    }

    return {
      status: "authed" as const,
      userId: profile.id,
      householdId: profile.household_id,
      fullName: profile.full_name,
      userType: profile.user_type,
      timeZone: await householdTimeZoneOf(authedClient, profile.household_id),
    };
  });

/**
 * 6b. Refresh Manager Session Endpoint (Server Function)
 * Trades the stored refresh token for a new access token before the old one
 * (about an hour) runs out -- KNOWN_GAPS.md C75. A throwaway client, like
 * completePasswordResetFn's, so the session never lingers server-side.
 * "expired" means Supabase refused the refresh token (signed out, revoked,
 * already used): the manager has to log in again. Anything else throws,
 * and the caller can try again later.
 */
export const refreshManagerSessionFn = createServerFn({ method: "POST" })
  .validator(
    input<{ refreshToken: string }>({
      refreshToken: R.opaque,
    }),
  )
  .handler(async ({ data }) => {
    const client = createClient(
      process.env.SUPABASE_URL || "",
      process.env.SUPABASE_ANON_KEY || "",
      {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      },
    );
    const { data: refreshed, error } = await client.auth.refreshSession({
      refresh_token: data.refreshToken,
    });
    // 4xx is a refusal; 5xx and rate limits (429) are worth another try.
    if (error && isAuthApiError(error) && error.status >= 400 && error.status < 500) {
      if (error.status !== 429) return { status: "expired" as const };
    }
    if (error || !refreshed.session) {
      throw new Error(error?.message || currentT()("people.errRefreshSession"));
    }
    return {
      status: "ok" as const,
      accessToken: refreshed.session.access_token,
      refreshToken: refreshed.session.refresh_token,
    };
  });

/**
 * 7. Finish Bootstrap Endpoint (Server Function)
 * Called at first-login when resolveManagerLoginFn/getManagerProfileFn reports
 * needs_bootstrap -- reuses the same RPC signup would have called, just
 * triggered at login time instead.
 */
export const finishBootstrapFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; fullName: string; householdName?: string }>({
      token: R.token,
      fullName: R.personName,
      householdName: optional(R.householdName),
    }),
  )
  .handler(async ({ data }) => {
    const { token, fullName, householdName } = data;

    const authedClient = createAuthedClient(token);
    const { data: bootstrapData, error: bootstrapError } = await authedClient
      .rpc("bootstrap_manager_household", {
        p_full_name: fullName,
        p_household_name: householdName ?? null,
      })
      .maybeSingle();
    const bootstrap = bootstrapData as ManagerBootstrapRow | null;

    if (bootstrapError || !bootstrap) {
      throw new Error(bootstrapError?.message || currentT()("people.errSetUpHousehold"));
    }

    return {
      userId: bootstrap.user_id,
      householdId: bootstrap.household_id,
      fullName: bootstrap.full_name,
      userType: bootstrap.user_type,
      timeZone: await householdTimeZoneOf(authedClient, bootstrap.household_id),
    };
  });

/**
 * 8. Get Manager Profile Endpoint (Server Function)
 * Session rehydration on page load/refresh -- validates a stored token and
 * re-fetches the profile it belongs to.
 */
export const getManagerProfileFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }) => {
    const { token } = data;

    const authedClient = createAuthedClient(token);
    const {
      data: { user },
      error: authError,
    } = await authedClient.auth.getUser();

    if (authError || !user) {
      throw new Error(currentT()("common.errors.sessionExpired"));
    }

    const { data: profileData, error: profileError } = await authedClient
      .from("user_profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();
    const profile = profileData as UserProfileRow | null;

    if (profileError) {
      throw new Error(profileError.message);
    }

    if (!profile || (profile.user_type !== "helper" && !profile.household_id)) {
      return { status: "needs_bootstrap" as const, userId: user.id };
    }

    if (profile.user_type === "helper") {
      throw new Error(currentT()("people.errHelperAccount"));
    }

    return {
      status: "authed" as const,
      userId: profile.id,
      householdId: profile.household_id,
      fullName: profile.full_name,
      userType: profile.user_type,
      timeZone: await householdTimeZoneOf(authedClient, profile.household_id),
    };
  });

/**
 * 9. List Helper Profiles Endpoint (Server Function)
 * Powers the People roster. RLS's existing helper_profiles_isolation
 * already scopes this to the caller's own household once they have a real
 * user_profiles row, so this is a plain authenticated select -- no RPC
 * needed.
 */
export const listHelperProfilesFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }) => {
    const { token } = data;

    const authedClient = createAuthedClient(token);
    const { data: rows, error } = await authedClient
      .from("helper_profiles")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(error.message);
    }

    return (rows ?? []) as HelperProfileRow[];
  });

export type InviteFlagRow = {
  id: string;
  invite_id: string;
  field: string;
  note: string | null;
  created_at: string;
};

/**
 * Every flag on this household's helpers: ones a helper raised while
 * claiming (flag_invite), ones she raises later from My Record in
 * LINARA_MOBILE, and the invite-time minimum-wage check. A separate query
 * rather than an embed because invite_flags.invite_id carries no declared
 * foreign key. RLS (invite_flags_isolation) scopes it to the household.
 */
export const listInviteFlagsFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }) => {
    const authedClient = createAuthedClient(data.token);
    const { data: rows, error } = await authedClient
      .from("invite_flags")
      .select("id, invite_id, field, note, created_at")
      .order("created_at", { ascending: true });

    if (error) {
      throw new Error(error.message);
    }
    return (rows ?? []) as InviteFlagRow[];
  });

/** "Mark resolved" in Needs You: removes the flag for good, not just from this tab. */
export const resolveInviteFlagFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; flagId: string }>({
      token: R.token,
      flagId: R.id,
    }),
  )
  .handler(async ({ data, context }) => {
    const authedClient = createAuthedClient(data.token);
    await requireShownHousehold(authedClient, context);
    const { data: gone, error } = await authedClient
      .from("invite_flags")
      .delete()
      .eq("id", data.flagId)
      .select("id");

    if (error) {
      throw new Error(error.message);
    }
    assertChanged(gone);
    return { flagId: data.flagId };
  });

/**
 * 10. Cancel Invite Endpoint (Server Function)
 * Deletes a still-pending invite. Restricted to PENDING_CLAIM so a manager
 * can't accidentally delete an already-active helper's profile through
 * this path; covered by the existing household-scoped RLS policy.
 */
export const cancelInviteFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string }>({
      token: R.token,
      helperId: R.id,
    }),
  )
  .handler(async ({ data, context }) => {
    const { token, helperId } = data;

    const authedClient = createAuthedClient(token);
    await requireShownHousehold(authedClient, context);
    const { data: gone, error } = await authedClient
      .from("helper_profiles")
      .delete()
      .eq("id", helperId)
      .eq("status", "PENDING_CLAIM")
      .select("id");

    if (error) {
      throw new Error(error.message);
    }
    assertChanged(gone);

    return { helperId };
  });

/** What ending an employment on a given day would do -- see
 * employment_end_preview in supabase/add-employment-end.sql. */
export interface EmploymentEndPreview {
  /** Why that day can't be her last one, or null if it can. */
  problem: "not_active" | "future" | "before_start" | "already_paid_past" | null;
  today: string;
  startedOn: string;
  latestPaidCutoffEnd: string | null;
  finalCutoffStart: string;
  finalCutoffEnd: string;
  fullCutoffStart: string;
  fullCutoffEnd: string;
  finalCutoffPaid: boolean;
  /** Closed periods before her final one with no payment of either kind. */
  unpaidPeriods: number;
  openTasks: number;
  pendingVales: number;
  unsettledValeTotal: number;
  /** Unpaid leave her final pay would take (add-unpaid-leave-pay.sql). */
  unpaidLeaveDays: number;
  unpaidLeaveDeduction: number;
  pendingRestOff: number;
  futureRestOff: number;
  restOwedMinutes: number;
  basePaidThisYear: number;
  /** Her wage for the final cutoff: the one it has, not a raise set for later. */
  monthlyRate: number | null;
}

export const employmentEndPreviewFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string; lastDay: string }>({
      token: R.token,
      helperId: R.id,
      lastDay: R.day,
    }),
  )
  .handler(async ({ data }): Promise<EmploymentEndPreview> => {
    const authedClient = createAuthedClient(data.token);
    const { data: raw, error } = await authedClient.rpc("employment_end_preview", {
      p_helper_id: data.helperId,
      p_last_day: data.lastDay,
    });
    if (error || !raw) {
      throw new Error(error?.message || currentT()("people.errPreviewEnd"));
    }
    const r = raw as Record<string, unknown>;
    const fullCutoffStart =
      (r.full_cutoff_start as string | undefined) ?? (r.final_cutoff_start as string);
    return {
      problem: (r.problem as EmploymentEndPreview["problem"]) ?? null,
      today: r.today as string,
      startedOn: r.started_on as string,
      latestPaidCutoffEnd: (r.latest_paid_cutoff_end as string | null) ?? null,
      finalCutoffStart: r.final_cutoff_start as string,
      finalCutoffEnd: r.final_cutoff_end as string,
      // Before add-pay-periods.sql the preview had no full start; the final
      // cutoff's start was the full one then.
      fullCutoffStart,
      fullCutoffEnd: r.full_cutoff_end as string,
      finalCutoffPaid: Boolean(r.final_cutoff_paid),
      // Before add-pay-periods.sql only the cutoff right before was checked.
      unpaidPeriods: Number(r.unpaid_periods ?? (r.previous_cutoff_unpaid ? 1 : 0)),
      openTasks: Number(r.open_tasks ?? 0),
      pendingVales: Number(r.pending_vales ?? 0),
      unsettledValeTotal: Number(r.unsettled_vale_total ?? 0),
      unpaidLeaveDays: Number(r.unpaid_leave_days ?? 0),
      unpaidLeaveDeduction: Number(r.unpaid_leave_deduction ?? 0),
      pendingRestOff: Number(r.pending_rest_off ?? 0),
      futureRestOff: Number(r.future_rest_off ?? 0),
      restOwedMinutes: Number(r.rest_owed_minutes ?? 0),
      basePaidThisYear: Number(r.base_paid_this_year ?? 0),
      monthlyRate: fullCutoffStart
        ? await rateForCutoff(authedClient, data.helperId, fullCutoffStart, NaN).then((n) =>
            Number.isNaN(n) ? null : n,
          )
        : null,
    };
  });

/**
 * Ends an employment (KNOWN_GAPS.md O4): the helper goes INACTIVE with her
 * last day recorded, her open tasks move to `reassignTo` or are removed, and
 * her account is detached from the household. Everything she did stays on
 * record. Manager-only, enforced inside end_helper_employment.
 */
export const endEmploymentFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string; lastDay: string; reassignTo: string | null }>({
      token: R.token,
      helperId: R.id,
      lastDay: R.day,
      reassignTo: R.idOrNull,
    }),
  )
  .handler(async ({ data, context }) => {
    const authedClient = createAuthedClient(data.token);
    await requireShownHousehold(authedClient, context);
    const { data: raw, error } = await authedClient.rpc("end_helper_employment", {
      p_helper_id: data.helperId,
      p_last_day: data.lastDay,
      p_reassign_to: data.reassignTo,
    });
    if (error || !raw) {
      throw new Error(error?.message || currentT()("people.errEndEmployment"));
    }
    const r = raw as Record<string, unknown>;
    return { tasksMoved: Number(r.tasks_moved ?? 0), tasksRemoved: Number(r.tasks_removed ?? 0) };
  });

/**
 * 11. Update Helper Schedule Endpoint (Server Function)
 * Powers the Shifts editor. helper_profiles_isolation is household-scoped
 * with no per-row ownership check, so an authenticated manager can already
 * update any helper's row in their own household -- no new RLS policy
 * needed, see supabase/add-shift-break-columns.sql.
 */
export const updateHelperScheduleFn = createServerFn({ method: "POST" })
  .validator(
    input<{
      token: string;
      helperId: string;
      shiftStart: string;
      shiftEnd: string;
      weeklyRestDay: number;
      breakStart?: string | null;
      breakEnd?: string | null;
    }>({
      token: R.token,
      helperId: R.id,
      shiftStart: R.clock,
      shiftEnd: R.clock,
      weeklyRestDay: R.weekday,
      breakStart: maybe(R.clock),
      breakEnd: maybe(R.clock),
    }),
  )
  .handler(async ({ data, context }) => {
    const { token, helperId, shiftStart, shiftEnd, weeklyRestDay, breakStart, breakEnd } = data;

    const authedClient = createAuthedClient(token);
    await requireShownHousehold(authedClient, context);
    const { data: changed, error } = await authedClient
      .from("helper_profiles")
      .update({
        shift_start: shiftStart,
        shift_end: shiftEnd,
        weekly_rest_day: weeklyRestDay,
        break_start: breakStart ?? null,
        break_end: breakEnd ?? null,
      })
      .eq("id", helperId)
      .select("id");

    if (error) {
      throw new Error(error.message);
    }
    assertChanged(changed);

    return { helperId };
  });

/**
 * 12. Update Helper Wage Endpoint (Server Function)
 * The only place `helper_profiles.monthly_rate` could be set was
 * inviteHelperFn, at invite creation -- nothing let a manager adjust it
 * afterward (a raise, or fixing a typo'd wage). Unlike
 * updateHelperScheduleFn, this is explicitly manager-gated in the function
 * body (same role-check pattern as updateHouseholdBudgetFn/decideValeFn):
 * wage is more sensitive than a shift window, so it shouldn't rely on
 * household-scoped RLS alone the way the schedule editor does.
 */
export const updateHelperWageFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string; monthlyRate: number; effectiveFrom?: string }>({
      token: R.token,
      helperId: R.id,
      monthlyRate: R.wage,
      effectiveFrom: R.optionalDay,
    }),
  )
  .handler(async ({ data, context }) => {
    assertPayHrEnabled();
    const { token, helperId, monthlyRate, effectiveFrom } = data;

    const authedClient = createAuthedClient(token);
    const scope = await requireShownHousehold(authedClient, context);

    if (scope.userType !== "primary_manager" && scope.userType !== "co_manager") {
      throw new Error(currentT()("people.errManagersOnlyWage"));
    }

    // From this cutoff or the next; closed periods keep their wage
    // (add-wage-history.sql, KNOWN_GAPS O50).
    const { data: rows, error: setError } = await authedClient.rpc("set_helper_wage", {
      p_helper_id: helperId,
      p_monthly_rate: monthlyRate,
      p_effective_from: effectiveFrom ?? null,
    });
    if (!setError) {
      const row = (rows as { effective_from: string }[] | null)?.[0];
      return { helperId, monthlyRate, effectiveFrom: row?.effective_from ?? null };
    }
    if (setError.code !== "PGRST202" && setError.code !== "42883") {
      throw new Error(setError.message);
    }

    // Before that migration: the one wage there is.
    const { data: changed, error } = await authedClient
      .from("helper_profiles")
      .update({ monthly_rate: monthlyRate })
      .eq("id", helperId)
      .select("id");

    if (error) {
      throw new Error(error.message);
    }
    assertChanged(changed);

    return { helperId, monthlyRate, effectiveFrom: null };
  });

/**
 * Who keeps the pantry: "lead" (in charge of stock and the palengke list) or
 * "runner" (buys what's on it). Client feedback 2026-10-02. Manager-gated
 * here like the wage; the database also keeps a helper from changing her own
 * (helper_profiles_guard_own_update), and enforces what each can do
 * (supabase/add-pantry-roles.sql).
 */
export const updateHelperPantryRoleFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string; pantryRole: "lead" | "runner" }>({
      token: R.token,
      helperId: R.id,
      pantryRole: check<"lead" | "runner">(
        { kind: "oneOf", allowed: ["lead", "runner"] },
        (role) => role === "lead" || role === "runner",
        () => currentT()("people.errUnknownPantryRole"),
      ),
    }),
  )
  .handler(async ({ data, context }) => {
    const { token, helperId, pantryRole } = data;

    const authedClient = createAuthedClient(token);
    const scope = await requireShownHousehold(authedClient, context);

    if (scope.userType !== "primary_manager" && scope.userType !== "co_manager") {
      throw new Error(currentT()("people.errManagersOnlyPantry"));
    }

    const { data: changed, error } = await authedClient
      .from("helper_profiles")
      .update({ pantry_role: pantryRole })
      .eq("id", helperId)
      .select("id");

    if (error) {
      throw new Error(error.message);
    }
    assertChanged(changed);

    return { helperId, pantryRole };
  });

/**
 * 14. Complete Password Reset Endpoint (Server Function)
 * Takes the recovery session from the emailed link's URL fragment and sets
 * the new password. Uses a throwaway client rather than the shared
 * `supabaseClient`, so the recovery session never lingers in a module-level
 * client that later requests reuse.
 */
export const completePasswordResetFn = createServerFn({ method: "POST" })
  .validator(
    input<{ accessToken: string; refreshToken: string; password: string }>({
      accessToken: R.token,
      refreshToken: R.opaque,
      password: R.password,
    }),
  )
  .handler(async ({ data }) => {
    if (data.password.length < 6) {
      throw new Error(currentT()("people.errPasswordShort"));
    }
    const client = createClient(
      process.env.SUPABASE_URL || "",
      process.env.SUPABASE_ANON_KEY || "",
      {
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );
    const { error: sessionError } = await client.auth.setSession({
      access_token: data.accessToken,
      refresh_token: data.refreshToken,
    });
    if (sessionError) {
      throw new Error(currentT()("people.errResetExpired"));
    }
    const { error } = await client.auth.updateUser({ password: data.password });
    if (error) {
      if (error.code === "same_password") {
        throw new Error(currentT()("people.errPasswordSame"));
      }
      if (error.code === "weak_password") {
        throw new Error(currentT()("people.errPasswordWeak", { reason: error.message }));
      }
      throw new Error(error.message);
    }
    await client.auth.signOut({ scope: "local" });
    return { updated: true };
  });

export interface AccountDeletionRequest {
  id: string;
  status: "pending" | "cancelled" | "done";
  requestedAt: string;
}

interface AccountDeletionRow {
  id: string;
  status: AccountDeletionRequest["status"];
  requested_at: string;
}

const toDeletionRequest = (row: AccountDeletionRow): AccountDeletionRequest => ({
  id: row.id,
  status: row.status,
  requestedAt: row.requested_at,
});

/**
 * The signed-in manager's pending account-deletion request, if any
 * (supabase/add-account-deletion.sql, KNOWN_GAPS.md O8). null before that
 * migration is applied, so the People page still loads.
 */
export const getAccountDeletionFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }) => {
    const authedClient = createAuthedClient(data.token);
    const { data: row, error } = await authedClient
      .from("account_deletion_requests")
      .select("id, status, requested_at")
      .eq("status", "pending")
      .maybeSingle();
    if (error) {
      if (/account_deletion_requests/.test(error.message)) return null;
      throw new Error(error.message);
    }
    return row ? toDeletionRequest(row as AccountDeletionRow) : null;
  });

/** Asks for this account to be deleted. Processed by hand within 30 days. */
export const requestAccountDeletionFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; note?: string }>({
      token: R.token,
      note: R.optionalLongNote,
    }),
  )
  .handler(async ({ data }) => {
    const authedClient = createAuthedClient(data.token);
    const { data: row, error } = await authedClient
      .rpc("request_account_deletion", { p_note: data.note ?? null })
      .single();
    if (error || !row) {
      throw new Error(error?.message || currentT()("people.errSendRequest"));
    }
    return toDeletionRequest(row as AccountDeletionRow);
  });

/** Withdraws a pending deletion request; the account carries on as before. */
export const cancelAccountDeletionFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }) => {
    const authedClient = createAuthedClient(data.token);
    const { error } = await authedClient.rpc("cancel_account_deletion");
    if (error) {
      throw new Error(error.message);
    }
    return { cancelled: true };
  });
