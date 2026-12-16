import { Check, Plus } from "lucide-react";
import { useState } from "react";

import type { Appointment } from "@/features/appointments/appointment.types";
import type { Helper } from "@/features/people/people.types";
import { useT } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";

import type { RoutineGhost } from "../planner.utils";
import type { Task } from "../task.types";
import { DayBlocks } from "./planner-blocks";
import type { PlannerDrag } from "./planner-day-column";
import { dayItems } from "./planner-items";
import { HATCH } from "./planner-tone";

/**
 * One day of the week on desktop (hm-13): a tall column of seven side by side.
 * Heading (weekday, date, Today, "+"), then the day's blocks in time order,
 * "Nothing planned", and a hatched "X off" block. A past day folds its settled
 * (done or cancelled) tasks into one "N complete" tag that opens them again. A drop target for
 * tasks dragged from another day, like the phone's day card.
 */
export function PlannerWeekDay({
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
}: {
  dayIso: string;
  label: string;
  weekday: string;
  isToday: boolean;
  isPast: boolean;
  tasks: Task[];
  ghosts?: RoutineGhost[];
  appointments: Appointment[];
  prepTitles: Map<string, string[]>;
  offToday: string[];
  timeOffNotes?: string[];
  helpers: Helper[];
  nowTs: number;
  offLabel: (task: Task) => string | null;
  drag?: PlannerDrag;
  onOpenTask?: (task: Task) => void;
  onOpenAppointment?: (appointment: Appointment) => void;
  onAdd?: () => void;
  /** The phone card's class from the planner; the desktop column ignores it. */
  className?: string;
}) {
  const t = useT();
  const [showDone, setShowDone] = useState(false);
  const isOver = drag?.overDay === dayIso;
  const empty = tasks.length === 0 && appointments.length === 0 && ghosts.length === 0;
  // Settled means done or cancelled, as the List view counts "complete".
  const isSettled = (task: Task) => task.status === "done" || task.status === "cancelled";
  const doneCount = isPast ? tasks.filter(isSettled).length : 0;
  const shownTasks = doneCount > 0 && !showDone ? tasks.filter((task) => !isSettled(task)) : tasks;
  const items = dayItems(appointments, shownTasks, ghosts);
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
      className={cn(
        "flex min-h-[26rem] min-w-0 flex-col gap-2 rounded-card p-2 shadow-soft xl:p-2.5 transition-shadow motion-reduce:transition-none",
        isPast && !isToday
          ? "bg-[color-mix(in_srgb,var(--card)_55%,var(--background))]"
          : "bg-card",
        isOver
          ? "border-[1.5px] border-header-green ring-2 ring-header-green"
          : isToday
            ? "border-[1.5px] border-header-green"
            : "border border-neutral-tint",
      )}
    >
      <header className="flex min-h-8 items-start justify-between gap-1 border-b border-neutral-tint pb-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="flex items-baseline gap-1.5">
            <span className="text-small text-muted-ink">{weekday}</span>
            <span
              className={cn(
                "text-date-line font-bold tabular-nums",
                isPast ? "text-muted-ink" : "text-foreground",
              )}
            >
              {label}
            </span>
          </span>
          {isToday && (
            <span className="rounded-full bg-header-green px-1.5 py-0.5 text-chip font-bold text-white">
              {t("tasks.today")}
            </span>
          )}
        </span>
        {onAdd && (
          <button
            type="button"
            onClick={onAdd}
            aria-label={t("tasks.addTaskOn", { day: `${weekday} ${label}` })}
            className="group -mx-1 -my-1 grid size-8 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          >
            <span className="grid size-6 place-items-center rounded-full border border-neutral-tint bg-card text-foreground transition-transform duration-small ease-spring group-hover:bg-background group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100">
              <Plus className="size-3.5" aria-hidden />
            </span>
          </button>
        )}
      </header>

      {doneCount > 0 && (
        <button
          type="button"
          onClick={() => setShowDone((v) => !v)}
          aria-expanded={showDone}
          className="inline-flex min-h-8 w-fit max-w-full items-center gap-1 rounded-[1rem] bg-sage-tint px-2 py-1 text-left xl:px-3 text-small font-semibold leading-tight text-header-green outline-none transition-transform duration-small ease-spring hover:bg-sage-tint/70 focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          <Check className="hidden size-3 shrink-0 xl:block" aria-hidden />
          <span className="min-w-0 lowercase">
            {t("tasks.planCountComplete", { count: doneCount })}
          </span>
        </button>
      )}

      {items.length > 0 && (
        <DayBlocks
          items={items}
          prepTitles={prepTitles}
          helpers={helpers}
          nowTs={nowTs}
          offLabel={offLabel}
          narrow
          drag={drag}
          onOpenTask={onOpenTask}
          onOpenAppointment={onOpenAppointment}
        />
      )}

      {empty && chips.length === 0 && (
        <p className="py-4 text-center text-small text-faint">
          {isPast ? t("tasks.nothingWasPlannedShort") : t("tasks.nothingPlannedShort")}
        </p>
      )}

      {chips.map((c) => (
        <p
          key={c}
          className={cn(
            "rounded-[10px] bg-background px-2 py-4 text-center text-small font-semibold text-muted-ink [overflow-wrap:anywhere]",
            HATCH,
          )}
        >
          {c}
        </p>
      ))}
    </section>
  );
}
