import { Plus, Repeat } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/shared/empty-state";
import { Fab, FAB_CLEARANCE } from "@/components/shared/fab";
import { HelpTip } from "@/components/shared/help-tip";
import { PageActions } from "@/components/shared/screen-header";
import { Button } from "@/components/ui/button";
import type { Helper } from "@/features/people/people.types";
import type { HelperSchedule } from "@/features/shifts/shift.types";
import type { TimeOff } from "@/features/shifts/time-off";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { householdNow, parseISODate, startOfDayIso } from "@/lib/time";

import { toTask } from "../hooks/use-task-board";
import { newestOfSeries } from "../routine.utils";
import { listRepeatingTicketsFn } from "../task.actions";
import type { Routine, Status, Task } from "../task.types";
import { decodeRecurrence } from "../task.utils";
import { EditTaskModal, type TaskEdit } from "./edit-task-modal";
import { NewRoutineModal } from "./new-routine-modal";
import { repeatsDaily } from "./routine-pattern";
import { RoutineRow } from "./routine-row";

/**
 * What a manager who may change routines gives the list. Without it a row only
 * asks to stop repeating (read-only roles, such as a remote manager).
 */
export type RoutineEditing = {
  scheduleFor: (helperId: string) => HelperSchedule | undefined;
  timeOff: TimeOff[];
  myUserId: string | null;
  /** Saves an edit of the series' newest task, as read (useTaskBoard.editTask). Resolves false when it failed. */
  onSave: (task: Task, edit: TaskEdit) => Promise<boolean>;
  /** Stops the series repeating. Resolves false when it didn't stop. */
  onStop: (routineId: string) => Promise<boolean>;
  /** Puts a cancelled newest task back on the board. */
  onRestore?: (taskId: string) => void;
};

/** Without a known last day, how far back to look for a series' newest task (the board's own window). */
const LOOKBACK_DAYS = 35;

/**
 * Routines, grouped by how they repeat (Daily, then Weekly): a card per group,
 * a row per routine with its member, a floating "Add new". Empty, it is one
 * column on desktop (heading, then a full-width card), like Shifts. A routine whose
 * member has left, or nobody's, spawns Unassigned and says so.
 */
