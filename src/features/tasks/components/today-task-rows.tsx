import { Check } from "lucide-react";

import { Avatar } from "@/components/shared/avatar";
import { StatusChip } from "@/components/shared/status-chip";
import type { Helper } from "@/features/people/people.types";
import { TripChip } from "@/features/sharing/components/trip-chip";
import { useT } from "@/lib/i18n/locale-context";

import type { Task } from "../task.types";
import { byStart, statusChip, taskWhen } from "../task.utils";
import { CommentBadge } from "./comment-badge";
import { RoutineCheck } from "./routine-row";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";

const BASE = "flex min-h-11 w-full items-center gap-1 py-1.5 text-left";

/**
 * Today's tasks as flat rows, as drawn in the Today "Routines" card: time, round
 * check, title, status chip, thin lines between. No card of its own.
 *
 * The check is a status mark only: a manager cannot tick a task from the Pass
 * (tapping a task opens it), so the whole row is the one button, and with no
 * `onOpenTask` (remote managers) the row is plain.
 *
 * With `showMembers` (more than one member in the household) each row carries a
 * small avatar between the check and the title; a task nobody has yet keeps the
 * same width as an empty slot so titles stay aligned.
 */
export function TodayTaskRows({
  tasks,
  helpers,
  nowTs,
  showMembers = false,
  onOpenTask,
}: {
  tasks: Task[];
  /** Everyone a task can belong to, for the avatar and its name. */
  helpers: Helper[];
  nowTs: number;
  showMembers?: boolean;
  onOpenTask?: (task: Task) => void;
}) {
  const t = useT();
  const sorted = [...tasks].sort(byStart);

  if (sorted.length === 0) {
    return (
      <p className="border-t border-neutral-tint py-3 text-body text-muted-ink">
        {t("tasks.noTasksToday")}
      </p>
    );
  }

  return (
    <ul className="divide-y divide-neutral-tint border-t border-neutral-tint">
      {sorted.map((task) => {
        const done = task.status === "done";
        const chip = statusChip(task.status);
        const when = taskWhen(task, nowTs);
        // "Thu 7:30 PM" -> the day on its own line over the time, so a task
        // carried over from another day still fits the narrow time column.
        const day =
          task.time && when.endsWith(task.time)
            ? when.slice(0, -task.time.length).replace(/,?\s*$/, "")
            : "";
        const helper = task.helperId ? helpers.find((h) => h.id === task.helperId) : undefined;
        const body = (
          <>
            <span className="w-[4.25rem] shrink-0 text-small leading-tight text-muted-ink">
              {day && <span className="block truncate">{day}</span>}
              <span className="block truncate">{task.time}</span>
            </span>
            <RoutineCheck done={done} label={task.title} />
            {showMembers &&
              (helper ? (
                <span className="mr-1 shrink-0">
                  <Avatar initials={helper.initials} colorKey={helper.id} size="sm" />
                  <span className="sr-only">{helper.short}</span>
                </span>
              ) : (
                <span className="mr-1 size-7 shrink-0">
                  <span className="sr-only">{t("tasks.unassigned")}</span>
                </span>
              ))}
            <span
              className={`min-w-0 flex-1 break-words px-1 text-item font-semibold ${
                done ? "text-faint line-through" : "text-foreground"
              }`}
            >
              {task.title}
            </span>
            <StatusChip status={chip.chip}>{t(chip.labelKey)}</StatusChip>
          </>
        );
        return (
          <li key={task.id}>
            {onOpenTask ? (
              <button
                type="button"
                onClick={() => onOpenTask(task)}
                className={`${BASE} rounded-field transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS}`}
              >
                {body}
              </button>
            ) : (
              <div className={BASE}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The status mark (hm-09, hm-11): a filled green circle with a white tick when
 * done, an apricot ring with a dot when in progress, a grey ring otherwise.
 * The state is also written for screen readers, so colour is never the only cue.
 */
export function TaskMark({ status }: { status: Task["status"] }) {
  const t = useT();
  const chip = statusChip(status);
  return (
    <span className="flex size-5 shrink-0 items-center justify-center" data-mark={status}>
      {status === "done" ? (
        <span
          aria-hidden="true"
          className="flex size-5 items-center justify-center rounded-full bg-header-green text-white"
        >
          <Check className="size-[13px]" strokeWidth={3} />
        </span>
      ) : status === "in_progress" ? (
        <span
          aria-hidden="true"
          className="flex size-5 items-center justify-center rounded-full border-2 border-apricot bg-card"
        >
          <span className="size-2 rounded-full bg-apricot" />
        </span>
      ) : (
        <span
          aria-hidden="true"
          className="size-5 rounded-full border-2 border-ring-track bg-card"
        />
      )}
      <span className="sr-only">{t(chip.labelKey)}</span>
    </span>
  );
}

/** "Thu 7:30 PM" -> the day over the time, so a carried-over task fits the narrow column. */
function splitWhen(when: string, time: string): { day: string; time: string } {
  if (time && when.endsWith(time)) {
    return { day: when.slice(0, -time.length).replace(/,?\s*$/, ""), time };
  }
  return { day: "", time: when };
}

/**
 * One task as drawn inside a member's card (hm-09): the time in a fixed muted
 * column, the status mark, the title, and a chip on the right only where it
 * says something (in progress, on hold, late). With `onOpen` the whole row is
 * the one button; without it (remote managers) the row is plain.
 */
export function LaneTaskRow({
  task,
  when,
  late = false,
  onOpen,
}: {
  task: Task;
  /** Display time, with the day when it isn't today (taskWhen). */
  when: string;
  late?: boolean;
  onOpen?: () => void;
}) {
  const t = useT();
  const done = task.status === "done";
  const parts = splitWhen(when, task.time);
  const body = (
    <>
      <span className="w-[60px] shrink-0 text-small leading-tight text-muted-ink">
        {parts.day && <span className="block truncate">{parts.day}</span>}
        <span className="block truncate">{parts.time}</span>
      </span>
      <TaskMark status={task.status} />
      <span
        className={`ml-[3px] min-w-0 flex-1 break-words text-[12.8px] font-normal leading-[1.4] ${
          done ? "text-faint line-through" : "text-foreground"
        }`}
      >
        {task.title}
        {(task.from || task.to) && (
          <span className="block">
            <TripChip from={task.from} to={task.to} />
          </span>
        )}
      </span>
      <CommentBadge taskId={task.id} />
      {task.status === "in_progress" && (
        <StatusChip status="onit" size="lg">
          {t("tasks.doing")}
        </StatusChip>
      )}
      {task.status === "blocked" && (
        <StatusChip status="onhold" size="lg">
          {t("tasks.onHold")}
        </StatusChip>
      )}
      {late && task.status !== "blocked" && (
        <StatusChip status="onhold" size="lg">
          {t("tasks.late")}
        </StatusChip>
      )}
    </>
  );
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      className={`-my-[5px] flex min-h-11 w-full items-center gap-2 rounded-field py-1 pl-[5px] text-left transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS}`}
    >
      {body}
    </button>
  ) : (
    <div className="flex min-h-[34px] w-full items-center gap-2 py-1 pl-[5px]">{body}</div>
  );
}
