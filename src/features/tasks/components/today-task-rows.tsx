import { Avatar } from "@/components/shared/avatar";
import { StatusChip } from "@/components/shared/status-chip";
import type { Helper } from "@/features/people/people.types";
import { useT } from "@/lib/i18n/locale-context";

import type { Task } from "../task.types";
import { byStart, statusChip, taskWhen } from "../task.utils";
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
