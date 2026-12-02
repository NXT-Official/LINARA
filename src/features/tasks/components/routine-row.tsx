import { Check, ChevronRight, Repeat, X } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";

import type { Translate } from "@/lib/i18n/instance";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

import type { Routine, Status } from "../task.types";
import { recurrenceLabel, statusChip, timeSpan } from "../task.utils";
import { routinePattern } from "./routine-pattern";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";

/** The round check: 20px drawn, 44px to tap. Filled green with a white tick when done. */
export function RoutineCheck({
  done,
  label,
  onToggle,
}: {
  done: boolean;
  label: string;
  onToggle?: () => void;
}) {
  const circle = (
    <span
      aria-hidden="true"
      className={`flex size-5 items-center justify-center rounded-full ${
        done ? "bg-header-green text-white" : "border-2 border-ring-track bg-card"
      }`}
    >
      {done && <Check className="size-3" strokeWidth={3} />}
    </span>
  );
  if (!onToggle) {
    return <span className="flex size-11 shrink-0 items-center justify-center">{circle}</span>;
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={done}
      aria-label={label}
      className={`flex size-11 shrink-0 items-center justify-center rounded-full transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-90 motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS}`}
    >
      {circle}
    </button>
  );
}

/**
 * One routine, as drawn in the Today "Routines" card: time, round check, title,
 * status chip. Without `status` (a routine is a repeating pattern, not today's
 * task) there is no check or chip, and the repeat pattern sits under the title.
 */
export function RoutineRow({
  routine,
  onRemove,
  status,
  onToggle,
  member,
  onOpen,
  opening = false,
}: {
  routine: Routine;
  onRemove: () => void;
  /**
   * Where the row opens an editor (Schedule -> Routines). Left out, tapping the
   * row asks to stop repeating, as before. With it, Stop repeating stays one
   * Tab further on, hidden until it has focus, and is also in the editor.
   */
  onOpen?: () => void;
  /** The editor is being fetched: the row says it is busy and ignores taps. */
  opening?: boolean;
  /**
   * Without a status the row is the Schedule one (hm-41): a repeat icon, the
   * pattern and time, the member's avatar (or a dashed Unassigned pill when
   * null) and a chevron. Tapping it asks to stop repeating.
   */
  member?: { id: string; initials: string; name: string } | null;
  /** Today's state of this routine's task, when the caller knows it. */
  status?: Status;
  /** Tap on the check. Leave out where it is not tappable today. */
  onToggle?: () => void;
}) {
  const t = useT();
  // Removing stops it repeating for good, so it asks first.
  const [confirming, setConfirming] = useState(false);
  const done = status === "done";
  if (!status) {
    return (
      <ScheduleRoutineRow
        routine={routine}
        onRemove={onRemove}
        member={member ?? null}
        onOpen={onOpen}
        opening={opening}
      />
    );
  }
  const chip = status ? statusChip(status) : null;
  const meta = [
    recurrenceLabel(routine.recurrence),
    routine.durationMinutes ? timeSpan(routine) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="py-1.5">
      <div className="flex min-h-11 items-center gap-1">
        <span className="w-[4.25rem] shrink-0 truncate text-small text-muted-ink">
          {routine.time}
        </span>
        {status && <RoutineCheck done={done} label={routine.title} onToggle={onToggle} />}
        <div className="min-w-0 flex-1 px-1">
          <h4
            className={`break-words text-item font-semibold ${
              done ? "text-faint line-through" : "text-foreground"
            }`}
          >
            {routine.title}
          </h4>
          {meta && <div className="break-words text-small text-muted-ink">{meta}</div>}
        </div>
        {chip && <StatusChip status={chip.chip}>{t(chip.labelKey)}</StatusChip>}
        {!confirming && (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={t("tasks.removeRoutine")}
            className={`flex size-11 shrink-0 items-center justify-center rounded-full text-muted-ink transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:text-foreground active:scale-90 motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS}`}
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      {routine.note && (
        <div className="mb-1 ml-[4.25rem] break-words rounded-field bg-apricot-tint px-2.5 py-1.5 text-body text-apricot-deep">
          <span className="mr-1 font-semibold">{t("tasks.houseStandard")}</span>
          {routine.note}
        </div>
      )}
      {confirming && (
        <div className="flex flex-wrap items-center gap-2 pb-1 text-body text-foreground">
          {richText(t("tasks.stopRepeating2"), {
            button: (
              <Button
                size="sm"
                variant="destructive"
                onClick={() => {
                  setConfirming(false);
                  onRemove();
                }}
              >
                {t("tasks.stop")}
              </Button>
            ),
            button2: (
              <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
                {t("tasks.keep")}
              </Button>
            ),
          })}
        </div>
      )}
    </div>
  );
}

const HAS_DIALOG = "dialog" as const;

const ROW_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green";

/** The pattern, then its time. */
function routineWhen(routine: Routine, t: Translate): string {
  return `${routinePattern(routine.recurrence, t)} - ${timeSpan(routine)}`;
}

function ScheduleRoutineRow({
  routine,
  onRemove,
  member,
  onOpen,
  opening,
}: {
  routine: Routine;
  onRemove: () => void;
  member: { id: string; initials: string; name: string } | null;
  onOpen?: () => void;
  opening: boolean;
}) {
  const t = useT();
  // Stopping a routine ends it for good, so it asks first.
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onOpen ? () => !opening && onOpen() : () => setConfirming((c) => !c)}
        {...(onOpen
          ? { "aria-haspopup": HAS_DIALOG, "aria-busy": opening }
          : { "aria-expanded": confirming })}
        aria-label={
          onOpen
            ? t("tasks.editRoutineLabel", { title: routine.title })
            : t("tasks.routineRowLabel", { title: routine.title })
        }
        className={`flex min-h-11 w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-background active:bg-grey-chip/60 ${ROW_FOCUS}`}
      >
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-sage-tint text-header-green"
        >
          <Repeat className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-item font-bold text-foreground">
            {routine.title}
          </span>
          <span className="block break-words text-body text-muted-ink">
            {routineWhen(routine, t)}
          </span>
        </span>
        {member ? (
          <Avatar size="md" initials={member.initials} colorKey={member.id} label={member.name} />
        ) : (
          <span className="shrink-0 rounded-full border border-dashed border-ring-track px-2.5 py-1 text-chip font-bold text-muted-ink">
            {t("tasks.unassigned")}
          </span>
        )}
        <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
      </button>
      {onOpen && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={t("tasks.routineRowLabel", { title: routine.title })}
          aria-expanded={confirming}
          onClick={() => setConfirming((c) => !c)}
          className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:right-12 focus-visible:top-2 focus-visible:z-10"
        >
          {t("tasks.stopRepeating")}
        </Button>
      )}
      {routine.note && (
        <div className="mx-3 mb-2 break-words rounded-field bg-apricot-tint px-2.5 py-1.5 text-body text-apricot-deep">
          <span className="mr-1 font-semibold">{t("tasks.houseStandard")}</span>
          {routine.note}
        </div>
      )}
      {confirming && (
        <div className="flex flex-wrap items-center gap-2 px-3 pb-3 text-body text-foreground">
          {richText(t("tasks.stopRepeating2"), {
            button: (
              <Button
                size="sm"
                variant="destructive"
                onClick={() => {
                  setConfirming(false);
                  onRemove();
                }}
              >
                {t("tasks.stop")}
              </Button>
            ),
            button2: (
              <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
                {t("tasks.keep")}
              </Button>
            ),
          })}
        </div>
      )}
    </div>
  );
}
