import { Plus } from "lucide-react";

import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { dateLocale } from "@/lib/i18n/date-locale";

import type { Appointment } from "@/features/appointments/appointment.types";
import type { Helper } from "@/features/people/people.types";
import { WEEKDAYS, toISODate, weekdayName } from "@/lib/time";

import type { RoutineGhost } from "../planner.utils";
import type { Task } from "../task.types";
import { DayBlocks } from "./planner-blocks";
import { DayRows, type PlannerDrag } from "./planner-day-column";
import { dayItems } from "./planner-items";
import { useT } from "@/lib/i18n/locale-context";

const MAX_DOTS = 4;

/**
 * The month: a calendar grid (Monday first, other months faint, today a green
 * pill, a dot per task and an apricot dot per event), a Tasks / Events legend,
 * and under it the chosen day's heading and rows. Tapping a day chooses it,
 * and the other views open on that day's week. Days take dropped tasks too.
 */
export function PlannerMonth({
  days,
  month,
  todayIso,
  selectedIso,
  nowTs,
  tasksByDay,
  appointmentsByDay,
  ghosts,
  prepTitles,
  helpers,
  offLabel,
  drag,
  onSelectDay,
  onOpenTask,
  onOpenAppointment,
  onAdd,
}: {
  days: Date[];
  /** The month being shown (0-11); days outside it are faint. */
  month: number;
  todayIso: string;
  /** The day whose rows show under the grid. */
  selectedIso: string;
  nowTs: number;
  tasksByDay: Map<string, Task[]>;
  appointmentsByDay: Map<string, Appointment[]>;
  ghosts: Map<string, RoutineGhost[]>;
  prepTitles: Map<string, string[]>;
  helpers: Helper[];
  offLabel: (task: Task) => string | null;
  drag?: PlannerDrag;
  onSelectDay: (day: Date) => void;
  onOpenTask?: (task: Task) => void;
  onOpenAppointment?: (appointment: Appointment) => void;
  onAdd: (dayIso: string) => void;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const selected = days.find((d) => toISODate(d) === selectedIso) ?? days[0];
  const selectedItems = dayItems(
    appointmentsByDay.get(selectedIso) ?? [],
    tasksByDay.get(selectedIso) ?? [],
    ghosts.get(selectedIso) ?? [],
  );
  const selectedHeading = selected.toLocaleDateString(dateLocale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const selectedPast = selectedIso < todayIso;
  const settledCount = selectedItems.filter(
    (i) => i.kind === "task" && (i.task.status === "done" || i.task.status === "cancelled"),
  ).length;
  const plannedCount = selectedItems.length - settledCount;
  const legend = (
    <div
      className="mt-2 flex items-center gap-4 px-1 text-small text-muted-ink lg:mt-3 lg:px-2"
      aria-hidden
    >
      <span className="flex items-center gap-1.5">
        <span className="size-1.5 rounded-full bg-header-green" />
        {t("tasks.planLegendTasks")}
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-1.5 rounded-full bg-apricot" />
        {t("tasks.planLegendEvents")}
      </span>
    </div>
  );

  return (
    // Desktop: the calendar on the left, the picked day's card (340px) beside it.
    <div className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_21.25rem] lg:items-start lg:gap-6">
      <div className="flex min-w-0 flex-col">
        <div className="rounded-card border border-neutral-tint bg-card px-1 py-2 shadow-soft lg:px-5 lg:py-4">
          <div className="grid grid-cols-7" aria-hidden>
            {WEEKDAYS.map((d) => (
              <div key={d} className="py-1.5 text-center text-small text-muted-ink lg:pb-3">
                {weekdayName(d)}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((day) => {
              const iso = toISODate(day);
              const tasks = tasksByDay.get(iso) ?? [];
              const appts = appointmentsByDay.get(iso) ?? [];
              const inMonth = day.getMonth() === month;
              const isToday = iso === todayIso;
              const isSelected = iso === selectedIso;
              const isPast = iso < todayIso;
              const isOver = drag?.overDay === iso;
              const open = tasks.filter(
                (task) => task.status !== "done" && task.status !== "cancelled",
              ).length;
              const summary = [
                day.toLocaleDateString(dateLocale(), {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                }),
                tasks.length === 0
                  ? t("tasks.monthNothingPlanned")
                  : open && open < tasks.length
                    ? t("tasks.monthTasksStillToDo", { count: tasks.length, open })
                    : t("tasks.monthTasks", { count: tasks.length }),
                appts.length > 0 ? t("tasks.monthAppointments", { count: appts.length }) : null,
              ]
                .filter(Boolean)
                .join(", ");
              // Task dots first, then one per event, capped so a busy day stays tidy.
              const dots: boolean[] = [...tasks.map(() => false), ...appts.map(() => true)].slice(
                0,
                MAX_DOTS,
              );

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => onSelectDay(day)}
                  aria-label={summary}
                  aria-pressed={isSelected}
                  {...(drag && !isPast ? drag.dropTarget(iso) : {})}
                  className={`group flex min-h-11 min-w-0 flex-col items-center justify-start rounded-field px-0.5 pt-[3px] pb-[3.5px] lg:min-h-[4.875rem] lg:rounded-none lg:border-t lg:border-neutral-tint lg:pt-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green ${
                    isOver
                      ? "bg-sage-tint ring-2 ring-inset ring-header-green"
                      : "hover:bg-background"
                  }`}
                >
                  <span
                    className={`grid h-[1.15rem] min-w-7 place-items-center rounded-full px-1 text-item leading-none tabular-nums transition-transform duration-200 group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
                      isToday
                        ? "bg-header-green font-bold text-white"
                        : isSelected
                          ? "border-[1.5px] border-header-green font-bold text-foreground"
                          : inMonth
                            ? "font-semibold text-foreground"
                            : "font-normal text-ring-track"
                    }`}
                  >
                    {day.getDate()}
                  </span>
                  <span
                    className="mt-3.5 flex h-1.5 items-center justify-center gap-0.5"
                    aria-hidden
                  >
                    {dots.map((isEvent, i) => (
                      <span
                        key={i}
                        className={`size-1.5 rounded-full ${
                          isEvent ? "bg-apricot" : "bg-header-green"
                        }`}
                      />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
          {desktop && legend}
        </div>

        {!desktop && legend}
      </div>

      <div className="flex min-w-0 flex-col">
        <section
          aria-label={selectedHeading}
          className="mt-3 lg:mt-0 lg:rounded-card lg:border lg:border-neutral-tint lg:bg-card lg:p-5 lg:shadow-soft"
        >
          <div className="flex items-center gap-2 px-1 lg:items-start lg:px-0">
            <div className="min-w-0">
              <h3 className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 text-card-title font-bold text-foreground lg:min-h-0">
                {selectedHeading}
                {selectedIso === todayIso && (
                  <span className="rounded-full bg-header-green px-2.5 py-1 text-chip font-bold text-white">
                    {t("tasks.today")}
                  </span>
                )}
              </h3>
              {selectedItems.length > 0 && (
                <p className="mt-1 hidden text-body text-muted-ink lg:block lg:lowercase">
                  {[
                    plannedCount > 0 ? t("tasks.planCountPlanned", { count: plannedCount }) : null,
                    settledCount > 0 ? t("tasks.planCountComplete", { count: settledCount }) : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              )}
            </div>
            {!selectedPast && (
              <span className="ml-auto">
                <button
                  type="button"
                  onClick={() => onAdd(selectedIso)}
                  aria-label={t("tasks.addTaskOn", { day: selectedHeading })}
                  className="group grid size-11 shrink-0 place-items-center rounded-button text-foreground outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 lg:size-8 lg:rounded-full"
                >
                  <span className="grid place-items-center lg:size-7 lg:rounded-full lg:border lg:border-neutral-tint lg:bg-card lg:group-hover:bg-background">
                    <Plus
                      className="size-5 transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100 lg:size-3.5"
                      aria-hidden
                    />
                  </span>
                </button>
              </span>
            )}
          </div>
          <div className="mt-1 overflow-hidden rounded-card border border-neutral-tint bg-card shadow-soft lg:mt-4 lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent lg:shadow-none">
            {selectedItems.length === 0 ? (
              <p className="px-3 py-3 text-body text-muted-ink lg:px-0 lg:py-2">
                {selectedPast ? t("tasks.nothingWasPlannedShort") : t("tasks.nothingPlannedShort")}
              </p>
            ) : desktop ? (
              <DayBlocks
                items={selectedItems}
                prepTitles={prepTitles}
                helpers={helpers}
                nowTs={nowTs}
                offLabel={offLabel}
                drag={drag}
                onOpenTask={onOpenTask}
                onOpenAppointment={onOpenAppointment}
              />
            ) : (
              <DayRows
                items={selectedItems}
                prepTitles={prepTitles}
                helpers={helpers}
                nowTs={nowTs}
                offLabel={offLabel}
                singleLine
                drag={drag}
                onOpenTask={onOpenTask}
                onOpenAppointment={onOpenAppointment}
              />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
