import { currentT } from "@/lib/i18n/current-t";
import { createServerFn } from "@tanstack/react-start";

import { createAuthedClient } from "@/lib/supabase";
import { requireShownHousehold } from "@/lib/household-scope.server";

import { DEFAULT_STATIONS, type Employment, type Station } from "./people.types";
import { R } from "@/lib/input-rules";
import { check, input } from "@/lib/input-validation";

// A household's stations (supabase/add-household-stations.sql). Everyone in
// it reads them; primary and co-managers change them. RLS and the table's
// triggers hold every rule (a station in use can't go, a rename follows onto
// staff); the checks here only turn a refusal into a sentence.

/** 42P01 / PGRST205: the table isn't there yet (SQL not applied). */
const isMissingTable = (code?: string) => code === "42P01" || code === "PGRST205";

export type StationRow = {
  id: string;
  name: Station;
  /** Current staff and pending invites on it; it can only go at 0. */
  inUse: number;
};

export type StationsSnapshot = {
  /** False until add-household-stations.sql is applied: the five, read-only. */
  available: boolean;
  stations: StationRow[];
};

/**
 * The caller's household. A write passes its server function's `context`, so
 * a screen showing another household than the account's is refused
 * (household-scope.server.ts); the list passes none.
 */
async function currentHousehold(token: string, context?: unknown) {
  const client = createAuthedClient(token);
  const scope = await requireShownHousehold(client, context);
  return {
    client,
    householdId: scope.householdId,
    canEdit: scope.userType === "primary_manager" || scope.userType === "co_manager",
  };
}

async function requireEditor(token: string, context: unknown) {
  const ctx = await currentHousehold(token, context);
  if (!ctx.canEdit) {
    throw new Error(currentT()("people.errStationManagers"));
  }
  return ctx;
}

const cleanName = (name: string) => {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) throw new Error(currentT()("sharing.errNameIt"));
  if (trimmed.length > 30) throw new Error(currentT()("people.errKeepStation"));
  return trimmed;
};

/** Postgres' words for the unique name index, and the triggers' own, as sentences. */
function stationError(error: { code?: string; message: string }): Error {
  if (error.code === "23505") return new Error(currentT()("people.errStationExists"));
  return new Error(error.message);
}

/** The current household's stations, in list order, with how many people are on each. */
export const listStationsFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }): Promise<StationsSnapshot> => {
    const { client, householdId } = await currentHousehold(data.token);
    const [stations, staff] = await Promise.all([
      client
        .from("household_stations")
        .select("id, name")
        .eq("household_id", householdId)
        .order("sort_order")
        .order("name"),
      client
        .from("helper_profiles")
        .select("station")
        .eq("household_id", householdId)
        .neq("status", "INACTIVE"),
    ]);
    if (staff.error) throw new Error(staff.error.message);
    const counts = new Map<string, number>();
    for (const row of (staff.data ?? []) as { station: string }[]) {
      const key = row.station.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const inUse = (name: string) => counts.get(name.toLowerCase()) ?? 0;
    if (isMissingTable(stations.error?.code)) {
      return {
        available: false,
        stations: DEFAULT_STATIONS.map((name) => ({ id: name, name, inUse: inUse(name) })),
      };
    }
    if (stations.error) throw new Error(stations.error.message);
    return {
      available: true,
      stations: ((stations.data ?? []) as { id: string; name: string }[]).map((s) => ({
        ...s,
        inUse: inUse(s.name),
      })),
    };
  });

export const createStationFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; name: string }>({
      token: R.token,
      name: R.station,
    }),
  )
  .handler(async ({ data, context }) => {
    const { client, householdId } = await requireEditor(data.token, context);
    const { error } = await client
      .from("household_stations")
      .insert({ household_id: householdId, name: cleanName(data.name) });
    if (error) throw stationError(error);
    return { ok: true };
  });

