import { currentT } from "@/lib/i18n/current-t";
import { Avatar } from "@/components/shared/avatar";
import { ProgressBar } from "@/components/shared/progress-bar";
import { StatusChip } from "@/components/shared/status-chip";
import { useMemo, useState } from "react";

import { stationHex, UNASSIGNED_HEX } from "@/features/people/people.constants";
import type { Helper } from "@/features/people/people.types";

import { lanePill, laneSummary } from "../lane.utils";
import { taskDayIso } from "../planner.utils";
import type { Task } from "../task.types";
import { BusyElsewhereNote } from "@/features/sharing/components/busy-elsewhere-note";
import { TripChip } from "@/features/sharing/components/trip-chip";
import { toHouseholdClock, toISODate } from "@/lib/time";
import { byStart, taskWhen } from "../task.utils";
import { CommentBadge } from "./comment-badge";
import { LaneNowRow } from "./lane-now-row";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

function laneDotClass(status: Task["status"], isLate: boolean): string {
  if (status === "done") return "bg-header-green";
  if (status === "in_progress") return "bg-apricot";
  if (isLate) return "bg-rose-ink";
  return "bg-ring-track";
}

export function HelperLane({
  helper,
  tasks,
  upcoming: laterTasks,
  nowTs,
  unassigned = false,
  bare = false,
  onOpenTask,
  onOpenPlan,
}: {
  helper: Helper;
  /** The Unassigned lane: tasks nobody has yet (helper is UNASSIGNED_HELPER). */
  unassigned?: boolean;
  /** Draw without its own card, border or shadow, for a card that already holds it. */
  bare?: boolean;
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
  const [open, setOpen] = useState(false);
  const color = unassigned ? UNASSIGNED_HEX : stationHex(helper.station);
  const summary = useMemo(() => laneSummary(tasks, nowTs), [tasks, nowTs]);
  const { sorted, inProg, nowTask, nextTask, overdueIds: overdueSet } = summary;
  const doneCount = summary.done;
  const later = useMemo(() => [...laterTasks].sort(byStart), [laterTasks]);
  // Two slots: today's now/next first; a later day's task only fills a gap,
  // and says so rather than posing as "next up" today.
  const rows: { label: string; task: Task; muted: boolean }[] = [];
  if (nowTask)
    rows.push({
      label: inProg ? "Now" : currentT()("tasks.laneNextUp"),
      task: nowTask,
      muted: false,
    });
  if (nextTask) rows.push({ label: currentT()("tasks.laneNext"), task: nextTask, muted: true });
  if (rows.length < 2 && later[0])
    rows.push({ label: currentT()("tasks.laneComingUp"), task: later[0], muted: true });
  const toAssign = sorted.filter((t) => t.status !== "done").length + later.length;
  const pill = unassigned
    ? {
        text: `${toAssign} to assign`,
        cls: "bg-grey-chip text-muted-ink",
      }
    : lanePill(summary);

  return (
    <section
      className={
        bare
          ? "border-t border-neutral-tint first:border-t-0"
          : "overflow-hidden rounded-card bg-card shadow-soft"
      }
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-3 p-3 text-left transition-colors duration-200 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green motion-reduce:transition-none"
      >
        <Avatar size="lg" initials={helper.initials} colorKey={helper.id} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-item font-semibold text-foreground">{helper.short}</span>
            <span className="text-small font-semibold text-muted-ink">
              {unassigned ? t("tasks.onNoOnesPhoneYet") : helper.station}
            </span>
          </div>
          {!unassigned && (
            <BusyElsewhereNote helperId={helper.id} dayIso={toISODate(toHouseholdClock(nowTs))} />
          )}
          {/* Progress means nothing until someone is doing them. */}
          {!unassigned && (
            <div className="mt-1.5 flex items-center gap-2.5">
              <div className="flex-1">
                <ProgressBar
                  tone="green"
                  value={doneCount}
                  max={sorted.length}
                  label={t("tasks.of", { doneCount, length: sorted.length })}
                />
              </div>
              <span className="shrink-0 text-small font-semibold text-muted-ink tabular-nums">
                {richText(t("tasks.of"), { doneCount: doneCount, length: sorted.length })}
              </span>
            </div>
          )}
        </div>
        <span
          className={`ml-1 max-w-[42%] shrink-0 truncate rounded-full px-2.5 py-1 text-small font-semibold ${pill.cls}`}
        >
          {pill.text}
        </span>
      </button>

      {rows.length > 0 && (
        <div className={`grid gap-2 pb-3 sm:grid-cols-2 ${bare ? "" : "px-4"}`}>
          {rows.map((r) => (
            <LaneNowRow
              key={r.task.id}
              label={r.label}
              task={r.task}
              when={taskWhen(r.task, nowTs)}
              color={color}
              late={overdueSet.has(r.task.id)}
              muted={r.muted}
              bare={bare}
              onOpen={onOpenTask ? () => onOpenTask(r.task) : undefined}
            />
          ))}
        </div>
      )}

      {open && (
        <div className="border-t border-neutral-tint px-2 py-2">
          {sorted.length === 0 ? (
            <div className="px-3 py-2 text-small text-muted-ink">{t("tasks.noTasksToday")}</div>
          ) : (
            sorted.map((task) => {
              const isLate = overdueSet.has(task.id);
              const dotCls = laneDotClass(task.status, isLate);
              return (
                <div key={task.id} className="flex items-start gap-2.5 rounded-button px-2 py-2">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotCls}`} />
                  <span className="w-16 shrink-0 pt-0.5 text-small font-semibold tabular-nums text-muted-ink">
                    {taskWhen(task, nowTs)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-body ${task.status === "done" ? "text-faint line-through" : "text-foreground"}`}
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
                    </div>
                    <TripChip from={task.from} to={task.to} />
                    {task.note && (
                      <div className="mt-0.5 line-clamp-2 text-small italic text-muted-ink">
                        "{task.note}"
                      </div>
                    )}
                  </div>
                  <CommentBadge taskId={task.id} />
                  {isLate && <StatusChip status="onhold">{t("tasks.late")}</StatusChip>}
                </div>
              );
            })
          )}
          {later.length > 0 && (
            <>
              <div className="flex items-baseline justify-between gap-2 px-3 pb-1 pt-3">
                <span className="text-small font-semibold text-muted-ink">
                  {t("tasks.comingUp")}
                </span>
                {onOpenPlan && taskDayIso(later[0]) && (
                  <button
                    type="button"
                    onClick={() => onOpenPlan(taskDayIso(later[0])!)}
                    className="inline-flex min-h-11 shrink-0 items-center rounded-field px-1 text-small font-semibold text-header-green hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
                  >
                    {t("tasks.seeInThePlanner")}
                  </button>
                )}
              </div>
              {later.map((t) => (
                <div key={t.id} className="flex items-start gap-2.5 rounded-button px-2 py-2">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full border border-ring-track" />
                  <span className="w-16 shrink-0 pt-0.5 text-small font-semibold tabular-nums text-muted-ink">
                    {taskWhen(t, nowTs)}
                  </span>
                  <div className="min-w-0 flex-1 text-body text-muted-ink">{t.title}</div>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </section>
  );
}
