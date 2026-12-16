import { ChevronRight } from "lucide-react";
import { useId, useMemo, useState } from "react";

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
import { LaneTaskRow, TaskMark } from "./today-task-rows";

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
    <span className="shrink-0 [&>div]:size-[37px] [&>div]:text-[12px] lg:[&>div]:size-[42px] lg:[&>div]:text-[14px]">
      <Avatar size="lg" initials={initials} colorKey={colorKey} />
    </span>
  );
}

/**
 * One member's card on Today > Overview (hm-09): who, their shift, how far
 * through the day, then up to three tasks. "+N more" opens the rest in the
 * same card (and the tasks coming up on later days). A member off for the
 * day, with nothing planned, is a single row with a "Day off" chip.
 *
 * Desktop (marketing's prototype): one row per member, who, what they are on
 * now and next, how far through the day; the row opens their whole day.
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
  const dayId = useId();
  const summary = useMemo(() => laneSummary(tasks, nowTs), [tasks, nowTs]);
  const { sorted, overdueIds: overdueSet } = summary;
  const later = useMemo(() => [...laterTasks].sort(byStart), [laterTasks]);
  const toAssign = sorted.filter((x) => x.status !== "done").length + later.length;
  // Desktop only: one line on what she is on now, or what she does next.
  const doing = useMemo(
    () => (desktop && !unassigned ? memberDoing(tasks, helper.id) : null),
    [desktop, unassigned, tasks, helper.id],
  );
  const cardClass = bare
    ? ""
    : "rounded-card border border-neutral-tint bg-card p-[14px] lg:px-5 lg:py-4 lg:shadow-soft";

  const name = (
    <span
      className={`block text-[11.5px] leading-[17px] lg:text-item lg:leading-5 ${unassigned ? "break-words" : "truncate"}`}
    >
      <span className="font-bold text-foreground lg:font-semibold">
        {desktop ? helper.short : `${helper.short}:`}
      </span>{" "}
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
          <span className="block truncate text-[10.5px] leading-[17px] text-muted-ink lg:text-small">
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

  const comingUp = later.length > 0 && (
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
  );

  if (desktop && !unassigned) {
    const main = doing?.now ?? doing?.next ?? null;
    // Under the main line: what follows it, or when it starts.
    const follow = doing?.now
      ? doing.next &&
        `${t("tasks.laneNextLabel")} ${doing.next.title}${doing.next.time.trim() ? `, ${taskWhen(doing.next, nowTs)}` : ""}`
      : doing?.next?.time.trim()
        ? taskWhen(doing.next, nowTs)
        : null;
    const hasDay = sorted.length > 0 || later.length > 0;
    const row = (
      <>
        <span className="flex w-[11.25rem] min-w-0 shrink-0 items-center gap-2.5 xl:w-[12.25rem]">
          <LaneAvatar initials={helper.initials} colorKey={helper.id} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-item">
              <span className="font-semibold text-foreground">{helper.short}</span>{" "}
              <span className="text-muted-ink">{helper.station}</span>
            </span>
            {day?.hours && (
              <span className="block truncate text-small text-muted-ink">{day.hours}</span>
            )}
          </span>
        </span>
        <span className="min-w-0 flex-1">
          {main ? (
            <>
              <span className="flex min-w-0 items-center gap-2 text-item text-foreground">
                <TaskMark status={main.status} />
                <span className="min-w-0 truncate">
                  {t(doing?.now ? "tasks.laneNowLabel" : "tasks.laneNextLabel")}{" "}
                  <span className="font-semibold">{main.title}</span>
                </span>
              </span>
              {follow && (
                <span className="block truncate pl-7 text-small text-muted-ink">{follow}</span>
              )}
            </>
          ) : (
            <span className="block truncate text-body text-muted-ink">
              {sorted.length === 0
                ? t("tasks.noTasksToday")
                : summary.done === sorted.length
                  ? t("tasks.allDone")
                  : t("tasks.onHold")}
            </span>
          )}
        </span>
        {overdueSet.size > 0 && (
          <StatusChip status="onhold" size="lg">
            {t("tasks.late")}
          </StatusChip>
        )}
        <span className="flex shrink-0 items-center gap-2 text-body font-semibold tabular-nums text-foreground">
          {summary.done}/{sorted.length}
          <span className="w-[60px]">
            <ProgressBar
              tone="green"
              value={summary.done}
              max={sorted.length}
              label={t("tasks.of", { doneCount: summary.done, length: sorted.length })}
            />
          </span>
        </span>
        {hasDay && (
          <ChevronRight
            aria-hidden
            className={`ml-2 size-[18px] shrink-0 text-foreground transition-transform duration-small ease-spring motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
          />
        )}
      </>
    );
    return (
      <section
        className={bare ? "" : "rounded-card border border-neutral-tint bg-card shadow-soft"}
      >
        {hasDay ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={dayId}
            onClick={() => setOpen((o) => !o)}
            className="flex w-full items-center gap-4 rounded-card px-5 py-4 text-left transition-colors duration-small hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green motion-reduce:transition-none"
          >
            {row}
          </button>
        ) : (
          <div className="flex items-center gap-4 px-5 py-4">{row}</div>
        )}
        <div className="px-5 empty:hidden [&>*]:pb-3">
          <BusyElsewhereNote helperId={helper.id} dayIso={toISODate(toHouseholdClock(nowTs))} />
        </div>
        {hasDay && open && (
          <div id={dayId} className="border-t border-neutral-tint px-5 py-3">
            {sorted.length > 0 ? (
              <ul>
                {sorted.map((task) => (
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
            ) : (
              <p className="py-1 text-body text-muted-ink">{t("tasks.noTasksToday")}</p>
            )}
            {comingUp}
          </div>
        )}
      </section>
    );
  }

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

      {open && comingUp}

      {expandable && (
        <div className="-mb-0.5 flex justify-start pl-[96px] lg:pl-[120px]">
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
