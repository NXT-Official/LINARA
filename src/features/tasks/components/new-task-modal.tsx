import { currentT } from "@/lib/i18n/current-t";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { X } from "lucide-react";
import { useRef, useState } from "react";

import { Modal, ModalBody, modalFormClass } from "@/components/shared/modal";
import { AlertStrip } from "@/components/shared/alert-strip";
import { Field } from "@/components/shared/field";
import { HelpTip } from "@/components/shared/help-tip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { HelperPicker } from "@/features/teams/components/helper-picker";
import { TripFields } from "@/features/sharing/components/trip-fields";
import type { PlaceRef } from "@/features/sharing/sharing.types";
import type { Helper } from "@/features/people/people.types";
import type { HelperSchedule } from "@/features/shifts/shift.types";
import { isMinuteInShift } from "@/features/shifts/shift.utils";
import { approvedTimeOffAt, type TimeOff } from "@/features/shifts/time-off";
import { useBusyElsewhere } from "@/features/sharing/hooks/use-busy-elsewhere";
import { slotTime } from "@/features/sharing/sharing.utils";
import {
  WEEKDAYS,
  householdNow,
  parseHM,
  parseISODate,
  toISODate,
  weekdayOf,
  type Weekday,
} from "@/lib/time";

import type { Recurrence, Task } from "../task.types";
import { firstDayFrom } from "../routine.utils";
import { defaultTaskTime, taskFormErrors } from "../task.utils";
import { DurationField } from "./duration-field";
import { FIELD_CLASS, RepeatPicker } from "./task-form-parts";
import { useIntlLocale, useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

export function NewTaskModal({
  activeHelpers,
  onClose,
  onAdd,
  isRemote = false,
  defaultDate,
  defaultHelperId,
  scheduleFor,
  timeOff = [],
}: {
  activeHelpers: Helper[];
  onClose: () => void;
  /** Resolves false when it wasn't saved: the form then stays open with what was typed. */
  onAdd: (
    t: Omit<Task, "id" | "status" | "station">,
    opts?: { sendLive?: boolean },
  ) => void | boolean | Promise<boolean | void>;
  isRemote?: boolean;
  /** YYYY-MM-DD the form opens on: the board's day, or the planner day tapped. */
  defaultDate: string;
  /** Who the form opens on: the planner row tapped ("" = Unassigned). Else the first helper. */
  defaultHelperId?: string;
  /** For the out-of-shift warning; without it there is none. */
  scheduleFor?: (helperId: string) => HelperSchedule | undefined;
  /** Approved time off warns like an out-of-shift time does (KNOWN_GAPS O19). */
  timeOff?: TimeOff[];
}) {
  const t = useT();
  const intlLocale = useIntlLocale();
  const [title, setTitle] = useState("");
  // "" = Unassigned: a task can wait on the board until someone is picked.
  const [helperId, setHelperId] = useState(defaultHelperId ?? activeHelpers[0]?.id ?? "");
  const [date, setDate] = useState(defaultDate);
  // Follows the person and day until a time is picked (defaultTaskTime).
  const [pickedTime, setPickedTime] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [repeatKind, setRepeatKind] = useState<"none" | "daily" | "weekdays">("none");
  const [days, setDays] = useState<Weekday[]>([]);
  const [sendLive, setSendLive] = useState(false);
  const [trip, setTrip] = useState<{ from?: PlaceRef; to?: PlaceRef }>({});
  // Errors show once Save is pressed, then follow the typing.
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // A ref, not state: a second tap in the same frame must see the first.
  const busy = useRef(false);

  const recurrence: Recurrence =
    repeatKind === "daily"
      ? "daily"
      : repeatKind === "weekdays" && days.length > 0
        ? WEEKDAYS.filter((d) => days.includes(d)) // keep canonical order
        : "none";
  const noDays = repeatKind === "weekdays" && days.length === 0;
  // The first task goes on a day it repeats on, never on an unchosen one.
  const startDate = date && recurrence !== "none" ? firstDayFrom(recurrence, date) : date;

  // Planning never bypasses her boundaries silently, same as Edit.
  const schedule = helperId ? scheduleFor?.(helperId) : undefined;
  const now = householdNow();
  const todayIso = toISODate(now);
  const time =
    pickedTime ??
    defaultTaskTime(startDate, todayIso, now.getHours() * 60 + now.getMinutes(), schedule);
  const errors = tried ? taskFormErrors({ title, date, time, note }) : {};
  const assignee = activeHelpers.find((h) => h.id === helperId);
  const outsideShift =
    schedule && startDate && time
      ? !isMinuteInShift(parseHM(time), weekdayOf(parseISODate(startDate)), schedule)
      : false;
  // Booked at another of the family's houses around then (O41).
  const elsewhere = useBusyElsewhere().busyOverlap(
    helperId,
    startDate,
    time ? parseHM(time) : -1,
    duration,
  );
  const inTimeOff =
    !!helperId &&
    !!startDate &&
    !!time &&
    !!approvedTimeOffAt(timeOff, helperId, startDate, parseHM(time));

  const toggleDay = (d: Weekday) => {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  };

  const submit = async () => {
    if (busy.current) return;
    setTried(true);
    if (Object.keys(taskFormErrors({ title, date, time, note })).length > 0 || noDays) return;
    const [h, m] = time.split(":").map(Number);
    const suffix = h >= 12 ? "PM" : "AM";
    const hr = ((h + 11) % 12) + 1;
    busy.current = true;
    setSaving(true);
    setSaveFailed(false);
    try {
      const saved = await onAdd(
        {
          title: title.trim(),
          helperId: helperId || null,
          time: `${hr}:${String(m).padStart(2, "0")} ${suffix}`,
          note: note.trim() || undefined,
          recurrence,
          scheduledDate: startDate,
          durationMinutes: duration ?? undefined,
          from: trip.from,
          to: trip.to,
        },
        { sendLive: isRemote ? sendLive : undefined },
      );
      setSaveFailed(saved === false);
    } catch (err) {
      console.error("[NewTaskModal] Failed to add the task:", err);
      setSaveFailed(true);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const heading = isRemote ? t("tasks.suggestATask") : t("tasks.newTask");

  return (
    <Modal onClose={onClose} scroll="body">
      <div className="flex items-start justify-between gap-2 lg:items-center">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="text-card-title font-semibold text-foreground">{heading}</h3>
          {isRemote && (
            <HelpTip
              title={heading}
              body={t("tasks.fromAfarYouCanPropose")}
              label={t("tasks.aboutSection", { title: heading })}
            />
          )}
        </div>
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
      <form
        className={modalFormClass}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <ModalBody>
          <div className="mt-4 space-y-3">
            <Field label={t("tasks.title")} error={errors.title}>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("tasks.eGFoldLaundry")}
                aria-invalid={!!errors.title}
              />
            </Field>
            <Field label={t("tasks.assignTo")}>
              <HelperPicker
                helpers={activeHelpers}
                value={helperId}
                onChange={setHelperId}
                ariaLabel={currentT()("tasks.assignTo")}
                before={[{ value: "", label: currentT()("tasks.unassignedLater") }]}
                className={FIELD_CLASS}
              />
            </Field>
            <TripFields
              from={trip.from}
              to={trip.to}
              onChange={(from, to) => setTrip({ from, to })}
            />
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("tasks.date")} error={errors.date}>
                <Input
                  type="date"
                  value={date}
                  min={todayIso < defaultDate ? todayIso : defaultDate}
                  onChange={(e) => setDate(e.target.value)}
                  aria-invalid={!!errors.date}
                />
              </Field>
              <Field label={t("tasks.time")} error={errors.time}>
                <Input
                  type="time"
                  value={time}
                  onChange={(e) => setPickedTime(e.target.value)}
                  aria-invalid={!!errors.time}
                />
              </Field>
            </div>
            <DurationField value={duration} onChange={setDuration} className={FIELD_CLASS} />
            {(inTimeOff || outsideShift) && (
              <AlertStrip>
                {inTimeOff
                  ? t("tasks.inApprovedTimeOff", { name: assignee?.short ?? t("tasks.theHelper") })
                  : t("tasks.outsideShift", { name: assignee?.short ?? t("tasks.theHelper") })}{" "}
                {HR_SECTION_ENABLED && t("tasks.countsAsAfterHours")}
              </AlertStrip>
            )}
            {elsewhere && (
              <AlertStrip>
                {t("tasks.isAtElsewhere", {
                  name: assignee?.short ?? t("tasks.theHelperCap"),
                  place: elsewhere.householdName,
                  time: slotTime(elsewhere),
                })}
              </AlertStrip>
            )}
            <Field label={t("tasks.houseStandardNoteOptional")} error={errors.note}>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder={t("tasks.eGWarmWaterOnly")}
                aria-invalid={!!errors.note}
                className="resize-none"
              />
            </Field>
            <Field
              label={t("tasks.repeat")}
              error={tried && noDays ? t("tasks.pickDay") : undefined}
            >
              <RepeatPicker
                options={[
                  { key: "none", label: t("tasks.repeatNone") },
                  { key: "daily", label: t("tasks.repeatDaily") },
                  { key: "weekdays", label: t("tasks.repeatWeekdays") },
                ]}
                value={repeatKind}
                onChange={setRepeatKind}
                weekdaysKey="weekdays"
                days={days}
                onToggleDay={toggleDay}
              />
            </Field>
            {startDate !== date && (
              <p role="status" className="text-small text-muted-ink">
                {t("tasks.repeatFirstDay", {
                  day: parseISODate(startDate).toLocaleDateString(intlLocale, {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  }),
                })}
              </p>
            )}
          </div>
          {isRemote && (
            <label className="mt-4 flex min-h-11 cursor-pointer items-start gap-2.5 rounded-field bg-background p-3">
              <input
                type="checkbox"
                checked={sendLive}
                onChange={(e) => setSendLive(e.target.checked)}
                className="mt-0.5 size-4 accent-header-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
              />
              <span className="text-small text-muted-ink">
                {richText(t("tasks.straightToTheHelperIf"), {
                  span: (
                    <span className="font-semibold text-foreground">
                      {t("tasks.sendLiveUrgent")}
                    </span>
                  ),
                })}
              </span>
            </label>
          )}
        </ModalBody>
        {saveFailed && (
          <p role="alert" className="mt-3 text-small font-semibold text-destructive">
            {t("tasks.hindiNaSaveAngBagong")}
          </p>
        )}
        <div className="mt-5 flex items-center justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("tasks.cancel")}
          </Button>
          <Button type="submit" disabled={saving}>
            {isRemote
              ? sendLive
                ? t("tasks.sendLive")
                : t("tasks.sendToOnSite")
              : startDate === todayIso
                ? t("tasks.addToBoard")
                : t("tasks.addToSchedule")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
