import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import {
  createAppointmentFn,
  deleteAppointmentFn,
  listAppointmentsFn,
  rescheduleAppointmentFn,
  setAppointmentLocationFn,
  type AppointmentRow,
} from "../appointment.actions";
import type { Appointment, PrepDraft, SaveOutcome } from "../appointment.types";
import { clearMissing, isKnownMissing, markMissing } from "@/lib/optional-rpc";
import {
  combineDateAndTime,
  computePrepSchedule,
  isoToDisplayTime,
  isoToISODate,
} from "@/lib/time";
import { useT } from "@/lib/i18n/locale-context";

export type AppointmentStore = ReturnType<typeof useAppointments>;

function toAppointment(row: AppointmentRow): Appointment {
  return {
    id: row.id,
    title: row.title,
    date: isoToISODate(row.scheduled_time),
    time: isoToDisplayTime(row.scheduled_time),
    recipeType: row.recipe_type ?? undefined,
    location: row.location ?? undefined,
  };
}

/** Remembered for the browser session: the list came back without a location column. */
export const LOCATION_COLUMN_KEY = "appointment-location-column";
/** Remembered for the browser session: set_appointment_location does not exist. */
export const LOCATION_FUNCTION_KEY = "appointment-location-function";

const locationAvailable = () =>
  !isKnownMissing(LOCATION_COLUMN_KEY) && !isKnownMissing(LOCATION_FUNCTION_KEY);

/** The text to store: trimmed, "" for none as null. */
export function normalizeLocation(text: string): string | null {
  return text.trim() === "" ? null : text.trim();
}

/**
 * Fixed calendar events and the prep tasks scheduled backwards from them.
 *
 * Real Supabase-backed as of KNOWN_GAPS.md Closed Gap C14 -- fetched on
 * mount/token-change and refetched after every write, same "write then
 * refresh" pattern as the rest of this app. add()/remove()/update() each
 * call one SECURITY DEFINER RPC (see appointment.actions.ts) that writes the
 * appointment row and its prep `tickets` rows in a single transaction,
 * rather than two sequential calls that could leave them out of sync.
 */
