import { Moon, Send } from "lucide-react";
import type { ReactNode } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";

import type { GateIntent } from "../hooks/use-send-gate";
import type { RosaStatus } from "../availability.types";
import { presetLabel } from "@/features/utos/utos.presets";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const CHOICE =
  "flex min-h-11 w-full items-start gap-3 rounded-button border p-3 text-left transition-[background-color,border-color,transform] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 press-row motion-reduce:transition-none";

/** Friction wall before reaching a helper who is Off: wait, override, or emergency. */
export function AvailabilityGate({
  intent,
  status,
  helperName,
  canOverride = true,
  onCancel,
  onChoose,
}: {
  intent: GateIntent;
  status: RosaStatus;
  helperName: string;
  canOverride?: boolean;
  onCancel: () => void;
  onChoose: (choice: "queue" | "override" | "emergency") => void;
}) {
  const t = useT();
  const kindLabel =
    intent.kind === "utos" ? t("availability.kindUtos") : t("availability.kindTask");
  const preview = intent.kind === "utos" ? presetLabel(intent.content, t) : intent.task.title;
  const hard = status.quiet || status.restDay || !!status.timeOff;
  const headline = status.quiet
    ? t("availability.headQuiet", { name: helperName })
    : status.timeOff
      ? t("availability.headTimeOff", { name: helperName })
      : status.restDay
        ? t("availability.headRestDay", { name: helperName })
        : t("availability.headOutside", { name: helperName });
  const body = status.quiet
    ? t("availability.bodyQuiet", { name: helperName })
    : status.timeOff
      ? t("availability.bodyTimeOff", { name: helperName })
      : status.restDay
        ? t("availability.bodyRestDay", { name: helperName })
        : t("availability.bodyOffShift", { name: helperName });

  return (
    <Modal onClose={onCancel}>
      <AlertStrip tone={hard ? "rose" : "apricot"}>
        <h3 className="text-card-title font-semibold text-foreground">{headline}</h3>
        <p className="mt-1 text-body text-muted-ink">{body}</p>
      </AlertStrip>

      <div className="mt-3 rounded-button bg-background p-3">
        <div className="text-small font-semibold text-muted-ink">
          {richText(t("availability.sending"), { kindLabel: kindLabel })}
        </div>
        <div className="mt-1 truncate text-item font-semibold text-foreground">{preview}</div>
      </div>

      <div className="mt-3 space-y-2">
        <GateChoice
          tone="border-neutral-tint bg-white hover:bg-background"
          icon={<Moon className="h-4 w-4 text-header-green" />}
          title={
            intent.kind === "utos"
              ? t("availability.letItWait")
              : t("availability.queueForNextShift")
          }
          onClick={() => onChoose("queue")}
        >
          {intent.kind === "utos"
            ? t("availability.queueUtos", { name: helperName })
            : t("availability.queueTask", { name: helperName })}
        </GateChoice>

        {canOverride ? (
          <>
            <GateChoice
              tone="border-apricot bg-apricot-tint hover:bg-apricot-tint/70"
              icon={<Send className="h-4 w-4 text-apricot-deep" />}
              title={t("availability.sendAnywayAfterHours")}
              onClick={() => onChoose("override")}
            >
              {richText(t("availability.overridesSOffStatusFlagged"), { helperName: helperName })}
            </GateChoice>
            <GateChoice
              tone="border-rose-ink/30 bg-rose-chip hover:bg-rose-chip/70"
              icon={
                <span className="grid size-4 place-items-center rounded-full bg-rose-ink text-chip font-bold text-white">
                  {"!"}
                </span>
              }
              title={t("availability.emergency")}
              titleTone="text-rose-ink"
              onClick={() => onChoose("emergency")}
            >
              {t("availability.crossesEvenQuietHoursAlways")}
            </GateChoice>
          </>
        ) : (
          <p className="rounded-button border border-dashed border-neutral-tint p-3 text-small text-muted-ink">
            {richText(t("availability.reachingOffHoursIsReserved"), {
              helperName: helperName,
              helperName2: helperName,
            })}
          </p>
        )}
      </div>

      <Button variant="outline" onClick={onCancel} className="mt-3 w-full">
        {t("availability.cancel")}
      </Button>
    </Modal>
  );
}

function GateChoice({
  tone,
  icon,
  title,
  titleTone = "text-foreground",
  onClick,
  children,
}: {
  tone: string;
  icon: ReactNode;
  title: string;
  titleTone?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} className={`${CHOICE} ${tone}`}>
      <span className="mt-0.5 shrink-0" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0">
        <span className={`block text-item font-semibold ${titleTone}`}>{title}</span>
        <span className="block break-words text-small text-muted-ink">{children}</span>
      </span>
    </button>
  );
}
