import { currentT } from "@/lib/i18n/current-t";
import { useEffect, useMemo, useRef, useState } from "react";

import { HelpTip, LearnMore } from "@/components/shared/help-tip";
import { QuickChip } from "@/components/shared/quick-chip";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
  helperName,
  activeHelpers,
  selectedHelperId,
  onSelectHelper,
  gateCancelCount = 0,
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
    <Card>
      <CardTitle className="flex items-center gap-2">
        {title}
        <HelpTip
          title={title}
          body={t("utos.quickRequestsTip", { helperName })}
          label={t("dashboard.aboutScreen", { title })}
        />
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

      <div className="mt-1 flex flex-wrap gap-x-2">
        {QUICK_UTOS_PRESETS.map((preset) => (
          <QuickChip key={preset} sent={sent.has(preset)} onSend={() => void sendPreset(preset)}>
            {preset}
          </QuickChip>
        ))}
      </div>

      <div className="mt-2 flex items-center gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") sendCustom();
          }}
          aria-label={t("utos.typeAQuickUtos")}
          placeholder={t("utos.typeAQuickUtos")}
          className="min-w-0 flex-1"
        />
        <Button variant="apricot" onClick={sendCustom} disabled={!draft.trim()}>
          {t("utos.send")}
        </Button>
      </div>

      <LearnMore
        linkLabel={t("utos.learnMore")}
        body={t("utos.needItTrackedTimedOr")}
        className="mt-1"
      />
    </Card>
  );
}
