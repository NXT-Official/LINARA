import { currentT } from "@/lib/i18n/current-t";
import { createServerFn } from "@tanstack/react-start";

import { createAuthedClient } from "@/lib/supabase";
import { assertChanged, requireShownHousehold } from "@/lib/household-scope.server";
import { withOptionalColumn } from "@/lib/optional-column";

import type { FamilyHouse, SavedPlace, SharedHelperRow } from "./sharing.types";
import { LIMITS, R } from "@/lib/input-rules";
import { input, optional, text, textOrEmpty } from "@/lib/input-validation";

// Shared staff and places (supabase/add-shared-staff-and-places.sql). RLS and
// the triggers there hold every rule; these only read and write.

/** 42P01 / PGRST205 / PGRST202: the tables or functions aren't there yet. */
const isMissing = (error: { code?: string; message?: string } | null) =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.code === "PGRST202" ||
    /could not find the function|does not exist/i.test(error.message ?? ""));

export type SharingSnapshot = {
  /** False until add-shared-staff-and-places.sql is applied: the UI hides all of it. */
  available: boolean;
  /** Staff employed elsewhere in the family who also work here. */
  sharedHelpers: SharedHelperRow[];
  /** This household's own staff, and the other households they also work in. */
  elsewhere: { helperId: string; householdId: string }[];
  /** Teams of this household that someone also covers. */
  covers: { helperId: string; teamId: string }[];
  /** Every household of the family, this one included. */
  family: FamilyHouse[];
  /** The ones the caller runs (primary or co), which they can share staff into. */
  runs: string[];
  places: SavedPlace[];
  /** household_places.detail exists (supabase/add-place-detail.sql): false hides the detail field. */
  placeDetailAvailable: boolean;
};

/** Key for the session memory of "this database has no household_places.detail yet". */
const PLACE_DETAIL = "household_places.detail";
export const PLACE_DETAIL_MAX = 80;

/** A detail as the database stores it: trimmed, up to 80 characters (code points); blank means none. */
const PLACE_DETAIL_TEXT = textOrEmpty("detail", { max: PLACE_DETAIL_MAX });

const EMPTY: SharingSnapshot = {
  available: false,
  sharedHelpers: [],
  elsewhere: [],
  covers: [],
  family: [],
  runs: [],
  places: [],
  placeDetailAvailable: false,
};

/** A shared helper's approved leave (whole days) or rest off (a window), dates only. */
export type SharedTimeOffRow = {
  helper_id: string;
  day_from: string;
  day_to: string;
  start_time: string | null;
  end_time: string | null;
};

/**
 * Approved time off of staff shared into this household
 * (add-shared-staff-availability.sql): her leave belongs to her home
 * household, so it isn't otherwise readable here. Never the kind or reason.
 */
export const listSharedTimeOffFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; from: string; to: string }>({
      token: R.token,
      from: R.when,
      to: R.when,
    }),
  )
  .handler(async ({ data }): Promise<SharedTimeOffRow[]> => {
    const client = createAuthedClient(data.token);
    const { data: rows, error } = await client.rpc("shared_staff_time_off", {
      p_from: data.from,
      p_to: data.to,
    });
    if (isMissing(error)) return [];
    if (error) throw new Error(error.message);
    return (rows ?? []) as SharedTimeOffRow[];
  });

/** A task of someone who works here, at another of the family's houses. */
export type BusyElsewhere = {
  helperId: string;
  householdName: string;
  /** ISO instant. */
  start: string;
  /** Null when the task has no length (counts as 30 minutes). */
  durationMinutes: number | null;
  status: string;
};

/** When staff who work here are booked at the family's other houses: time, house and status only. */
export const listBusyElsewhereFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; from: string; to: string }>({
      token: R.token,
      from: R.when,
      to: R.when,
    }),
  )
  .handler(async ({ data }): Promise<BusyElsewhere[]> => {
    const client = createAuthedClient(data.token);
    const { data: rows, error } = await client.rpc("staff_elsewhere", {
      p_from: data.from,
      p_to: data.to,
    });
    if (isMissing(error)) return [];
    if (error) throw new Error(error.message);
    return (
      (rows ?? []) as {
        helper_id: string;
        household_name: string;
        scheduled_start: string;
        duration_minutes?: number | null;
        status: string;
      }[]
    ).map((r) => ({
      helperId: r.helper_id,
      householdName: r.household_name,
      start: r.scheduled_start,
      durationMinutes: r.duration_minutes ?? null,
      status: r.status,
    }));
  });

