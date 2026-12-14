import { Camera, Plus, Repeat } from "lucide-react";
import type { DragEvent } from "react";

import type { Appointment } from "@/features/appointments/appointment.types";
import { Avatar } from "@/components/shared/avatar";
import { StatusChip } from "@/components/shared/status-chip";
import type { Helper } from "@/features/people/people.types";
import { findHelper } from "@/features/people/people.utils";

import type { Task } from "../task.types";
import { TripChip } from "@/features/sharing/components/trip-chip";
import { isMovable, type RoutineGhost } from "../planner.utils";
import { isPastDue, timeSpan } from "../task.utils";
import { CommentBadge } from "./comment-badge";
import { dayItems, type DayItem } from "./planner-items";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { shownTime } from "@/lib/time";

/** Drag-and-drop wiring the planner hands each day and each task. */
export type PlannerDrag = {
  /** The task being dragged, if any. */
  draggingId: string | null;
  /** The drop target a dragged task is over: a day, or "day|person" on Members. */
  overDay: string | null;
  start: (task: Task, e: DragEvent) => void;
  end: () => void;
  /**
   * Handlers that make an element a drop target for `dayIso`, or {} when it
   * can't be one. With `helperId` (Members), a drop also hands the task to
   * that person; null there means Unassigned.
   */
  dropTarget: (
    dayIso: string,
    helperId?: string | null,
  ) => {
    onDragOver?: (e: DragEvent) => void;
    onDragLeave?: (e: DragEvent) => void;
    onDrop?: (e: DragEvent) => void;
  };
};

const FOCUS_INSET =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green";

/** The one status chip a task needs, if any. */
export function StatusTag({ task, nowTs }: { task: Task; nowTs: number }) {
  const t = useT();
  if (task.suggested) return <StatusChip status="todo">{t("tasks.suggested")}</StatusChip>;
  if (task.status === "done")
    return (
      <span className="inline-flex items-center gap-1">
        {task.photo && (
          <Camera
            className="size-3.5 text-muted-ink"
            aria-label={t("tasks.photoAttached")}
            role="img"
          />
        )}
        <StatusChip status="done">{t("tasks.doneTag")}</StatusChip>
      </span>
    );
  if (task.status === "cancelled")
    return (
      <span
        title={
          task.cancelledBy ? t("tasks.cancelledByName", { name: task.cancelledBy }) : undefined
        }
      >
        <StatusChip status="todo">{t("tasks.cancelled")}</StatusChip>
      </span>
    );
  if (task.status === "in_progress")
    return <StatusChip status="onit">{t("tasks.doing")}</StatusChip>;
  if (task.status === "blocked")
    return <StatusChip status="onhold">{t("tasks.onHold")}</StatusChip>;
  if (task.queued)
    return (
      <span title={t("tasks.addedAfterTheBoardClosed")}>
        <StatusChip status="todo">{t("tasks.queued")}</StatusChip>
      </span>
    );
  if (isPastDue(task, nowTs)) return <StatusChip status="onhold">{t("tasks.late")}</StatusChip>;
  return null;
}

/** The dashed "Unassigned" pill that stands where a member's avatar would. */
export function UnassignedPill() {
  const t = useT();
  return (
    <span className="shrink-0 rounded-full border border-dashed border-ring-track px-2.5 py-1 text-chip font-bold text-muted-ink">
      {t("tasks.unassigned")}
    </span>
  );
}

/** The small repeat mark after a title that comes from a routine. */
export function RepeatMark() {
  const t = useT();
  return (
    <Repeat
      role="img"
      aria-label={t("tasks.planRepeats")}
      className="ml-1.5 inline size-3.5 shrink-0 align-[-2px] text-faint"
    />
  );
}

/** A day's heading chip: "Lourdes off", or a time-off note. */
export function DayChip({ children }: { children: string }) {
  return (
    <span className="max-w-full truncate rounded-full bg-grey-chip px-2.5 py-1 text-chip font-bold text-muted-ink">
      {children}
    </span>
  );
}

