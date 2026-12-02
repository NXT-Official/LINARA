import { useCallback, useMemo } from "react";

import type { Helper } from "@/features/people/people.types";
import { useCachedQuery } from "@/lib/data-cache";

import { listTicketsBetweenFn, type TicketRow } from "../task.actions";
import type { Task } from "../task.types";
import { toTask } from "./use-task-board";

/**
 * Every task scheduled in [fromIso, toIso), for the planner's week or month.
 *
 * Writes still go through the board (useTaskBoard), so this refetches
 * whenever `boardTasks` changes: after any save, and whenever Realtime brings
 * in someone else's change. `moveLocally` shows a drag's result before the
 * save lands.
 *
 * Stale-while-revalidate (lib/data-cache.ts): a week or month seen before in
 * this household shows its last rows at once while the fresh read runs, and
 * an identical answer changes nothing. `tasks` is null only when there is
 * nothing to show yet (the skeleton's cue).
 */
export function usePlannerTasks({
  token,
  fromIso,
  toIso,
  helpers,
  boardTasks,
}: {
  token: string | null;
  fromIso: string;
  toIso: string;
  helpers: Helper[];
  boardTasks: Task[];
}) {
  const query = useCachedQuery<TicketRow[]>(
    token ? `planner|${fromIso}|${toIso}` : null,
    () => listTicketsBetweenFn({ data: { token: token!, fromIso, toIso } }),
    { deps: [token, boardTasks] },
  );
  const current = query.data ?? null;
  const tasks = useMemo(
    () => (current ? current.map((row) => toTask(row, helpers)) : null),
    [current, helpers],
  );

  const { mutate, refresh } = query;
  const moveLocally = useCallback(
    (id: string, scheduledStartIso: string, helperId?: string | null) => {
      mutate((prev) =>
        prev
          ? prev.map((r) =>
              r.id === id
                ? {
                    ...r,
                    scheduled_start: scheduledStartIso,
                    ...(helperId !== undefined ? { helper_id: helperId } : {}),
                  }
                : r,
            )
          : prev,
      );
    },
    [mutate],
  );

  const reload = useCallback(() => void refresh(), [refresh]);

  return { tasks, moveLocally, reload };
}
