import { useRef, useState } from "react";
import { Plus, User } from "lucide-react";

import { Avatar } from "@/components/shared/avatar";
import { BottomSheet } from "@/components/shared/bottom-sheet";
import { Button } from "@/components/ui/button";
import type { Appointment } from "@/features/appointments/appointment.types";
import type { Helper } from "@/features/people/people.types";
import type { HelperSchedule } from "@/features/shifts/shift.types";
import { isRestDay, summarizeSchedule } from "@/features/shifts/shift.utils";
import type { TimeOff } from "@/features/shifts/time-off";
import { toISODate, weekdayName, weekdayOf } from "@/lib/time";
import { useT } from "@/lib/i18n/locale-context";

import { cellKey, type RoutineGhost } from "../planner.utils";
import type { Task } from "../task.types";
import { DayRows } from "./planner-day-column";
import { HATCH } from "./planner-tone";
import { dayItems } from "./planner-items";
import { SHIFT_SECTION_ENABLED } from "@/lib/shift-section";

/** One row: a helper, (null) the Unassigned tray, or a team's heading. */
export type PeopleRow = { helper: Helper | null } | { heading: string; count: number };

const CELL =
  "flex min-h-14 min-w-0 items-center justify-center border-b border-l border-neutral-tint lg:min-h-[5.25rem] lg:border-l-0";
const CELL_FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green";

const NO_PREP = new Map<string, string[]>();

/**
 * The week by member: a row per member, a column per day. A cell is the day's
 * task count (tap to see them), a faint "+" when empty (tap to add one for that
 * member and day) or a hatched "Off" on a rest day or leave. The member's shift
 * sits under the name. Seven columns don't fit the narrowest phones, so the
 * grid scrolls sideways inside its card with the member column pinned.
 */
