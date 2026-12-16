import { currentT } from "@/lib/i18n/current-t";
import { BookOpen, BookmarkPlus, Check, Loader2, X } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { Modal, ModalBody } from "@/components/shared/modal";
import { Field } from "@/components/shared/field";
import { HelpTip } from "@/components/shared/help-tip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { HelperPicker } from "@/features/teams/components/helper-picker";
import type { Helper } from "@/features/people/people.types";
import { AI_ENABLED } from "@/lib/ai";
import { WEEKDAYS, type Weekday } from "@/lib/time";
import { RepeatPicker } from "./task-form-parts";
import { generateSopFn, insertHouseSopFn, type HouseStandardSOP } from "../task.actions";

import type { Recurrence, Routine } from "../task.types";
import { taskFormErrors } from "../task.utils";
import { useT } from "@/lib/i18n/locale-context";

export function NewRoutineModal({
  token,
  activeHelpers,
  onClose,
  onAdd,
}: {
  token: string | null;
  activeHelpers: Helper[];
  onClose: () => void;
  onAdd: (r: Omit<Routine, "id" | "station">) => void;
}) {
  const t = useT();
  const noteId = useId();
  const [title, setTitle] = useState("");
  const [helperId, setHelperId] = useState(activeHelpers[0]?.id ?? "");
  const [time, setTime] = useState("08:00");
  const [note, setNote] = useState("");
  const [repeatKind, setRepeatKind] = useState<"daily" | "weekdays">("daily");
  const [days, setDays] = useState<Weekday[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedSop, setGeneratedSop] = useState<HouseStandardSOP | null>(null);
  const [isSavingSop, setIsSavingSop] = useState(false);
  const [savedSopId, setSavedSopId] = useState<string | null>(null);

  const handleAIGenerate = async () => {
    if (!title.trim()) {
      toast.error(t("tasks.mangyaringMaglagayMunaNgTitle"));
      return;
    }

    setIsGenerating(true);
    const assignedHelper = activeHelpers.find((h) => h.id === helperId);

    try {
      const result = await generateSopFn({
        data: {
          token: token ?? "",
          prompt: title.trim(),
          station: assignedHelper?.station,
        },
      });

      if (result) {
        setTitle(result.title);
        setGeneratedSop(result);
        setSavedSopId(null);

        const formattedNote = [
          result.description,
          "\n📋 SEKWENSIYAL NA HAKBANG:",
          ...result.steps.map((step, idx) => `${idx + 1}. ${step}`),
          "\n🛠️ MGA KASANGKAPAN (TOOLS REQUIRED):",
          ...result.toolsRequired.map((tool) => `- ${tool}`),
          `\n⚠️ SAFETY PROTOCOL & PAG-IINGAT:\n${result.safetyProtocol}`,
        ].join("\n");

        setNote(formattedNote);
        toast.success(t("tasks.standardSopSuccessfullyGeneratedPopulated"));
      }
    } catch (err) {
      console.error(err);
      toast.error(t("tasks.hindiNagtagumpayAngPagGenerate"));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveToLibrary = async () => {
    if (!generatedSop || !token) return;

    setIsSavingSop(true);
    try {
      const { id } = await insertHouseSopFn({
        data: {
          token,
          title: generatedSop.title,
          description: generatedSop.description,
          steps: generatedSop.steps,
          toolsRequired: generatedSop.toolsRequired,
          safetyProtocol: generatedSop.safetyProtocol,
        },
      });
      setSavedSopId(id);
      toast.success(t("tasks.savedToTheHouseStandards"));
    } catch (err) {
      console.error(err);
      toast.error(t("tasks.hindiNaSaveAngSop"));
    } finally {
      setIsSavingSop(false);
    }
  };

  const toggleDay = (d: Weekday) => {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  };

  // Too long shows while typing: Save stays off until it fits.
  const tooLong = title.trim() ? taskFormErrors({ title, note, date: "set", time: "set" }) : {};
  const canSubmit =
    title.trim().length > 0 &&
    !!helperId &&
    (repeatKind === "daily" || days.length > 0) &&
    Object.keys(tooLong).length === 0;

  const submit = () => {
    if (!canSubmit) return;
    const [h, m] = time.split(":").map(Number);
    const suffix = h >= 12 ? "PM" : "AM";
    const hr = ((h + 11) % 12) + 1;
    const recurrence: Exclude<Recurrence, "none"> =
      repeatKind === "daily" ? "daily" : WEEKDAYS.filter((d) => days.includes(d));
    onAdd({
      title: title.trim(),
      helperId,
      time: `${hr}:${String(m).padStart(2, "0")} ${suffix}`,
      note: note.trim() || undefined,
      recurrence,
    });
  };

  return (
    <Modal onClose={onClose} scroll="body">
      <div className="flex items-start justify-between gap-2 lg:items-center">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="text-card-title font-semibold text-foreground">{t("tasks.newRoutine")}</h3>
          <HelpTip
            title={t("tasks.newRoutine")}
            body={t("tasks.setItOnceItLl")}
            label={t("tasks.aboutSection", { title: t("tasks.newRoutine") })}
          />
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
      <ModalBody>
        <div className="mt-4 space-y-3">
          <Field label={t("tasks.title")} error={tooLong.title}>
            <Input
              value={title}
              aria-invalid={!!tooLong.title}
              onChange={(e) => {
                setTitle(e.target.value);
                setGeneratedSop(null);
                setSavedSopId(null);
              }}
              placeholder={t("tasks.eGWaterThePlants")}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("tasks.assignTo")}>
              <HelperPicker
                helpers={activeHelpers}
                value={helperId}
                onChange={setHelperId}
                ariaLabel={currentT()("tasks.assignTo")}
                emptyLabel={currentT()("tasks.noActiveHelpers")}
              />
            </Field>
            <Field label={t("tasks.time")}>
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor={noteId} className="text-small font-semibold text-foreground">
                {t("tasks.houseStandardNoteOptional")}
              </label>
              {AI_ENABLED && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!title.trim() || isGenerating}
                  onClick={handleAIGenerate}
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="animate-spin motion-reduce:animate-none" />
                      {t("tasks.generating")}
                    </>
                  ) : (
                    <>
                      <BookOpen />
                      {t("tasks.generateSopWithAi")}
                    </>
                  )}
                </Button>
              )}
            </div>
            <Textarea
              id={noteId}
              aria-invalid={!!tooLong.note}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setGeneratedSop(null);
                setSavedSopId(null);
              }}
              rows={5}
              placeholder={t("tasks.eGDeepWaterThe")}
              className="resize-none"
            />
            {tooLong.note && (
              <p role="alert" className="mt-1 text-xs font-semibold text-destructive">
                {tooLong.note}
              </p>
            )}
            {generatedSop && (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-field bg-sage-tint px-3 py-2">
                <p className="min-w-0 text-small text-muted-ink">
                  {savedSopId
                    ? t("tasks.savedToLibrary")
                    : token
                      ? t("tasks.stepsReady")
                      : t("tasks.signInToSave")}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!token || isSavingSop || !!savedSopId}
                  onClick={handleSaveToLibrary}
                  className="shrink-0"
                >
                  {isSavingSop ? (
                    <>
                      <Loader2 className="animate-spin motion-reduce:animate-none" />
                      {t("tasks.saving")}
                    </>
                  ) : savedSopId ? (
                    <>
                      <Check />
                      {t("tasks.saved")}
                    </>
                  ) : (
                    <>
                      <BookmarkPlus />
                      {t("tasks.saveToLibrary")}
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
          <Field label={t("tasks.repeat")}>
            <RepeatPicker
              options={[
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
        </div>
        {activeHelpers.length === 0 && (
          <p
            role="note"
            className="mt-4 rounded-field bg-apricot-tint px-3 py-2 text-body text-apricot-deep"
          >
            {t("tasks.routineNeedsMember")}
          </p>
        )}
      </ModalBody>
      <div className="mt-5 flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          {t("tasks.cancel")}
        </Button>
        <Button type="button" onClick={submit} disabled={!canSubmit}>
          {t("tasks.saveRoutine")}
        </Button>
      </div>
    </Modal>
  );
}