/** The square "+" that adds a task on a day: drawn 32px, 44px to tap. */
export function AddDayButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="group grid size-11 shrink-0 place-items-center rounded-button outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
    >
      <span className="grid size-8 place-items-center rounded-button bg-grey-chip/70 text-foreground lg:size-7 lg:rounded-full lg:border lg:border-neutral-tint lg:bg-card lg:group-hover:bg-background transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-hover:bg-grey-chip group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100">
        <Plus className="size-4" aria-hidden />
      </span>
    </button>
  );
}

export function PlannerTaskRow({
  task,
  helpers,
  nowTs,
  offLabel = null,
  hideWho = false,
  singleLine = false,
  drag,
  onOpen,
}: {
  task: Task;
  helpers: Helper[];
  nowTs: number;
  /** "off shift" or "time off": planned when its helper is off, so doing it then is after-hours work. */
  offLabel?: string | null;
  /** Members already says whose it is. */
  hideWho?: boolean;
  /** One line, truncating (Month, hm-17); the full title is in the tooltip and the editor. */
  singleLine?: boolean;
  /** Absent: this task can't be dragged (remote view). */
  drag?: PlannerDrag;
  onOpen?: () => void;
}) {
  const t = useT();
  const helper = findHelper(task.helperId, helpers);
  const cancelled = task.status === "cancelled";
  // Done and cancelled both read as settled: muted and struck through.
  const done = task.status === "done" || cancelled;
  const off = done ? null : offLabel;
  const movable = !!drag && isMovable(task);
  const dragging = drag?.draggingId === task.id;

  const body = (
    <>
      <span className="w-16 shrink-0 pt-0.5 text-small tabular-nums text-muted-ink">
        {timeSpan(task)}
      </span>
      <span className="min-w-0 flex-1">
        {singleLine ? (
          <span className="flex min-w-0 items-center">
            <span
              title={task.title}
              className={`min-w-0 truncate text-item font-medium ${
                done ? "text-faint line-through" : "text-foreground"
              }`}
            >
              {task.title}
            </span>
            {task.routineId && <RepeatMark />}
          </span>
        ) : (
          <>
            <span
              className={`break-words text-item font-medium ${
                done ? "text-faint line-through" : "text-foreground"
              }`}
            >
              {task.title}
            </span>
            {task.routineId && <RepeatMark />}
          </>
        )}
        {(task.from || task.to) && (
          <span className="mt-0.5 block">
            <TripChip from={task.from} to={task.to} />
          </span>
        )}
        {cancelled && task.cancelledBy && (
          <span className="mt-0.5 block truncate text-small text-muted-ink">
            {richText(t("tasks.by"), { cancelledBy: task.cancelledBy })}
          </span>
        )}
        {task.appointmentTitle && (
          <span className="mt-0.5 block break-words text-small text-apricot-deep">
            {richText(t("tasks.for2"), { appointmentTitle: task.appointmentTitle })}
          </span>
        )}
        {off && (
          <span className="mt-0.5 block text-small font-semibold text-apricot-deep">{off}</span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <CommentBadge taskId={task.id} />
        <StatusTag task={task} nowTs={nowTs} />
        {!hideWho &&
          (task.helperId ? (
            <Avatar
              size="md"
              initials={helper.initials}
              colorKey={task.helperId}
              label={helper.short}
            />
          ) : (
            <UnassignedPill />
          ))}
      </span>
    </>
  );

  return (
    <li
      draggable={movable}
      onDragStart={movable ? (e) => drag.start(task, e) : undefined}
      onDragEnd={movable ? drag.end : undefined}
      className={`transition-opacity motion-reduce:transition-none ${
        dragging ? "opacity-40" : ""
      } ${movable ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className={`flex min-h-11 w-full items-start gap-3 px-3 py-3 text-left transition-colors hover:bg-background active:bg-grey-chip/60 ${FOCUS_INSET}`}
        >
          {body}
        </button>
      ) : (
        <div className="flex w-full items-start gap-3 px-3 py-3">{body}</div>
      )}
    </li>
  );
}

/** A routine's copy on a day it hasn't spawned yet. Look only: it isn't a task yet. */
export function RoutineGhostRow({
  ghost,
  helpers,
  hideWho = false,
}: {
  ghost: RoutineGhost;
  helpers: Helper[];
  hideWho?: boolean;
}) {
  const t = useT();
  const { routine } = ghost;
  const helper = ghost.helperId ? findHelper(ghost.helperId, helpers) : null;
  return (
    <li
      className="flex items-start gap-3 px-3 py-3 opacity-70"
      title={t("tasks.fromARoutineItBecomes")}
    >
      <span className="w-16 shrink-0 pt-0.5 text-small tabular-nums text-muted-ink">
        {shownTime(routine.time)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="break-words text-item font-medium text-muted-ink">{routine.title}</span>
        <RepeatMark />
        {/* Nobody's routine has nobody to be off. */}
        {!ghost.helperId && routine.helperId && (
          <span className="mt-0.5 block text-small text-muted-ink">
            {richText(t("tasks.isOffThen"), {
              short: findHelper(routine.helperId, helpers).short,
            })}
          </span>
        )}
      </span>
      {!hideWho &&
        (helper ? (
          <Avatar size="md" initials={helper.initials} colorKey={helper.id} label={helper.short} />
        ) : (
          <UnassignedPill />
        ))}
    </li>
  );
}

/**
 * An event (appointment) on a day: apricot-tint row, its prep tasks on a
 * second muted line, an "Event" chip on the right. Opens Events to edit.
 */
export function PlannerAppointmentRow({
  appointment: a,
  prepTitles = [],
  onOpen,
}: {
  appointment: Appointment;
  /** Titles of the prep tasks that hang off it, across the range shown. */
  prepTitles?: string[];
  onOpen?: () => void;
}) {
  const t = useT();
  const body = (
    <>
      <span className="w-16 shrink-0 pt-0.5 text-small tabular-nums text-muted-ink">
        {shownTime(a.time)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-item font-medium text-foreground">{a.title}</span>
        {prepTitles.length > 0 && (
          <span className="mt-0.5 block break-words text-small text-muted-ink">
            {t("tasks.planPrepLine", { title: prepTitles.join(", ") })}
          </span>
        )}
      </span>
      <span className="shrink-0 rounded-full bg-apricot-tint px-3 py-1 text-chip font-bold text-apricot-deep">
        {t("tasks.planEventChip")}
      </span>
    </>
  );
  return (
    <li className="bg-apricot-tint/40">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className={`flex min-h-11 w-full items-start gap-3 px-3 py-3 text-left transition-colors hover:bg-apricot-tint/70 active:bg-apricot-tint ${FOCUS_INSET}`}
        >
          {body}
        </button>
      ) : (
        <div className="flex w-full items-start gap-3 px-3 py-3">{body}</div>
      )}
    </li>
  );
}

/** A day's rows, in the order given: the same row design in Week, List, Month and a Members cell. */
export function DayRows({
  items,
  prepTitles,
  helpers,
  nowTs,
  offLabel,
  hideWho = false,
  singleLine = false,
  drag,
  onOpenTask,
  onOpenAppointment,
  className = "",
}: {
  items: DayItem[];
  prepTitles: Map<string, string[]>;
  helpers: Helper[];
  nowTs: number;
  offLabel: (task: Task) => string | null;
  hideWho?: boolean;
  singleLine?: boolean;
  drag?: PlannerDrag;
  onOpenTask?: (task: Task) => void;
  onOpenAppointment?: (appointment: Appointment) => void;
  className?: string;
}) {
  return (
    <ul className={`divide-y divide-neutral-tint ${className}`}>
      {items.map((item) =>
        item.kind === "appointment" ? (
          <PlannerAppointmentRow
            key={`a-${item.appointment.id}`}
            appointment={item.appointment}
            prepTitles={prepTitles.get(item.appointment.id)}
            onOpen={onOpenAppointment ? () => onOpenAppointment(item.appointment) : undefined}
          />
        ) : item.kind === "task" ? (
          <PlannerTaskRow
            key={item.task.id}
            task={item.task}
            helpers={helpers}
            nowTs={nowTs}
            offLabel={offLabel(item.task)}
            hideWho={hideWho}
            singleLine={singleLine}
            drag={drag}
            onOpen={onOpenTask ? () => onOpenTask(item.task) : undefined}
          />
        ) : (
          <RoutineGhostRow
            key={`g-${item.ghost.routine.id}`}
            ghost={item.ghost}
            helpers={helpers}
            hideWho={hideWho}
          />
        ),
      )}
    </ul>
  );
}

/**
 * One day of the week: a card with its heading ("Tue 17", a Today pill, who's
 * off, "+"), then the day's events, tasks and routine copies in time order. An
 * empty day is one line. A drop target for tasks dragged from another day.
 */
export function PlannerDayColumn({
  dayIso,
  label,
  weekday,
  isToday,
  isPast,
  tasks,
  ghosts = [],
  appointments,
  prepTitles,
  offToday,
  timeOffNotes = [],
  helpers,
  nowTs,
  offLabel,
  drag,
  onOpenTask,
  onOpenAppointment,
  onAdd,
  className = "",
}: {
  dayIso: string;
  /** "28", the day of the month. */
  label: string;
  /** "Mon". */
  weekday: string;
  isToday: boolean;
  isPast: boolean;
  tasks: Task[];
  /** Routines that will spawn this day. */
  ghosts?: RoutineGhost[];
  appointments: Appointment[];
  /** Prep task titles per appointment id, across the range shown. */
  prepTitles: Map<string, string[]>;
  /** Short names of helpers whose rest day this is. */
  offToday: string[];
  /** "Rosa off 1:00 PM – 5:00 PM", "Rosa asked off …": time off on this day. */
  timeOffNotes?: string[];
  helpers: Helper[];
  nowTs: number;
  offLabel: (task: Task) => string | null;
  drag?: PlannerDrag;
  onOpenTask?: (task: Task) => void;
  onOpenAppointment?: (appointment: Appointment) => void;
  /** Absent on past days: nothing new gets planned into the past. */
  onAdd?: () => void;
  className?: string;
}) {
  const t = useT();
  const isOver = drag?.overDay === dayIso;
  const empty = tasks.length === 0 && appointments.length === 0 && ghosts.length === 0;
  const chips = [
    ...(offToday.length > 0 ? [t("tasks.planOffChip", { names: offToday.join(", ") })] : []),
    ...timeOffNotes,
  ];

  return (
    <section
      aria-label={
        isToday
          ? t("tasks.dayLabelToday", { weekday, label })
          : t("tasks.dayLabel", { weekday, label })
      }
      {...(drag && !isPast ? drag.dropTarget(dayIso) : {})}
      className={`${className} min-w-0 flex-col overflow-hidden rounded-card bg-card shadow-soft transition-shadow motion-reduce:transition-none ${
        isOver
          ? "border-[1.5px] border-header-green ring-2 ring-header-green"
          : isToday
            ? "border-[1.5px] border-header-green"
            : "border border-neutral-tint"
      }`}
    >
      <header
        className={`flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 ${
          empty ? "" : "border-b border-neutral-tint"
        }`}
      >
        <span
          className={`flex min-h-11 min-w-[5.9rem] items-center gap-2 text-item font-bold ${
            isPast ? "text-muted-ink" : "text-foreground"
          }`}
        >
          <span>
            {weekday} {label}
          </span>
          {isToday && (
            <span className="rounded-full bg-header-green px-2.5 py-1 text-chip font-bold text-white">
              {t("tasks.today")}
            </span>
          )}
        </span>
        {chips.map((c) => (
          <DayChip key={c}>{c}</DayChip>
        ))}
        {empty && chips.length === 0 && (
          <span className="min-w-0 flex-1 text-body text-faint">
            {isPast ? t("tasks.nothingWasPlannedShort") : t("tasks.nothingPlannedShort")}
          </span>
        )}
        {onAdd && (
          <span className="ml-auto">
            <AddDayButton
              onClick={onAdd}
              label={t("tasks.addTaskOn", { day: `${weekday} ${label}` })}
            />
          </span>
        )}
      </header>

      {!empty && (
        <DayRows
          items={dayItems(appointments, tasks, ghosts)}
          prepTitles={prepTitles}
          helpers={helpers}
          nowTs={nowTs}
          offLabel={offLabel}
          drag={drag}
          onOpenTask={onOpenTask}
          onOpenAppointment={onOpenAppointment}
        />
      )}
    </section>
  );
}
