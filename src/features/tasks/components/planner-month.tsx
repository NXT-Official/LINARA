import { dateLocale } from "@/lib/i18n/date-locale";
import { CalendarClock } from "lucide-react";

import type { Appointment } from "@/features/appointments/appointment.types";
import { WEEKDAYS, toISODate, weekdayName } from "@/lib/time";

import { taskTone } from "../planner.utils";
import type { Task } from "../task.types";
import type { PlannerDrag } from "./planner-day-column";
import { TONE_DOT } from "./planner-tone";
import { richText } from "@/lib/i18n/rich-text";
import { useT } from "@/lib/i18n/locale-context";

const SHOWN_PER_DAY = 3;

/**
 * The month at a glance. Each day shows its first few tasks (on a phone, a
 * dot per task), each dot coloured by where the task stands (TONE_DOT);
 * tapping a day opens its week. Days take dropped tasks too.
 */
export function PlannerMonth({
  days,
  month,
  todayIso,
  nowTs,
  tasksByDay,
  appointmentsByDay,
  drag,
  onOpenDay,
}: {
  days: Date[];
  /** The month being shown (0-11); days outside it are dimmed. */
  month: number;
  todayIso: string;
  nowTs: number;
  tasksByDay: Map<string, Task[]>;
  appointmentsByDay: Map<string, Appointment[]>;
  drag?: PlannerDrag;
  onOpenDay: (day: Date) => void;
}) {
  const t = useT();
  return (
    <div className="overflow-hidden rounded-card bg-card shadow-soft ring-1 ring-neutral-tint">
      <div className="grid grid-cols-7 border-b border-neutral-tint" aria-hidden>
        {WEEKDAYS.map((d) => (
          <div key={d} className="py-2 text-center text-small font-semibold text-muted-ink">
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
          const isPast = iso < todayIso;
          const isOver = drag?.overDay === iso;
          const open = tasks.filter((t) => t.status !== "done" && t.status !== "cancelled").length;
          const cancelled = tasks.filter((t) => t.status === "cancelled").length;
          const late = tasks.filter((t) => taskTone(t, nowTs) === "late").length;
          const held = tasks.filter((t) => t.status === "blocked").length;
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
            late > 0 ? `${late} late` : null,
            held > 0 ? `${held} on hold` : null,
            cancelled > 0 ? `${cancelled} cancelled` : null,
            appts.length > 0 ? t("tasks.monthAppointments", { count: appts.length }) : null,
          ]
            .filter(Boolean)
            .join(", ");
          const items = [
            ...appts.map((a) => ({ key: a.id, appt: a, task: null })),
            ...tasks.map((t) => ({ key: t.id, appt: null, task: t })),
          ];
          const extra = items.length - SHOWN_PER_DAY;

          return (
            <button
              key={iso}
              type="button"
              onClick={() => onOpenDay(day)}
              aria-label={summary}
              {...(drag && !isPast ? drag.dropTarget(iso) : {})}
              className={`flex min-h-16 min-w-0 flex-col items-stretch gap-1 border-b border-r border-neutral-tint p-1 text-left transition-colors [&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green sm:min-h-28 sm:p-1.5 ${
                inMonth ? "" : "bg-grey-chip"
              } ${isOver ? "bg-sage-tint ring-2 ring-inset ring-header-green" : ""}`}
            >
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center self-center rounded-full text-body font-semibold tabular-nums sm:self-start ${
                  isToday
                    ? "bg-header-green text-white"
                    : inMonth && !isPast
                      ? "text-foreground"
                      : "text-muted-ink"
                }`}
              >
                {day.getDate()}
              </span>

              {/* Phone: a dot per task, an outlined one per appointment. */}
              {items.length > 0 && (
                <span className="flex flex-wrap justify-center gap-0.5 sm:hidden" aria-hidden>
                  {items
                    .slice(0, 6)
                    .map(({ key, appt, task }) =>
                      appt ? (
                        <span
                          key={key}
                          className="h-1.5 w-1.5 rounded-full ring-1 ring-apricot-deep"
                        />
                      ) : (
                        <span
                          key={key}
                          className={`h-1.5 w-1.5 rounded-full ${task ? TONE_DOT[taskTone(task, nowTs)] : ""}`}
                        />
                      ),
                    )}
                </span>
              )}

              {/* Wider: the first few, by time. */}
              <span className="hidden min-w-0 flex-col gap-0.5 sm:flex" aria-hidden>
                {items.slice(0, SHOWN_PER_DAY).map(({ key, appt, task }) =>
                  appt ? (
                    <span key={key} className="flex min-w-0 items-center gap-1 text-small">
                      <CalendarClock className="h-3 w-3 shrink-0 text-apricot-deep" />
                      <span className="truncate text-foreground">{appt.title}</span>
                    </span>
                  ) : task ? (
                    <span key={key} className="flex min-w-0 items-center gap-1 text-small">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONE_DOT[taskTone(task, nowTs)]}`}
                      />
                      <span
                        className={`truncate ${
                          task.status === "done" || task.status === "cancelled"
                            ? "text-muted-ink line-through"
                            : "text-foreground"
                        }`}
                      >
                        {task.title}
                      </span>
                    </span>
                  ) : null,
                )}
                {extra > 0 && (
                  <span className="text-small font-semibold text-muted-ink">
                    {richText(t("tasks.more"), { extra: extra })}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
