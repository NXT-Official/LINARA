import { Camera, HelpCircle, Link2 } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { StatusChip } from "@/components/shared/status-chip";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { PalengkeChip } from "@/features/groceries/components/palengke-chip";
import type { Helper } from "@/features/people/people.types";
import { findHelper } from "@/features/people/people.utils";

import type { Task } from "../task.types";
import { TripChip } from "@/features/sharing/components/trip-chip";
import { CommentBadge } from "./comment-badge";
import { TaskMark } from "./today-task-rows";
import { RecurrenceBadge } from "./recurrence-badge";
import { RescheduleNotice } from "./reschedule-notice";
import { useT } from "@/lib/i18n/locale-context";

const HIT = "relative before:absolute before:inset-x-0 before:-inset-y-3 before:content-['']";
const FOC =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";

export function BoardTaskCard({
  task,
  when,
  late,
  isDoing,
  helpers,
  bare = false,
  onOpen,
}: {
  task: Task;
  /** Display time, with the day when it isn't today (taskWhen). */
  when: string;
  late: boolean;
  isDoing: boolean;
  helpers: Helper[];
  /** Draw without its own card, border or shadow, for a card that already holds it. */
  bare?: boolean;
  /** Opens the task (edit, assign, updates). Managers on site only. */
  onOpen?: () => void;
}) {
  const t = useT();
  const [showNote, setShowNote] = useState(false);
  const [showPhoto, setShowPhoto] = useState(false);
  const helper = findHelper(task.helperId, helpers);
  const isDone = task.status === "done";
  const held = task.status === "blocked";
  // Desktop: the status sits at the right end, before the member, and is always said.
  const desktop = useIsDesktop();
  const chips = (
    <>
      {isDoing && <StatusChip status="onit">{t("tasks.doing")}</StatusChip>}
      {held && <StatusChip status="onhold">{t("tasks.onHold")}</StatusChip>}
      {late && !held && <StatusChip status="onhold">{t("tasks.late")}</StatusChip>}
      {desktop && !isDoing && !held && !late && (
        <StatusChip status={isDone ? "done" : "todo"}>
          {isDone ? t("tasks.doneLabel") : t("tasks.chipOpen")}
        </StatusChip>
      )}
    </>
  );
  return (
    <article
      className={
        bare
          ? "relative"
          : "relative overflow-hidden rounded-card border border-neutral-tint bg-card"
      }
    >
      <div className={`flex items-start gap-3 ${bare ? "py-2.5" : "px-4 py-3"}`}>
        <span className="mt-0.5 flex min-h-5 shrink-0 items-center">
          <TaskMark status={task.status} />
        </span>
        <div className="min-w-0 flex-1">
          <h4
            className={`break-words text-[13.5px] font-bold lg:text-item lg:font-semibold ${isDone ? "text-faint line-through" : "text-foreground"}`}
          >
            {onOpen ? (
              <button
                type="button"
                onClick={onOpen}
                className={`text-left underline-offset-4 before:absolute before:inset-0 before:content-[''] hover:underline ${FOC} rounded-field`}
              >
                {task.title}
              </button>
            ) : (
              task.title
            )}
          </h4>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 truncate text-small tabular-nums text-muted-ink">
              {when}
              {task.helperId ? (desktop ? ` · ${helper.short}` : `  ${helper.short}`) : ""}
            </span>
            <TripChip from={task.from} to={task.to} />
            {!desktop && chips}
            <RecurrenceBadge recurrence={task.recurrence} />
            {task.appointmentTitle && (
              <span className="inline-flex items-center gap-1 rounded-full bg-grey-chip px-2 py-0.5 text-small font-medium text-header-green">
                <Link2 className="h-2.5 w-2.5" /> {task.appointmentTitle}
              </span>
            )}
            {task.note && (
              <button
                type="button"
                onClick={() => setShowNote((s) => !s)}
                aria-expanded={showNote}
                className={`${HIT} inline-flex items-center gap-1 rounded-field border border-neutral-tint bg-background px-2 py-0.5 text-small font-semibold text-muted-ink hover:text-foreground active:scale-95 motion-reduce:active:scale-100 ${FOC}`}
              >
                <HelpCircle className="h-2.5 w-2.5" />{" "}
                {showNote ? t("tasks.hideNote") : t("tasks.note")}
              </button>
            )}
            {isDone && task.photo && (
              <button
                type="button"
                onClick={() => setShowPhoto((s) => !s)}
                aria-expanded={showPhoto}
                className={`${HIT} inline-flex items-center gap-1 rounded-field border border-neutral-tint bg-background px-2 py-0.5 text-small font-semibold text-muted-ink hover:text-foreground active:scale-95 motion-reduce:active:scale-100 ${FOC}`}
              >
                <Camera className="h-2.5 w-2.5" />{" "}
                {showPhoto ? t("tasks.hidePhoto") : t("tasks.photo")}
              </button>
            )}
            <PalengkeChip task={task} />
            <CommentBadge taskId={task.id} />
          </div>
          <RescheduleNotice task={task} />
          {showNote && task.note && (
            <p className="mt-2 rounded-button bg-grey-chip px-2.5 py-1.5 text-small italic text-header-green">
              "{task.note}"
            </p>
          )}
          {showPhoto && task.photo && (
            <div className="mt-2 overflow-hidden rounded-button">
              <img
                src={task.photoThumb ?? task.photo}
                alt=""
                className="h-28 w-full object-cover"
                loading="lazy"
              />
            </div>
          )}
        </div>
        {desktop && <span className="flex shrink-0 items-center gap-1.5 self-center">{chips}</span>}
        {task.helperId ? (
          <span className="shrink-0 self-center [&>div]:text-[11px]">
            <Avatar size="sm" initials={helper.initials} colorKey={task.helperId} />
          </span>
        ) : (
          <span className="shrink-0 lg:self-center rounded-full border border-dashed border-ring-track px-2.5 py-1 text-chip font-bold text-muted-ink">
            {t("tasks.unassigned")}
          </span>
        )}
      </div>
    </article>
  );
}
