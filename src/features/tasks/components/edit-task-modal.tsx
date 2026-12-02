import { currentT } from "@/lib/i18n/current-t";
import { Ban, Camera, CheckCircle2, RotateCcw, X } from "lucide-react";
import { useState } from "react";

import { Modal, ModalBody } from "@/components/shared/modal";
import { AlertStrip } from "@/components/shared/alert-strip";
import { Field } from "@/components/shared/field";
import { LearnMore } from "@/components/shared/help-tip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { HelperPicker } from "@/features/teams/components/helper-picker";
import { TripFields } from "@/features/sharing/components/trip-fields";
import type { PlaceRef } from "@/features/sharing/sharing.types";
import { SavePhotoButton } from "@/components/shared/save-photo-button";
import { TASK_PHOTO_DAYS } from "@/lib/evidence-photo";
import type { Helper } from "@/features/people/people.types";
import type { HelperSchedule } from "@/features/shifts/shift.types";
import { isMinuteInShift } from "@/features/shifts/shift.utils";
import { approvedTimeOffAt, type TimeOff } from "@/features/shifts/time-off";
import { useBusyElsewhere } from "@/features/sharing/hooks/use-busy-elsewhere";
import { slotTime } from "@/features/sharing/sharing.utils";
import {
  combineDateAndTime,
  displayTimeTo24h,
  householdNow,
  householdTimeZone,
  isoToISODate,
  fmtHM12,
  parseHM,
  parseISODate,
  toISODate,
  WEEKDAYS,
  weekdayOf,
  type Weekday,
} from "@/lib/time";

