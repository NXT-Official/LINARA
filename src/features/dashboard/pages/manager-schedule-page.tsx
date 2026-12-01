import { useState } from "react";

import { Segmented } from "@/components/shared/segmented";
import { Card } from "@/components/ui/card";
import { AppointmentsSection } from "@/features/appointments/components/appointments-section";
import { AvailabilityGate } from "@/features/availability/components/availability-gate";
import { useSendGate } from "@/features/availability/hooks/use-send-gate";
import { ShiftsSection } from "@/features/shifts/components/shifts-section";
import { EditTaskModal } from "@/features/tasks/components/edit-task-modal";
import { NewTaskModal } from "@/features/tasks/components/new-task-modal";
import { RoutinesView } from "@/features/tasks/components/routines-view";
import { TaskPlanner } from "@/features/tasks/components/task-planner";
import type { Task } from "@/features/tasks/task.types";

import { useAppStores } from "../app-store-context";
import { useT } from "@/lib/i18n/locale-context";
import { currentT } from "@/lib/i18n/current-t";
import { richText } from "@/lib/i18n/rich-text";

/** Labels are read when shown, so they follow a language change. */
export const SCHEDULE_TABS = [
  {
    key: "plan",
    get label() {
      return currentT()("dashboard.tabPlan");
    },
  },
  {
    key: "appointments",
    get label() {
      return currentT()("dashboard.tabAppointments");
    },
  },
  {
    key: "shifts",
    get label() {
      return currentT()("dashboard.tabShifts");
    },
  },
  {
    key: "routines",
    get label() {
      return currentT()("dashboard.tabRoutines");
    },
  },
] as const;
export type ScheduleTab = (typeof SCHEDULE_TABS)[number]["key"];

/**
 * Planning ahead. The planner is the page: tasks, appointments, days off and
 * routines all show on it. What sets the calendar up (appointments, shift
 * hours, routines) sits one tab over, so it doesn't stack under the plan.
 */