export const listSharingFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }): Promise<SharingSnapshot> => {
    const client = createAuthedClient(data.token);
    const [shared, elsewhere, covers, family, mine, places] = await Promise.all([
      client.rpc("shared_helpers"),
      client.from("helper_households").select("helper_id, household_id"),
      client.from("helper_team_covers").select("helper_id, team_id"),
      client.rpc("family_households"),
      client.rpc("my_households"),
      withOptionalColumn(PLACE_DETAIL, (withDetail) =>
        client
          .from("household_places")
          .select(withDetail ? "id, name, detail" : "id, name")
          .order("name"),
      ),
    ]);
    if (isMissing(shared.error) || isMissing(places.error)) return EMPTY;
    const failed = shared.error ?? elsewhere.error ?? covers.error ?? family.error ?? places.error;
    if (failed) throw new Error(failed.message);
    return {
      available: true,
      sharedHelpers: (shared.data ?? []) as SharedHelperRow[],
      elsewhere: (elsewhere.data ?? []).map((r) => ({
        helperId: r.helper_id as string,
        householdId: r.household_id as string,
      })),
      covers: (covers.data ?? []).map((r) => ({
        helperId: r.helper_id as string,
        teamId: r.team_id as string,
      })),
      family: (family.data ?? []) as FamilyHouse[],
      // my_households() is from add-household-managers.sql; without it, none.
      runs: mine.error
        ? []
        : ((mine.data ?? []) as { household_id: string; role: string }[])
            .filter((r) => r.role === "primary_manager" || r.role === "co_manager")
            .map((r) => r.household_id),
      places: ((places.data ?? []) as unknown as SavedPlace[]).map((p) => ({
        id: p.id,
        name: p.name,
        detail: p.detail ?? null,
      })),
      placeDetailAvailable: places.columnPresent,
    };
  });

/** She also works in that household (or, `on: false`, no longer does). */
export const setHelperHouseholdFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string; householdId: string; on: boolean }>({
      token: R.token,
      helperId: R.id,
      householdId: R.id,
      on: R.bool,
    }),
  )
  .handler(async ({ data, context }) => {
    const client = createAuthedClient(data.token);
    await requireShownHousehold(client, context);
    const { error } = data.on
      ? await client
          .from("helper_households")
          .upsert(
            { helper_id: data.helperId, household_id: data.householdId },
            { onConflict: "helper_id,household_id", ignoreDuplicates: true },
          )
      : await client
          .from("helper_households")
          .delete()
          .eq("helper_id", data.helperId)
          .eq("household_id", data.householdId);
    if (error) throw new Error(error.message);
  });

/** A shared helper's team in this household. */
export const setSharedTeamFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string; householdId: string; teamId: string | null }>({
      token: R.token,
      helperId: R.id,
      householdId: R.id,
      teamId: R.idOrNull,
    }),
  )
  .handler(async ({ data, context }) => {
    const client = createAuthedClient(data.token);
    await requireShownHousehold(client, context);
    const { data: changed, error } = await client
      .from("helper_households")
      .update({ team_id: data.teamId })
      .eq("helper_id", data.helperId)
      .eq("household_id", data.householdId)
      .select("helper_id");
    if (error) throw new Error(error.message);
    assertChanged(changed);
  });

/** She also covers this team (or no longer does). */
export const setCoverFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; helperId: string; teamId: string; on: boolean }>({
      token: R.token,
      helperId: R.id,
      teamId: R.id,
      on: R.bool,
    }),
  )
  .handler(async ({ data, context }) => {
    const client = createAuthedClient(data.token);
    await requireShownHousehold(client, context);
    const { error } = data.on
      ? await client
          .from("helper_team_covers")
          .upsert(
            { helper_id: data.helperId, team_id: data.teamId },
            { onConflict: "helper_id,team_id", ignoreDuplicates: true },
          )
      : await client
          .from("helper_team_covers")
          .delete()
          .eq("helper_id", data.helperId)
          .eq("team_id", data.teamId);
    if (error) throw new Error(error.message);
  });

