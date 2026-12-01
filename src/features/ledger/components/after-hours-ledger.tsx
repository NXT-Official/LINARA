import { useMemo, useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { HelpTip } from "@/components/shared/help-tip";
import { ListRow } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useMounted } from "@/hooks/use-mounted";
import { formatTimeOfDay } from "@/lib/time";

import type { LedgerEntry, LedgerResolution } from "../ledger.types";
import { fmtHoursMinutes, ledgerEntryMinutes, reasonLabel } from "../ledger.utils";
import { useT } from "@/lib/i18n/locale-context";

export function AfterHoursLedger({
  entries,
  ledgerDefault,
  isExplicitDefault = false,
  onSetDefault,
  onUpdateEntry,
  audience,
  helperName,
}: {
  entries: LedgerEntry[];
  /**
   * The SELECTED helper's effective default (Session E / E2) -- not a house
   * setting. Comes from helper_profiles.effective_resolution, which Postgres
   * derives from the explicit default or, failing that, employment.
   */
  ledgerDefault: LedgerResolution;
  /** True when a manager set it explicitly, false when it is following
   *  employment. Both are legitimate states and the UI says which. */
  isExplicitDefault?: boolean;
  /** `null` clears the override, returning the helper to their employment type. */
  onSetDefault?: (r: LedgerResolution | null) => void | Promise<unknown>;
  onUpdateEntry: (
    id: string,
    patch: Partial<Pick<LedgerEntry, "adjustMinutes" | "resolution">>,
  ) => void;
  audience: "manager" | "helper";
  helperName?: string;
}) {
  const t = useT();
  const mounted = useMounted();
  const [open, setOpen] = useState(false);
  const [savingDefault, setSavingDefault] = useState(false);

  // Filter to current month (based on doneTs).
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const monthEntries = useMemo(
    () => entries.filter((e) => e.doneTs >= monthStart).sort((a, b) => b.doneTs - a.doneTs),
    [entries, monthStart],
  );

  const totalMin = monthEntries.reduce((s, e) => s + ledgerEntryMinutes(e), 0);
  const premiumMin = monthEntries
    .filter((e) => e.resolution === "premium")
    .reduce((s, e) => s + ledgerEntryMinutes(e), 0);
  const restMin = totalMin - premiumMin;

  const heading =
    audience === "manager"
      ? helperName
        ? t("ledger.restOwedMonthName", { name: helperName })
        : t("ledger.restOwedMonth")
      : t("ledger.restOwedYours");

  // Both explanations, kept together behind the "?": they are help, not figures.
  const help = `${t("ledger.theSameNumbersShowOn")} ${t("ledger.workOffShiftStillCounts")}`;
  const titleRow = (
    <div className="flex items-center gap-1.5">
      <CardTitle>{heading}</CardTitle>
      <HelpTip title={heading} body={help} label={t("dashboard.aboutScreen", { title: heading })} />
    </div>
  );

  if (!mounted) {
    return (
      <Card suppressHydrationWarning>
        {titleRow}
        <div className="mt-1 text-date-line font-bold text-foreground">—</div>
      </Card>
    );
  }

  const memberInitial = helperName ? (Array.from(helperName.trim())[0] ?? "") : "";

  return (
    <Card>
      {titleRow}
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-date-line font-bold tabular-nums text-foreground">
          {fmtHoursMinutes(restMin)}
        </span>
        <span className="text-small text-muted-ink">
          {t("ledger.timeOffInLieu")}
          {premiumMin > 0 && t("ledger.atRestDayPremium", { time: fmtHoursMinutes(premiumMin) })}
        </span>
      </div>

      {audience === "manager" && onSetDefault && (
        <div className="mt-2 border-t border-neutral-tint pt-2">
          <div className="text-small text-muted-ink">
            {helperName
              ? t("ledger.helpersDefault", { name: helperName })
              : t("ledger.defaultLabel")}
          </div>
          <div className="mt-1 flex flex-wrap gap-2">
            {/* eslint-disable-next-line i18next/no-literal-string -- values, not words */}
            {(["rest", "premium"] as const).map((k) => (
              <Button
                key={k}
                variant={ledgerDefault === k ? "default" : "outline"}
                onClick={async () => {
                  // Tapping the selected option clears the override rather
                  // than being a no-op -- that is the only way back to
                  // "follow employment" without a third button.
                  setSavingDefault(true);
                  try {
                    await onSetDefault(ledgerDefault === k && isExplicitDefault ? null : k);
                  } finally {
                    setSavingDefault(false);
                  }
                }}
                aria-pressed={ledgerDefault === k}
                disabled={savingDefault}
              >
                {k === "rest" ? t("ledger.bankedRest") : t("ledger.restDayPremium")}
              </Button>
            ))}
          </div>
          {/* Which of the two states this is matters. Unset means nobody has
              chosen -- it is NOT derived from live-in/live-out, deliberately
              (supabase/fix-resolution-default-to-rest.sql): while rest-day
              premium is not paid in cash both tags are taken as time off, so
              a helper should only carry the premium tag because a manager
              decided it. Tapping the selected option clears it back to here. */}
          <p className="mt-1 text-small text-muted-ink">
            {isExplicitDefault ? t("ledger.setForHelper") : t("ledger.notSetDefaults")}
          </p>
        </div>
      )}

      {monthEntries.length === 0 ? (
        <p className="mt-2 text-small text-muted-ink">
          {t("ledger.noAfterHoursYet")}{" "}
          {audience === "helper" ? t("ledger.restWell") : t("ledger.nothingToReconcile")}
        </p>
      ) : (
        <>
          <div className="mt-2">
            <Button variant="outline" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {open
                ? t("ledger.hideEntries")
                : t("ledger.showEntries", { count: monthEntries.length })}
            </Button>
          </div>
          {open && (
            <ul className="mt-2 divide-y divide-neutral-tint border-t border-neutral-tint">
              {monthEntries.map((e) => {
                const meta = reasonLabel(e.reason);
                const mins = ledgerEntryMinutes(e);
                return (
                  <li key={e.id}>
                    <ListRow
                      leading={
                        memberInitial ? (
                          <Avatar initials={memberInitial} colorKey={e.helperId} />
                        ) : undefined
                      }
                      title={e.title}
                      meta={`${formatTimeOfDay(e.startTs)} → ${formatTimeOfDay(e.doneTs)}`}
                      trailing={
                        <span className="flex flex-col items-end">
                          <span className="text-item font-semibold tabular-nums text-foreground">
                            {fmtHoursMinutes(mins)}
                          </span>
                          <span className="text-small text-muted-ink">
                            {e.resolution === "premium"
                              ? t("ledger.restDayPremiumLower")
                              : t("ledger.bankedRestLower")}
                          </span>
                        </span>
                      }
                    />
                    <div className="flex flex-wrap items-center gap-2 pb-2">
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
                      <div className="flex flex-wrap gap-2">
                        {/* eslint-disable-next-line i18next/no-literal-string -- values, not words */}
                        {(["rest", "premium"] as const).map((k) => (
                          <Button
                            key={k}
                            variant={e.resolution === k ? "default" : "outline"}
                            onClick={() => onUpdateEntry(e.id, { resolution: k })}
                            aria-pressed={e.resolution === k}
                          >
                            {k === "rest" ? t("ledger.bankedRest") : t("ledger.restDayPremium")}
                          </Button>
                        ))}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
