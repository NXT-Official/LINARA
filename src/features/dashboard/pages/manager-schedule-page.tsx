import { useState } from "react";

import { Fab, FAB_CLEARANCE } from "@/components/shared/fab";
import { ScreenHeaderTabs, ScreenHeaderTitle } from "@/components/shared/screen-header";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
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
import { SkeletonListCard, SkeletonRegion } from "@/components/shared/skeletons";
import { toHouseholdClock, toISODate } from "@/lib/time";
import { useT } from "@/lib/i18n/locale-context";
import { currentT } from "@/lib/i18n/current-t";
import { richText } from "@/lib/i18n/rich-text";
import { SHIFT_SECTION_ENABLED } from "@/lib/shift-section";

/** Labels are read when shown, so they follow a language change. */
const ALL_TABS = [
  {
    key: "plan",
    get label() {
      return currentT()("dashboard.tabPlan");
    },
  },
  {
    key: "events",
    get label() {
      return currentT()("appointments.tabEvents");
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
export type ScheduleTab = (typeof ALL_TABS)[number]["key"];
/** Without Shifts while those are hidden (lib/shift-section.ts). */
export const SCHEDULE_TABS = ALL_TABS.filter((t) => SHIFT_SECTION_ENABLED || t.key !== "shifts");
const PANEL_ID = "schedule-panel";

/**
 * Planning ahead. The planner is the page: tasks, events, days off and
 * routines all show on it. What sets the calendar up (events, shift hours,
 * routines) sits one tab over, so it doesn't stack under the plan. The title
 * and the four tabs live in the green header.
 */
export function ManagerSchedulePage({
  tab,
  day,
  onTabChange,
  onGoToPeople,
}: {
  tab: ScheduleTab;
  /** YYYY-MM-DD the planner opens on. */
  day?: string;
  onTabChange: (tab: ScheduleTab) => void;
  /** Opens People, for the Shifts empty state. */
  onGoToPeople?: () => void;
}) {
  const t = useT();
  const desktop = useIsDesktop();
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

  const isRemote = adminType === "remote";
  const canEditShifts = adminType === "primary" || adminType === "co";
  const canEditRoutines = adminType === "primary" || adminType === "co";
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

  const generalHelp = {
    title: t("dashboard.screenSchedule"),
    body: t("dashboard.tipSchedule"),
    label: t("dashboard.aboutScreen", { title: t("dashboard.screenSchedule") }),
  };

  return (
    <div
      role="tabpanel"
      id={PANEL_ID}
      className={`flex flex-col gap-3 ${tab === "plan" ? FAB_CLEARANCE : ""}`}
    >
      <ScreenHeaderTitle
        title={t("dashboard.screenSchedule")}
        // The "?" explains the tab that is open: each tab already has its own help text
        // (the one its section heading carries), so the header bubble must not repeat the
        // general Schedule line on Events, Shifts and Routines. On desktop (hm-18 to hm-23)
        // the section heading beside the content carries its own "?", so the header's stays
        // the general Schedule one on every tab.
        help={
          desktop
            ? generalHelp
            : tab === "events"
              ? {
                  title: t("appointments.eventsHeading"),
                  body: richText(t("appointments.eventsTip"), {
                    word: <strong>{t("appointments.eventsTipWord")}</strong>,
                  }),
                  label: t("appointments.aboutAppointments"),
                }
              : tab === "shifts"
                ? {
                    title: t("shifts.shifts"),
                    body: t("shifts.shiftsTip"),
                    label: t("shifts.aboutShifts"),
                  }
                : tab === "routines"
                  ? {
                      title: t("tasks.routines"),
                      body: richText(t("tasks.routineTip"), {
                        word: <strong>{t("tasks.routineTipWord")}</strong>,
                      }),
                      label: t("tasks.aboutSection", { title: t("tasks.routines") }),
                    }
                  : generalHelp
        }
      />
      <ScreenHeaderTabs
        label={t("dashboard.scheduleSection")}
        tabs={SCHEDULE_TABS.map((s) => ({ key: s.key, label: s.label, controls: PANEL_ID }))}
        value={tab}
        onChange={onTabChange}
      />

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
          onAddOn={(dayIso, helperId) => setAddingOn({ day: dayIso, helperId })}
          onOpenTask={isRemote ? undefined : setEditing}
          onOpenAppointment={() => onTabChange("events")}
          onMove={
            isRemote
              ? undefined
              : (task, scheduledStartIso, helperId) =>
                  editTask(task, {
                    title: task.title,
                    note: task.note,
                    scheduledStartIso,
                    helperId,
                  })
          }
        />
      )}
      {tab === "events" && appointments.loaded === false && (
        <SkeletonRegion>
          <SkeletonListCard rows={2} rowHeight={64} />
        </SkeletonRegion>
      )}
      {tab === "events" && appointments.loaded !== false && (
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
        <ShiftsSection
          schedules={schedules}
          helpers={activeInvites}
          readOnly={!canEditShifts}
          onGoToPeople={onGoToPeople}
        />
      )}
      {tab === "routines" && board.loaded === false && (
        <SkeletonRegion>
          <SkeletonListCard rows={3} rowHeight={56} />
        </SkeletonRegion>
      )}
      {tab === "routines" && board.loaded !== false && (
        <RoutinesView
          routines={routines}
          token={session.token}
          activeHelpers={activeHelpers}
          onAdd={addRoutine}
          onRemove={removeRoutine}
          // Editing a routine edits its series' newest task: the days after it
          // are made from that. A remote manager (or anyone whose role is not
          // known yet) only sees the list, as with the plan's tasks.
          editor={
            canEditRoutines
              ? {
                  scheduleFor: schedules.scheduleFor,
                  timeOff: timeOff.list,
                  myUserId: session.userId,
                  onSave: editTask,
                  onStop: stopRepeating,
                  onRestore: restoreTask,
                }
              : undefined
          }
        />
      )}

      {tab === "plan" && (
        <Fab onClick={() => setAddingOn({ day: toISODate(toHouseholdClock(clock.nowTs)) })}>
          {t("tasks.addTask")}
        </Fab>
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
          onAdd={async (t, opts) => {
            const saved = await gate.addTask(t, opts);
            if (saved) setAddingOn(null);
            return saved;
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
            void editTask(editing, edit);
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
