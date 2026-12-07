import { Loader2, X } from "lucide-react";
import { useRef, useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { Modal, ModalBody } from "@/components/shared/modal";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { displayTimeTo24h } from "@/lib/time";

import { LOCATION_MAX, type Appointment, type SaveOutcome } from "../appointment.types";
import { LocationField } from "./location-field";
import { useT } from "@/lib/i18n/locale-context";

export function EditAppointmentModal({
  appointment,
  preps = [],
  onClose,
  onRemove,
  onSave,
  onSetLocation,
  locationSupported = true,
}: {
  appointment: Appointment;
  /** Its prep tasks, read only: they move with it. */
  preps?: { id: string; title: string; meta: string; helperId: string | null; initials: string }[];
  onClose: () => void;
  /** Removes the appointment (and with it, as before, whatever the store does with its prep). */
  onRemove?: () => void;
  /** `location` is undefined when it did not change, null to clear it, text to set it. */
  onSave: (
    patch: { title: string; date: string; time: string },
    location?: string | null,
  ) => Promise<SaveOutcome | void> | SaveOutcome | void;
  /** Retries just the location after the rest was saved. */
  onSetLocation?: (id: string, location: string | null) => Promise<SaveOutcome>;
  /** False once the database has no location column: the field is left out. */
  locationSupported?: boolean;
}) {
  const t = useT();
  const [title, setTitle] = useState(appointment.title);
  const [date, setDate] = useState(appointment.date);
  const [time, setTime] = useState(displayTimeTo24h(appointment.time));

  const [location, setLocation] = useState(appointment.location ?? "");
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  // Title and time are saved; only the location did not save, and only it can be retried.
  const [partial, setPartial] = useState<string | null>(null);

  const typed = location.trim();
  const locationTooLong = locationSupported && [...typed].length > LOCATION_MAX;
  const locationChanged = locationSupported && typed !== (appointment.location ?? "");

  const submit = async () => {
    if (inFlight.current || !title.trim() || locationTooLong) return;
    const [h, m] = time.split(":").map(Number);
    const suffix = h >= 12 ? "PM" : "AM";
    const hr = ((h + 11) % 12) + 1;
    const appTime = `${hr}:${String(m).padStart(2, "0")} ${suffix}`;
    inFlight.current = true;
    setSaving(true);
    try {
      const outcome = await onSave(
        { title: title.trim(), date, time: appTime },
        locationChanged ? (typed === "" ? null : typed) : undefined,
      );
      if (outcome && outcome.kind === "failed") return; // the store said why; the form stays
      if (outcome && outcome.kind === "location-failed") setPartial(outcome.message);
      else onClose();
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const retryLocation = async () => {
    if (inFlight.current || partial === null || !onSetLocation || locationTooLong) return;
    inFlight.current = true;
    setSaving(true);
    try {
      const outcome = await onSetLocation(appointment.id, typed === "" ? null : typed);
      if (outcome.kind === "location-failed") setPartial(outcome.message);
      else onClose();
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  if (partial !== null) {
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
        <p role="alert" className="mt-3 rounded-field bg-rose-chip p-3 text-body text-rose-ink">
          {t("appointments.changesSavedLocationNot", { message: partial })}
        </p>
        <div className="mt-4">
          <LocationField
            value={location}
            onChange={setLocation}
            disabled={saving}
            autoFocus
            onEnter={() => void retryLocation()}
          />
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {t("leave.close")}
          </Button>
          <Button onClick={() => void retryLocation()} disabled={saving || locationTooLong}>
            {saving && <Loader2 className="animate-spin motion-reduce:animate-none" />}
            {t("appointments.saveLocation")}
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose} scroll="body">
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
      <ModalBody>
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
          {locationSupported && <LocationField value={location} onChange={setLocation} />}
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
      </ModalBody>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        {onRemove && (
          <Button variant="ghost" className="mr-auto text-rose-ink" onClick={onRemove}>
            {t("appointments.removeAppointment")}
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          {t("appointments.cancel")}
        </Button>
        <Button onClick={() => void submit()} disabled={saving || locationTooLong}>
          {saving && <Loader2 className="animate-spin motion-reduce:animate-none" />}
          {t("appointments.saveChanges")}
        </Button>
      </div>
    </Modal>
  );
}
