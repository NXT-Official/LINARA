import { CalendarPlus, CalendarDays, ChevronRight, Loader2, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/shared/empty-state";
import { Fab, FAB_CLEARANCE } from "@/components/shared/fab";
import { HelpTip } from "@/components/shared/help-tip";
import { PageActions } from "@/components/shared/screen-header";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { Helper } from "@/features/people/people.types";
import { findHelper } from "@/features/people/people.utils";
import type { Task } from "@/features/tasks/task.types";
import {
  formatAppointmentDate,
  formatDisplayTime,
  householdDayStamp,
  parseISODate,
  parseTimeToMinutes,
  toHouseholdClock,
  toISODate,
  shownTime,
} from "@/lib/time";
import { AI_ENABLED } from "@/lib/ai";
import { parseSchedulerFn } from "../appointment.actions";
import type { PrepDraft } from "../appointment.types";

import type { Appointment } from "../appointment.types";
import type { AppointmentStore } from "../hooks/use-appointments";
import { EditAppointmentModal } from "./edit-appointment-modal";
import { NewAppointmentModal } from "./new-appointment-modal";
import { dateLocale } from "@/lib/i18n/date-locale";
import { useListText, useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/** Upcoming fixed events, each with the prep tasks it schedules. */
export function AppointmentsSection({
  appointments,
  tasks,
  simDate,
  helpers,
  activeHelpers,
  token,
}: {
  appointments: AppointmentStore;
  tasks: Task[];
  simDate: Date;
  helpers: Helper[];
  activeHelpers: Helper[];
  /** The manager's session token, for the AI scheduler (LM-A6). */
  token: string | null;
}) {
  const t = useT();
  const isDesktop = useIsDesktop();
  const listText = useListText();
  const {
    appointments: all,
    add: onAdd,
    remove: onRemove,
    update: onUpdate,
    setLocation: onSetLocation,
    locationSupported,
  } = appointments;
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [prompt, setPrompt] = useState("");
  const [isScheduling, setIsScheduling] = useState(false);

  const handleAISchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;

    setIsScheduling(true);
    try {
      const result = await parseSchedulerFn({
        data: {
          token: token ?? "",
          prompt: prompt.trim(),
          // The board's day with the household's offset, so the parser reads
          // the right date wherever this server or device runs (O9).
          simDate: householdDayStamp(simDate),
        },
      });

      if (result) {
        const dt = toHouseholdClock(result.appointment.scheduledTime);
        const dateIso = toISODate(dt);
        const timeDisplay = formatDisplayTime(dt.getHours() * 60 + dt.getMinutes());

        const preps: PrepDraft[] = result.prepTasks.map((p) => {
          const helper = activeHelpers.find(
            (h) => h.station.toLowerCase() === p.station.toLowerCase(),
          );
          return {
            title: p.title,
            leadMinutes: -p.offsetMinutes, // mathematically maps offset to leadMinutes (e.g. -720 -> 720, 60 -> -60)
            helperId: helper?.id ?? activeHelpers[0]?.id ?? "",
          };
        });

        onAdd(
          {
            title: result.appointment.title,
            date: dateIso,
            time: timeDisplay,
          },
          preps,
        );

        setPrompt("");
        toast.success(t("appointments.successfullyScheduledAppointmentAndAll"));
      }
    } catch (err) {
      console.error(err);
      toast.error(t("appointments.failedToParseAndSchedule"));
    } finally {
      setIsScheduling(false);
    }
  };

  const todayIso = toISODate(simDate);
  const prepsOf = (appointmentId: string) =>
    tasks
      .filter((t) => t.appointmentId === appointmentId)
      .sort(
        (x, y) =>
          (x.scheduledDate ?? "").localeCompare(y.scheduledDate ?? "") ||
          parseTimeToMinutes(x.time) - parseTimeToMinutes(y.time),
      );
  const upcoming = [...all]
    .filter((a) => a.date >= todayIso)
    .sort((a, b) =>
      a.date === b.date
        ? parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time)
        : a.date < b.date
          ? -1
          : 1,
    );

  // Nothing to list, on desktop: one column like Shifts (heading, then a full-width
  // card), not a title on the left with the empty card pushed to the right. The phone
  // keeps its small card.
  const emptyOnDesktop = isDesktop && upcoming.length === 0;

  return (
    // One column: the heading row (Add new at its right on desktop), the AI form, then the
    // upcoming events. The phone stacks the same pieces.
    <div className={`flex min-w-0 flex-col gap-3 pt-3 ${FAB_CLEARANCE} lg:gap-4 lg:pt-0`}>
      <div className="flex items-center justify-between gap-3 lg:min-h-11">
        <h2 className="flex min-w-0 items-center gap-2 px-1 text-date-line font-bold leading-[1.1] tracking-[-0.02em] text-foreground">
          <span className="min-w-0 truncate">{t("appointments.eventsHeading")}</span>
          <HelpTip
            title={t("appointments.eventsHeading")}
            body={richText(t("appointments.eventsTip"), {
              word: <strong>{t("appointments.eventsTipWord")}</strong>,
            })}
            label={t("appointments.aboutAppointments")}
          />
        </h2>
        {!emptyOnDesktop && <PageActions />}
      </div>

      {AI_ENABLED && (
        <Card>
          <form onSubmit={handleAISchedule} className="flex gap-2">
            <Input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={isScheduling}
              placeholder={t("appointments.eGFlightOnFriday")}
              aria-label={t("appointments.schedule")}
              className="min-w-0 flex-1"
            />
            <Button type="submit" variant="apricot" disabled={isScheduling || !prompt.trim()}>
              {isScheduling ? (
                <>
                  <Loader2 className="animate-spin motion-reduce:animate-none" />
                  {t("appointments.scheduling")}
                </>
              ) : (
                <>
                  <CalendarPlus />
                  {t("appointments.schedule")}
                </>
              )}
            </Button>
          </form>
        </Card>
      )}

      {!emptyOnDesktop && (
        <p className="px-1 text-small font-bold uppercase leading-snug tracking-wider text-faint">
          {t("appointments.eventsUpcoming")}
        </p>
      )}

      {emptyOnDesktop ? (
        <EmptyState
          className="lg:min-h-[26rem] lg:justify-center"
          icon={<CalendarDays />}
          heading={richText(t("appointments.eventsEmptyHeading"), {
            word: <span className="text-accent-word">{t("appointments.eventsEmptyWord")}</span>,
          })}
          body={<span className="block text-balance">{t("appointments.eventsEmptyBody")}</span>}
          action={
            <Button onClick={() => setOpen(true)}>
              <Plus />
              {t("appointments.eventsAddNew")}
            </Button>
          }
        />
      ) : upcoming.length === 0 ? (
        <Card>
          <p className="py-3 text-center text-body text-muted-ink">
            {t("appointments.noUpcomingAppointmentsAddOne")}
          </p>
        </Card>
      ) : (
        <ul className="overflow-hidden rounded-card border border-neutral-tint bg-card shadow-soft lg:grid lg:grid-cols-3 lg:gap-4 lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent lg:shadow-none">
          {upcoming.map((a) => {
            const preps = prepsOf(a.id);
            const day = parseISODate(a.date);
            const names = [
              ...new Set(
                preps.map((p) => (p.helperId ? findHelper(p.helperId, helpers).short : "")),
              ),
            ].map((n) => n || t("tasks.unassigned"));
            return (
              <li
                key={a.id}
                className="border-b border-neutral-tint last:border-b-0 lg:overflow-hidden lg:rounded-card lg:border lg:bg-card lg:shadow-soft lg:last:border-b"
              >
                <button
                  type="button"
                  onClick={() => setEditing(a)}
                  className="flex min-h-11 w-full items-center gap-3 px-3 py-3 text-left outline-none transition-colors hover:bg-background active:bg-grey-chip/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green lg:h-full lg:gap-4 lg:px-5 lg:py-5"
                >
                  <span
                    aria-hidden
                    className="flex h-12 w-11 shrink-0 flex-col items-center justify-center rounded-[10px] bg-apricot-tint text-apricot-deep lg:h-14 lg:w-[3.375rem] lg:rounded-[12px]"
                  >
                    <span className="text-chip font-bold uppercase leading-none">
                      {day.toLocaleDateString(dateLocale(), { month: "short" })}
                    </span>
                    <span className="mt-0.5 text-date-line font-bold leading-none tabular-nums">
                      {day.getDate()}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-card-title font-bold text-foreground">
                      {a.title}
                    </span>
                    <span className="block break-words text-body text-muted-ink">
                      {a.location
                        ? t("appointments.eventWhenWhere", {
                            day:
                              a.date === todayIso
                                ? t("tasks.today")
                                : formatAppointmentDate(a.date),
                            time: shownTime(a.time),
                            place: a.location,
                          })
                        : `${a.date === todayIso ? t("tasks.today") : formatAppointmentDate(a.date)} · ${shownTime(a.time)}`}
                    </span>
                    {preps.length > 0 && (
                      <span className="mt-1.5 inline-block max-w-full break-words rounded-field bg-sage-tint/60 px-2.5 py-1 text-body text-header-green">
                        {t("appointments.eventsPrepSummary", {
                          count: preps.length,
                          names: listText(names),
                        })}
                      </span>
                    )}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {!emptyOnDesktop && <Fab onClick={() => setOpen(true)}>{t("appointments.eventsAddNew")}</Fab>}

      {open && (
        <NewAppointmentModal
          activeHelpers={activeHelpers}
          onClose={() => setOpen(false)}
          onAdd={onAdd}
          onSetLocation={onSetLocation}
          locationSupported={locationSupported}
          defaultDate={toISODate(simDate)}
        />
      )}
      {editing && (
        <EditAppointmentModal
          appointment={editing}
          preps={prepsOf(editing.id).map((p) => {
            const helper = findHelper(p.helperId, helpers);
            return {
              id: p.id,
              title: p.title,
              meta: `${formatAppointmentDate(p.scheduledDate ?? editing.date)} · ${shownTime(p.time)} · ${helper.short} · ${p.station}`,
              helperId: p.helperId,
              initials: helper.initials,
            };
          })}
          onClose={() => setEditing(null)}
          onRemove={() => {
            onRemove(editing.id);
            setEditing(null);
          }}
          onSave={(patch, location) => onUpdate(editing.id, patch, location)}
          onSetLocation={onSetLocation}
          locationSupported={locationSupported}
        />
      )}
    </div>
  );
}
