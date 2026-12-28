import { currentT } from "@/lib/i18n/current-t";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  cancelLeaveFn,
  decideLeaveFn,
  listLeaveFn,
  recordLeaveFn,
} from "@/features/leave/leave.actions";
import type { LeaveKind, LeaveReason, LeaveRequest } from "@/features/leave/leave.types";
import { leaveRangeIso } from "@/features/leave/leave.utils";
import { listRestOffRequestsFn, type RestOffRequestRow } from "@/features/ledger/rest-off.actions";
import { listSharedTimeOffFn, type SharedTimeOffRow } from "@/features/sharing/sharing.actions";
import { unassignForLeaveFn, unassignOpenTasksBetweenFn } from "@/features/tasks/task.actions";

import { timeOffFromLeave, timeOffFromRestOff, timeOffFromShared, type TimeOff } from "../time-off";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { householdNow, toISODate } from "@/lib/time";
import { useListText, useT } from "@/lib/i18n/locale-context";

export type RecordLeaveInput = {
  helperId: string;
  kind: LeaveKind;
  reason: LeaveReason;
  startDate: string;
  endDate: string;
  note?: string;
  /** Also move her unfinished tasks on those days to Unassigned. */
  unassignTasks?: boolean;
};

export type TimeOffStore = {
  /** Every helper's approved and pending time off: rest off and leave, a day per entry. */
  list: TimeOff[];
  /** Every leave request in the household, any status, newest first. */
  leave: LeaveRequest[];
  /** This household's time off has been read once (not counting shared staff's). */
  loaded: boolean;
  /** Refetch now, e.g. after a manager decides a rest-off request. */
  reload: () => void;
  /** Each resolves true once saved; a refusal is shown as a toast with the server's reason. */
  decideLeave: (
    id: string,
    decision: "approved" | "declined",
    opts?: { unassignTasks?: boolean },
  ) => Promise<boolean>;
  recordLeave: (input: RecordLeaveInput) => Promise<boolean>;
  cancelLeave: (id: string) => Promise<boolean>;
};

// A helper asks from her own phone, so this can't only follow this tab's
// writes. Time off is planned ahead, so a few minutes' lag is fine.
const POLL_MS = 5 * 60_000;

