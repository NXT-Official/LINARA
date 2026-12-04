import { useMemo, useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { ProgressBar } from "@/components/shared/progress-bar";
import { StatusChip } from "@/components/shared/status-chip";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import type { Helper } from "@/features/people/people.types";
import { BusyElsewhereNote } from "@/features/sharing/components/busy-elsewhere-note";
import { useT } from "@/lib/i18n/locale-context";
import { toHouseholdClock, toISODate } from "@/lib/time";

import { laneSummary } from "../lane.utils";
import { memberDoing } from "../member-doing";
import { taskDayIso } from "../planner.utils";
import type { Task } from "../task.types";
import { byStart, taskWhen } from "../task.utils";
import { LaneTaskRow } from "./today-task-rows";

/** Tasks shown in a member's card before "+N more". */
export const LANE_PREVIEW = 3;

/** What a member's day is on the shown day: their shift hours, and whether they are off. */
export type MemberDay = {
  /** "7 AM – 3 PM", or null when no shift is set. */
  hours: string | null;
  /** Their weekly rest day, or approved leave for the whole day. */
  off: "rest" | "leave" | null;
};

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";

/** The member's avatar as drawn on Today (37px), resized from the shared one. */
function LaneAvatar({ initials, colorKey }: { initials: string; colorKey: string }) {
  return (
    <span className="shrink-0 [&>div]:size-[37px] [&>div]:text-[12px]">
      <Avatar size="lg" initials={initials} colorKey={colorKey} />
    </span>
  );
}

/**
 * One member's card on Today > Overview (hm-09): who, their shift, how far
 * through the day, then up to three tasks. "+N more" opens the rest in the
 * same card (and the tasks coming up on later days). A member off for the
 * day, with nothing planned, is a single row with a "Day off" chip.
 */
export function HelperLane({
  helper,
  tasks,
  upcoming: laterTasks,
  nowTs,
  unassigned = false,
  bare = false,
  day,
  onOpenTask,
  onOpenPlan,
}: {
  helper: Helper;
  /** The Unassigned lane: tasks nobody has yet (helper is UNASSIGNED_HELPER). */
  unassigned?: boolean;
  /** Draw without its own card, border or shadow, for a card that already holds it. */
  bare?: boolean;
  /** Their shift hours and whether they are off on the shown day. */
  day?: MemberDay;
  /** Opens a task (edit, assign, updates). */
  onOpenTask?: (task: Task) => void;
  /** Opens the planner on a later day (YYYY-MM-DD). */
  onOpenPlan?: (dayIso: string) => void;
  /** Today's tasks for this helper. */
  tasks: Task[];
  /** Scheduled for a later day -- shown, never counted. */
  upcoming: Task[];
  nowTs: number;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const [open, setOpen] = useState(false);
  const summary = useMemo(() => laneSummary(tasks, nowTs), [tasks, nowTs]);
  const { sorted, overdueIds: overdueSet } = summary;
  const later = useMemo(() => [...laterTasks].sort(byStart), [laterTasks]);
  const toAssign = sorted.filter((x) => x.status !== "done").length + later.length;
  // Desktop only: one line on what she is on now, or what she does next.
  const doing = useMemo(
    () => (desktop && !unassigned ? memberDoing(tasks, helper.id) : null),
    [desktop, unassigned, tasks, helper.id],
  );
  const cardClass = bare ? "" : "rounded-card border border-neutral-tint bg-card p-[14px]";

  const name = (
    <span
      className={`block text-[11.5px] leading-[17px] ${unassigned ? "break-words" : "truncate"}`}
    >
      <span className="font-bold text-foreground">{helper.short}:</span>{" "}
      <span className="font-medium text-muted-ink">
        {unassigned ? t("tasks.onNoOnesPhoneYet") : helper.station}
      </span>
    </span>
  );

  // A rest day or leave with nothing planned: one row, not an empty lane.
  if (!unassigned && day?.off && sorted.length === 0 && later.length === 0) {
    return (
      <section className={`flex items-center gap-[11px] ${cardClass}`}>
        <LaneAvatar initials={helper.initials} colorKey={helper.id} />
        <div className="min-w-0 flex-1">
          {name}
          <span className="block truncate text-[10.5px] leading-[17px] text-muted-ink">
            {t("tasks.laneResting")}
          </span>
        </div>
        <StatusChip status="todo" size="lg">
          {t("tasks.laneDayOff")}
        </StatusChip>
      </section>
    );
  }

  const shown = open ? sorted : sorted.slice(0, LANE_PREVIEW);
  const hiddenToday = sorted.length - shown.length;
  const more = hiddenToday + later.length;
  const expandable = sorted.length > LANE_PREVIEW || later.length > 0;

  return (
    <section className={cardClass}>
      <div className="flex items-center gap-[11px]">
        <LaneAvatar initials={helper.initials} colorKey={helper.id} />
        <div className="min-w-0 flex-1">
          {name}
          {!unassigned && day?.hours && (
            <span className="block truncate text-[10.5px] leading-[17px] text-muted-ink">
              {day.hours}
            </span>
          )}
          {!unassigned && (
            <BusyElsewhereNote helperId={helper.id} dayIso={toISODate(toHouseholdClock(nowTs))} />
          )}
        </div>
        {unassigned ? (
          <span className="max-w-[42%] shrink-0 truncate rounded-full bg-grey-chip px-2.5 py-1 text-[11px] font-semibold leading-[14px] text-muted-ink">
            {t("tasks.laneToAssign", { count: toAssign })}
          </span>
        ) : (
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-[12px] text-muted-ink tabular-nums">
              {summary.done}/{sorted.length}
            </span>
            <div className="w-[52px]">
              <ProgressBar
                tone="green"
                value={summary.done}
                max={sorted.length}
                label={t("tasks.of", { doneCount: summary.done, length: sorted.length })}
              />
            </div>
          </div>
        )}
      </div>

      {doing && (doing.now || doing.next) && (
        <div className="mt-2 min-w-0 text-[12.5px] leading-[17px]">
          {doing.now ? (
            <>
              <p className="truncate text-foreground">
                <span className="font-bold">{t("tasks.laneNowLabel")}</span> {doing.now.title}
              </p>
              {doing.next && (
                <p className="truncate text-[11px] text-muted-ink">
                  {t("tasks.laneNextLabel")} {doing.next.title}
                  {doing.next.time.trim() ? `, ${taskWhen(doing.next, nowTs)}` : ""}
                </p>
              )}
            </>
          ) : (
            doing.next && (
              <>
                <p className="truncate text-foreground">
                  <span className="font-bold">{t("tasks.laneNextLabel")}</span> {doing.next.title}
                </p>
                {doing.next.time.trim() && (
                  <p className="truncate text-[11px] text-muted-ink">
                    {taskWhen(doing.next, nowTs)}
                  </p>
                )}
              </>
            )
          )}
        </div>
      )}

      {sorted.length === 0 && later.length === 0 ? (
        <p className="mt-2 text-[11px] text-muted-ink">{t("tasks.noTasksToday")}</p>
      ) : (
        <ul className="mt-[11px]">
          {shown.map((task) => (
            <li key={task.id}>
              <LaneTaskRow
                task={task}
                when={taskWhen(task, nowTs)}
                late={overdueSet.has(task.id)}
                onOpen={onOpenTask ? () => onOpenTask(task) : undefined}
              />
            </li>
          ))}
        </ul>
      )}

      {open && later.length > 0 && (
        <div className="mt-1 border-t border-neutral-tint pt-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-small font-semibold text-muted-ink">{t("tasks.comingUp")}</span>
            {onOpenPlan && taskDayIso(later[0]) && (
              <button
                type="button"
                onClick={() => onOpenPlan(taskDayIso(later[0])!)}
                className={`inline-flex min-h-11 shrink-0 items-center rounded-field px-1 text-small font-semibold text-header-green hover:underline ${FOCUS}`}
              >
                {t("tasks.seeInThePlanner")}
              </button>
            )}
          </div>
          <ul>
            {later.map((task) => (
              <li key={task.id}>
                <LaneTaskRow
                  task={task}
                  when={taskWhen(task, nowTs)}
                  onOpen={onOpenTask ? () => onOpenTask(task) : undefined}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {expandable && (
        <div className="-mb-0.5 flex justify-start pl-[96px]">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className={`-my-[9.5px] inline-flex min-h-11 items-center rounded-field px-2 text-[12px] font-medium text-header-green transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:underline active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS}`}
          >
            {open ? t("tasks.laneLess") : t("tasks.laneMore", { count: more })}
          </button>
        </div>
      )}
    </section>
  );
}