export function useAppointments({
  token,
  ready,
  refreshTasks,
  reachableHelperIds,
}: {
  token: string | null;
  ready: boolean;
  refreshTasks: () => void | Promise<void>;
  /** Helpers who aren't off right now; only these get a push when a move shifts their tasks. */
  reachableHelperIds: string[];
}) {
  const t = useT();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  // False until the first load has finished (either way): empty before that is not "no events".
  const [loaded, setLoaded] = useState(false);
  // False once the database is known to lack the location column or function:
  // the dialogs then leave the field out and nothing calls the function.
  const [locationSupported, setLocationSupported] = useState(locationAvailable);

  const refresh = useCallback(async () => {
    if (!token) return;
    const rows = await listAppointmentsFn({ data: { token } });
    // The list reads every column, so a row without the key means no column yet.
    if (rows.length > 0) {
      const has = "location" in rows[0];
      if (has) clearMissing(LOCATION_COLUMN_KEY);
      else markMissing(LOCATION_COLUMN_KEY);
      setLocationSupported(locationAvailable());
    }
    setAppointments(rows.map(toAppointment));
  }, [token]);

  useEffect(() => {
    if (!ready || !token) return;
    refresh()
      .catch((err) => {
        console.error("[useAppointments] Failed to load appointments:", err);
      })
      .finally(() => setLoaded(true));
  }, [ready, token, refresh]);

  /** Sets (text) or clears (null) the location. "unsupported" when the database
   * has no such function: remembered, silent, and nothing was changed. */
  const applyLocation = async (
    id: string,
    location: string | null,
  ): Promise<{ kind: "ok" } | { kind: "unsupported" } | { kind: "error"; message: string }> => {
    if (!token || !locationAvailable()) return { kind: "unsupported" };
    try {
      const r = await setAppointmentLocationFn({
        data: { token, appointmentId: id, location },
      });
      if (r.status === "unsupported") {
        markMissing(LOCATION_FUNCTION_KEY);
        setLocationSupported(false);
        return { kind: "unsupported" };
      }
      return { kind: "ok" };
    } catch (err) {
      console.error("[useAppointments] Failed to set location:", err);
      return {
        kind: "error",
        message: err instanceof Error && err.message ? err.message : t("common.couldntSaveThat"),
      };
    }
  };

  const reload = () =>
    Promise.all([refresh(), refreshTasks()]).catch((err) => {
      console.error("[useAppointments] Failed to reload appointments:", err);
    });

  /** Creates the event, then (only when one was typed) sets its location. A location that
   * won't save leaves the event in place: the outcome carries its id so the caller can
   * retry just the location with setLocation, never the create. */
  const add = async (
    a: Omit<Appointment, "id">,
    preps: PrepDraft[],
    location?: string | null,
  ): Promise<SaveOutcome> => {
    if (!token) return { kind: "failed" };
    let id: string;
    try {
      const created = await createAppointmentFn({
        data: {
          token,
          title: a.title,
          scheduledTimeIso: combineDateAndTime(a.date, a.time),
          recipeType: a.recipeType,
          preps: preps.map((p) => {
            const { date, time } = computePrepSchedule(a.date, a.time, p.leadMinutes);
            return {
              title: p.title,
              notes: p.note,
              helperId: p.helperId,
              scheduledStartIso: combineDateAndTime(date, time),
              leadMinutes: p.leadMinutes,
            };
          }),
        },
      });
      id = created.id;
    } catch (err) {
      console.error("[useAppointments] Failed to create appointment:", err);
      toast.error(t("appointments.hindiNaSaveAngAppointment"));
      return { kind: "failed" };
    }
    let outcome: SaveOutcome = { kind: "saved" };
    if (location) {
      const r = await applyLocation(id, location);
      if (r.kind === "error")
        outcome = { kind: "location-failed", appointmentId: id, message: r.message };
    }
    await reload();
    return outcome;
  };

  /** The retry: only the location, on an event that already exists. */
  const setLocation = async (id: string, location: string | null): Promise<SaveOutcome> => {
    const r = await applyLocation(id, location);
    if (r.kind === "error") {
      return { kind: "location-failed", appointmentId: id, message: r.message };
    }
    await reload();
    return { kind: "saved" };
  };

  const remove = (id: string) => {
    if (!token) return;
    deleteAppointmentFn({ data: { token, appointmentId: id } })
      .then(() => Promise.all([refresh(), refreshTasks()]))
      .catch((err) => {
        console.error("[useAppointments] Failed to remove appointment:", err);
        toast.error(t("appointments.hindiNaDeleteAngAppointment"));
      });
  };

  /** Reschedules as before; `location` is undefined when it did not change, a string to
   * set it, null to clear it. The function is called only for a change. */
  const update = async (
    id: string,
    patch: { title: string; date: string; time: string },
    location?: string | null,
  ): Promise<SaveOutcome> => {
    if (!token) return { kind: "failed" };
    try {
      await rescheduleAppointmentFn({
        data: {
          token,
          appointmentId: id,
          title: patch.title,
          scheduledTimeIso: combineDateAndTime(patch.date, patch.time),
          reachableHelperIds,
        },
      });
    } catch (err) {
      console.error("[useAppointments] Failed to reschedule appointment:", err);
      toast.error(t("appointments.hindiNaRescheduleAngAppointment"));
      return { kind: "failed" };
    }
    let outcome: SaveOutcome = { kind: "saved" };
    if (location !== undefined) {
      const r = await applyLocation(id, location);
      if (r.kind === "error")
        outcome = { kind: "location-failed", appointmentId: id, message: r.message };
    }
    await reload();
    return outcome;
  };

  return { appointments, loaded, add, remove, update, setLocation, locationSupported, refresh };
}