/** The household's time off, for the planner, availability, the gate, Needs you and People (KNOWN_GAPS C70). */
export function useTimeOff({
  token,
  ready,
}: {
  token: string | null;
  ready: boolean;
}): TimeOffStore {
  const t = useT();
  const listText = useListText();
  const [restOff, setRestOff] = useState<RestOffRequestRow[]>([]);
  const [leave, setLeave] = useState<LeaveRequest[]>([]);
  // Staff shared in from another house: their approved time off, dates only.
  const [shared, setShared] = useState<SharedTimeOffRow[]>([]);
  const [reloads, setReloads] = useState(0);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    // Hidden for now (lib/hr-section.ts): no leave or time off anywhere it is read.
    if (!HR_SECTION_ENABLED || !ready || !token) return;
    let cancelled = false;
    const load = () =>
      Promise.all([listRestOffRequestsFn({ data: { token } }), listLeaveFn({ data: { token } })])
        .then(([restRows, leaveRows]) => {
          if (cancelled) return;
          setRestOff(restRows);
          setLeave(leaveRows);
          setLoaded(true);
        })
        .catch((err) => {
          console.error("[useTimeOff] Failed to load time off:", err);
        });
    // Separate, so a problem here never hides this house's own time off.
    const day = (n: number) => {
      const d = householdNow();
      d.setDate(d.getDate() + n);
      return toISODate(d);
    };
    listSharedTimeOffFn({ data: { token, from: day(-31), to: day(120) } })
      .then((rows) => {
        if (!cancelled) setShared(rows);
      })
      .catch((err) => console.error("[useTimeOff] Failed to load shared staff's time off:", err));
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [ready, token, reloads]);

  const reload = useCallback(() => setReloads((n) => n + 1), []);

  const list = useMemo(
    () => [
      ...timeOffFromRestOff(restOff),
      ...timeOffFromLeave(leave),
      ...timeOffFromShared(shared),
    ],
    [restOff, leave, shared],
  );

  const run = useCallback(
    async (
      write: () => Promise<unknown>,
      done: string,
      failed: string,
      after?: () => Promise<void>,
    ) => {
      try {
        await write();
      } catch (err) {
        // The database's own reasons ("Not enough service incentive leave: ...")
        // say what to do, so they're shown as they are.
        toast.error(err instanceof Error ? err.message : failed);
        reload();
        return false;
      }
      toast.success(done);
      // A follow-up reports its own failure: what `write` saved stays saved.
      await after?.();
      reload();
      return true;
    },
    [reload],
  );

  /**
   * Once leave is approved, her unfinished tasks on those days go to
   * Unassigned (LEAVE_PLAN.md step 4). The leave itself is already saved, so
   * a failure here says so rather than calling the whole thing failed.
   */
  const unassignDuring = useCallback(
    async (helperId: string, startDate: string, endDate: string) => {
      if (!token) return;
      try {
        // Every house she works in; this house only before that SQL is applied.
        const all = await unassignForLeaveFn({ data: { token, helperId, startDate, endDate } });
        const here =
          all?.here ??
          (await unassignOpenTasksBetweenFn({
            data: { token, helperId, ...leaveRangeIso(startDate, endDate) },
          }));
        const elsewhere = (all?.elsewhere ?? []).map((h) =>
          t("shifts.tasksAt", { count: h.moved, name: h.name }),
        );
        if (here > 0 || elsewhere.length > 0) {
          const parts =
            here > 0 ? [t("shifts.tasksHere", { count: here }), ...elsewhere] : elsewhere;
          toast.success(t("shifts.movedToUnassigned", { list: listText(parts) }));
        }
      } catch (err) {
        console.error("[useTimeOff] Failed to move tasks off leave days:", err);
        toast.error(t("shifts.leaveSavedTasksStuck"));
      }
    },
    [token, t, listText],
  );

  const decideLeave = useCallback(
    (id: string, decision: "approved" | "declined", opts?: { unassignTasks?: boolean }) => {
      if (!token) return Promise.resolve(false);
      const request = leave.find((l) => l.id === id);
      return run(
        () => decideLeaveFn({ data: { token, requestId: id, decision } }),
        decision === "approved"
          ? currentT()("shifts.leaveApproved")
          : currentT()("shifts.leaveDeclined"),
        currentT()("shifts.errSaveDecision"),
        decision === "approved" && opts?.unassignTasks && request
          ? () => unassignDuring(request.helperId, request.startDate, request.endDate)
          : undefined,
      );
    },
    [token, run, leave, unassignDuring],
  );

  const recordLeave = useCallback(
    ({ unassignTasks, ...input }: RecordLeaveInput) =>
      token
        ? run(
            () => recordLeaveFn({ data: { token, ...input } }),
            currentT()("shifts.leaveRecorded"),
            currentT()("shifts.errRecordLeave"),
            unassignTasks
              ? () => unassignDuring(input.helperId, input.startDate, input.endDate)
              : undefined,
          )
        : Promise.resolve(false),
    [token, run, unassignDuring],
  );

  const cancelLeave = useCallback(
    (id: string) =>
      token
        ? run(
            () => cancelLeaveFn({ data: { token, requestId: id } }),
            currentT()("shifts.leaveCancelled"),
            currentT()("shifts.errCancelLeave"),
          )
        : Promise.resolve(false),
    [token, run],
  );

  // With HR hidden there is nothing to wait for; routines are only made for the
  // day once this is true.
  return {
    list,
    leave,
    loaded: loaded || !HR_SECTION_ENABLED,
    reload,
    decideLeave,
    recordLeave,
    cancelLeave,
  };
}