export function ManagerSchedulePage({
  tab,
  day,
  onTabChange,
}: {
  tab: ScheduleTab;
  /** YYYY-MM-DD the planner opens on. */
  day?: string;
  onTabChange: (tab: ScheduleTab) => void;
}) {
  const t = useT();
  const {
    session,
    board,
    schedules,
    invites,
    appointments,
    helpers,
    activeHelpers,
    staffProfiles,
    utos,
    utosRecipientId,
    timeOff,
    clock,
  } = useAppStores();
  const activeInvites = invites.invites.filter((i) => i.status === "active");
  const { adminType, currentAdmin } = session;
  const {
    tasks,
    routines,
    simDate,
    addTask,
    addRoutine,
    removeRoutine,
    stopRepeating,
    editTask,
    cancelTask,
    restoreTask,
  } = board;
  const [addingOn, setAddingOn] = useState<{ day: string; helperId?: string | null } | null>(null);
  const [editing, setEditing] = useState<Task | null>(null);

  // Days every scheduled member rests (0 = Sunday): the planner's week strip
  // tints them. The planner owns the week itself.
  const scheduledRestDays = activeInvites
    .map((i) => schedules.byHelper[i.id]?.weeklyRestDay)
    .filter((d): d is number => d !== undefined);
  const restWeekdays =
    scheduledRestDays.length > 0 && scheduledRestDays.every((r) => r === scheduledRestDays[0])
      ? [scheduledRestDays[0]]
      : [];

  const isRemote = adminType === "remote";
  const canEditShifts = adminType === "primary" || adminType === "co";
  const canOverride = adminType === "primary" || adminType === "co";
  const authorName = currentAdmin?.name ?? currentT()("common.manager");

  const gate = useSendGate({
    token: session.token,
    authorName,
    isRemote,
    schedules,
    nowTs: clock.nowTs,
    helperProfiles: staffProfiles,
    resolveHelperName: (id) => helpers.find((h) => h.id === id)?.name ?? "your helper",
    utosTargetHelperId: utosRecipientId,
    activeHelpers,
    timeOff: timeOff.list,
    onSendUtos: utos.send,
    onAddTask: addTask,
  });

  return (
    <div className="flex flex-col gap-2">
      {isRemote && (
        <Card className="text-small text-muted-ink">
          {richText(t("dashboard.shiftEditingAndReachingA"), {
            div: (
              <div className="mb-0.5 text-item font-semibold text-foreground">
                {t("dashboard.remoteView")}
              </div>
            ),
          })}
        </Card>
      )}

      <div className="-mx-1 overflow-x-auto px-1">
        <Segmented
          label={t("dashboard.scheduleSection")}
          options={SCHEDULE_TABS}
          value={tab}
          onChange={onTabChange}
        />
      </div>

      {tab === "plan" && (
        <TaskPlanner
          token={session.token}
          nowTs={clock.nowTs}
          boardTasks={tasks}
          routines={routines}
          helpers={helpers}
          activeHelpers={activeHelpers}
          appointments={appointments.appointments}
          scheduleFor={schedules.scheduleFor}
          timeOff={timeOff.list}
          initialDay={day}
          restWeekdays={restWeekdays}
          onAddOn={(dayIso, helperId) => setAddingOn({ day: dayIso, helperId })}
          onOpenTask={isRemote ? undefined : setEditing}
          onOpenAppointment={() => onTabChange("appointments")}
          onMove={
            isRemote
              ? undefined
              : (task, scheduledStartIso, helperId) =>
                  editTask(task.id, {
                    title: task.title,
                    note: task.note,
                    scheduledStartIso,
                    helperId,
                  })
          }
        />
      )}
      {tab === "appointments" && (
        <AppointmentsSection
          appointments={appointments}
          tasks={tasks}
          simDate={simDate}
          helpers={helpers}
          activeHelpers={activeHelpers}
          token={session.token}
        />
      )}
      {tab === "shifts" && (
        <ShiftsSection schedules={schedules} helpers={activeInvites} readOnly={!canEditShifts} />
      )}
      {tab === "routines" && (
        <RoutinesView
          routines={routines}
          token={session.token}
          activeHelpers={activeHelpers}
          onAdd={addRoutine}
          onRemove={removeRoutine}
        />
      )}

      {addingOn && (
        <NewTaskModal
          activeHelpers={activeHelpers}
          isRemote={isRemote}
          defaultDate={addingOn.day}
          defaultHelperId={addingOn.helperId === undefined ? undefined : (addingOn.helperId ?? "")}
          scheduleFor={schedules.scheduleFor}
          timeOff={timeOff.list}
          onClose={() => setAddingOn(null)}
          onAdd={(t, opts) => {
            gate.addTask(t, opts);
            setAddingOn(null);
          }}
        />
      )}
      {editing && (
        <EditTaskModal
          task={editing}
          helpers={activeHelpers}
          scheduleFor={schedules.scheduleFor}
          timeOff={timeOff.list}
          token={session.token}
          myUserId={session.userId}
          onClose={() => setEditing(null)}
          onSave={(edit) => {
            void editTask(editing.id, edit);
            setEditing(null);
          }}
          onCancelTask={() => {
            cancelTask(editing.id);
            setEditing(null);
          }}
          onRestore={() => {
            restoreTask(editing.id);
            setEditing(null);
          }}
          onStopRepeating={
            isRemote
              ? undefined
              : () => {
                  void stopRepeating(editing.routineId ?? editing.id);
                  setEditing(null);
                }
          }
        />
      )}
      {gate.intent && (
        <AvailabilityGate
          intent={gate.intent}
          status={gate.intent.status}
          helperName={gate.intent.helperName}
          canOverride={canOverride}
          onCancel={gate.cancel}
          onChoose={gate.resolve}
        />
      )}
    </div>
  );
}
