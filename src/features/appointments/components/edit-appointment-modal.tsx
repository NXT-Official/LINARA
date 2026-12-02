import { X } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { Modal } from "@/components/shared/modal";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { displayTimeTo24h } from "@/lib/time";

import type { Appointment } from "../appointment.types";
import { useT } from "@/lib/i18n/locale-context";

export function EditAppointmentModal({
  appointment,
  preps = [],
  onClose,
  onRemove,
  onSave,
}: {
  appointment: Appointment;
  /** Its prep tasks, read only: they move with it. */
  preps?: { id: string; title: string; meta: string; helperId: string | null; initials: string }[];
  onClose: () => void;
  /** Removes the appointment (and with it, as before, whatever the store does with its prep). */
  onRemove?: () => void;
  onSave: (patch: { title: string; date: string; time: string }) => void;
}) {
  const t = useT();
  const [title, setTitle] = useState(appointment.title);
  const [date, setDate] = useState(appointment.date);
  const [time, setTime] = useState(displayTimeTo24h(appointment.time));

  const submit = () => {
    if (!title.trim()) return;
    const [h, m] = time.split(":").map(Number);
    const suffix = h >= 12 ? "PM" : "AM";
    const hr = ((h + 11) % 12) + 1;
    const appTime = `${hr}:${String(m).padStart(2, "0")} ${suffix}`;
    onSave({ title: title.trim(), date, time: appTime });
  };

  return (
    <Modal onClose={onClose}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-card-title font-semibold text-foreground">
          {t("appointments.editAppointment")}
        </h3>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("leave.close")}>
          <X />
        </Button>
      </div>
      <p className="mt-1 text-body text-muted-ink">
        {t("appointments.prepTasksWillMoveAutomatically")}
      </p>
      <div className="mt-4 space-y-3">
        <Field label={t("appointments.title")}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("appointments.date")}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label={t("appointments.time")}>
            <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
      </div>
      {preps.length > 0 && (
        <div className="mt-4">
          <h4 className="text-item font-bold text-foreground">{t("appointments.prepTasks")}</h4>
          <ul className="mt-1.5 divide-y divide-neutral-tint rounded-field border border-neutral-tint">
            {preps.map((p) => (
              <li key={p.id} className="flex items-center gap-2.5 px-3 py-2">
                <Avatar initials={p.initials} colorKey={p.helperId ?? p.id} />
                <div className="min-w-0">
                  <div className="break-words text-item font-semibold text-foreground">
                    {p.title}
                  </div>
                  <div className="break-words text-small text-muted-ink">{p.meta}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        {onRemove && (
          <Button variant="ghost" className="mr-auto text-rose-ink" onClick={onRemove}>
            {t("appointments.removeAppointment")}
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          {t("appointments.cancel")}
        </Button>
        <Button onClick={submit}>{t("appointments.saveChanges")}</Button>
      </div>
    </Modal>
  );
}
