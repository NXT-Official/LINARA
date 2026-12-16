import { dateLocale } from "@/lib/i18n/date-locale";
import { currentT } from "@/lib/i18n/current-t";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { Helper } from "@/features/people/people.types";
import { findHelper } from "@/features/people/people.utils";
import type { PlaceRef } from "@/features/sharing/sharing.types";
import { placeFromColumns, placeKey } from "@/features/sharing/sharing.utils";
import type { TimeOff } from "@/features/shifts/time-off";
import {
  combineDateAndTime,
  householdNow,
  isoToDisplayTime,
  isoToISODate,
  parseISODate,
  startOfDayIso,
  toHouseholdClock,
  toISODate,
} from "@/lib/time";
import { appErrorCodeOf } from "@/lib/app-error";
import { isHouseholdChangePending } from "@/lib/household-scope";
import { addToQueue } from "@/lib/offline-queue";

import {
  deleteTicketFn,
  getBoardClosedFn,
  insertRoutineTasksFn,
  insertTicketFn,
  listRepeatingTicketsFn,
  listTicketsFn,
  openQueuedTicketsFn,
  setBoardClosedFn,
  setBoardDateFn,
  spawnRoutineTasksFn,
  stopRepeatFn,
  updateTicketFn,
  type TicketExpected,
  type TicketPatch,
  type TicketRow,
} from "../task.actions";
import { firstRoutineDay, routinesDueOn, routinesFromTickets } from "../routine.utils";
import type { Recurrence, Routine, Status, Task } from "../task.types";
import { decodeRecurrence, encodeRecurrence, movedFromLabel } from "../task.utils";
import { useT } from "@/lib/i18n/locale-context";
import { AppError } from "@/lib/app-error";

export type AddTaskFlags = {
  afterHours?: boolean;
  emergency?: boolean;
  queuedForShift?: boolean;
  suggested?: boolean;
};

/** Reported when a helper finishes work; the ledger decides whether it is owed back. */
export type CompletionRecord = {
  sourceId: string;
  kind: "task" | "utos";
  title: string;
  station?: Task["station"];
  appointmentTitle?: string;
  helperId: string;
  startTs: number;
  doneTs: number;
  autoMinutes: number;
  emergency: boolean;
  afterHours?: boolean;
};

export type TaskBoard = ReturnType<typeof useTaskBoard>;

/** How far back the Routines list reads a series' tasks. Each one still going has one at least weekly. */
const ROUTINE_LOOKBACK_DAYS = 35;

/** A tickets row as the board shows it. Shared with the planner (use-planner-tasks.ts). */
export function toTask(row: TicketRow, helpers: Helper[]): Task {
  const helper = findHelper(row.helper_id, helpers);
  return {
    id: row.id,
    title: row.title,
    note: row.notes ?? undefined,
    time: isoToDisplayTime(row.scheduled_start),
    scheduledStart: row.scheduled_start,
    helperId: row.helper_id,
    station: helper.station,
    status: row.status,
    photo: row.photo_evidence_url ?? undefined,
    photoThumb: row.photo_thumb_url ?? undefined,
    blockReason: row.block_reason ?? undefined,
    queued: row.queued || undefined,
    recurrence: decodeRecurrence(row.recurrence),
    routineId: row.routine_id ?? undefined,
    appointmentId: row.appointment_id ?? undefined,
    appointmentTitle: row.appointment_title ?? undefined,
    // Only appointment-linked tickets carry a real "scheduled for a different
    // day than today" concept -- see supabase/add-ticket-board-columns.sql.
    scheduledDate: row.appointment_id ? isoToISODate(row.scheduled_start) : undefined,
    leadMinutes: row.lead_minutes ?? undefined,
    durationMinutes: row.duration_minutes ?? undefined,
    from: placeFromColumns(row.from_household_id, row.from_place_id),
    to: placeFromColumns(row.to_household_id, row.to_place_id),
    rescheduleNotice: row.reschedule_notice
      ? {
          // Formatted here, on the viewer's device (C59). Notices from before
          // that fix only hold a string the server formatted in the wrong
          // zone, so they say that the task moved but not from when.
          movedFrom: row.reschedule_notice.oldStartIso
            ? movedFromLabel(row.reschedule_notice.oldStartIso, row.scheduled_start)
            : undefined,
          appointmentTitle: row.reschedule_notice.appointmentTitle,
          movedBy: row.reschedule_notice.movedBy,
        }
      : undefined,
    afterHours: row.is_after_hours || undefined,
    emergency: row.emergency || undefined,
    queuedForShift: row.queued_for_shift || undefined,
    startedAt: row.actual_start ? new Date(row.actual_start).getTime() : undefined,
    finishedAt:
      row.status === "done" && row.actual_end ? new Date(row.actual_end).getTime() : undefined,
    createdBy: row.created_by_profile?.full_name ?? undefined,
    suggested: row.suggested || undefined,
    cancelledAt: row.cancelled_at ?? undefined,
    cancelledBy: row.cancelled_by_name ?? undefined,
  };
}