import type { Recurrence, Task } from "../task.types";
import { encodeRecurrence, recurrenceLabel, taskFormErrors } from "../task.utils";
import { DurationField } from "./duration-field";
import { FIELD_CLASS, RepeatPicker } from "./task-form-parts";
import { TaskUpdates } from "./task-updates";
import { useIntlLocale, useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

export type TaskEdit = {
  title: string;
  note?: string;
  scheduledStartIso: string;
  /** null = Unassigned. */
  helperId: string | null;
  /** A trip's ends; null clears one. */
  from?: PlaceRef | null;
  to?: PlaceRef | null;
  /** How long; null clears it. Only sent when it changed. */
  durationMinutes?: number | null;
  /** A routine's pattern. Only sent when it changed. */
  recurrence?: Exclude<Recurrence, "none">;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Edit a task's what, when and who. A task can be left Unassigned and given
 * to someone later (supabase/add-unassigned-tasks.sql); assigning it is what
 * puts it on her phone. The out-of-shift warning follows whoever is picked.
 */
export function EditTaskModal({
  task,
  helpers,
  scheduleFor,
  timeOff = [],
  token,
  myUserId = null,
  onClose,
  onSave,
  onCancelTask,
  onRestore,
  onStopRepeating,
  editPattern = false,
  saving = false,
  error = null,
}: {
  task: Task;
  /** Who it can go to: the household's current helpers. */
  helpers: Helper[];
  scheduleFor: (helperId: string) => HelperSchedule | undefined;
  /** Approved time off warns like an out-of-shift time does (KNOWN_GAPS O19). */
  timeOff?: TimeOff[];
  /** For the task's updates thread; without a token it isn't shown. */
  token?: string | null;
  myUserId?: string | null;
  onClose: () => void;
  onSave: (edit: TaskEdit) => void;
  /** Cancel it: it stays on the Schedule, struck through. Absent where it can't be (started or done). */
  onCancelTask?: () => void;
  /** For a cancelled task: back on the board as To-do. */
  onRestore?: () => void;
  /** For a repeating task: no more after the ones already there (KNOWN_GAPS O43). */
  onStopRepeating?: () => void;
  /**
   * Editing a routine's newest task (Schedule -> Routines): the day stays as it
   * is and the weekday pattern can be changed. The days after this one are made
   * from this task, so saving it changes them.
   */
  editPattern?: boolean;
  /** A save is in flight: Save is held so a second tap can't send it twice. */
  saving?: boolean;
  /** Why the last save failed; shown above the buttons. */
  error?: string | null;
}) {
  const t = useT();
  const intl = useIntlLocale();
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [confirmingStop, setConfirmingStop] = useState(false);
  const repeats = recurrenceLabel(task.recurrence);
  const cancelled = task.status === "cancelled";
  // Finished: the record of what she did, to read, not to change (client
  // feedback, 2026-10-02). Updates stay open; it's a conversation.
  const locked = task.status === "done";
  const canCancel = !!onCancelTask && (task.status === "todo" || task.status === "blocked");
  const [helperId, setHelperId] = useState<string | null>(task.helperId);
  const [trip, setTrip] = useState<{ from?: PlaceRef; to?: PlaceRef }>({
    from: task.from,
    to: task.to,
  });
  const assignee = helpers.find((h) => h.id === helperId);
  const helperName = assignee?.short ?? "your helper";
  const schedule = helperId ? scheduleFor(helperId) : undefined;
  const [title, setTitle] = useState(task.title);
  const [note, setNote] = useState(task.note ?? "");
  const [date, setDate] = useState(() =>
    task.scheduledStart ? isoToISODate(task.scheduledStart) : toISODate(householdNow()),
  );
  const [time, setTime] = useState(() => displayTimeTo24h(task.time));
  const [duration, setDuration] = useState<number | null>(task.durationMinutes ?? null);
  const [repeatKind, setRepeatKind] = useState<"daily" | "weekdays">(
    Array.isArray(task.recurrence) ? "weekdays" : "daily",
  );
  const [days, setDays] = useState<Weekday[]>(
    Array.isArray(task.recurrence) ? task.recurrence : [],
  );
  const noDays = editPattern && repeatKind === "weekdays" && days.length === 0;
  const pattern: Exclude<Recurrence, "none"> =
    repeatKind === "daily" ? "daily" : WEEKDAYS.filter((d) => days.includes(d));
  const patternChanged =
    editPattern &&
    JSON.stringify(encodeRecurrence(pattern)) !== JSON.stringify(encodeRecurrence(task.recurrence));

  // Editing never bypasses her boundaries silently: say so when the new time
  // lands outside her shift, on a break, or on her rest day.
  const outsideShift =
    schedule && date && time
      ? !isMinuteInShift(parseHM(time), weekdayOf(parseISODate(date)), schedule)
      : false;
  // Booked at another of the family's houses around then (O41).
  const elsewhere = useBusyElsewhere().busyOverlap(
    helperId ?? "",
    date,
    time ? parseHM(time) : -1,
    duration,
  );
  const inTimeOff =
    !!helperId && !!date && !!time && !!approvedTimeOffAt(timeOff, helperId, date, parseHM(time));

  // Errors show once Save is pressed, then follow the typing.
  const [tried, setTried] = useState(false);
  const errors = tried ? taskFormErrors({ title, date, time }) : {};
  const submit = () => {
    setTried(true);
    if (Object.keys(taskFormErrors({ title, date, time })).length > 0 || noDays) return;
    onSave({
      title: title.trim(),
      note: note.trim() || undefined,
      scheduledStartIso: combineDateAndTime(date, fmtHM12(time)),
      helperId,
      ...(duration !== (task.durationMinutes ?? null) ? { durationMinutes: duration } : {}),
      ...(patternChanged ? { recurrence: pattern } : {}),
      // Only sent when it changed: a plain task saves as before.
      ...(trip.from !== task.from || trip.to !== task.to
        ? { from: trip.from ?? null, to: trip.to ?? null }
        : {}),
    });
  };

  return (
    <Modal onClose={onClose} scroll="body">
      <div className="flex items-start justify-between gap-2 lg:items-center">
        <h3 className="min-w-0 break-words text-card-title font-semibold text-foreground">
          {cancelled
            ? t("tasks.cancelledTask")
            : task.status === "done"
              ? t("tasks.doneTask")
              : editPattern
                ? t("tasks.editRoutine")
                : t("tasks.editTask")}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label={t("tasks.close")}
          className="-mr-2 -mt-2 shrink-0 lg:-mb-2"
        >
          <X />
        </Button>
      </div>
      <ModalBody>
        {task.status === "done" && (
          // What finishing it left behind: when, by whom, and her photo (client
          // feedback 2026-10-02: a task finished with a photo showed neither).
          <div className="mt-3 rounded-field bg-sage-tint px-3 py-2.5 text-body text-foreground">
            <p className="flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="size-4 shrink-0 text-header-green" />
              {(() => {
                const by = helpers.find((h) => h.id === task.helperId)?.short;
                return by ? t("tasks.doneBy", { name: by }) : t("tasks.doneLabel");
              })()}
              {task.finishedAt
                ? ` · ${new Date(task.finishedAt).toLocaleString(intl, {
                    timeZone: householdTimeZone(),
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}`
                : ""}
            </p>
            {task.photo ? (
              <>
                <a
                  href={task.photo}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 block overflow-hidden rounded-field focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
                  aria-label={currentT()("tasks.openPhoto")}
                >
                  <img
                    src={task.photo}
                    alt={t("tasks.photoFromFinishingThisTask")}
                    className="max-h-64 w-full object-cover"
                  />
                </a>
                {/* Photos are deleted after a while (KNOWN_GAPS.md O28); what
                  the task was, who did it and when stay. A palengke run's
                  photo is its receipt, kept as long as receipts are. */}
                <p className="mt-1.5 flex items-center justify-between gap-2 text-small text-muted-ink">
                  <span>
                    {task.photo.includes("/receipts/")
                      ? t("tasks.photosKept2Months")
                      : t("tasks.photosKeptDays", { days: TASK_PHOTO_DAYS })}
                  </span>
                  <SavePhotoButton
                    photoUrl={task.photo}
                    kind="task"
                    when={task.finishedAt}
                    label={task.title}
                    className="shrink-0"
                  />
                </p>
              </>
            ) : (
              <p className="mt-1 flex items-center gap-1.5 text-small text-muted-ink">
                <Camera className="size-3.5 shrink-0" />
                {task.finishedAt && Date.now() - task.finishedAt > TASK_PHOTO_DAYS * DAY_MS
                  ? t("tasks.noPhotoNow", { days: TASK_PHOTO_DAYS })
                  : t("tasks.noPhotoWithThis")}
              </p>
            )}
          </div>
        )}
        {cancelled && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-field bg-grey-chip px-3 py-2 text-body text-foreground">
            <span className="min-w-0">
              {t("tasks.cancelledLine", {
                by: task.cancelledBy ? t("tasks.cancelledBy", { name: task.cancelledBy }) : "",
                on: task.cancelledAt
                  ? t("tasks.cancelledOn", {
                      date: new Date(task.cancelledAt).toLocaleDateString(intl, {
                        month: "short",
                        day: "numeric",
                      }),
                    })
                  : "",
              })}
            </span>
            {onRestore && (
              <Button type="button" size="sm" onClick={onRestore}>
                <RotateCcw /> {t("tasks.restore")}
              </Button>
            )}
          </div>
        )}
        {repeats && (
          <div className="mt-3 rounded-field bg-grey-chip px-3 py-2 text-body text-foreground">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">
                {task.recurrence === "daily"
                  ? t("tasks.repeatsEveryDay")
                  : t("tasks.repeatsOn", { days: repeats })}
              </span>
              {onStopRepeating &&
                (confirmingStop ? (
                  <span className="inline-flex flex-wrap items-center gap-2 text-body">
                    {richText(t("tasks.noMoreAfterThisOne"), {
                      button: (
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          onClick={onStopRepeating}
                        >
                          {t("tasks.stopRepeating")}
                        </Button>
                      ),
                      button2: (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setConfirmingStop(false)}
                        >
                          {t("tasks.keep")}
                        </Button>
                      ),
                    })}
                  </span>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmingStop(true)}
                  >
                    {t("tasks.stopRepeating")}
                  </Button>
                ))}
            </div>
            <LearnMore
              linkLabel={t("tasks.learnMore")}
              body={`${t("tasks.eachNextDayCopies")}${canCancel ? t("tasks.cancelSkipsThisDay") : ""}`.trim()}
            />
          </div>
        )}
        {locked ? (
          <dl className="mt-4 divide-y divide-neutral-tint text-body">
            {[
              [t("tasks.termTitle"), task.title],
              [
                t("tasks.termAssignedTo"),
                assignee ? `${assignee.short} · ${assignee.station}` : t("tasks.unassigned"),
              ],
              [
                t("tasks.termWhen"),
                `${parseISODate(date).toLocaleDateString(intl, { weekday: "short", month: "short", day: "numeric" })} · ${task.time}`,
              ],
              ...(task.note ? [[t("tasks.termHouseNote"), task.note]] : []),
            ].map(([term, value]) => (
              <div key={term} className="flex items-baseline justify-between gap-4 py-2">
                <dt className="shrink-0 text-muted-ink">{term}</dt>
                <dd className="min-w-0 break-words text-right font-semibold text-foreground">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <div className="mt-4 space-y-3">
            <Field label={t("tasks.title")} error={errors.title}>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                aria-invalid={!!errors.title}
              />
            </Field>
            <Field label={t("tasks.assignedTo")}>
              <HelperPicker
                helpers={helpers}
                value={helperId ?? ""}
                onChange={(v) => setHelperId(v || null)}
                ariaLabel={currentT()("tasks.assignedTo")}
                before={[{ value: "", label: currentT()("tasks.unassignedLater") }]}
                describe={(h) => `${h.short} · ${h.station}`}
                className={FIELD_CLASS}
              />
            </Field>
            <TripFields
              from={trip.from}
              to={trip.to}
              onChange={(from, to) => setTrip({ from, to })}
            />
            {helperId === null && (
              <LearnMore linkLabel={t("tasks.learnMore")} body={t("tasks.staysOnYourBoardOnly")} />
            )}
            <div className={editPattern ? "" : "grid grid-cols-2 gap-3"}>
              {!editPattern && (
                <Field label={t("tasks.date")} error={errors.date}>
                  <Input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    aria-invalid={!!errors.date}
                  />
                </Field>
              )}
              <Field label={t("tasks.time")} error={errors.time}>
                <Input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  aria-invalid={!!errors.time}
                />
              </Field>
            </div>
            {editPattern && (
              <Field
                label={t("tasks.repeat")}
                error={tried && noDays ? t("tasks.pickDay") : undefined}
              >
                <RepeatPicker
                  options={[
                    { key: "daily", label: t("tasks.repeatDaily") },
                    { key: "weekdays", label: t("tasks.repeatWeekdays") },
                  ]}
                  value={repeatKind}
                  onChange={setRepeatKind}
                  weekdaysKey="weekdays"
                  days={days}
                  onToggleDay={(d) =>
                    setDays((prev) =>
                      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d],
                    )
                  }
                />
              </Field>
            )}
            <DurationField value={duration} onChange={setDuration} className={FIELD_CLASS} />
            {(inTimeOff || outsideShift) && (
              <AlertStrip>
                {inTimeOff
                  ? t("tasks.inApprovedTimeOff", { name: helperName })
                  : t("tasks.outsideShift", { name: helperName })}{" "}
                {t("tasks.countsAsAfterHours")}
              </AlertStrip>
            )}
            {elsewhere && (
              <AlertStrip>
                {richText(t("tasks.isAt"), {
                  el1: null,
                  helperName: helperName,
                  householdName: elsewhere.householdName,
                  value: slotTime(elsewhere),
                })}
              </AlertStrip>
            )}
            <Field label={t("tasks.houseStandardNoteOptional")}>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                className="resize-none"
              />
            </Field>
          </div>
        )}
        {token && (
          <div className="mt-5 border-t border-neutral-tint pt-4">
            <TaskUpdates token={token} ticketId={task.id} myUserId={myUserId} />
          </div>
        )}
      </ModalBody>
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-field bg-rose-chip px-3 py-2 text-body text-rose-ink"
        >
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        {canCancel &&
          (confirmingCancel ? (
            <span className="mr-auto inline-flex flex-wrap items-center gap-2 text-body text-foreground">
              {richText(t("tasks.cancelThisTask"), {
                button: (
                  <Button type="button" size="sm" variant="destructive" onClick={onCancelTask}>
                    {t("tasks.yesCancelIt")}
                  </Button>
                ),
                button2: (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmingCancel(false)}
                  >
                    {t("tasks.keepIt")}
                  </Button>
                ),
              })}
            </span>
          ) : (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirmingCancel(true)}
              className="mr-auto text-rose-ink hover:bg-rose-chip"
            >
              <Ban /> {t("tasks.cancelTask")}
            </Button>
          ))}
        <Button type="button" variant="outline" onClick={onClose}>
          {t("tasks.close")}
        </Button>
        {!locked && (
          <Button type="button" onClick={submit} disabled={saving} aria-busy={saving}>
            {t("tasks.save")}
          </Button>
        )}
      </div>
    </Modal>
  );
}