/** A place's name as the database wants it: trimmed, inner runs of spaces collapsed, 1 to 40 characters. */
const PLACE_NAME = text("name", { max: LIMITS.place, collapse: true });

/** Maps the database's refusals of a place write to words. */
function placeWriteError(error: { code?: string; message?: string }): Error {
  if (error.code === "23505") return new Error(currentT()("sharing.errPlaceExists"));
  if (error.code === "23514" && /detail/.test(error.message ?? ""))
    return new Error(currentT()("sharing.errDetailKeepTo", { max: PLACE_DETAIL_MAX }));
  return new Error(error.message ?? currentT()("sharing.errSavePlace"));
}

type PlaceCreate = { token: string; householdId: string; name: string; detail?: string };
type PlaceUpdate = { token: string; placeId: string; name: string; detail?: string };

export const createPlaceFn = createServerFn({ method: "POST" })
  .validator(
    input<PlaceCreate, Omit<PlaceCreate, "detail"> & { detail: string | null }>(
      {
        token: R.token,
        householdId: R.id,
        name: PLACE_NAME,
        detail: optional(PLACE_DETAIL_TEXT),
      },
      (d) => ({ ...d, detail: d.detail ? d.detail : null }),
    ),
  )
  .handler(async ({ data, context }): Promise<SavedPlace> => {
    const client = createAuthedClient(data.token);
    await requireShownHousehold(client, context);
    // Without the column (or while it's remembered as missing) the place is
    // added with its name only, as before.
    const { data: row, error } = await withOptionalColumn(PLACE_DETAIL, (withDetail) =>
      client
        .from("household_places")
        .insert({
          household_id: data.householdId,
          name: data.name,
          ...(withDetail && data.detail ? { detail: data.detail } : {}),
        })
        .select(withDetail ? "id, name, detail" : "id, name")
        .single(),
    );
    if (error) throw placeWriteError(error);
    if (!row) throw new Error(currentT()("sharing.errAddPlace"));
    const saved = row as unknown as SavedPlace;
    return { id: saved.id, name: saved.name, detail: saved.detail ?? null };
  });

/**
 * Renames a place and sets or clears its detail (`detail` omitted leaves it
 * alone; blank clears it). Who may is the database's rule (the household's
 * main and co-managers, household_places_write): anyone else updates zero
 * rows, which is said out loud here instead of looking like a save.
 */
export const updatePlaceFn = createServerFn({ method: "POST" })
  .validator(
    input<PlaceUpdate, Omit<PlaceUpdate, "detail"> & { detail?: string | null }>(
      {
        token: R.token,
        placeId: R.id,
        name: PLACE_NAME,
        detail: optional(PLACE_DETAIL_TEXT),
      },
      (d) => ({
        ...d,
        detail: d.detail === undefined ? undefined : d.detail || null,
      }),
    ),
  )
  .handler(async ({ data, context }): Promise<SavedPlace> => {
    const client = createAuthedClient(data.token);
    await requireShownHousehold(client, context);
    const { data: rows, error } = await withOptionalColumn(PLACE_DETAIL, (withDetail) =>
      client
        .from("household_places")
        .update(
          withDetail && data.detail !== undefined
            ? { name: data.name, detail: data.detail }
            : { name: data.name },
        )
        .eq("id", data.placeId)
        .select(withDetail ? "id, name, detail" : "id, name"),
    );
    if (error) throw placeWriteError(error);
    const saved = (rows ?? [])[0] as unknown as SavedPlace | undefined;
    if (!saved) throw new Error(currentT()("sharing.errPlaceNotAllowed"));
    return { id: saved.id, name: saved.name, detail: saved.detail ?? null };
  });

/** Trips that went there keep their task; that end of the trip is cleared. */
export const deletePlaceFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; placeId: string }>({
      token: R.token,
      placeId: R.id,
    }),
  )
  .handler(async ({ data, context }) => {
    const client = createAuthedClient(data.token);
    await requireShownHousehold(client, context);
    const { data: gone, error } = await client
      .from("household_places")
      .delete()
      .eq("id", data.placeId)
      .select("id");
    if (error) throw new Error(error.message);
    assertChanged(gone);
  });
