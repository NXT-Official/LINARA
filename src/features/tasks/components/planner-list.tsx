import { dateLocale } from "@/lib/i18n/date-locale";
import { weekdayName } from "@/lib/time";
import { Plus } from "lucide-react";

import type { Appointment } from "@/features/appointments/appointment.types";
import type { Helper } from "@/features/people/people.types";
import { parseTimeToMinutes, toISODate, weekdayOf } from "@/lib/time";

import type { RoutineGhost } from "../planner.utils";
import type { Task } from "../task.types";
import { PlannerAppointmentRow, PlannerTaskRow, RoutineGhostRow } from "./planner-day-column";
import { useT } from "@/lib/i18n/locale-context";

const dayHeading = (day: Date) =>
  day.toLocaleDateString(dateLocale(), { weekday: "short", month: "short", day: "numeric" });

type Item =
  | { kind: "appointment"; at: number; appointment: Appointment }
  | { kind: "task"; at: number; task: Task }
  | { kind: "ghost"; at: number; ghost: RoutineGhost };

/**
 * The week as one plain list (KNOWN_GAPS.md O30: the client asked for a
 * "list view", no more said): each day a heading, then its appointments,
 * tasks and routine copies in time order, one full-width row each, so a long
 * day reads top to bottom instead of in a narrow column. Same week, filters,
 * search and task dialog as the other views; no dragging, since a list has
 * no other day to drop on in view. An empty day is one line, with Add on
 * days still to come.
 */
export function PlannerList({
  days,
  todayIso,
  tasksByDay,
  ghosts,
  appointmentsByDay,
  prepCounts,
  offOn,
  timeOffNotes,
  helpers,
  nowTs,
  offLabel,
  onOpenTask,
  onOpenAppointment,
  onAdd,
}: {
  days: Date[];
  todayIso: string;
  tasksByDay: Map<string, Task[]>;
  ghosts: Map<string, RoutineGhost[]>;
  appointmentsByDay: Map<string, Appointment[]>;
  prepCounts: Map<string, number>;
  /** Short names of helpers whose rest day it is. */
  offOn: (day: Date) => string[];
  timeOffNotes: (dayIso: string) => string[];
  helpers: Helper[];
  nowTs: number;
  offLabel: (task: Task) => string | null;
  onOpenTask?: (task: Task) => void;
  onOpenAppointment?: (appointment: Appointment) => void;
  onAdd: (dayIso: string) => void;
}) {
  const t = useT();
  return (
    <div className="overflow-hidden rounded-card bg-card shadow-soft ring-1 ring-neutral-tint">
      {days.map((day) => {
        const iso = toISODate(day);
        const isToday = iso === todayIso;
        const isPast = iso < todayIso;
        const items: Item[] = [
          ...(appointmentsByDay.get(iso) ?? []).map((appointment): Item => ({
            kind: "appointment",
            at: parseTimeToMinutes(appointment.time),
            appointment,
          })),
          ...(tasksByDay.get(iso) ?? []).map((task): Item => ({
            kind: "task",
            at: parseTimeToMinutes(task.time),
            task,
          })),
          ...(ghosts.get(iso) ?? []).map((ghost): Item => ({
            kind: "ghost",
            at: parseTimeToMinutes(ghost.routine.time),
            ghost,
          })),
        ].sort((a, b) => a.at - b.at);
        const notes = [
          ...(offOn(day).length > 0
            ? [t("tasks.dayOffNames", { names: offOn(day).join(", ") })]
            : []),
          ...timeOffNotes(iso),
        ];

        return (
          <section
            key={iso}
            aria-label={
              isToday ? t("tasks.dayHeadingToday", { day: dayHeading(day) }) : dayHeading(day)
            }
            className="border-b border-neutral-tint last:border-b-0"
          >
            <header
              className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 ${
                isToday ? "bg-sage-tint" : "bg-grey-chip"
              }`}
            >
              <h3
                className={`text-small font-semibold ${
                  isToday ? "text-header-green" : isPast ? "text-muted-ink" : "text-foreground"
                }`}
              >
                {dayHeading(day)}
                {isToday && t("tasks.dotToday")}
              </h3>
              {notes.map((n) => (
                <span key={n} className="text-small text-muted-ink">
                  {n}
                </span>
              ))}
              {items.length === 0 && (
                <span className="text-small text-muted-ink">
                  {isPast ? t("tasks.nothingWasPlannedShort") : t("tasks.nothingPlannedShort")}
                </span>
              )}
              {!isPast && (
                <button
                  type="button"
                  onClick={() => onAdd(iso)}
                  aria-label={t("tasks.addTaskOn", {
                    day: `${weekdayName(weekdayOf(day))} ${day.getDate()}`,
                  })}
                  className="ml-auto inline-flex min-h-11 items-center gap-1 rounded-field px-1 text-small font-semibold text-header-green hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden /> {t("tasks.add")}
                </button>
              )}
            </header>
            {items.length > 0 && (
              <ul className="divide-y divide-neutral-tint">
                {items.map((item) =>
                  item.kind === "appointment" ? (
                    <PlannerAppointmentRow
                      key={`a-${item.appointment.id}`}
                      appointment={item.appointment}
                      prepCount={prepCounts.get(item.appointment.id) ?? 0}
                      onOpen={
                        onOpenAppointment ? () => onOpenAppointment(item.appointment) : undefined
                      }
                    />
                  ) : item.kind === "task" ? (
                    <PlannerTaskRow
                      key={item.task.id}
                      task={item.task}
                      helpers={helpers}
                      nowTs={nowTs}
                      offLabel={offLabel(item.task)}
                      onOpen={onOpenTask ? () => onOpenTask(item.task) : undefined}
                    />
                  ) : (
                    <RoutineGhostRow
                      key={`g-${item.ghost.routine.id}`}
                      ghost={item.ghost}
                      helpers={helpers}
                    />
                  ),
                )}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
