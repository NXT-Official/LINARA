import { currentT } from "@/lib/i18n/current-t";
import { Send, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { HelpTip } from "@/components/shared/help-tip";
import { Card, CardTitle } from "@/components/ui/card";
import type { Helper } from "@/features/people/people.types";
import { HelperPicker } from "@/features/teams/components/helper-picker";

import { QUICK_UTOS_PRESETS } from "../utos.constants";
import { presetLabel } from "../utos.presets";
import { useT } from "@/lib/i18n/locale-context";

/** How long a chip stays green. A utos is wiped each day, but "water, please" can be asked twice. */
const SENT_FOR_MS = 20_000;
/** How long the line under the chips stays: the confirmation, and a failure. */
const NOTE_MS = 5_000;
const ERROR_NOTE_MS = 8_000;

/**
 * Quick requests: the presets as chips that turn green once sent, and a typed
 * one-liner. The "Hold to record a voice utos" button that used to sit here
 * sent a fixed placeholder string, not audio, so it's gone until real
 * recording exists (KNOWN_GAPS.md O24).
 */
export function QuickUtosLauncher({
  onSend,
  helperName,
  activeHelpers,
  selectedHelperId,
  onSelectHelper,
  gateCancelCount = 0,
  footer,
}: {
  /**
   * Goes through the availability gate. Resolves false when nothing was sent,
   * and "held" when the gate is asking the manager what to do first.
   */
  onSend: (content: string) => void | boolean | "held" | Promise<boolean | "held" | void>;
  /** Who it goes to, for the "Sent to ..." line. */
  helperName: string;
  /** More than one active helper -> show a recipient picker (see MULTI_HELPER_HANDLING.md). */
  activeHelpers: Helper[];
  selectedHelperId: string | null;
  onSelectHelper: (helperId: string) => void;
  /** Goes up each time the manager backs out of the availability gate: those chips were not sent. */
  gateCancelCount?: number;
  /** Sits at the bottom of the card (Today puts its New task button here). */
  footer?: ReactNode;
}) {
  const t = useT();
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const inFlight = useRef(new Set<string>());
  // The line under the chips: said once per send, gone after a few seconds.
  const [note, setNote] = useState<{ kind: "sent" | "failed"; text: string } | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const customBusy = useRef(false);

  const say = (kind: "sent" | "failed", text: string) => {
    if (noteTimer.current) clearTimeout(noteTimer.current);
    setNote({ kind, text });
    noteTimer.current = setTimeout(() => setNote(null), kind === "sent" ? NOTE_MS : ERROR_NOTE_MS);
  };
  /** Turns what the send resolved into the line under the chips. Returns false on failure. */
  const report = (outcome: boolean | "held" | void): boolean => {
    if (outcome === false) {
      say("failed", t("utos.notSent"));
      return false;
    }
    // "held": the gate is asking first, so nothing has been sent yet.
    if (outcome !== "held") say("sent", t("utos.sentTo", { name: helperName }));
    return true;
  };

  const clearSent = () => {
    timers.current.forEach((id) => clearTimeout(id));
    timers.current.clear();
    setSent(new Set());
  };
  // A different recipient has not had these yet; a backed-out gate sent nothing.
  useEffect(clearSent, [selectedHelperId, gateCancelCount]);
  useEffect(() => {
    const live = timers.current;
    return () => {
      live.forEach((id) => clearTimeout(id));
      if (noteTimer.current) clearTimeout(noteTimer.current);
    };
  }, []);

  // Sorted by name for the picker only -- not reordering the shared
  // activeHelpers array, so lane order elsewhere (Pass board, task/routine/
  // appointment dropdowns) is unaffected. Alphabetical, not live-availability,
  // so options don't reshuffle under the manager while the dropdown is open.
  const sortedHelpers = useMemo(
    () => [...activeHelpers].sort((a, b) => a.name.localeCompare(b.name)),
    [activeHelpers],
  );

  const sendPreset = async (preset: string) => {
    if (inFlight.current.has(preset)) return;
    inFlight.current.add(preset);
    setSent((s) => new Set(s).add(preset));
    timers.current.set(
      preset,
      setTimeout(() => {
        timers.current.delete(preset);
        setSent((s) => {
          const next = new Set(s);
          next.delete(preset);
          return next;
        });
      }, SENT_FOR_MS),
    );
    let ok: boolean | "held" | void = true;
    try {
      ok = await onSend(preset);
    } catch {
      ok = false;
    } finally {
      inFlight.current.delete(preset);
    }
    report(ok);
    if (ok === false) {
      const id = timers.current.get(preset);
      if (id) clearTimeout(id);
      timers.current.delete(preset);
      setSent((s) => {
        const next = new Set(s);
        next.delete(preset);
        return next;
      });
    }
  };

  const sendCustom = async () => {
    const v = draft.trim();
    if (!v || customBusy.current) return;
    customBusy.current = true;
    setDraft("");
    let ok: boolean | "held" | void = true;
    try {
      ok = await onSend(v);
    } catch {
      ok = false;
    } finally {
      customBusy.current = false;
    }
    // Not sent: give the words back to retry, unless something new was typed.
    if (!report(ok)) setDraft((d) => (d === "" ? v : d));
  };

  const title = t("utos.quickRequests");
  return (
    <Card className="px-[18px] pb-[17px] pt-[18px] lg:p-5">
      <CardTitle className="flex h-[29px] items-center gap-2.5 text-[14.5px] font-bold lg:text-card-title">
        <Zap aria-hidden strokeWidth={0} className="size-4 shrink-0 fill-current text-apricot" />
        {title}
        <span className="hidden lg:flex">
          <HelpTip
            title={title}
            body={t("utos.quickRequestsTip", { helperName })}
            label={t("dashboard.aboutScreen", { title })}
          />
        </span>
      </CardTitle>

      {activeHelpers.length > 1 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-small text-muted-ink">{t("utos.sendASmallAskTo")}</span>
          <HelperPicker
            helpers={sortedHelpers}
            value={selectedHelperId ?? ""}
            onChange={onSelectHelper}
            ariaLabel={currentT()("utos.sendTo")}
            className="min-h-11 rounded-field border-[1.5px] border-neutral-tint bg-white px-3 text-item font-semibold text-foreground outline-none focus-visible:border-header-green"
          />
        </div>
      ) : null}

      {/* Drawn chips are 31px tall, 7px apart across and 6.5px between rows; each keeps a 44px hit area (negative margins) */}
      <div className="-mr-[11px] mt-2 flex flex-wrap gap-x-[7px] gap-y-[6px] lg:mr-0 lg:mt-3 lg:gap-x-2 lg:gap-y-2">
        {QUICK_UTOS_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            aria-pressed={sent.has(preset)}
            onClick={() => {
              if (!sent.has(preset)) void sendPreset(preset);
            }}
            className="group -my-[7px] inline-flex min-h-11 items-center rounded-full py-[7px] lg:my-0 lg:min-h-0 lg:py-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          >
            <span
              className={`inline-flex min-h-[30px] items-center whitespace-nowrap rounded-full border px-[13px] text-[11.5px] font-medium lg:min-h-9 lg:px-3.5 lg:text-body transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
                sent.has(preset)
                  ? "border-header-green bg-header-green text-white"
                  : "border-neutral-tint bg-background text-foreground group-hover:border-header-green"
              }`}
            >
              {presetLabel(preset, t)}
            </span>
          </button>
        ))}
      </div>

      <div className="relative mt-[14px]">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void sendCustom();
          }}
          aria-label={t("utos.typeAQuickUtos")}
          placeholder={t("utos.typeAQuickUtos")}
          className="block h-[46px] w-full min-w-0 rounded-button border-[1.5px] border-neutral-tint bg-background pl-3.5 pr-14 text-[12.5px] font-normal lg:text-item text-foreground placeholder:text-faint focus-visible:border-header-green focus-visible:outline-none"
        />
        <button
          type="button"
          onClick={() => void sendCustom()}
          disabled={!draft.trim()}
          aria-label={t("utos.send")}
          className="group absolute right-[2.5px] top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-field outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-80"
        >
          <span className="grid size-[36.5px] place-items-center rounded-field bg-apricot text-apricot-ink transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-hover:bg-apricot/90 group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100">
            <Send aria-hidden className="size-[15px]" />
          </span>
        </button>
      </div>

      {/* Always mounted, so a screen reader hears the line when it fills in. */}
      <p
        role="status"
        aria-live="polite"
        className={
          note?.kind === "sent" ? "mt-2 text-small font-semibold text-header-green" : "sr-only"
        }
      >
        {note?.kind === "sent" ? note.text : ""}
      </p>
      {note?.kind === "failed" && (
        <p role="alert" className="mt-2 text-small font-semibold text-rose-ink">
          {note.text}
        </p>
      )}

      {footer ? <div className="mt-3">{footer}</div> : null}
    </Card>
  );
}