export function RoutinesView({
  routines,
  token,
  activeHelpers,
  onAdd,
  onRemove,
  bare = false,
  statusFor,
  onToggle,
  editor,
}: {
  routines: Routine[];
  token: string | null;
  activeHelpers: Helper[];
  onAdd: (r: Omit<Routine, "id" | "station">) => void;
  onRemove: (id: string) => void;
  /**
   * Render only the rows and an add button: no heading, no floating button.
   * For a page that already draws its own title. Default false.
   */
  bare?: boolean;
  /** Today's state of a routine's task. With it, rows get the check and chip. */
  statusFor?: (r: Routine) => Status | undefined;
  /** Tap on a row's check, for routines the caller lets be ticked today. */
  onToggle?: (r: Routine) => void;
  /** Tapping a row edits the routine. Left out, a row only asks to stop repeating. */
  editor?: RoutineEditing;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // The routine being edited, with its series' newest task: that task is the
  // pattern for the days after it, so editing it changes them.
  const [editing, setEditing] = useState<{ routine: Routine; task: Task } | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Refs, not state: a second tap in the same frame must see the first.
  const opening = useRef(false);
  const busy = useRef(false);

  const openRoutine = async (r: Routine) => {
    if (!editor || !token || opening.current) return;
    opening.current = true;
    setOpeningId(r.id);
    try {
      const since = r.lastDay ? parseISODate(r.lastDay) : householdNow();
      since.setDate(since.getDate() - (r.lastDay ? 1 : LOOKBACK_DAYS));
      const rows = await listRepeatingTicketsFn({
        data: { token, sinceIso: startOfDayIso(since) },
      });
      const newest = newestOfSeries(rows, r.id);
      const stillRepeats = newest && decodeRecurrence(newest.recurrence);
      if (!newest || !stillRepeats) throw new Error("no newest task");
      setSaveError(null);
      setEditing({
        routine: r,
        task: toTask(newest, activeHelpers),
      });
    } catch (err) {
      console.error("[RoutinesView] Failed to open the routine:", err);
      toast.error(t("tasks.routineOpenFailed"));
    } finally {
      opening.current = false;
      setOpeningId(null);
    }
  };

  const closeEditor = () => {
    if (busy.current) return;
    setEditing(null);
    setSaveError(null);
  };

  /** One request at a time: a double tap on Save or Stop sends once. */
  const guarded = async (run: () => Promise<boolean>, failed: string) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      if (await run()) setEditing(null);
      else setSaveError(failed);
    } catch (err) {
      console.error("[RoutinesView] Routine edit failed:", err);
      setSaveError(failed);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const row = (r: Routine) => {
    const helper = r.helperId ? activeHelpers.find((h) => h.id === r.helperId) : undefined;
    return (
      <li key={r.id} className="border-b border-neutral-tint last:border-b-0">
        <RoutineRow
          routine={r}
          onRemove={() => onRemove(r.id)}
          onOpen={editor ? () => void openRoutine(r) : undefined}
          opening={openingId === r.id}
          status={statusFor?.(r)}
          onToggle={onToggle ? () => onToggle(r) : undefined}
          member={helper ? { id: helper.id, initials: helper.initials, name: helper.short } : null}
        />
      </li>
    );
  };

  const groups = [
    {
      key: "daily",
      label: t("tasks.routineGroupDaily"),
      items: routines.filter((r) => repeatsDaily(r.recurrence)),
    },
    {
      key: "weekly",
      label: t("tasks.routineGroupWeekly"),
      items: routines.filter((r) => !repeatsDaily(r.recurrence)),
    },
  ].filter((g) => g.items.length > 0);

  const modal = open && (
    <NewRoutineModal
      token={token}
      activeHelpers={activeHelpers}
      onClose={() => setOpen(false)}
      onAdd={(r) => {
        onAdd(r);
        setOpen(false);
      }}
    />
  );

  const editModal = editing && editor && (
    <EditTaskModal
      task={editing.task}
      helpers={activeHelpers}
      scheduleFor={editor.scheduleFor}
      timeOff={editor.timeOff}
      token={token}
      myUserId={editor.myUserId}
      editPattern
      saving={saving}
      error={saveError}
      onClose={closeEditor}
      onSave={(edit) =>
        void guarded(async () => {
          const saved = await editor.onSave(editing.task, edit);
          if (saved) toast.success(t("common.saved"));
          return saved;
        }, t("tasks.hindiNaSaveAngPagbabago"))
      }
      onStopRepeating={() =>
        void guarded(() => editor.onStop(editing.routine.id), t("tasks.itSStillRepeatingTry"))
      }
      onRestore={
        editor.onRestore
          ? () => {
              editor.onRestore?.(editing.task.id);
              setEditing(null);
            }
          : undefined
      }
    />
  );

  const list =
    routines.length === 0 ? (
      <EmptyState
        className="lg:min-h-[26rem] lg:justify-center"
        icon={<Repeat />}
        heading={richText(t("tasks.routineEmptyHeading"), {
          word: <span className="text-accent-word">{t("tasks.routineEmptyWord")}</span>,
        })}
        body={<span className="block text-balance">{t("tasks.routineEmptyBody")}</span>}
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus />
            {t("tasks.newRoutine")}
          </Button>
        }
      />
    ) : (
      <div
        className={
          bare
            ? "space-y-4"
            : "space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0"
        }
      >
        {groups.map((g) => (
          <section key={g.key} aria-label={g.label} className="space-y-1.5">
            <h3 className="px-1 text-small font-bold uppercase tracking-wider text-faint">
              {g.label}
            </h3>
            <ul className="overflow-hidden rounded-card border border-neutral-tint bg-card shadow-soft">
              {g.items.map(row)}
            </ul>
          </section>
        ))}
      </div>
    );

  if (bare) {
    return (
      <div className="space-y-3">
        {list}
        {routines.length > 0 && (
          <Button className="w-full" onClick={() => setOpen(true)}>
            <Plus /> {t("tasks.newRoutine")}
          </Button>
        )}
        {modal}
        {editModal}
      </div>
    );
  }

  return (
    // One column: the heading row (Add new at its right on desktop), then the groups,
    // Daily and Weekly side by side from lg.
    <div
      className={`flex min-w-0 flex-col gap-3 pt-2.5 ${routines.length > 0 ? FAB_CLEARANCE : ""} lg:gap-4 lg:pt-0`}
    >
      <div className="flex items-center justify-between gap-3 lg:min-h-11">
        <h2 className="flex min-w-0 items-center gap-2 px-1 text-date-line font-bold leading-[1.1] tracking-[-0.02em] text-foreground">
          <span className="min-w-0 truncate">{t("tasks.routines")}</span>
          <HelpTip
            title={t("tasks.routines")}
            body={richText(t("tasks.routineTip"), {
              word: <strong>{t("tasks.routineTipWord")}</strong>,
            })}
            label={t("tasks.aboutSection", { title: t("tasks.routines") })}
          />
        </h2>
        {routines.length > 0 && <PageActions />}
      </div>
      {list}
      {routines.length > 0 && <Fab onClick={() => setOpen(true)}>{t("tasks.routineAddNew")}</Fab>}
      {modal}
      {editModal}
    </div>
  );
}
