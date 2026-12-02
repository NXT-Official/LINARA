import { currentT } from "@/lib/i18n/current-t";
import { createServerFn } from "@tanstack/react-start";

import { createAuthedClient } from "@/lib/supabase";
import { assertChanged, requireShownHousehold } from "@/lib/household-scope.server";

import type { Label, LabelTone, Team } from "./teams.types";
import { LIMITS, R } from "@/lib/input-rules";
import { check, input, text } from "@/lib/input-validation";

// Teams and labels (supabase/add-teams-and-labels.sql). Every manager reads
// them; primary and co-managers write them. RLS holds both rules; the check
// here only turns a refusal into a sentence.

const TONES: LabelTone[] = ["sand", "pine", "clay", "sky", "sage", "plum"];

/** 42P01 / PGRST205: the tables aren't there yet (SQL not applied). */
const isMissingTable = (code?: string) => code === "42P01" || code === "PGRST205";

/** A primary or co-manager, writing into the household their screen shows (household-scope.server.ts). */
async function requireManager(token: string, context: unknown) {
  const client = createAuthedClient(token);
  const scope = await requireShownHousehold(client, context);
  if (scope.userType !== "primary_manager" && scope.userType !== "co_manager") {
    throw new Error(currentT()("teams.errOnlyPrimary"));
  }
  return { client, householdId: scope.householdId };
}

/** A friendlier line for the unique-name index. */
function nameError(error: { code?: string; message: string }, what: "team" | "label"): Error {
  if (error.code === "23505") {
    return new Error(currentT()(what === "team" ? "teams.errTeamExists" : "teams.errLabelExists"));
  }
  return new Error(error.message);
}

/** The colour must be one of the six the database knows. */
const toneRule = check<LabelTone>(
  { kind: "oneOf", allowed: TONES },
  (v) => typeof v === "string" && TONES.includes(v as LabelTone),
  () => currentT()("teams.errUnknownColour"),
);

export type TeamsSnapshot = {
  /** False until add-teams-and-labels.sql is applied: the UI hides teams. */
  available: boolean;
  teams: Team[];
  labels: Label[];
  /** Who has which label. */
  assignments: { helperId: string; labelId: string }[];
};

/** Everything in one round trip's worth of queries, however many staff. */
export const listTeamsAndLabelsFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }): Promise<TeamsSnapshot> => {
    const client = createAuthedClient(data.token);
    const [teams, labels, assignments] = await Promise.all([
      client.from("household_teams").select("id, name").order("name"),
      client.from("household_labels").select("id, name, tone").order("name"),
      client.from("helper_labels").select("helper_id, label_id"),
    ]);
    if (isMissingTable(teams.error?.code)) {
      return { available: false, teams: [], labels: [], assignments: [] };
    }
    const failed = teams.error ?? labels.error ?? assignments.error;
    if (failed) throw new Error(failed.message);
    return {
      available: true,
      teams: (teams.data ?? []) as Team[],
      labels: (labels.data ?? []) as Label[],
      assignments: (assignments.data ?? []).map((r) => ({
        helperId: r.helper_id as string,
        labelId: r.label_id as string,
      })),
    };
  });

export const createTeamFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; name: string }>({
      token: R.token,
      name: text("name", { max: LIMITS.team, collapse: true }),
    }),
  )
  .handler(async ({ data, context }): Promise<Team> => {
    const { client, householdId } = await requireManager(data.token, context);
    const { data: row, error } = await client
      .from("household_teams")
      .insert({ household_id: householdId, name: data.name })
      .select("id, name")
      .single();
    if (error || !row)
      throw nameError(error ?? { message: currentT()("teams.errAddTeam") }, "team");
    return row as Team;
  });

