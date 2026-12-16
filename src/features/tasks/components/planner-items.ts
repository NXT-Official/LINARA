import type { Appointment } from "@/features/appointments/appointment.types";
import { parseTimeToMinutes } from "@/lib/time";

import type { RoutineGhost } from "../planner.utils";
import type { Task } from "../task.types";

/** One thing on a day: an event, a task, or a routine's copy still to spawn. */
export type DayItem =
  | { kind: "appointment"; at: number; appointment: Appointment }
  | { kind: "task"; at: number; task: Task }
  | { kind: "ghost"; at: number; ghost: RoutineGhost };

/** A day's events, tasks and routine copies in time order (stable for equal times). */
export function dayItems(
  appointments: Appointment[],
  tasks: Task[],
  ghosts: RoutineGhost[],
): DayItem[] {
  return [
    ...appointments.map((appointment): DayItem => ({
      kind: "appointment",
      at: parseTimeToMinutes(appointment.time),
      appointment,
    })),
    ...tasks.map((task): DayItem => ({ kind: "task", at: parseTimeToMinutes(task.time), task })),
    ...ghosts.map((ghost): DayItem => ({
      kind: "ghost",
      at: parseTimeToMinutes(ghost.routine.time),
      ghost,
    })),
  ].sort((a, b) => a.at - b.at);
}
