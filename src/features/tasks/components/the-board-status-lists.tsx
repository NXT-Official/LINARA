import { currentT } from "@/lib/i18n/current-t";
import { useMemo, useState } from "react";

import { FilterPills } from "@/components/shared/filter-pills";
import { Segmented } from "@/components/shared/segmented";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Card } from "@/components/ui/card";
import type { Helper } from "@/features/people/people.types";
import { parseTimeToMinutes, toHouseholdClock } from "@/lib/time";

import { taskDayIso } from "../planner.utils";
import type { Task } from "../task.types";
import { byStart, isPastDue, taskWhen } from "../task.utils";
import { BoardTaskCard } from "./board-task-card";
import { NowMarker } from "./now-marker";
import { useT } from "@/lib/i18n/locale-context";

type StatusTab = "todo" | "doing" | "done" | "hold";

/**
 * Today > Tasks (hm-11): today's tasks by status, in time order, one white card
 * each, with a 'now' marker in the To do list. "On hold" has its own pill, shown
 * only while something is on hold. Later days' tasks follow under "Coming up"
 * and aren't counted.
 *
 * Desktop (marketing's prototype): one card, the status switch on top and the
 * tasks as ruled rows under it.
 */
export function TheBoardStatusLists({
  tasks,
  upcoming,
  helpers,
  nowTs,
  bare: bareProp = false,
  onOpenTask,
  onOpenPlan,
}: {
  tasks: Task[];
  upcoming: Task[];
  helpers: Helper[];
  onOpenTask?: (task: Task) => void;
  /** Opens the planner on a later day (YYYY-MM-DD). */
  onOpenPlan?: (dayIso: string) => void;
  nowTs: number;
  /** Draw without its own card, border or shadow, for a card that already holds it. */
  bare?: boolean;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const bare = bareProp || desktop;
  const [tab, setTab] = useState<StatusTab>("todo");
  const sorted = useMemo(() => [...tasks].sort(byStart), [tasks]);
  const later = useMemo(() => [...upcoming].sort(byStart), [upcoming]);
  const todo = sorted.filter((x) => x.status === "todo");
  const doing = sorted.filter((x) => x.status === "in_progress");
  const done = sorted.filter((x) => x.status === "done");
  const hold = sorted.filter((x) => x.status === "blocked");
  const now = toHouseholdClock(nowTs);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const overdueId = (x: Task) => x.status === "blocked" || isPastDue(x, nowTs);

  const tabs: { key: StatusTab; label: string; count: number; list: Task[] }[] = [
    { key: "todo", label: currentT()("tasks.chipOpen"), count: todo.length, list: todo },
    { key: "doing", label: currentT()("tasks.doingLabel"), count: doing.length, list: doing },
    { key: "done", label: currentT()("tasks.doneLabel"), count: done.length, list: done },
    // The app has this state; the drawing just had none, so it shows only when there is one.
    ...(hold.length > 0
      ? [
          {
            key: "hold" as const,
            label: currentT()("tasks.onHold"),
            count: hold.length,
            list: hold,
          },
        ]
      : []),
  ];
  // If the held task was dealt with while its pill was open, fall back to To do.
  const current = tabs.find((x) => x.key === tab) ?? tabs[0];
  const shown = current.key;

  // Insertion index for the "now" marker in the To-do timeline:
  // place it before the first todo that starts at or after the current moment.
  let nowMarkerIdx = -1;
  if (shown === "todo") {
    nowMarkerIdx = todo.findIndex((x) => {
      const ms = x.scheduledStart ? Date.parse(x.scheduledStart) : Number.NaN;
      return Number.isNaN(ms) ? parseTimeToMinutes(x.time) >= nowMin : ms >= nowTs;
    });
    if (nowMarkerIdx === -1) nowMarkerIdx = todo.length; // all overdue → marker at the end
  }

  const options = tabs.map(({ key, label, count }) => ({ key, label, count }));
  const list = (
    <>
      {desktop ? (
        <Segmented
          label={t("tasks.boardStatusFilter")}
          options={options}
          value={shown}
          onChange={setTab}
          equal={false}
        />
      ) : (
        <FilterPills
          label={t("tasks.boardStatusFilter")}
          pills={options}
          value={shown}
          onChange={setTab}
        />
      )}

      <div className={bare ? "divide-y divide-neutral-tint" : "space-y-2"}>
        {current.list.length === 0 ? (
          <div
            className={`text-center text-small text-muted-ink ${
              bare ? "py-6" : "rounded-card border border-dashed border-neutral-tint p-6"
            }`}
          >
            {shown === "todo" ? t("tasks.nothingLeftForToday") : t("tasks.nothingHere")}
          </div>
        ) : (
          current.list.map((x, i) => (
            <div key={x.id}>
              {shown === "todo" && i === nowMarkerIdx && <NowMarker />}
              <BoardTaskCard
                task={x}
                when={taskWhen(x, nowTs)}
                late={shown !== "done" && overdueId(x)}
                isDoing={x.status === "in_progress"}
                helpers={helpers}
                bare={bare}
                onOpen={onOpenTask ? () => onOpenTask(x) : undefined}
              />
            </div>
          ))
        )}
        {shown === "todo" && nowMarkerIdx === current.list.length && current.list.length > 0 && (
          <NowMarker />
        )}
        {shown === "todo" && later.length > 0 && (
          <>
            <div className="flex items-center gap-2 px-1 pt-2">
              <span className="text-small font-semibold text-muted-ink">{t("tasks.comingUp")}</span>
              <span className="h-px flex-1 bg-neutral-tint" />
              {onOpenPlan && taskDayIso(later[0]) && (
                <button
                  type="button"
                  onClick={() => onOpenPlan(taskDayIso(later[0])!)}
                  className="inline-flex min-h-11 items-center rounded-field px-1 text-small font-semibold text-header-green hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
                >
                  {t("tasks.seeInThePlanner")}
                </button>
              )}
            </div>
            {later.map((x) => (
              <BoardTaskCard
                key={x.id}
                task={x}
                when={taskWhen(x, nowTs)}
                late={false}
                isDoing={false}
                helpers={helpers}
                bare={bare}
                onOpen={onOpenTask ? () => onOpenTask(x) : undefined}
              />
            ))}
          </>
        )}
      </div>
    </>
  );
  return desktop && !bareProp ? (
    <Card className="space-y-2 px-5 py-4">{list}</Card>
  ) : (
    <section className="space-y-2">{list}</section>
  );
}