export const renameTeamFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; teamId: string; name: string }>({
      token: R.token,
      teamId: R.id,
      name: text("name", { max: LIMITS.team, collapse: true }),
    }),
  )
  .handler(async ({ data, context }) => {
    const { client } = await requireManager(data.token, context);
    const { data: changed, error } = await client
      .from("household_teams")
      .update({ name: data.name })
      .eq("id", data.teamId)
      .select("id");
    if (error) throw nameError(error, "team");
    assertChanged(changed);
  });

/** Its helpers stay, on no team (ON DELETE SET NULL). */
export const deleteTeamFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; teamId: string }>({
      token: R.token,
      teamId: R.id,
    }),
  )
  .handler(async ({ data, context }) => {
    const { client } = await requireManager(data.token, context);
    const { data: gone, error } = await client
      .from("household_teams")
      .delete()
      .eq("id", data.teamId)
      .select("id");
    if (error) throw new Error(error.message);
    assertChanged(gone);
  });

export const createLabelFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; name: string; tone: LabelTone }>({
      token: R.token,
      name: text("name", { max: LIMITS.label, collapse: true }),
      tone: toneRule,
    }),
  )
  .handler(async ({ data, context }): Promise<Label> => {
    const { client, householdId } = await requireManager(data.token, context);
    const { data: row, error } = await client
      .from("household_labels")
      .insert({ household_id: householdId, name: data.name, tone: data.tone })
      .select("id, name, tone")
      .single();
    if (error || !row)
      throw nameError(error ?? { message: currentT()("teams.errAddLabel") }, "label");
    return row as Label;
  });

export const updateLabelFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; labelId: string; name: string; tone: LabelTone }>({
      token: R.token,
      labelId: R.id,
      name: text("name", { max: LIMITS.label, collapse: true }),
      tone: toneRule,
    }),
  )
  .handler(async ({ data, context }) => {
    const { client } = await requireManager(data.token, context);
    const { data: changed, error } = await client
      .from("household_labels")
      .update({ name: data.name, tone: data.tone })
      .eq("id", data.labelId)
      .select("id");
    if (error) throw nameError(error, "label");
    assertChanged(changed);
  });

/** Comes off everyone who had it (ON DELETE CASCADE). */
export const deleteLabelFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; labelId: string }>({
      token: R.token,
      labelId: R.id,
    }),
  )
  .handler(async ({ data, context }) => {
    const { client } = await requireManager(data.token, context);
    const { data: gone, error } = await client
      .from("household_labels")
      .delete()
      .eq("id", data.labelId)
      .select("id");
    if (error) throw new Error(error.message);
    assertChanged(gone);
  });

/** One or many helpers onto a team, or onto none (null). */
export const setHelpersTeamFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperIds: string[]; teamId: string | null }>({
      token: R.token,
      helperIds: R.helperIds,
      teamId: R.idOrNull,
    }),
  )
  .handler(async ({ data, context }) => {
    if (data.helperIds.length === 0) return;
    const { client } = await requireManager(data.token, context);
    const { error } = await client
      .from("helper_profiles")
      .update({ team_id: data.teamId })
      .in("id", data.helperIds);
    if (error) throw new Error(error.message);
  });

/**
 * One label onto (add) or off (remove) one or many helpers: the bulk action
 * on People, and a single helper's chip.
 */
export const setLabelOnHelpersFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; labelId: string; helperIds: string[]; on: boolean }>({
      token: R.token,
      labelId: R.id,
      helperIds: R.helperIds,
      on: R.bool,
    }),
  )
  .handler(async ({ data, context }) => {
    if (data.helperIds.length === 0) return;
    const { client } = await requireManager(data.token, context);
    const { error } = data.on
      ? await client.from("helper_labels").upsert(
          data.helperIds.map((helperId) => ({ helper_id: helperId, label_id: data.labelId })),
          { onConflict: "helper_id,label_id", ignoreDuplicates: true },
        )
      : await client
          .from("helper_labels")
          .delete()
          .eq("label_id", data.labelId)
          .in("helper_id", data.helperIds);
    if (error) throw new Error(error.message);
  });