export function PlannerPeople({
  days,
  todayIso,
  rows,
  tasksByCell,
  ghostsByCell,
  helpers,
  nowTs,
  scheduleFor,
  timeOff,
  offLabel,
  onOpenTask,
  onAdd,
}: {
  days: Date[];
  todayIso: string;
  rows: PeopleRow[];
  /** Keyed by cellKey(day, helperId). */
  tasksByCell: Map<string, Task[]>;
  ghostsByCell: Map<string, RoutineGhost[]>;
  /** Kept for the planner's call; events belong to no member, so this grid doesn't draw them. */
  appointmentsByDay?: Map<string, Appointment[]>;
  helpers: Helper[];
  nowTs: number;
  scheduleFor: (helperId: string) => HelperSchedule | undefined;
  timeOff: TimeOff[];
  offLabel: (task: Task) => string | null;
  onOpenTask?: (task: Task) => void;
  /** Absent for remote admins. */
  onAdd?: (dayIso: string, helperId: string | null) => void;
}) {
  const t = useT();
  const [openCell, setOpenCell] = useState<{ iso: string; helperId: string | null } | null>(null);
  // A follow-up dialog opens once the sheet has closed, or its focus return steals focus.
  const afterClose = useRef<(() => void) | null>(null);

  const nameOf = (helperId: string | null) =>
    helperId ? (helpers.find((h) => h.id === helperId)?.short ?? "") : t("tasks.unassigned");
  const sheetDay = openCell ? days.find((d) => toISODate(d) === openCell.iso) : undefined;
  const sheetKey = openCell ? cellKey(openCell.iso, openCell.helperId) : "";
  const sheetItems = openCell
    ? dayItems([], tasksByCell.get(sheetKey) ?? [], ghostsByCell.get(sheetKey) ?? [])
    : [];

  return (
    <div>
      <div
        role="group"
        aria-label={t("tasks.planMembersGrid")}
        className="overflow-x-auto rounded-card border border-neutral-tint bg-card shadow-soft"
      >
        <div className="grid grid-cols-[minmax(5.75rem,7rem)_repeat(7,minmax(2.2rem,1fr))] lg:grid-cols-[15rem_repeat(7,minmax(4rem,1fr))]">
          <div className="sticky left-0 z-10 border-b border-neutral-tint bg-card" />
          {days.map((day) => {
            const iso = toISODate(day);
            const isToday = iso === todayIso;
            return (
              <div
                key={iso}
                className={`flex flex-col items-center gap-1 border-b border-l border-neutral-tint px-0.5 py-2 lg:border-l-0 lg:py-4 ${
                  isToday ? "bg-sage-tint" : ""
                }`}
              >
                <span
                  className={`text-small ${isToday ? "font-semibold text-header-green" : "text-muted-ink"}`}
                >
                  {weekdayName(weekdayOf(day))}
                </span>
                <span
                  className={`text-item font-bold tabular-nums lg:grid lg:min-w-8 lg:place-items-center lg:rounded-full lg:py-1 ${
                    isToday
                      ? "text-header-green lg:bg-header-green lg:text-white"
                      : "text-foreground"
                  }`}
                >
                  {day.getDate()}
                </span>
              </div>
            );
          })}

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
                    <span className="text-small tabular-nums text-muted-ink">{row.count}</span>
                  </h3>
                </div>
              );
            }
            const { helper } = row;
            const helperId = helper?.id ?? null;
            const schedule = helper ? scheduleFor(helper.id) : undefined;
            const name = nameOf(helperId);
            return (
              <div key={helperId ?? "unassigned"} className="contents">
                <div className="sticky left-0 z-10 flex min-w-0 items-center gap-3 border-b border-neutral-tint bg-card py-2.5 pl-3 pr-0.5 lg:pl-5">
                  <span className="hidden shrink-0 lg:block" aria-hidden>
                    {helper ? (
                      <Avatar size="row" initials={helper.initials} colorKey={helper.id} single />
                    ) : (
                      <span className="grid size-9 place-items-center rounded-full border-[1.5px] border-dashed border-ring-track text-faint">
                        <User className="size-4" />
                      </span>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-col justify-center">
                    <span className="truncate text-item font-bold text-foreground">{name}</span>
                    <span className="text-small text-muted-ink empty:hidden">
                      {helper
                        ? !SHIFT_SECTION_ENABLED
                          ? null
                          : schedule
                            ? summarizeSchedule(schedule, true)
                            : t("tasks.noShiftSet")
                        : t("tasks.planNobodyYet")}
                    </span>
                  </span>
                </div>
                {days.map((day) => {
                  const iso = toISODate(day);
                  const key = cellKey(iso, helperId);
                  const isPast = iso < todayIso;
                  const isToday = iso === todayIso;
                  const restDay = !!schedule && isRestDay(weekdayOf(day), schedule);
                  const onLeave =
                    !!helperId &&
                    timeOff.some(
                      (o) =>
                        o.helperId === helperId &&
                        o.date === iso &&
                        o.status === "approved" &&
                        o.startMin <= 0 &&
                        o.endMin >= 24 * 60,
                    );
                  const off = restDay || onLeave;
                  const count =
                    (tasksByCell.get(key) ?? []).length + (ghostsByCell.get(key) ?? []).length;
                  const dayText = `${weekdayName(weekdayOf(day))} ${day.getDate()}`;
                  if (count > 0) {
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setOpenCell({ iso, helperId })}
                        aria-label={t("tasks.planCellTasks", {
                          name,
                          weekday: weekdayName(weekdayOf(day)),
                          date: day.getDate(),
                          count,
                        })}
                        className={`group ${CELL} ${isToday ? "bg-sage-tint" : ""} ${off ? HATCH : ""} ${CELL_FOCUS}`}
                      >
                        <span className="grid size-7 place-items-center rounded-[8px] bg-sage-tint text-small font-bold lg:size-8 lg:rounded-[9px] lg:text-item tabular-nums text-header-green transition-transform duration-200 group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100">
                          {count}
                        </span>
                      </button>
                    );
                  }
                  if (off) {
                    return (
                      <div
                        key={key}
                        role="img"
                        aria-label={t("tasks.peopleCellOffAria", {
                          name,
                          weekday: weekdayName(weekdayOf(day)),
                          date: day.getDate(),
                        })}
                        className={`${CELL} ${isToday ? "bg-sage-tint" : ""} ${HATCH} text-small font-semibold text-muted-ink`}
                      >
                        {t("tasks.planCellOff")}
                      </div>
                    );
                  }
                  if (onAdd && !isPast) {
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onAdd(iso, helperId)}
                        aria-label={t("tasks.addTaskFor", { name, day: dayText })}
                        className={`group ${CELL} ${isToday ? "bg-sage-tint" : ""} text-ring-track hover:bg-background hover:text-header-green ${CELL_FOCUS}`}
                      >
                        <span className="grid size-6 place-items-center rounded-full lg:size-7 lg:border lg:border-neutral-tint lg:bg-card lg:text-foreground">
                          <Plus
                            className="size-4 transition-transform duration-200 group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100 lg:size-3.5"
                            aria-hidden
                          />
                        </span>
                      </button>
                    );
                  }
                  return (
                    <div
                      key={key}
                      className={`${CELL} ${isToday ? "bg-sage-tint" : ""}`}
                      aria-hidden
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-2 flex items-center gap-4 px-1 text-small text-muted-ink" aria-hidden>
        <span className="flex items-center gap-1.5">
          <span className="grid size-5 place-items-center rounded-[6px] bg-sage-tint text-chip font-bold text-header-green">
            2
          </span>
          {t("tasks.planLegendTasks")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className={`size-4 rounded-[5px] border border-neutral-tint bg-card ${HATCH}`} />
          {t("tasks.dayOff")}
        </span>
      </div>

      <BottomSheet
        open={openCell !== null}
        onOpenChange={(o) => {
          if (!o) setOpenCell(null);
        }}
        title={
          openCell && sheetDay
            ? t("tasks.peopleCellAria", {
                name: nameOf(openCell.helperId),
                weekday: weekdayName(weekdayOf(sheetDay)),
                date: sheetDay.getDate(),
              })
            : ""
        }
        closeLabel={t("tasks.close")}
        onClosed={() => {
          const next = afterClose.current;
          afterClose.current = null;
          next?.();
        }}
      >
        {openCell && (
          <div className="mt-3 overflow-hidden rounded-card border border-neutral-tint">
            <DayRows
              items={sheetItems}
              prepTitles={NO_PREP}
              helpers={helpers}
              nowTs={nowTs}
              offLabel={offLabel}
              hideWho
              onOpenTask={
                onOpenTask
                  ? (task) => {
                      afterClose.current = () => onOpenTask(task);
                      setOpenCell(null);
                    }
                  : undefined
              }
            />
          </div>
        )}
        {openCell && onAdd && openCell.iso >= todayIso && (
          <Button
            className="mt-3 w-full"
            variant="outline"
            onClick={() => {
              const target = openCell;
              afterClose.current = () => onAdd(target.iso, target.helperId);
              setOpenCell(null);
            }}
          >
            <Plus />
            {t("tasks.newTask")}
          </Button>
        )}
      </BottomSheet>
    </div>
  );
}
