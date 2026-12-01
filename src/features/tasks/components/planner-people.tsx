import { weekdayName } from "@/lib/time";
import { currentT } from "@/lib/i18n/current-t";
import { Plus } from "lucide-react";

import type { Appointment } from "@/features/appointments/appointment.types";
import { Avatar } from "@/components/shared/avatar";
import type { Helper } from "@/features/people/people.types";
import type { HelperSchedule } from "@/features/shifts/shift.types";
import { isRestDay, summarizeSchedule } from "@/features/shifts/shift.utils";
import { describeTimeOff, timeOffOn, type TimeOff } from "@/features/shifts/time-off";
import { toISODate, weekdayOf } from "@/lib/time";

import { cellKey, type RoutineGhost } from "../planner.utils";
import type { Task } from "../task.types";
import {
  PlannerAppointmentRow,
  PlannerTaskRow,
  RoutineGhostRow,
  type PlannerDrag,
} from "./planner-day-column";
import { useT } from "@/lib/i18n/locale-context";

/** One row: a helper, (null) the Unassigned tray, or a team's heading. */
export type PeopleRow = { helper: Helper | null } | { heading: string; count: number };

/**
 * The week by person: a row per helper, a column per day. Her shift sits in
 * the row's label and her day off shades the cell, so a task dropped where
 * she won't be is easy to spot. Dropping on another row hands the task over;
 * the Unassigned row is the tray of tasks nobody has yet.
 */
