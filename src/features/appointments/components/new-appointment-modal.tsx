import { currentT } from "@/lib/i18n/current-t";
import { Loader2, Plus, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";

import { Modal, modalFormClass } from "@/components/shared/modal";
import { HelperPicker } from "@/features/teams/components/helper-picker";
import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Helper } from "@/features/people/people.types";

import { EVENT_TEMPLATES } from "../appointment.constants";
import {
  LOCATION_MAX,
  type Appointment,
  type EventTemplate,
  type PrepDraft,
  type SaveOutcome,
} from "../appointment.types";
import { LocationField } from "./location-field";
import { useT } from "@/lib/i18n/locale-context";

export type PrepRow = {
  title: string;
  leadValue: number;
  leadUnit: "m" | "h";
  helperId: string;
  note: string;
};

const SELECT_CLS =
  "h-11 rounded-field border-[1.5px] border-neutral-tint bg-white px-2 text-item text-foreground focus-visible:border-header-green focus-visible:outline-none";

export function NewAppointmentModal({
  activeHelpers,
  onClose,
  onAdd,
  defaultDate,
  onSetLocation,
  locationSupported = true,
}: {
  activeHelpers: Helper[];
  onClose: () => void;
  /** Creates the event, then its location when one was typed. */
  onAdd: (
    a: Omit<Appointment, "id">,
    preps: PrepDraft[],
    location?: string | null,
  ) => Promise<SaveOutcome | void> | SaveOutcome | void;
  defaultDate: string;
  /** Retries just the location of an event that was already created. */
  onSetLocation?: (id: string, location: string | null) => Promise<SaveOutcome>;
  /** False once the database has no location column: the field is left out. */
  locationSupported?: boolean;
}) {
  const t = useT();
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState("06:00");
  const [location, setLocation] = useState("");
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  // The event exists but its location did not save: only the location can be retried.
  const [created, setCreated] = useState<{ id: string; message: string } | null>(null);
  const [preps, setPreps] = useState<PrepRow[]>([
    { title: "", leadValue: 1, leadUnit: "h", helperId: activeHelpers[0]?.id ?? "", note: "" },
  ]);

  // Templates describe a station; resolve it to whichever real active helper
  // occupies that station in this household (falling back to the first active
  // helper if none matches, e.g. a solo helper covering every station).
  const helperForStation = (station: Helper["station"]) =>
    activeHelpers.find((h) => h.station === station)?.id ?? activeHelpers[0]?.id ?? "";

  const applyTemplate = (tmpl: EventTemplate) => {
    setTemplateId(tmpl.id);
    if (!title.trim()) setTitle(tmpl.title);
    setPreps(
      tmpl.preps.map((p) => {
        const useHours = p.leadMinutes % 60 === 0;
        return {
          title: p.title,
          leadValue: useHours ? p.leadMinutes / 60 : p.leadMinutes,
          leadUnit: useHours ? "h" : "m",
          helperId: helperForStation(p.station),
          note: p.note,
        };
      }),
    );
  };

  const clearTemplate = () => {
    setTemplateId(null);
    setPreps([
      { title: "", leadValue: 1, leadUnit: "h", helperId: activeHelpers[0]?.id ?? "", note: "" },
    ]);
  };

  const addRow = () =>
    setPreps((p) => [
      ...p,
      { title: "", leadValue: 1, leadUnit: "h", helperId: activeHelpers[0]?.id ?? "", note: "" },
    ]);
  const removeRow = (i: number) => setPreps((p) => p.filter((_, idx) => idx !== i));
  const updateRow = (i: number, patch: Partial<PrepRow>) =>
    setPreps((p) => p.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  const typedLocation = locationSupported ? location.trim() : "";
  const locationTooLong = [...typedLocation].length > LOCATION_MAX;

  const finish = (outcome: SaveOutcome | void) => {
    if (outcome && outcome.kind === "failed") return; // the store said why; the form stays
    if (outcome && outcome.kind === "location-failed") {
      setCreated({ id: outcome.appointmentId, message: outcome.message });
      return;
    }
    onClose();
  };

  const submit = async () => {
    if (inFlight.current || !title.trim() || locationTooLong) return;
    const [h, m] = time.split(":").map(Number);
    const suffix = h >= 12 ? "PM" : "AM";
    const hr = ((h + 11) % 12) + 1;
    const appTime = `${hr}:${String(m).padStart(2, "0")} ${suffix}`;
    const validPreps = preps
      .filter((r) => r.title.trim())
      .map((r) => ({
        title: r.title.trim(),
        leadMinutes: r.leadUnit === "h" ? r.leadValue * 60 : r.leadValue,
        helperId: r.helperId,
        note: r.note.trim() || undefined,
      }));
    inFlight.current = true;
    setSaving(true);
    try {
      const outcome = await onAdd(
        { title: title.trim(), date, time: appTime, recipeType: templateId ?? undefined },
        validPreps,
        typedLocation === "" ? undefined : typedLocation,
      );
      finish(outcome);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const retryLocation = async () => {
    if (inFlight.current || !created || !onSetLocation || locationTooLong) return;
    inFlight.current = true;
    setSaving(true);
    try {
      const outcome = await onSetLocation(created.id, typedLocation === "" ? null : typedLocation);
      if (outcome.kind === "location-failed")
        setCreated({ id: created.id, message: outcome.message });
      else onClose();
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  if (created) {
    return (
      <Modal onClose={onClose} size="lg">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-card-title font-semibold text-foreground">
            {t("appointments.newAppointment")}
          </h3>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("leave.close")}>
            <X />
          </Button>
        </div>
        <p role="alert" className="mt-3 rounded-field bg-rose-chip p-3 text-body text-rose-ink">
          {t("appointments.eventSavedLocationNot", { message: created.message })}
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
    <Modal onClose={onClose} size="lg" scroll="body">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-card-title font-semibold text-foreground">
          {t("appointments.newAppointment")}
        </h3>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("leave.close")}>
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
        <div className="mt-4 max-h-[70vh] space-y-3 overflow-y-auto pr-1 lg:max-h-none lg:min-h-0 lg:flex-1">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-small font-semibold text-foreground">
                {t("appointments.startFromATemplate")}
              </span>
              {templateId && (
                <Button type="button" variant="ghost" size="sm" onClick={clearTemplate}>
                  {t("appointments.clear")}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {EVENT_TEMPLATES.map((tmpl) => {
                const active = templateId === tmpl.id;
                return (
                  <button
                    type="button"
                    key={tmpl.id}
                    onClick={() => applyTemplate(tmpl)}
                    title={tmpl.blurb}
                    aria-pressed={active}
                    className={`min-h-11 rounded-full border px-3.5 text-body font-medium transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 ${
                      active
                        ? "border-header-green bg-header-green text-white"
                        : "border-neutral-tint bg-background text-foreground hover:border-header-green"
                    }`}
                  >
                    {tmpl.title}
                  </button>
                );
              })}
            </div>
            {templateId && (
              <p className="mt-1.5 text-small text-muted-ink">
                {t("appointments.prepLoadedFromTemplateHouse")}
              </p>
            )}
          </div>
          <Field label={t("appointments.title")}>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("appointments.eGSirSFlight")}
            />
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

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-small font-semibold text-foreground">
                {t("appointments.prepTasks")}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11"
                onClick={addRow}
              >
                <Plus /> {t("appointments.addPrep")}
              </Button>
            </div>
            <div className="divide-y divide-neutral-tint">
              {preps.map((p, i) => (
                <div key={i} className="space-y-2 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start gap-2">
                    <Input
                      value={p.title}
                      onChange={(e) => updateRow(i, { title: e.target.value })}
                      placeholder={t("appointments.prepTaskTitle")}
                      className="min-w-0 flex-1"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeRow(i)}
                      aria-label={t("appointments.removePrep")}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label={t("appointments.howLongBefore")}>
                      <div className="flex gap-1.5">
                        <Input
                          type="number"
                          min={0}
                          value={p.leadValue}
                          onChange={(e) =>
                            updateRow(i, { leadValue: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-16 shrink-0 px-2"
                        />
                        <select
                          value={p.leadUnit}
                          onChange={(e) => updateRow(i, { leadUnit: e.target.value as "m" | "h" })}
                          className={`min-w-0 flex-1 ${SELECT_CLS}`}
                        >
                          <option value="m">{t("appointments.minutes")}</option>
                          <option value="h">{t("appointments.hours")}</option>
                        </select>
                      </div>
                    </Field>
                    <Field label={t("appointments.assignTo")}>
                      <HelperPicker
                        helpers={activeHelpers}
                        value={p.helperId}
                        onChange={(v) => updateRow(i, { helperId: v })}
                        ariaLabel={currentT()("tasks.assignTo")}
                        before={[{ value: "", label: currentT()("tasks.unassignedLater") }]}
                        emptyLabel={currentT()("tasks.noActiveHelpers")}
                        describe={(h) => `${h.short} · ${h.station}`}
                        className={`w-full ${SELECT_CLS}`}
                      />
                    </Field>
                  </div>
                  <Textarea
                    value={p.note}
                    onChange={(e) => updateRow(i, { note: e.target.value })}
                    rows={2}
                    placeholder={t("appointments.houseStandardNoteOptional")}
                    className="resize-none"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("appointments.cancel")}
          </Button>
          <Button type="submit" disabled={saving || locationTooLong}>
            {saving && <Loader2 className="animate-spin motion-reduce:animate-none" />}
            {t("appointments.saveAppointment")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