/**
 * Today's board: the live task list, the routine templates that respawn it, the
 * simulated date, and the open/closed flag.
 *
 * Real Supabase-backed as of KNOWN_GAPS.md Closed Gap C12 -- every mutator
 * writes through to `tickets` and refetches, same "write then refresh"
 * pattern as useVales/useLedger/useUtos. Cross-tab/device sync now rides
 * Postgres Realtime (see app-store-provider.tsx's household-board-channel),
 * which is why the old broadcast-based `onAction`/`receiveAction` plumbing
 * this hook used to have is gone -- same reasoning as useUtos: keeping both
 * would risk the same edit being applied twice under two different local
 * copies.
 *
 * `routines` are the household's repeating tasks, read off the tickets
 * themselves (KNOWN_GAPS.md O43): a series of tickets sharing a routine_id,
 * the newest of which is the pattern for the next day's (routine.utils.ts).
 * Each day's task is made by the database (spawn_routine_tasks, from
 * supabase/add-repeating-tasks.sql) whenever the board opens and at the
 * midnight rollover, and by an hourly job; until that SQL is applied, this
 * hook makes them itself.
 */
/** What the Edit dialog and the planner's drag give `editTask`. */
type TaskEditInput = {
  title: string;
  note?: string;
  scheduledStartIso: string;
  helperId: string | null;
  /** A trip's ends; null clears one, absent leaves it. */
  from?: PlaceRef | null;
  to?: PlaceRef | null;
  /** How long; null clears it, absent leaves it. */
  durationMinutes?: number | null;
  /** A routine's pattern, when its edit changed it. */
  recurrence?: Exclude<Recurrence, "none">;
};

/** Same minute? The dialog and the planner give whole minutes; a row may hold seconds. */
function sameMinute(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return Math.floor(Date.parse(a) / 60_000) === Math.floor(Date.parse(b) / 60_000);
}

/** The fields `edit` changes on `task`, and what each was (audit EXP-01). */
function editChanges(
  task: Task,
  edit: TaskEditInput,
): { patch: TicketPatch; expected: TicketExpected } {
  const patch: TicketPatch = {};
  const expected: TicketExpected = {};
  if (edit.title !== task.title) {
    patch.title = edit.title;
    expected.title = task.title;
  }
  if ((edit.note ?? null) !== (task.note ?? null)) {
    patch.notes = edit.note ?? null;
    expected.notes = task.note ?? null;
  }
  if (!sameMinute(edit.scheduledStartIso, task.scheduledStart)) {
    patch.scheduledStartIso = edit.scheduledStartIso;
    expected.scheduledStartIso = task.scheduledStart ?? null;
  }
  if (edit.helperId !== task.helperId) {
    patch.helperId = edit.helperId;
    expected.helperId = task.helperId;
  }
  for (const end of ["from", "to"] as const) {
    const next = edit[end];
    if (next !== undefined && placeKey(next ?? undefined) !== placeKey(task[end])) {
      patch[end] = next;
      expected[end] = task[end] ?? null;
    }
  }
  if (
    edit.durationMinutes !== undefined &&
    edit.durationMinutes !== (task.durationMinutes ?? null)
  ) {
    patch.durationMinutes = edit.durationMinutes;
    expected.durationMinutes = task.durationMinutes ?? null;
  }
  if (edit.recurrence) {
    const next = encodeRecurrence(edit.recurrence) ?? [];
    const was = encodeRecurrence(task.recurrence);
    if (next.join(",") !== (was ?? []).join(",")) {
      patch.recurrence = next;
      expected.recurrence = was;
    }
  }
  return { patch, expected };
}

