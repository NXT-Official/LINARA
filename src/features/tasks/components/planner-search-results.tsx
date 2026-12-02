import { dateLocale } from "@/lib/i18n/date-locale";
import { Loader2 } from "lucide-react";

import type { Helper } from "@/features/people/people.types";
import { parseISODate } from "@/lib/time";

import { TASK_SEARCH_LIMIT, taskDayIso } from "../planner.utils";
import type { Task } from "../task.types";
import { PlannerTaskRow } from "./planner-day-column";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const dayHeading = (iso: string) =>
  parseISODate(iso).toLocaleDateString(dateLocale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

/**
 * The Schedule's search results, from every date, newest day first
 * (KNOWN_GAPS.md O32: finding an old task). A task opens as it does on the
 * calendar; each day can also be shown in its week.
 */
export function PlannerSearchResults({
  query,
  tasks,
  helpers,
  nowTs,
  onOpenTask,
  onShowDay,
}: {
  query: string;
  /** null while the search is on its way. */
  tasks: Task[] | null;
  helpers: Helper[];
  nowTs: number;
  onOpenTask?: (task: Task) => void;
  onShowDay: (dayIso: string) => void;
}) {
  const t = useT();
  if (tasks === null) {
    return (
      <p className="flex items-center gap-2 px-1 py-6 text-body text-muted-ink">
        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />{" "}
        {t("tasks.searchingEveryDate")}
      </p>
    );
  }

  if (tasks.length === 0) {
    return (
      <p className="rounded-card border border-dashed border-neutral-tint px-4 py-6 text-body text-muted-ink">
        {richText(t("tasks.noTaskOnAnyDate"), { value: query.trim() })}
      </p>
    );
  }

  // Newest day first; within a day, in time order as on the calendar.
  const byDay = new Map<string, Task[]>();
  for (const t of tasks) {
    const day = taskDayIso(t);
    if (!day) continue;
    byDay.set(day, [...(byDay.get(day) ?? []), t]);
  }
  const days = [...byDay.keys()].sort().reverse();

  return (
    <div className="space-y-3 lg:mx-auto lg:w-full lg:max-w-[40rem]">
      <p className="px-1 text-body text-muted-ink" aria-live="polite">
        {tasks.length === TASK_SEARCH_LIMIT
          ? t("tasks.mostRecentMatching", { limit: TASK_SEARCH_LIMIT, query: query.trim() })
          : t("tasks.tasksMatchAnyDate", { count: tasks.length, query: query.trim() })}
      </p>
      {days.map((day) => (
        <section
          key={day}
          aria-label={dayHeading(day)}
          className="overflow-hidden rounded-card border border-neutral-tint bg-card"
        >
          <div className="flex items-center justify-between gap-2 border-b border-neutral-tint px-3 py-2">
            <h3 className="text-small font-semibold text-foreground">{dayHeading(day)}</h3>
            <button
              type="button"
              onClick={() => onShowDay(day)}
              className="inline-flex min-h-11 shrink-0 items-center rounded-field px-1 text-small font-semibold text-header-green hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              {t("tasks.showInWeek")}
            </button>
          </div>
          <ul className="divide-y divide-neutral-tint">
            {[...byDay.get(day)!]
              .sort((a, b) => (a.scheduledStart ?? "").localeCompare(b.scheduledStart ?? ""))
              .map((t) => (
                <PlannerTaskRow
                  key={t.id}
                  task={t}
                  helpers={helpers}
                  nowTs={nowTs}
                  onOpen={onOpenTask ? () => onOpenTask(t) : undefined}
                />
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
