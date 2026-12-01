import { currentT } from "@/lib/i18n/current-t";
import { useMemo, useState } from "react";

import type { Helper } from "@/features/people/people.types";
import { parseTimeToMinutes, toHouseholdClock } from "@/lib/time";

import { taskDayIso } from "../planner.utils";
import type { Task } from "../task.types";
import { byStart, isPastDue, taskWhen } from "../task.utils";
import { BoardTaskCard } from "./board-task-card";
import { NowMarker } from "./now-marker";
import { useT } from "@/lib/i18n/locale-context";

/**
 * The Board layout: today's tasks by status, in time order, with a 'now'
 * marker; later days' tasks follow under "Coming up" and aren't counted.
 */
export function TheBoardStatusLists({
  tasks,
  upcoming,
  helpers,
  nowTs,
  bare = false,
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
  const [tab, setTab] = useState<"todo" | "doing" | "done">("todo");
  const sorted = useMemo(() => [...tasks].sort(byStart), [tasks]);
  const later = useMemo(() => [...upcoming].sort(byStart), [upcoming]);
  const todo = sorted.filter((t) => t.status === "todo" || t.status === "blocked");
  const doing = sorted.filter((t) => t.status === "in_progress");
  const done = sorted.filter((t) => t.status === "done");
  const now = toHouseholdClock(nowTs);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const overdueId = (t: Task) => t.status === "blocked" || isPastDue(t, nowTs);

  const tabs = [
    { key: "todo" as const, label: currentT()("tasks.chipOpen"), count: todo.length, list: todo },
    {
      key: "doing" as const,
      label: currentT()("tasks.doingLabel"),
      count: doing.length,
      list: doing,
    },
    { key: "done" as const, label: currentT()("tasks.doneLabel"), count: done.length, list: done },
  ];
  const current = tabs.find((t) => t.key === tab)!;

  // Insertion index for the "now" marker in the To-do timeline:
  // place it before the first todo that starts at or after the current moment.
  let nowMarkerIdx = -1;
  if (tab === "todo") {
    nowMarkerIdx = todo.findIndex((t) => {
      const ms = t.scheduledStart ? Date.parse(t.scheduledStart) : Number.NaN;
      return Number.isNaN(ms) ? parseTimeToMinutes(t.time) >= nowMin : ms >= nowTs;
    });
    if (nowMarkerIdx === -1) nowMarkerIdx = todo.length; // all overdue → marker at the end
  }

  return (
    <section className="space-y-3">
      <div className="inline-flex w-full rounded-button border border-neutral-tint bg-card p-1">
        {tabs.map((t) => {
          const active = t.key === tab;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              aria-pressed={active}
              className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-field px-3 text-small font-semibold transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 sm:text-body ${
                active ? "bg-header-green text-white" : "text-muted-ink hover:text-foreground"
              }`}
            >
              {t.label}
              <span
                className={`rounded-full px-1.5 py-0.5 text-small font-bold tabular-nums ${active ? "bg-white/20 text-white" : "bg-grey-chip text-header-green"}`}
              >
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      <div className={bare ? "divide-y divide-neutral-tint" : "space-y-2.5"}>
        {current.list.length === 0 ? (
          <div
            className={`text-center text-small text-muted-ink ${
              bare ? "py-6" : "rounded-card border border-dashed border-neutral-tint p-6"
            }`}
          >
            {tab === "todo" ? t("tasks.nothingLeftForToday") : t("tasks.nothingHere")}
          </div>
        ) : (
          current.list.map((t, i) => (
            <div key={t.id}>
              {tab === "todo" && i === nowMarkerIdx && <NowMarker />}
              <BoardTaskCard
                task={t}
                when={taskWhen(t, nowTs)}
                late={tab !== "done" && overdueId(t)}
                isDoing={t.status === "in_progress"}
                helpers={helpers}
                bare={bare}
                onOpen={onOpenTask ? () => onOpenTask(t) : undefined}
              />
            </div>
          ))
        )}
        {tab === "todo" && nowMarkerIdx === current.list.length && current.list.length > 0 && (
          <NowMarker />
        )}
        {tab === "todo" && later.length > 0 && (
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
            {later.map((t) => (
              <BoardTaskCard
                key={t.id}
                task={t}
                when={taskWhen(t, nowTs)}
                late={false}
                isDoing={false}
                helpers={helpers}
                bare={bare}
                onOpen={onOpenTask ? () => onOpenTask(t) : undefined}
              />
            ))}
          </>
        )}
      </div>
    </section>
  );
}
