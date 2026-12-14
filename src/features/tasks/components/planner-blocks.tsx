import { User } from "lucide-react";
import type { ReactNode } from "react";

import { Avatar } from "@/components/shared/avatar";
import type { Appointment } from "@/features/appointments/appointment.types";
import type { Helper } from "@/features/people/people.types";
import { findHelper } from "@/features/people/people.utils";
import { TripChip } from "@/features/sharing/components/trip-chip";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { cn } from "@/lib/utils";

import { isMovable, type RoutineGhost } from "../planner.utils";
import type { Task } from "../task.types";
import { timeSpan } from "../task.utils";
import { CommentBadge } from "./comment-badge";
import { RepeatMark, StatusTag, UnassignedPill, type PlannerDrag } from "./planner-day-column";
import type { DayItem } from "./planner-items";
import { shownTime } from "@/lib/time";

/**
 * The desktop day blocks (hm-13, hm-15, hm-17): a task, an event or a routine's
 * copy as a rounded tile: the time and who it is for on one line (the member's
 * initial, or the dashed Unassigned chip, wraps under a long time instead of
 * sitting on it), the title under, notes under that. Week columns, List's
 * expanded days and Month's day card all draw them.
 */

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green";
const BLOCK = "flex w-full min-w-0 flex-col gap-0.5 rounded-[11px] px-2 py-2.5 text-left xl:px-3";

function Wrap({
  onOpen,
  className,
  children,
}: {
  onOpen?: () => void;
  className: string;
  children: ReactNode;
}) {
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        className,
        "transition-colors duration-small hover:bg-grey-chip active:bg-grey-chip motion-reduce:transition-none",
        FOCUS,
      )}
    >
      {children}
    </button>
  ) : (
    <div className={className}>{children}</div>
  );
}

/** Time on the left, whatever goes at the top right on the right; wraps rather than overlaps. */
function TopRow({ time, children }: { time: string; children?: ReactNode }) {
  return (
    <span className="flex flex-wrap items-start justify-between gap-x-1.5 gap-y-1">
      <span className="min-w-0 text-small tabular-nums text-muted-ink">{time}</span>
      {children ? (
        <span className="ml-auto flex shrink-0 items-center gap-1">{children}</span>
      ) : null}
    </span>
  );
}

/**
 * Who a task is for when nobody is: the dashed pill, or (`narrow`, Week below `xl`, where a
 * column is too slim for the word) a dashed person circle that still names itself.
 */
function Nobody({ narrow }: { narrow: boolean }) {
  const t = useT();
  if (!narrow) return <UnassignedPill />;
  return (
    <span
      role="img"
      aria-label={t("tasks.unassigned")}
      title={t("tasks.unassigned")}
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-dashed border-ring-track text-muted-ink xl:size-auto xl:px-2.5 xl:py-1 xl:text-chip xl:font-bold"
    >
      <User className="size-3.5 xl:hidden" aria-hidden />
      <span className="hidden xl:inline" aria-hidden>
        {t("tasks.unassigned")}
      </span>
    </span>
  );
}

