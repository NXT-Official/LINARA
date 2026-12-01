import { useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { ProgressBar } from "@/components/shared/progress-bar";
import { StatusChip } from "@/components/shared/status-chip";
import type { Helper } from "@/features/people/people.types";

import { lanePill, type LaneSummary } from "../lane.utils";
import { taskDayIso } from "../planner.utils";
import type { Task } from "../task.types";
import { BusyElsewhereNote } from "@/features/sharing/components/busy-elsewhere-note";
import { TripChip } from "@/features/sharing/components/trip-chip";
import { toHouseholdClock, toISODate } from "@/lib/time";
import { byStart, taskWhen } from "../task.utils";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * Roll call: one line per person (who, what she's on, how far through the
 * day, and whether anything needs you), for a staff too large for a lane
 * each. A row opens to her day's tasks, in the same card.
 */
export function RollCall({
  helpers,
  summaries,
  upcomingFor,
  teamNameOf,
  nowTs,
  bare = false,
  onOpenTask,
  onOpenPlan,
}: {
  helpers: Helper[];
  summaries: Map<string, LaneSummary>;
  upcomingFor: (helperId: string) => Task[];
  /** Her team, when the list isn't already grouped by team. */
  teamNameOf: (helper: Helper) => string | null;
  nowTs: number;
  /** Draw without its own card, border or shadow, for a card that already holds it. */
  bare?: boolean;
  onOpenTask?: (task: Task) => void;
  onOpenPlan?: (dayIso: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <ul
      className={`divide-y divide-neutral-tint ${
        bare ? "" : "overflow-hidden rounded-card bg-card shadow-soft ring-1 ring-neutral-tint"
      }`}
    >
      {helpers.map((h) => {
        const s = summaries.get(h.id);
        if (!s) return null;
        const pill = lanePill(s);
        const team = teamNameOf(h);
        const open = openId === h.id;
        return (
          <li key={h.id}>
            <button
              type="button"
              onClick={() => setOpenId(open ? null : h.id)}
              aria-expanded={open}
              className="flex min-h-11 w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-200 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green motion-reduce:transition-none"
            >
              <Avatar size="md" initials={h.initials} colorKey={h.id} />
              <span className="w-28 min-w-0 shrink-0 sm:w-40">
                <span className="block truncate text-body font-semibold text-foreground">
                  {h.short}
                </span>
                <span className="block truncate text-small text-muted-ink">
                  {team ? `${team} · ${h.station}` : h.station}
                </span>
                <BusyElsewhereNote helperId={h.id} dayIso={toISODate(toHouseholdClock(nowTs))} />
              </span>
              <span className="hidden min-w-0 flex-1 truncate text-body text-muted-ink sm:block">
                {s.nowTask ? (
                  <>
                    <span className="font-semibold tabular-nums text-foreground">
                      {taskWhen(s.nowTask, nowTs)}
                    </span>{" "}
                    {s.nowTask.title}
                  </>
                ) : null}
              </span>
              <span className="ml-auto flex shrink-0 items-center gap-2">
                <span className="hidden w-16 sm:block">
                  <ProgressBar
                    tone="green"
                    value={s.done}
                    max={s.total}
                    label={`${s.done}/${s.total}`}
                  />
                </span>
                <span className="w-10 text-right text-small font-semibold tabular-nums text-muted-ink">
                  {s.done}/{s.total}
                </span>
                <span
                  className={`max-w-[8.5rem] truncate rounded-full px-2.5 py-1 text-small font-semibold ${pill.cls}`}
                >
                  {pill.text}
                </span>
              </span>
            </button>
            {open && (
              <DayList
                summary={s}
                later={upcomingFor(h.id)}
                nowTs={nowTs}
                onOpenTask={onOpenTask}
                onOpenPlan={onOpenPlan}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function DayList({
  summary,
  later,
  nowTs,
  onOpenTask,
  onOpenPlan,
}: {
  summary: LaneSummary;
  later: Task[];
  nowTs: number;
  onOpenTask?: (task: Task) => void;
  onOpenPlan?: (dayIso: string) => void;
}) {
  const t = useT();
  const next = [...later].sort(byStart)[0];
  return (
    <div className="border-t border-neutral-tint bg-grey-chip px-4 py-2">
      {summary.sorted.length === 0 && (
        <p className="py-1.5 text-small text-muted-ink">{t("tasks.noTasksToday")}</p>
      )}
      <ul>
        {summary.sorted.map((task) => {
          const late = summary.overdueIds.has(task.id);
          const done = task.status === "done";
          return (
            <li key={task.id} className="flex items-start gap-2.5 py-1.5">
              <span className="w-16 shrink-0 pt-0.5 text-small font-semibold tabular-nums text-muted-ink">
                {taskWhen(task, nowTs)}
              </span>
              <span
                className={`min-w-0 flex-1 text-body ${done ? "text-faint line-through" : "text-foreground"}`}
              >
                {onOpenTask ? (
                  <button
                    type="button"
                    onClick={() => onOpenTask(task)}
                    className="rounded-field text-left underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
                  >
                    {task.title}
                  </button>
                ) : (
                  task.title
                )}
                {(task.from || task.to) && (
                  <span className="block">
                    <TripChip from={task.from} to={task.to} />
                  </span>
                )}
              </span>
              {task.status === "in_progress" && (
                <StatusChip status="onit">{t("tasks.doing")}</StatusChip>
              )}
              {late && <StatusChip status="onhold">{t("tasks.late")}</StatusChip>}
            </li>
          );
        })}
      </ul>
      {next && (
        <div className="flex items-baseline justify-between gap-2 pt-1.5 text-small text-muted-ink">
          <span>
            {richText(t("tasks.comingUp2"), { value: taskWhen(next, nowTs), title: next.title })}
          </span>
          {onOpenPlan && taskDayIso(next) && (
            <button
              type="button"
              onClick={() => onOpenPlan(taskDayIso(next)!)}
              className="inline-flex min-h-11 shrink-0 items-center rounded-field px-1 text-small font-semibold text-header-green hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              {t("tasks.seeInThePlanner")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
