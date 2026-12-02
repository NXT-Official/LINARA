import { currentT } from "@/lib/i18n/current-t";
import { Send, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Card, CardTitle } from "@/components/ui/card";
import type { Helper } from "@/features/people/people.types";
import { HelperPicker } from "@/features/teams/components/helper-picker";

import { QUICK_UTOS_PRESETS } from "../utos.constants";
import { useT } from "@/lib/i18n/locale-context";

/** How long a chip stays green. A utos is wiped each day, but "water, please" can be asked twice. */
const SENT_FOR_MS = 20_000;

/**
 * Quick requests: the presets as chips that turn green once sent, and a typed
 * one-liner. The "Hold to record a voice utos" button that used to sit here
 * sent a fixed placeholder string, not audio, so it's gone until real
 * recording exists (KNOWN_GAPS.md O24).
 */
export function QuickUtosLauncher({
  onSend,
  activeHelpers,
  selectedHelperId,
  onSelectHelper,
  gateCancelCount = 0,
  footer,
}: {
  /** Goes through the availability gate. Resolves false when nothing was sent. */
  onSend: (content: string) => void | boolean | Promise<boolean | void>;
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

  const clearSent = () => {
    timers.current.forEach((id) => clearTimeout(id));
    timers.current.clear();
    setSent(new Set());
  };
  // A different recipient has not had these yet; a backed-out gate sent nothing.
  useEffect(clearSent, [selectedHelperId, gateCancelCount]);
  useEffect(() => {
    const live = timers.current;
    return () => live.forEach((id) => clearTimeout(id));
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
    let ok: boolean | void = true;
    try {
      ok = await onSend(preset);
    } catch {
      ok = false;
    } finally {
      inFlight.current.delete(preset);
    }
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

  const sendCustom = () => {
    const v = draft.trim();
    if (!v) return;
    void onSend(v);
    setDraft("");
  };

  const title = t("utos.quickRequests");
  return (
    <Card className="px-[18px] pb-[17px] pt-[18px]">
      <CardTitle className="flex h-[29px] items-center gap-2.5 text-[14.5px] font-bold">
        <Zap aria-hidden strokeWidth={0} className="size-4 shrink-0 fill-current text-apricot" />
        {title}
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
      <div className="-mr-[11px] mt-2 flex flex-wrap gap-x-[7px] gap-y-[6px]">
        {QUICK_UTOS_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            aria-pressed={sent.has(preset)}
            onClick={() => {
              if (!sent.has(preset)) void sendPreset(preset);
            }}
            className="group -my-[7px] inline-flex min-h-11 items-center rounded-full py-[7px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          >
            <span
              className={`inline-flex min-h-[30px] items-center whitespace-nowrap rounded-full border px-[13px] text-[11.5px] font-medium transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
                sent.has(preset)
                  ? "border-header-green bg-header-green text-white"
                  : "border-neutral-tint bg-background text-foreground group-hover:border-header-green"
              }`}
            >
              {preset}
            </span>
          </button>
        ))}
      </div>

      <div className="relative mt-[14px]">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") sendCustom();
          }}
          aria-label={t("utos.typeAQuickUtos")}
          placeholder={t("utos.typeAQuickUtos")}
          className="block h-[46px] w-full min-w-0 rounded-button border-[1.5px] border-neutral-tint bg-background pl-3.5 pr-14 text-[12.5px] font-normal text-foreground placeholder:text-faint focus-visible:border-header-green focus-visible:outline-none"
        />
        <button
          type="button"
          onClick={sendCustom}
          disabled={!draft.trim()}
          aria-label={t("utos.send")}
          className="group absolute right-[2.5px] top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-field outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-80"
        >
          <span className="grid size-[36.5px] place-items-center rounded-field bg-apricot text-apricot-ink transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-hover:bg-apricot/90 group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100">
            <Send aria-hidden className="size-[15px]" />
          </span>
        </button>
      </div>

      {footer ? <div className="mt-3">{footer}</div> : null}
    </Card>
  );
}
