import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";

import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { dateLocale } from "@/lib/i18n/date-locale";
import type { Appointment } from "@/features/appointments/appointment.types";
import type { Helper } from "@/features/people/people.types";
import { toISODate, weekdayName, weekdayOf } from "@/lib/time";

import type { RoutineGhost } from "../planner.utils";
import type { Task } from "../task.types";
import { DayBlocks } from "./planner-blocks";
import { AddDayButton, DayChip, DayRows } from "./planner-day-column";
import { dayItems } from "./planner-items";
import { useT } from "@/lib/i18n/locale-context";

const dayHeading = (day: Date) =>
  day.toLocaleDateString(dateLocale(), { weekday: "short", month: "short", day: "numeric" });

/**
 * The week as one card with a row per day: its date, a summary ("2 Complete",
 * "3 Planned"), Today, "+" and a chevron that opens the day's rows. Today
 * starts open. Same week, filters, search and task dialog as the other views;
 * no dragging, since a list has no other day to drop on in view.
 */
export function PlannerList({
  days,
  todayIso,
  tasksByDay,
  ghosts,
  appointmentsByDay,
  prepTitles,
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
  prepTitles: Map<string, string[]>;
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
  const desktop = useIsDesktop();
  // Days the manager has toggled; today is open until they say otherwise.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  return (
    <div className="overflow-hidden rounded-card border border-neutral-tint bg-card shadow-soft">
      {days.map((day) => {
        const iso = toISODate(day);
        const isToday = iso === todayIso;
        const isPast = iso < todayIso;
        const items = dayItems(
          appointmentsByDay.get(iso) ?? [],
          tasksByDay.get(iso) ?? [],
          ghosts.get(iso) ?? [],
        );
        const settled = items.filter(
          (i) => i.kind === "task" && (i.task.status === "done" || i.task.status === "cancelled"),
        ).length;
        const planned = items.length - settled;
        const open = toggled[iso] ?? isToday;
        const expanded = open && items.length > 0;
        const notes = [
          ...(offOn(day).length > 0
            ? [t("tasks.planOffChip", { names: offOn(day).join(", ") })]
            : []),
          ...timeOffNotes(iso),
        ];
        const summary =
          items.length === 0
            ? null
            : [
                planned > 0 ? t("tasks.planCountPlanned", { count: planned }) : null,
                settled > 0 ? t("tasks.planCountComplete", { count: settled }) : null,
              ]
                .filter(Boolean)
                .join(", ");
        const short = `${weekdayName(weekdayOf(day))} ${day.getDate()}`;

        return (
          <section
            key={iso}
            aria-label={
              isToday ? t("tasks.dayHeadingToday", { day: dayHeading(day) }) : dayHeading(day)
            }
            className="border-b border-neutral-tint last:border-b-0"
          >
            <header
              className={`flex items-center gap-2 px-3 py-1.5 lg:px-5 lg:py-2 ${isToday ? "bg-sage-tint lg:bg-background" : ""}`}
            >
              <div className="min-w-0 flex-1 py-1.5">
                <h3
                  className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-item font-bold ${
                    isPast ? "text-muted-ink" : "text-foreground"
                  }`}
                >
                  {dayHeading(day)}
                  {isToday && (
                    <span className="rounded-full bg-header-green px-2.5 py-1 text-chip font-bold text-white">
                      {t("tasks.today")}
                    </span>
                  )}
                </h3>
                {items.length === 0 && notes.length > 0 ? (
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {notes.map((n) => (
                      <DayChip key={n}>{n}</DayChip>
                    ))}
                  </div>
                ) : (
                  <p className="text-body text-muted-ink lg:lowercase">
                    {summary ??
                      (isPast ? t("tasks.nothingWasPlannedShort") : t("tasks.nothingPlannedShort"))}
                  </p>
                )}
                {items.length > 0 && notes.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {notes.map((n) => (
                      <DayChip key={n}>{n}</DayChip>
                    ))}
                  </div>
                )}
              </div>
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setToggled((m) => ({ ...m, [iso]: !open }))}
                  aria-expanded={expanded}
                  aria-label={
                    expanded
                      ? t("tasks.planCollapseDay", { day: short })
                      : t("tasks.planExpandDay", { day: short })
                  }
                  className="group grid size-11 shrink-0 place-items-center rounded-button outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
                >
                  <span
                    className={`grid size-8 place-items-center rounded-button text-foreground transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100 lg:size-7 lg:rounded-full lg:border lg:border-neutral-tint lg:bg-card lg:group-hover:bg-background ${
                      expanded ? "bg-sage-tint" : "bg-grey-chip/70"
                    }`}
                  >
                    {expanded ? (
                      <ChevronUp className="size-4" aria-hidden />
                    ) : (
                      <ChevronDown className="size-4" aria-hidden />
                    )}
                  </span>
                </button>
              )}
              {!isPast && (
                <AddDayButton
                  onClick={() => onAdd(iso)}
                  label={t("tasks.addTaskOn", { day: short })}
                />
              )}
            </header>
            {expanded &&
              (desktop ? (
                // Desktop: the day's blocks, three across (hm-16).
                <DayBlocks
                  items={items}
                  prepTitles={prepTitles}
                  helpers={helpers}
                  nowTs={nowTs}
                  offLabel={offLabel}
                  onOpenTask={onOpenTask}
                  onOpenAppointment={onOpenAppointment}
                  className="grid grid-cols-3 gap-3 px-5 pb-5 pt-1"
                />
              ) : (
                <DayRows
                  items={items}
                  prepTitles={prepTitles}
                  helpers={helpers}
                  nowTs={nowTs}
                  offLabel={offLabel}
                  onOpenTask={onOpenTask}
                  onOpenAppointment={onOpenAppointment}
                  className="border-t border-neutral-tint bg-background/60"
                />
              ))}
          </section>
        );
      })}
    </div>
  );
}
