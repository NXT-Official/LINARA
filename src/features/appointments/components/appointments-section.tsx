import { CalendarPlus, Loader2, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Avatar } from "@/components/shared/avatar";
import { HelpTip } from "@/components/shared/help-tip";
import { ListRow, ListRows } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { Helper } from "@/features/people/people.types";
import { findHelper } from "@/features/people/people.utils";
import type { Task } from "@/features/tasks/task.types";
import {
  formatAppointmentDate,
  formatDisplayTime,
  householdDayStamp,
  parseTimeToMinutes,
  toHouseholdClock,
  toISODate,
} from "@/lib/time";
import { AI_ENABLED } from "@/lib/ai";
import { parseSchedulerFn } from "../appointment.actions";
import type { PrepDraft } from "../appointment.types";

import type { Appointment } from "../appointment.types";
import type { AppointmentStore } from "../hooks/use-appointments";
import { EditAppointmentModal } from "./edit-appointment-modal";
import { NewAppointmentModal } from "./new-appointment-modal";
import { useT } from "@/lib/i18n/locale-context";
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
  const { appointments: all, add: onAdd, remove: onRemove, update: onUpdate } = appointments;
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
  const upcoming = [...all]
    .filter((a) => a.date >= todayIso)
    .sort((a, b) =>
      a.date === b.date
        ? parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time)
        : a.date < b.date
          ? -1
          : 1,
    );

  return (
    <Card>
      <CardTitle className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 truncate">
          {richText(t("appointments.appointments"), {
            span: <span className="font-normal text-muted-ink">· {upcoming.length}</span>,
          })}
        </span>
        <HelpTip
          title={t("appointments.aboutAppointments")}
          body={t("appointments.fixedEventsPrepTasksLand")}
          label={t("appointments.aboutAppointments")}
        />
      </CardTitle>

      {AI_ENABLED && (
        <form onSubmit={handleAISchedule} className="mt-3 flex gap-2">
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
      )}

      {upcoming.length === 0 ? (
        <p className="py-4 text-center text-body text-muted-ink">
          {t("appointments.noUpcomingAppointmentsAddOne")}
        </p>
      ) : (
        <ListRows className="mt-2">
          {upcoming.map((a) => {
            const preps = tasks
              .filter((t) => t.appointmentId === a.id)
              .sort(
                (x, y) =>
                  (x.scheduledDate ?? "").localeCompare(y.scheduledDate ?? "") ||
                  parseTimeToMinutes(x.time) - parseTimeToMinutes(y.time),
              );
            return (
              <div key={a.id} className="py-1">
                <ListRow
                  title={a.title}
                  meta={`${formatAppointmentDate(a.date)} · ${a.time}`}
                  trailing={
                    <span className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-11"
                        onClick={() => setEditing(a)}
                      >
                        {t("appointments.edit")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onRemove(a.id)}
                        aria-label={t("appointments.removeAppointment")}
                      >
                        <Trash2 />
                      </Button>
                    </span>
                  }
                />
                {preps.length > 0 && (
                  <ul className="mb-1 ml-4">
                    {preps.map((p) => {
                      const helper = findHelper(p.helperId, helpers);
                      return (
                        <li key={p.id}>
                          <ListRow
                            leading={<Avatar initials={helper.initials} colorKey={helper.id} />}
                            title={p.title}
                            meta={`${formatAppointmentDate(p.scheduledDate ?? a.date)} · ${p.time} · ${helper.short} · ${p.station}`}
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </ListRows>
      )}

      <Button className="mt-3 w-full" onClick={() => setOpen(true)}>
        <Plus /> {t("appointments.newAppointment")}
      </Button>

      {open && (
        <NewAppointmentModal
          activeHelpers={activeHelpers}
          onClose={() => setOpen(false)}
          onAdd={(a, preps) => {
            onAdd(a, preps);
            setOpen(false);
          }}
          defaultDate={toISODate(simDate)}
        />
      )}
      {editing && (
        <EditAppointmentModal
          appointment={editing}
          onClose={() => setEditing(null)}
          onSave={(patch) => {
            onUpdate(editing.id, patch);
            setEditing(null);
          }}
        />
      )}
    </Card>
  );
}