/** Renames it, and with it everyone on it and the house's SOPs (a trigger does both). */
export const renameStationFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; stationId: string; name: string }>({
      token: R.token,
      stationId: R.id,
      name: R.station,
    }),
  )
  .handler(async ({ data, context }) => {
    const { client } = await requireEditor(data.token, context);
    const { data: rows, error } = await client
      .from("household_stations")
      .update({ name: cleanName(data.name) })
      .eq("id", data.stationId)
      .select("id");
    if (error) throw stationError(error);
    if (!rows?.length) throw new Error(currentT()("people.errStationGone"));
    return { ok: true };
  });

/** Refused while anyone current is on it, and for a household's last one. */
export const deleteStationFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; stationId: string }>({
      token: R.token,
      stationId: R.id,
    }),
  )
  .handler(async ({ data, context }) => {
    const { client } = await requireEditor(data.token, context);
    const { data: rows, error } = await client
      .from("household_stations")
      .delete()
      .eq("id", data.stationId)
      .select("id");
    if (error) throw stationError(error);
    if (!rows?.length) throw new Error(currentT()("people.errStationGone"));
    return { ok: true };
  });

/** Puts one person, or a pending invite, on another of the household's stations. */
export const setHelperStationFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string; station: Station }>({
      token: R.token,
      helperId: R.id,
      station: R.station,
    }),
  )
  .handler(async ({ data, context }) => {
    const { client } = await requireEditor(data.token, context);
    const { data: rows, error } = await client
      .from("helper_profiles")
      .update({ station: data.station })
      .eq("id", data.helperId)
      .select("id");
    if (error) throw stationError(error);
    if (!rows?.length) throw new Error(currentT()("people.errChangeStation"));
    return { ok: true };
  });

/**
 * Her extra role tags (helper_profiles.extra_stations, add-extra-stations.sql):
 * a visual tag only, so nothing about tasks or pay changes. The database keeps
 * each one to the household's own stations, drops repeats and her main
 * station, and refuses more than 4.
 */
export const setHelperExtraStationsFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string; extraStations: Station[] }>({
      token: R.token,
      helperId: R.id,
      extraStations: R.extraStations,
    }),
  )
  .handler(async ({ data, context }) => {
    const { client, householdId } = await requireEditor(data.token, context);
    const { data: rows, error } = await client
      .from("helper_profiles")
      .update({ extra_stations: data.extraStations })
      .eq("id", data.helperId)
      .eq("household_id", householdId)
      .select("id");
    if (error) throw stationError(error);
    if (!rows?.length) throw new Error(currentT()("people.errChangeStation"));
    return { ok: true };
  });

const EMPLOYMENTS: readonly Employment[] = ["live-in", "live-out"];

/** Only the two stored values pass; anything else is refused before the database sees it. */
const isEmployment = (value: unknown): value is Employment =>
  typeof value === "string" && EMPLOYMENTS.includes(value as Employment);
const employmentRule = check<Employment>(
  { kind: "oneOf", allowed: EMPLOYMENTS },
  isEmployment,
  () => currentT()("people.errUnknownLives"),
);
function assertEmployment(value: unknown): Employment {
  return employmentRule(value, "employment");
}

/**
 * Where a member lives (helper_profiles.employment): the same editors as her
 * station, for a current member or a pending invite alike (for an invite it is
 * just one of the terms being edited). A member can't change her own: the
 * database's helper_profiles_guard_own_update allows her availability only.
 */
export const setHelperEmploymentFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string; employment: Employment }>({
      token: R.token,
      helperId: R.id,
      employment: employmentRule,
    }),
  )
  .handler(async ({ data, context }) => {
    const employment = assertEmployment(data.employment);
    const { client, householdId, canEdit } = await currentHousehold(data.token, context);
    if (!canEdit) throw new Error(currentT()("people.errLivesManagers"));
    const { data: rows, error } = await client
      .from("helper_profiles")
      .update({ employment })
      .eq("id", data.helperId)
      .eq("household_id", householdId)
      .select("id");
    if (error) throw new Error(error.message);
    if (!rows?.length) throw new Error(currentT()("people.errChangeLives"));
    return { ok: true };
  });