export function PlannerPeople({
  days,
  todayIso,
  rows,
  tasksByCell,
  ghostsByCell,
  appointmentsByDay,
  prepCounts,
  helpers,
  nowTs,
  scheduleFor,
  timeOff,
  offLabel,
  drag,
  onOpenTask,
  onOpenAppointment,
  onAdd,
}: {
  days: Date[];
  todayIso: string;
  rows: PeopleRow[];
  /** Keyed by cellKey(day, helperId). */
  tasksByCell: Map<string, Task[]>;
  ghostsByCell: Map<string, RoutineGhost[]>;
  appointmentsByDay: Map<string, Appointment[]>;
  prepCounts: Map<string, number>;
  helpers: Helper[];
  nowTs: number;
  scheduleFor: (helperId: string) => HelperSchedule | undefined;
  timeOff: TimeOff[];
  offLabel: (task: Task) => string | null;
  drag?: PlannerDrag;
  onOpenTask?: (task: Task) => void;
  onOpenAppointment?: (appointment: Appointment) => void;
  /** Absent for remote admins. */
  onAdd?: (dayIso: string, helperId: string | null) => void;
}) {
  const t = useT();
  const isos = days.map(toISODate);
  const hasAppointments = isos.some((iso) => (appointmentsByDay.get(iso) ?? []).length > 0);
  const template = { gridTemplateColumns: "8.5rem repeat(7, minmax(8.5rem, 1fr))" };

  return (
    // Seven columns don't fit a phone: the grid scrolls sideways inside its
    // card, with the names pinned on the left.
    <div className="overflow-x-auto rounded-card bg-card shadow-soft ring-1 ring-neutral-tint">
      <div className="grid" style={template}>
        <div className="sticky left-0 z-10 border-b border-neutral-tint bg-card" />
        {days.map((day) => {
          const iso = toISODate(day);
          const isToday = iso === todayIso;
          return (
            <div
              key={iso}
              className="flex items-baseline gap-1.5 border-b border-l border-neutral-tint px-3 pt-2.5 pb-2"
            >
              <span
                className={`text-small font-semibold ${isToday ? "text-header-green" : "text-muted-ink"}`}
              >
                {weekdayName(weekdayOf(day))}
              </span>
              <span
                className={`text-card-title font-semibold leading-none tabular-nums ${
                  iso < todayIso ? "text-muted-ink" : "text-foreground"
                }`}
              >
                {day.getDate()}
              </span>
              {isToday && (
                <span className="ml-auto text-small font-semibold text-header-green">
                  {t("tasks.today")}
                </span>
              )}
            </div>
          );
        })}

        {hasAppointments && (
          <>
            <RowLabel title={t("tasks.appointments")} />
            {isos.map((iso) => (
              <div key={iso} className="border-b border-l border-neutral-tint">
                <ul className="divide-y divide-neutral-tint">
                  {(appointmentsByDay.get(iso) ?? []).map((a) => (
                    <PlannerAppointmentRow
                      key={a.id}
                      appointment={a}
                      prepCount={prepCounts.get(a.id) ?? 0}
                      onOpen={onOpenAppointment ? () => onOpenAppointment(a) : undefined}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </>
        )}

        {rows.map((row) => {
          if ("heading" in row) {
            return (
              <div
                key={`team:${row.heading}`}
                className="border-b border-neutral-tint bg-grey-chip"
                style={{ gridColumn: "1 / -1" }}
              >
                <h3 className="sticky left-0 inline-flex items-baseline gap-2 px-3 py-1.5 text-body font-semibold text-foreground">
                  {row.heading}
                  <span className="text-small text-muted-ink tabular-nums">{row.count}</span>
                </h3>
              </div>
            );
          }
          const { helper } = row;
          const helperId = helper?.id ?? null;
          const schedule = helper ? scheduleFor(helper.id) : undefined;
          const name = helper ? helper.short : t("tasks.unassigned");
          return (
            <div key={helperId ?? "unassigned"} className="contents">
              <RowLabel
                title={name}
                avatar={helper ? { initials: helper.initials, colorKey: helper.id } : undefined}
                sub={
                  helper
                    ? schedule
                      ? summarizeSchedule(schedule)
                      : currentT()("tasks.noShiftSet")
                    : currentT()("tasks.nobodyHasThese")
                }
              />
              {days.map((day) => {
                const iso = toISODate(day);
                const key = cellKey(iso, helperId);
                const isPast = iso < todayIso;
                const off = !!schedule && isRestDay(weekdayOf(day), schedule);
                const tasks = tasksByCell.get(key) ?? [];
                const ghosts = ghostsByCell.get(key) ?? [];
                const isOver = drag?.overDay === key;
                const hers = helperId
                  ? timeOffOn(timeOff, iso).filter((o) => o.helperId === helperId)
                  : [];
                return (
                  <section
                    key={key}
                    aria-label={
                      off
                        ? t("tasks.peopleCellOffAria", {
                            name,
                            weekday: weekdayName(weekdayOf(day)),
                            date: day.getDate(),
                          })
                        : t("tasks.peopleCellAria", {
                            name,
                            weekday: weekdayName(weekdayOf(day)),
                            date: day.getDate(),
                          })
                    }
                    {...(drag && !isPast ? drag.dropTarget(iso, helperId) : {})}
                    className={`group/cell flex min-h-20 min-w-0 flex-col border-b border-l border-neutral-tint transition-colors ${
                      isOver
                        ? "bg-sage-tint ring-2 ring-inset ring-header-green"
                        : off
                          ? "bg-grey-chip"
                          : isPast
                            ? "bg-grey-chip"
                            : ""
                    }`}
                  >
                    {off && (
                      <p className="px-3 pt-2 text-small text-muted-ink">{t("tasks.dayOff")}</p>
                    )}
                    {hers.map((o) => (
                      <p key={o.id} className="px-3 pt-2 text-small text-muted-ink">
                        {describeTimeOff(o)}
                      </p>
                    ))}
                    {tasks.length + ghosts.length > 0 && (
                      <ul className="divide-y divide-neutral-tint">
                        {tasks.map((t) => (
                          <PlannerTaskRow
                            key={t.id}
                            task={t}
                            helpers={helpers}
                            nowTs={nowTs}
                            offLabel={offLabel(t)}
                            hideWho
                            drag={drag}
                            onOpen={onOpenTask ? () => onOpenTask(t) : undefined}
                          />
                        ))}
                        {ghosts.map((g) => (
                          <RoutineGhostRow key={g.routine.id} ghost={g} helpers={helpers} hideWho />
                        ))}
                      </ul>
                    )}
                    {onAdd && !isPast && (
                      <button
                        type="button"
                        onClick={() => onAdd(iso, helperId)}
                        aria-label={t("tasks.addTaskFor", {
                          name,
                          day: `${weekdayName(weekdayOf(day))} ${day.getDate()}`,
                        })}
                        className="mt-auto flex min-h-11 items-center gap-1 px-3 py-2 text-small font-semibold text-header-green opacity-60 transition-opacity duration-200 motion-reduce:transition-none hover:bg-background hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green group-hover/cell:opacity-100"
                      >
                        <Plus className="h-3.5 w-3.5" /> {t("tasks.add")}
                      </button>
                    )}
                  </section>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RowLabel({
  title,
  sub,
  avatar,
}: {
  title: string;
  sub?: string;
  avatar?: { initials: string; colorKey: string };
}) {
  return (
    <div className="sticky left-0 z-10 border-b border-neutral-tint bg-card px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-1.5">
        {avatar && <Avatar size="sm" initials={avatar.initials} colorKey={avatar.colorKey} />}
        <span className="truncate text-body font-semibold text-foreground">{title}</span>
      </div>
      {sub && <div className="mt-0.5 text-small text-muted-ink">{sub}</div>}
    </div>
  );
}
