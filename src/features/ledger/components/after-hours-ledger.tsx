import { useRef, useState } from "react";

import { LearnMore } from "@/components/shared/help-tip";
import { LEARN_MORE_TIGHT } from "@/features/pay/learn-more-tight";
import { Segmented } from "@/components/shared/segmented";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatTimeOfDay, toHouseholdClock } from "@/lib/time";
import { useIntlLocale, useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { cn } from "@/lib/utils";

import type { LedgerEntry, LedgerResolution } from "../ledger.types";
import { fmtHoursMinutes, ledgerEntryMinutes, reasonLabel } from "../ledger.utils";

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";

const RESOLUTIONS = ["rest", "premium"] as const;

/**
 * "Off-shift work - November" (hm-46, hm-45): this month's after-hours entries
 * as date, title, time and the rest each one adds. A row opens to the actions
 * an entry has: adjust its minutes and how it is repaid.
 */
export function OffShiftWork({
  entries,
  onUpdateEntry,
  now = new Date(),
}: {
  /** This month's entries, newest first (monthSummary). */
  entries: LedgerEntry[];
  onUpdateEntry: (
    id: string,
    patch: Partial<Pick<LedgerEntry, "adjustMinutes" | "resolution">>,
  ) => void;
  now?: Date;
}) {
  const t = useT();
  const locale = useIntlLocale();
  const [openId, setOpenId] = useState<string | null>(null);
  const month = new Intl.DateTimeFormat(locale, { month: "long" }).format(now);
  const monthShort = new Intl.DateTimeFormat(locale, { month: "short" });
  const title = t("ledger.offShiftTitle", { month });

  return (
    <section aria-labelledby="off-shift-title">
      <h3 id="off-shift-title" className="text-[13.5px] font-bold text-foreground">
        {title}
      </h3>
      {entries.length === 0 ? (
        <>
          <LearnMore
            linkLabel={t("ledger.learnMore")}
            body={t("ledger.offShiftHelp")}
            className={LEARN_MORE_TIGHT}
            compact
          />
          <p className="mt-1 text-[12.5px] text-muted-ink">{t("ledger.noOffShift")}</p>
        </>
      ) : (
        <ul className="mt-1">
          {entries.map((e) => {
            const meta = reasonLabel(e.reason);
            const mins = ledgerEntryMinutes(e);
            const open = openId === e.id;
            const c = toHouseholdClock(e.doneTs);
            const day = new Date(c.getFullYear(), c.getMonth(), c.getDate());
            const panelId = `off-shift-${e.id}`;
            return (
              <li key={e.id}>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => setOpenId(open ? null : e.id)}
                  className={cn(
                    "flex min-h-11 w-full items-center gap-3 py-2.5 text-left",
                    "transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100",
                    FOCUS,
                  )}
                >
                  <span className="flex w-[42px] shrink-0 flex-col items-center leading-tight">
                    <span className="text-chip font-semibold uppercase text-muted-ink">
                      {monthShort.format(day)}
                    </span>
                    <span className="text-[13.5px] font-bold tabular-nums text-foreground">
                      {day.getDate()}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12.5px] font-normal text-foreground [overflow-wrap:anywhere]">
                      {e.title}
                    </span>
                    <span className="block text-[11.5px] tabular-nums text-muted-ink">
                      {e.reason === "rest_day" && `${meta.label} `}
                      {formatTimeOfDay(e.startTs)} – {formatTimeOfDay(e.doneTs)}
                    </span>
                  </span>
                  <span className="shrink-0 text-item font-bold tabular-nums text-foreground">
                    +{fmtHoursMinutes(mins)}
                  </span>
                </button>
                {open && (
                  <div id={panelId} className="flex flex-wrap items-center gap-2 pb-3">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-1 text-chip font-semibold ${meta.cls}`}
                    >
                      {meta.label}
                    </span>
                    {e.kind === "utos" && (
                      <span className="inline-flex items-center rounded-full bg-grey-chip px-2.5 py-1 text-chip font-semibold text-muted-ink">
                        {t("ledger.utos")}
                      </span>
                    )}
                    <label className="inline-flex items-center gap-1.5 text-small text-muted-ink">
                      {t("ledger.adjust")}
                      <Input
                        type="number"
                        value={e.adjustMinutes}
                        onChange={(ev) =>
                          onUpdateEntry(e.id, { adjustMinutes: Number(ev.target.value) || 0 })
                        }
                        className="w-20 text-right tabular-nums"
                      />
                      <span>{t("ledger.min")}</span>
                    </label>
                    <Segmented
                      label={t("ledger.defaultLead")}
                      equal={false}
                      options={RESOLUTIONS.map((k) => ({
                        key: k,
                        label: k === "rest" ? t("ledger.bankedRest") : t("ledger.restDayPremium"),
                      }))}
                      value={e.resolution}
                      onChange={(k) => onUpdateEntry(e.id, { resolution: k })}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * "Lourdes's default" (hm-46): how this member's off-shift work is repaid.
 * The setting is the member's own (helper_profiles.effective_resolution), and
 * tapping the chosen option clears it back to "not set".
 */
export function RestDefaultCard({
  helperName,
  ledgerDefault,
  isExplicitDefault = false,
  onSetDefault,
}: {
  helperName: string;
  /** The member's effective default; only shown as chosen once a manager set it. */
  ledgerDefault: LedgerResolution;
  /** True when a manager set it explicitly, false when it is following employment. */
  isExplicitDefault?: boolean;
  /** `null` clears the override, returning the member to their employment type. */
  onSetDefault: (r: LedgerResolution | null) => void | Promise<unknown>;
}) {
  const t = useT();
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);

  const choose = async (k: LedgerResolution) => {
    // A second tap while the first is saving would send the same change twice.
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      // Tapping the selected option clears the override rather than being a
      // no-op: the only way back to "follow employment" without a third button.
      await onSetDefault(ledgerDefault === k && isExplicitDefault ? null : k);
    } catch (err) {
      // The caller reports a refused save; a rejection must not escape a tap handler.
      console.error("[RestDefaultCard] Failed to save the default:", err);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <Card aria-labelledby="rest-default-title" className="p-[18px]">
      <h2
        id="rest-default-title"
        className="text-[11px] font-bold uppercase leading-none tracking-wide text-muted-ink [overflow-wrap:anywhere]"
      >
        {t("ledger.helpersDefault", { name: helperName })}
      </h2>
      <p className="mt-1.5 text-[12.5px] leading-[1.5] text-muted-ink">{t("ledger.defaultLead")}</p>
      <LearnMore
        linkLabel={t("ledger.learnMore")}
        body={t("ledger.defaultHelp")}
        className={LEARN_MORE_TIGHT}
        compact
      />
      <div aria-busy={saving} className={cn("mt-[9px]", saving && "opacity-60")}>
        <Segmented
          label={t("ledger.defaultLead")}
          options={RESOLUTIONS.map((k) => ({
            key: k,
            label: k === "rest" ? t("ledger.bankedRest") : t("ledger.restDayPremium"),
          }))}
          // Neither option reads as chosen until a manager has chosen one (hm-45).
          value={(isExplicitDefault ? ledgerDefault : "none") as LedgerResolution}
          onChange={(k) => void choose(k)}
          className="p-2 [&>button]:text-[12.5px]"
        />
      </div>
      {/* Which of the two states this is matters. Unset means nobody has chosen
          -- it is NOT derived from live-in/live-out, deliberately
          (supabase/fix-resolution-default-to-rest.sql): while rest-day premium
          is not paid in cash both tags are taken as time off, so a member
          should only carry the premium tag because a manager decided it. */}
      <p className="mt-[5px] text-[11px] text-muted-ink">
        {isExplicitDefault
          ? t("ledger.setForHelper")
          : richText(t("ledger.notSetLine"), { word: <strong>{t("ledger.notSetWord")}</strong> })}
      </p>
    </Card>
  );
}