export function TaskBlock({
  task,
  helpers,
  nowTs,
  offLabel = null,
  hideWho = false,
  narrow = false,
  drag,
  onOpen,
}: {
  task: Task;
  helpers: Helper[];
  nowTs: number;
  offLabel?: string | null;
  hideWho?: boolean;
  /** A slim Week column: see Nobody. */
  narrow?: boolean;
  drag?: PlannerDrag;
  onOpen?: () => void;
}) {
  const t = useT();
  const helper = findHelper(task.helperId, helpers);
  const cancelled = task.status === "cancelled";
  const done = task.status === "done" || cancelled;
  const off = done ? null : offLabel;
  const movable = !!drag && isMovable(task);
  const dragging = drag?.draggingId === task.id;

  return (
    <li
      draggable={movable}
      onDragStart={movable ? (e) => drag.start(task, e) : undefined}
      onDragEnd={movable ? drag.end : undefined}
      className={`min-w-0 transition-opacity motion-reduce:transition-none ${
        dragging ? "opacity-40" : ""
      } ${movable ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <Wrap onOpen={onOpen} className={cn(BLOCK, "bg-background")}>
        <TopRow time={timeSpan(task)}>
          <CommentBadge taskId={task.id} />
          {!hideWho &&
            (task.helperId ? (
              <Avatar
                size="sm"
                initials={helper.initials}
                colorKey={task.helperId}
                label={helper.short}
                single
              />
            ) : (
              <Nobody narrow={narrow} />
            ))}
        </TopRow>
        <span
          className={cn(
            "min-w-0 text-body font-bold [overflow-wrap:anywhere]",
            done ? "text-faint line-through" : "text-foreground",
          )}
        >
          {task.title}
          {task.routineId && <RepeatMark />}
        </span>
        <span className="mt-0.5 block empty:hidden">
          <StatusTag task={task} nowTs={nowTs} />
        </span>
        {(task.from || task.to) && (
          <span className="mt-0.5 block">
            <TripChip from={task.from} to={task.to} />
          </span>
        )}
        {cancelled && task.cancelledBy && (
          <span className="mt-0.5 block text-small text-muted-ink [overflow-wrap:anywhere]">
            {richText(t("tasks.by"), { cancelledBy: task.cancelledBy })}
          </span>
        )}
        {task.appointmentTitle && (
          <span className="mt-0.5 block text-small text-apricot-deep [overflow-wrap:anywhere]">
            {richText(t("tasks.for2"), { appointmentTitle: task.appointmentTitle })}
          </span>
        )}
        {off && (
          <span className="mt-0.5 block text-small font-semibold text-apricot-deep">{off}</span>
        )}
      </Wrap>
    </li>
  );
}

/** An event: apricot tint, "Event" at the top right, its prep tasks on a muted line. */
export function AppointmentBlock({
  appointment: a,
  prepTitles = [],
  onOpen,
}: {
  appointment: Appointment;
  prepTitles?: string[];
  onOpen?: () => void;
}) {
  const t = useT();
  return (
    <li className="min-w-0">
      <Wrap
        onOpen={onOpen}
        className={cn(BLOCK, "bg-apricot-tint hover:bg-apricot-tint active:bg-apricot-tint")}
      >
        <TopRow time={shownTime(a.time)}>
          <span className="text-chip font-bold text-apricot-deep">{t("tasks.planEventChip")}</span>
        </TopRow>
        <span className="min-w-0 text-body font-bold text-foreground [overflow-wrap:anywhere]">
          {a.title}
        </span>
        {prepTitles.length > 0 && (
          <span className="mt-0.5 block text-small text-muted-ink [overflow-wrap:anywhere]">
            {t("tasks.planPrepLine", { title: prepTitles.join(", ") })}
          </span>
        )}
      </Wrap>
    </li>
  );
}

/** A routine's copy on a day it hasn't spawned yet. Look only. */
export function GhostBlock({
  ghost,
  helpers,
  hideWho = false,
  narrow = false,
}: {
  ghost: RoutineGhost;
  helpers: Helper[];
  hideWho?: boolean;
  narrow?: boolean;
}) {
  const t = useT();
  const { routine } = ghost;
  const helper = ghost.helperId ? findHelper(ghost.helperId, helpers) : null;
  return (
    <li className="min-w-0 opacity-70" title={t("tasks.fromARoutineItBecomes")}>
      <div className={cn(BLOCK, "bg-background")}>
        <TopRow time={shownTime(routine.time)}>
          {!hideWho &&
            (helper ? (
              <Avatar
                size="sm"
                initials={helper.initials}
                colorKey={helper.id}
                label={helper.short}
                single
              />
            ) : (
              <Nobody narrow={narrow} />
            ))}
        </TopRow>
        <span className="min-w-0 text-body font-bold text-muted-ink [overflow-wrap:anywhere]">
          {routine.title}
          <RepeatMark />
        </span>
        {/* Nobody's routine has nobody to be off. */}
        {!ghost.helperId && routine.helperId && (
          <span className="mt-0.5 block text-small text-muted-ink">
            {richText(t("tasks.isOffThen"), {
              short: findHelper(routine.helperId, helpers).short,
            })}
          </span>
        )}
      </div>
    </li>
  );
}

/** A day's blocks in the order given. `className` sets the flow: a column by default, a grid in List. */
export function DayBlocks({
  items,
  prepTitles,
  helpers,
  nowTs,
  offLabel,
  hideWho = false,
  narrow = false,
  drag,
  onOpenTask,
  onOpenAppointment,
  className,
}: {
  items: DayItem[];
  prepTitles: Map<string, string[]>;
  helpers: Helper[];
  nowTs: number;
  offLabel: (task: Task) => string | null;
  hideWho?: boolean;
  narrow?: boolean;
  drag?: PlannerDrag;
  onOpenTask?: (task: Task) => void;
  onOpenAppointment?: (appointment: Appointment) => void;
  className?: string;
}) {
  return (
    <ul className={cn("flex min-w-0 flex-col gap-2", className)}>
      {items.map((item) =>
        item.kind === "appointment" ? (
          <AppointmentBlock
            key={`a-${item.appointment.id}`}
            appointment={item.appointment}
            prepTitles={prepTitles.get(item.appointment.id)}
            onOpen={onOpenAppointment ? () => onOpenAppointment(item.appointment) : undefined}
          />
        ) : item.kind === "task" ? (
          <TaskBlock
            key={item.task.id}
            task={item.task}
            helpers={helpers}
            nowTs={nowTs}
            offLabel={offLabel(item.task)}
            hideWho={hideWho}
            narrow={narrow}
            drag={drag}
            onOpen={onOpenTask ? () => onOpenTask(item.task) : undefined}
          />
        ) : (
          <GhostBlock
            key={`g-${item.ghost.routine.id}`}
            ghost={item.ghost}
            helpers={helpers}
            hideWho={hideWho}
            narrow={narrow}
          />
        ),
      )}
    </ul>
  );
}