export function useTaskBoard({
  nowTs,
  helpers,
  onComplete,
  isOnline = true,
  token,
  ready,
  activeHelperIds,
  isReachable,
  timeOff = [],
  staffReady = true,
}: {
  nowTs: number;
  /** Real helper_profiles rows (any status), for resolving a task/routine's station
   * from its assigned helperId. */
  helpers: Helper[];
  /** Helpers still working here. A routine of someone who has left (O4)
   * spawns Unassigned (O43); omitted means every helper counts as active. */
  activeHelperIds?: string[];
  /** Whether a helper may be pinged right now (statusFor != off). A move or
   * hand-over pings only her; the rest see it next time they open the app. */
  isReachable?: (helperId: string) => boolean;
  /** Approved time off: a routine due while its helper is away spawns Unassigned. */
  timeOff?: TimeOff[];
  /** Told about each completion as it happens. The after-hours ledger no longer
   * listens: the database records it for either app (add-ticket-ledger.sql, O25). */
  onComplete?: (record: CompletionRecord) => void;
  isOnline?: boolean;
  token: string | null;
  ready: boolean;
  /** The roster and time off have loaded. Only the web's own spawn (before
   * add-repeating-tasks.sql) waits for it, so nobody's task goes to the wrong
   * person because they weren't known yet. */
  staffReady?: boolean;
}) {
  const t = useT();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [boardClosed, setBoardClosed] = useState(false);
  // False until the first load of tasks has finished (either way), so a screen
  // never says "no tasks" about a board it has not read yet.
  const [loaded, setLoaded] = useState(false);
  // The board's "today" -- starts as real today, but is corrected to the
  // household's persisted board_date once that loads (see the mount effect
  // below); can be pushed forward via startNewDay.
  const [simDate, setSimDate] = useState<Date>(() => householdNow());
  // False until the household's stored board date has been read (or the read failed, so
  // there is nothing more to wait for). `simDate` above is real today until then, so a
  // screen that prints the date must wait for this, or it shows a day that then jumps to
  // the stored one. Display only: it changes neither the date the board uses nor the rollover.
  const [boardDateKnown, setBoardDateKnown] = useState(false);
  // Set when the real device date has moved past simDate -- either the mount
  // fetch found a stale persisted board_date, or a tab has been left open
  // across a real day boundary (see the nowTs effect below). Consumed by
  // app-store-provider.tsx, which auto-runs the same rollover as a manual
  // "Start new day" once this is non-null (KNOWN_GAPS.md C31).
  const [rolloverNeededFor, setRolloverNeededFor] = useState<Date | null>(null);

  /** The household's repeating tasks, fresh. */
  const loadRoutines = useCallback(async (): Promise<Routine[]> => {
    if (!token) return [];
    const since = householdNow();
    since.setDate(since.getDate() - ROUTINE_LOOKBACK_DAYS);
    const rows = await listRepeatingTicketsFn({ data: { token, sinceIso: startOfDayIso(since) } });
    const list = routinesFromTickets(rows, helpers);
    setRoutines(list);
    return list;
  }, [token, helpers]);

  const refresh = useCallback(
    async (dateOverride?: Date) => {
      if (!token) return;
      const sinceIso = startOfDayIso(dateOverride ?? simDate);
      const [rows] = await Promise.all([
        listTicketsFn({ data: { token, sinceIso } }),
        loadRoutines().catch((err) => {
          console.error("[useTaskBoard] Failed to load routines:", err);
        }),
      ]);
      setTasks(rows.map((row) => toTask(row, helpers)));
    },
    [token, simDate, helpers, loadRoutines],
  );

  // Read at call time, so a spawn started before they load uses the latest.
  const staffRef = useRef({ activeHelperIds, timeOff, staffReady });
  staffRef.current = { activeHelperIds, timeOff, staffReady };

  // One spawn per household day in flight, shared by the page load, the
  // midnight rollover and any second call, so they report the same count.
  const spawning = useRef(new Map<string, Promise<number>>());

  /**
   * Makes the household's repeating tasks due on `dayIso` (today), once:
   * spawn_routine_tasks in the database, or, before add-repeating-tasks.sql is
   * applied, the same thing from here, with an id per series and day so a
   * second tab can't double one. Resolves to how many were made. Making them
   * from here waits for the roster and time off (staffReady), so it's skipped
   * until then and the next call tries again.
   */
  const ensureRoutineTasks = useCallback(
    (dayIso: string): Promise<number> => {
      if (!token) return Promise.resolve(0);
      const running = spawning.current.get(dayIso);
      if (running) return running;
      const run = (async () => {
        const res = await spawnRoutineTasksFn({ data: { token } });
        if (res) return res.spawned;
        const { activeHelperIds: active, timeOff: off, staffReady: known } = staffRef.current;
        if (!known) {
          spawning.current.delete(dayIso);
          return 0;
        }
        const due = routinesDueOn(
          await loadRoutines(),
          dayIso,
          off,
          active ?? helpers.map((h) => h.id),
        );
        if (due.length === 0) return 0;
        const made = await insertRoutineTasksFn({
          data: {
            token,
            tasks: due.map(({ routine: r, helperId }) => ({
              series: r.id,
              dayIso,
              title: r.title,
              notes: r.note,
              helperId,
              scheduledStartIso: combineDateAndTime(dayIso, r.time),
              recurrence: encodeRecurrence(r.recurrence) ?? ["daily"],
              durationMinutes: r.durationMinutes,
              from: r.from,
              to: r.to,
            })),
          },
        });
        return made.spawned;
      })().catch((err) => {
        console.error("[useTaskBoard] Failed to make today's repeating tasks:", err);
        // Let a later load try again; not while the page is reloading into
        // the household the account moved to (no retries from a stale tab).
        if (!isHouseholdChangePending()) spawning.current.delete(dayIso);
        return 0;
      });
      spawning.current.set(dayIso, run);
      return run;
    },
    [token, loadRoutines, helpers],
  );

  // Today's repeating tasks exist whenever the board is open: on load, and
  // again once the household's day turns over with the tab left open.
  const todayIso = toISODate(toHouseholdClock(nowTs));
  useEffect(() => {
    if (!ready || !token) return;
    void ensureRoutineTasks(todayIso).then((made) => {
      if (made > 0) return refresh();
    });
    // refresh is left out on purpose: it changes with every helper and date
    // update, and this only needs to run once per day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, token, staffReady, todayIso, ensureRoutineTasks]);

  useEffect(() => {
    if (!ready || !token) return;
    refresh()
      .catch((err) => {
        console.error("[useTaskBoard] Failed to load the board:", err);
      })
      .finally(() => setLoaded(true));
    getBoardClosedFn({ data: { token } })
      .then((res) => {
        setBoardClosed(res.boardClosed);
        // Guarded with a value-equality check: parseISODate always returns a
        // new Date object, and setSimDate's identity feeds refresh's own
        // useCallback deps (which this effect depends on) -- an unguarded
        // update here would re-run this effect every time it resolves.
        // A board_date AHEAD of today was left by the old manual "Start new
        // day", which moved the board to tomorrow (client feedback
        // 2026-10-02: the Pass read Saturday on a Friday). The Pass is today,
        // so come back to it; the rollover effect below still moves it
        // forward at midnight.
        const today = householdNow();
        const ahead = res.boardDate > toISODate(today);
        const persisted = ahead ? today : parseISODate(res.boardDate);
        if (ahead) {
          setBoardDateFn({ data: { token, date: toISODate(today) } }).catch(() => {
            // A remote admin can't write it; a manager's next load will.
          });
        }
        setSimDate((prev) => (toISODate(prev) === toISODate(persisted) ? prev : persisted));
        setBoardDateKnown(true);
      })
      .catch((err) => {
        console.error("[useTaskBoard] Failed to load board-closed state:", err);
        setBoardDateKnown(true);
      });
  }, [ready, token, refresh]);

  // Detects a board nobody advanced past a real day boundary: either the
  // fetch above just set simDate from a stale persisted board_date, or a tab
  // has been open long enough for nowTs to tick past an in-memory simDate
  // that was correct when the tab was opened. Idempotent -- startNewDay()
  // clears rolloverNeededFor once it actually runs.
  useEffect(() => {
    if (rolloverNeededFor) return;
    const today = toHouseholdClock(nowTs);
    if (toISODate(today) > toISODate(simDate)) {
      setRolloverNeededFor(today);
    }
  }, [nowTs, simDate, rolloverNeededFor]);

  /** Clears rolloverNeededFor without actually rolling the board over --
   * used by app-store-provider.tsx's server cross-check (KNOWN_GAPS.md O2)
   * when the server's own clock disagrees the day has moved on, meaning the
   * device clock that set the flag was wrong. */
  const dismissRollover = () => setRolloverNeededFor(null);

  /** Resolves false when it wasn't saved, so the form can keep what was typed. */
  const addTask = async (
    task: Omit<Task, "id" | "status" | "station">,
    flags: AddTaskFlags = {},
  ): Promise<boolean> => {
    if (!token) {
      toast.error(t("tasks.hindiKaNakaSignIn"));
      return false;
    }
    // A task can be planned for a later day (the planner, or New task's
    // Date). A closed board only holds back tonight's new tasks, not those.
    const dateIso = task.scheduledDate ?? toISODate(simDate);
    const shouldQueue = (boardClosed && dateIso <= toISODate(simDate)) || !!flags.queuedForShift;
    try {
      await insertTicketFn({
        data: {
          token,
          title: task.title,
          notes: task.note,
          helperId: task.helperId,
          scheduledStartIso: combineDateAndTime(dateIso, task.time),
          photoEvidenceUrl: task.photo,
          isAfterHours: !!flags.afterHours,
          emergency: !!flags.emergency,
          suggested: !!flags.suggested,
          queued: shouldQueue,
          queuedForShift: !!flags.queuedForShift,
          recurrence: encodeRecurrence(task.recurrence),
          routineId: task.routineId,
          from: task.from,
          to: task.to,
          durationMinutes: task.durationMinutes,
        },
      });
    } catch (err) {
      console.error("[useTaskBoard] Failed to add task:", err);
      toast.error(t("tasks.hindiNaSaveAngBagong"));
      return false;
    }
    // Saved. A board that won't reload isn't a lost task: adding it again would double it.
    await refresh().catch((err) => console.error("[useTaskBoard] Reload failed:", err));
    return true;
  };

  /** Resolves true once saved (or queued while offline), false when it wasn't. */
  const updateStatus = (id: string, status: Status, photo?: string): Promise<boolean> => {
    if (!isOnline) {
      // Offline mode! Mutate local state immediately and queue the real write
      // for reconnect (see app-store-provider.tsx's syncOfflineQueue).
      setTasks((prev) => {
        const cur = prev.find((t) => t.id === id);
        if (!cur) return prev;
        let startedAt = cur.startedAt;
        if (status === "in_progress" && cur.status !== "in_progress" && !startedAt)
          startedAt = nowTs;
        const updated = {
          ...cur,
          status,
          photo: photo ?? cur.photo,
          blockReason: status === "blocked" ? cur.blockReason : undefined,
          startedAt,
          pendingSync: true,
        };
        // Trigger local ledger record simulation even if offline so that local metrics are computed
        // An unassigned task done by a manager is nobody's after-hours work.
        if (status === "done" && cur.status !== "done" && cur.helperId) {
          const start = startedAt ?? nowTs - 5 * 60_000;
          onComplete?.({
            sourceId: cur.id,
            kind: "task",
            title: cur.title,
            station: cur.station,
            appointmentTitle: cur.appointmentTitle,
            helperId: cur.helperId,
            startTs: start,
            doneTs: nowTs,
            autoMinutes: Math.max(1, Math.round((nowTs - start) / 60_000)),
            emergency: !!cur.emergency,
            afterHours: !!cur.afterHours,
          });
        }
        return prev.map((t) => (t.id === id ? updated : t));
      });
      // Save to IndexedDB offline queue
      addToQueue("update_status", { id, status }, photo)
        .then(() => {
          toast.info(t("tasks.nakaSaveOfflineAayusinNatin"));
        })
        .catch((err) => {
          console.error("Failed to add to offline queue:", err);
        });
      return Promise.resolve(true);
    }

    if (!token) return Promise.resolve(false);
    const cur = tasks.find((t) => t.id === id);
    if (!cur) return Promise.resolve(false);
    let startedAt = cur.startedAt;
    if (status === "in_progress" && cur.status !== "in_progress" && !startedAt) startedAt = nowTs;
    if (status === "done" && cur.status !== "done" && cur.helperId) {
      const start = startedAt ?? nowTs - 5 * 60_000;
      onComplete?.({
        sourceId: cur.id,
        kind: "task",
        title: cur.title,
        station: cur.station,
        appointmentTitle: cur.appointmentTitle,
        helperId: cur.helperId,
        startTs: start,
        doneTs: nowTs,
        autoMinutes: Math.max(1, Math.round((nowTs - start) / 60_000)),
        emergency: !!cur.emergency,
        afterHours: !!cur.afterHours,
      });
    }

    return updateTicketFn({
      data: {
        token,
        ticketId: id,
        patch: {
          status,
          photoEvidenceUrl: photo ?? cur.photo ?? null,
          blockReason: status === "blocked" ? (cur.blockReason ?? null) : null,
          actualStart: startedAt !== undefined ? new Date(startedAt).toISOString() : undefined,
        },
      },
    })
      .then(() => refresh())
      .then(() => true)
      .catch((err) => {
        console.error("[useTaskBoard] Failed to update task status:", err);
        toast.error(t("tasks.hindiNaSaveAngStatus"));
        return false;
      });
  };

  const blockTask = (id: string, reason: string) => {
    if (!token) return;
    updateTicketFn({
      data: { token, ticketId: id, patch: { status: "blocked", blockReason: reason } },
    })
      .then(() => refresh())
      .catch((err) => {
        console.error("[useTaskBoard] Failed to block task:", err);
        toast.error(t("tasks.hindiNaSaveAngBlock"));
      });
  };

  const rescheduleTask = (id: string) => {
    if (!token) return;
    updateTicketFn({
      data: {
        token,
        ticketId: id,
        patch: { status: "todo", blockReason: null, queued: boardClosed },
      },
    })
      .then(() => refresh())
      .catch((err) => {
        console.error("[useTaskBoard] Failed to reschedule task:", err);
        toast.error(t("tasks.hindiNaRescheduleAngTask"));
      });
  };

  /** Changes a task's title, note, start and assignee -- the manager's Edit, and
   * the planner's drag to another day. Only what the edit changed is sent, each
   * with the value `task` (the screen's copy) had, so a save from a stale
   * screen can't put back a field someone else changed since (audit EXP-01).
   * Resolves false when the save failed or was refused for that. */
  const editTask = (task: Task, edit: TaskEditInput): Promise<boolean> => {
    if (!token) return Promise.resolve(false);
    const { patch, expected } = editChanges(task, edit);
    if (Object.keys(patch).length === 0) return Promise.resolve(true);
    return updateTicketFn({
      data: {
        token,
        ticketId: task.id,
        patch,
        expected,
        notifyHelper: !!edit.helperId && !!isReachable?.(edit.helperId),
      },
    })
      .then(async () => {
        await refresh();
        return true;
      })
      .catch(async (err) => {
        if (appErrorCodeOf(err) === "CONFLICT") {
          // Someone else's change won: say so, and show it.
          toast.error(t("tasks.errChangedElsewhere"));
          await refresh().catch((e) => console.error("[useTaskBoard] Reload failed:", e));
          return false;
        }
        console.error("[useTaskBoard] Failed to edit task:", err);
        toast.error(t("tasks.hindiNaSaveAngPagbabago"));
        return false;
      });
  };

  /**
   * Cancels a task: it stays on the planner and her week, struck through,
   * with who and when (supabase/add-cancelled-tasks.sql), and leaves the
   * board and every to-do count. She hears about it if she's reachable. Undo
   * puts it back to To-do.
   *
   * Until that migration is applied the status doesn't exist and the update
   * is refused by the CHECK constraint, so it falls back to the old delete.
   */
  const cancelTask = (id: string) => {
    if (!token) return;
    const cur = tasks.find((t) => t.id === id);
    updateTicketFn({
      data: {
        token,
        ticketId: id,
        patch: { status: "cancelled" },
        notifyHelper: !!cur?.helperId && !!isReachable?.(cur.helperId),
      },
    })
      .then(() => {
        toast.success(t("tasks.taskCancelledItStaysOn"), {
          action: { label: t("common.undo"), onClick: () => restoreTask(id) },
        });
        return refresh();
      })
      .catch((err: unknown) => {
        // No "cancelled" status in this database yet (task.actions.ts says so
        // as a refusal of patch.status): the old way, delete it.
        if (err instanceof AppError && err.field === "patch.status") {
          return deleteTicketFn({ data: { token, ticketId: id } }).then(() => refresh());
        }
        throw err;
      })
      .catch((err) => {
        console.error("[useTaskBoard] Failed to cancel task:", err);
        toast.error(t("tasks.hindiNaCancelAngTask"));
      });
  };

  /** Puts a cancelled task back on the board, as To-do. */
  const restoreTask = (id: string) => {
    if (!token) return;
    updateTicketFn({ data: { token, ticketId: id, patch: { status: "todo", blockReason: null } } })
      .then(() => {
        toast.success(t("tasks.taskRestored"));
        return refresh();
      })
      .catch((err) => {
        console.error("[useTaskBoard] Failed to restore task:", err);
        toast.error(t("tasks.hindiNaRestoreAngTask"));
      });
  };

  const approveSuggestion = (id: string) => {
    if (!token) return;
    updateTicketFn({ data: { token, ticketId: id, patch: { suggested: false } } })
      .then(() => refresh())
      .catch((err) => {
        console.error("[useTaskBoard] Failed to approve suggestion:", err);
        toast.error(t("tasks.hindiNaApproveAngSuggestion"));
      });
  };

  const dismissSuggestion = (id: string) => {
    if (!token) return;
    deleteTicketFn({ data: { token, ticketId: id } })
      .then(() => refresh())
      .catch((err) => {
        console.error("[useTaskBoard] Failed to dismiss suggestion:", err);
        toast.error(t("tasks.hindiNaDismissAngSuggestion"));
      });
  };

  const setClosed = (closed: boolean) => {
    setBoardClosed(closed);
    if (token) {
      setBoardClosedFn({ data: { token, closed } }).catch((err) => {
        console.error("[useTaskBoard] Failed to persist board-closed state:", err);
        toast.error(t("tasks.hindiNaSaveAngBoard"));
      });
    }
    if (!closed && token) {
      // Opening the board — queued tasks graduate to today's To-do
      openQueuedTicketsFn({ data: { token } })
        .then(() => refresh())
        .catch((err) => {
          console.error("[useTaskBoard] Failed to reopen the board:", err);
          toast.error(t("tasks.hindiNaOpenNangMaayos"));
        });
    }
  };

  /**
   * A new routine (Schedule -> Routines): its first task, which starts the
   * series, on the first day it repeats whose time is still ahead. The days
   * after are made from it.
   */
  const addRoutine = (r: Omit<Routine, "id" | "station">) => {
    if (!token) {
      toast.error(t("tasks.signInToAddA"));
      return;
    }
    const now = householdNow();
    const dayIso = firstRoutineDay(
      r.recurrence,
      toISODate(now),
      now.getHours() * 60 + now.getMinutes(),
      r.time,
    );
    insertTicketFn({
      data: {
        token,
        title: r.title,
        notes: r.note,
        helperId: r.helperId,
        scheduledStartIso: combineDateAndTime(dayIso, r.time),
        recurrence: encodeRecurrence(r.recurrence),
        queued: boardClosed && dayIso <= toISODate(simDate),
        durationMinutes: r.durationMinutes,
        from: r.from,
        to: r.to,
      },
    })
      .then(() => {
        const first = parseISODate(dayIso).toLocaleDateString(dateLocale(), {
          weekday: "short",
          month: "short",
          day: "numeric",
        });
        toast.success(t("tasks.routineSavedTheFirstOne", { first }));
        return refresh();
      })
      .catch((err) => {
        console.error("[useTaskBoard] Failed to add routine:", err);
        toast.error(t("tasks.theRoutineWasnTSaved"));
      });
  };

  /**
   * Stops a repeating task, by its series (a Routine's id, or a task's
   * routineId): nothing more is made after the tasks already there, which
   * stay as they are. Resolves false when it didn't stop.
   */
  const stopRepeating = (routineId: string): Promise<boolean> => {
    if (!token) return Promise.resolve(false);
    return stopRepeatFn({ data: { token, routineId } })
      .then(async (changed) => {
        if (changed === 0) throw new Error(currentT()("tasks.errNoRoutineChanged"));
        toast.success(t("tasks.itWonTRepeatAny"));
        await refresh();
        return true;
      })
      .catch((err) => {
        console.error("[useTaskBoard] Failed to stop the repeat:", err);
        toast.error(t("tasks.itSStillRepeatingTry"));
        return false;
      });
  };

  const removeRoutine = (id: string) => {
    void stopRepeating(id);
  };

  /** Roll the board to `targetDate`: make its repeating tasks and persist
   * the new board_date (KNOWN_GAPS.md C31) alongside the existing
   * board_closed reopen. Dropping finished/expired tasks off the visible
   * board is handled by refresh()'s query itself (see listTicketsFn), not by
   * discarding local state. Used for silently catching up a board left
   * behind a real day boundary (targetDate = today) -- see
   * app-store-provider.tsx. The repeating tasks are always the household's
   * real today's, whatever targetDate says: the database decides the day. */
  const startNewDay = async (targetDate: Date): Promise<{ routinesRespawned: number }> => {
    setSimDate(targetDate);
    setBoardClosed(false);
    setRolloverNeededFor(null);

    if (!token) return { routinesRespawned: 0 };

    setBoardClosedFn({ data: { token, closed: false } }).catch((err) => {
      console.error("[useTaskBoard] Failed to persist board reopen on new day:", err);
    });
    setBoardDateFn({ data: { token, date: toISODate(targetDate) } }).catch((err) => {
      console.error("[useTaskBoard] Failed to persist the new board date:", err);
    });

    const made = await ensureRoutineTasks(toISODate(targetDate));
    try {
      await refresh(targetDate);
    } catch (err) {
      console.error("[useTaskBoard] Failed to roll over to the next day:", err);
      toast.error(t("tasks.hindiNaSimulanAngBagong"));
    }
    return { routinesRespawned: made };
  };

  return {
    tasks,
    loaded,
    boardDateKnown,
    routines,
    boardClosed,
    simDate,
    rolloverNeededFor,
    dismissRollover,
    addTask,
    updateStatus,
    blockTask,
    rescheduleTask,
    editTask,
    cancelTask,
    restoreTask,
    approveSuggestion,
    dismissSuggestion,
    setClosed,
    addRoutine,
    removeRoutine,
    stopRepeating,
    startNewDay,
    refresh,
  };
}
