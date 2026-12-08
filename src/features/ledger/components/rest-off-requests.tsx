import { useCallback, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { LearnMore } from "@/components/shared/help-tip";
import { StatusChip, type ChipStatus } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LEARN_MORE_TIGHT } from "@/features/pay/learn-more-tight";
import { formatRequestDate } from "@/features/pay/money-members";
import type { Helper } from "@/features/people/people.types";
import { shownHM } from "@/lib/time";

import {
  decideRestOffRequestFn,
  getRestOwedBalanceFn,
  listRestOffRequestsFn,
  type RestOffRequestRow,
} from "../rest-off.actions";
import { fmtHoursMinutes } from "../ledger.utils";
import { useIntlLocale, useT } from "@/lib/i18n/locale-context";
import { lazyMessages } from "@/lib/i18n/lazy-messages";

/** The drawn Decline and Approve buttons (hm-46): 32px tall; the 44px tap target is an invisible hit area. */
const ACTION_BUTTON =
  "relative h-8 min-h-0 rounded-field px-3 text-[11.5px] font-bold after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']";

const STATUS_CHIP: Record<RestOffRequestRow["status"], ChipStatus> = {
  pending: "onit",
  approved: "done",
  declined: "onhold",
  cancelled: "todo",
};

const STATUS_LABEL: Record<RestOffRequestRow["status"], string> = lazyMessages({
  pending: "ledger.statusPending",
  approved: "ledger.statusApproved",
  declined: "ledger.statusDeclined",
  cancelled: "ledger.statusCancelled",
});

/**
 * The "Rest owed" card of a member's money page (hm-46, hm-45): the balance,
 * the time-off requests waiting on the manager, and (as `offShift`) this
 * month's off-shift work.
 *
 * Manager-facing half of the rest-off flow: the helper asks for time off from
 * LINARA_MOBILE, this approves or declines it, and approval debits the
 * accrued balance (supabase/add-rest-off-requests.sql).
 *
 * Balance comes from `rest_owed_balance_minutes` rather than being summed in
 * the browser, so it is the same number the helper sees and the same one the
 * approval guard enforces -- the manager can never be looking at a balance the
 * database disagrees with.
 */
export function RestOffRequests({
  helper,
  token,
  ready,
  onDecided,
  addedThisMonthMin,
  premiumThisMonthMin = 0,
  offShift,
}: {
  helper: Helper | null;
  token: string | null;
  ready: boolean;
  /** After an approve or decline, so the calendars and availability catch up. */
  onDecided?: () => void;
  /** Rest added this month (minutes); the green pill shows when it is above zero. */
  addedThisMonthMin?: number | null;
  /** Of this month's entries, the minutes taken at rest-day premium. */
  premiumThisMonthMin?: number;
  /** The "Off-shift work" section, after the requests. */
  offShift?: ReactNode;
}) {
  const t = useT();
  const locale = useIntlLocale();
  const [requests, setRequests] = useState<RestOffRequestRow[]>([]);
  const [balanceMin, setBalanceMin] = useState<number | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!token || !helper) return;
    const [rows, balance] = await Promise.all([
      listRestOffRequestsFn({ data: { token } }),
      getRestOwedBalanceFn({ data: { token, helperId: helper.id } }),
    ]);
    setRequests(rows.filter((r) => r.helper_id === helper.id));
    setBalanceMin(balance.minutes);
  }, [token, helper]);

  useEffect(() => {
    if (!ready || !token || !helper) return;
    refresh().catch((err) => {
      console.error("[RestOffRequests] Failed to load:", err);
    });
  }, [ready, token, helper, refresh]);

  if (!helper) return null;

  const decide = async (id: string, decision: "approved" | "declined") => {
    if (!token) return;
    setDeciding(id);
    try {
      const res = await decideRestOffRequestFn({ data: { token, requestId: id, decision } });
      await refresh();
      onDecided?.();
      toast.success(
        decision === "approved"
          ? t("ledger.approvedRestLeft", { left: fmtHoursMinutes(res.balanceAfter) })
          : t("ledger.requestDeclined"),
      );
    } catch (err) {
      // The guard can legitimately refuse here -- e.g. another manager approved
      // something else first and the balance no longer covers this.
      toast.error(err instanceof Error ? err.message : t("ledger.requestNotUpdated"));
      await refresh().catch(() => {});
    } finally {
      setDeciding(null);
    }
  };

  const pending = requests.filter((r) => r.status === "pending");
  const decided = requests.filter((r) => r.status !== "pending");
  const divider = "mt-4 border-t border-neutral-tint pt-[13px]";

  return (
    <Card aria-labelledby="rest-owed-title" role="region" className="p-[18px] pt-4">
      <h2
        id="rest-owed-title"
        className="text-[11px] font-bold uppercase leading-none tracking-wide text-muted-ink"
      >
        {t("ledger.restOwedLabel")}
      </h2>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[28px] font-bold leading-tight tabular-nums text-foreground">
          {balanceMin === null ? "…" : fmtHoursMinutes(balanceMin)}
        </span>
        {addedThisMonthMin != null && addedThisMonthMin > 0 && (
          <span className="rounded-full bg-sage-tint px-3 py-[3px] text-[11.5px] font-semibold text-header-green">
            {t("ledger.addedThisMonth", { time: fmtHoursMinutes(addedThisMonthMin) })}
          </span>
        )}
      </div>
      <LearnMore
        linkLabel={t("ledger.learnMore")}
        className={LEARN_MORE_TIGHT}
        compact
        body={t("ledger.restOwedHelp", { name: helper.short })}
      />
      <p className="mt-1 text-[12.5px] leading-[1.5] text-muted-ink">{t("ledger.restOwedLead")}</p>
      {premiumThisMonthMin > 0 && (
        <p className="mt-1 text-small text-muted-ink">
          {t("ledger.premiumThisMonth", { time: fmtHoursMinutes(premiumThisMonthMin) })}
        </p>
      )}

      <section aria-labelledby="time-off-title" className={divider}>
        <div className="flex items-baseline justify-between gap-3">
          <h3 id="time-off-title" className="text-[13.5px] font-bold text-foreground">
            {t("ledger.timeOffRequests")}
          </h3>
          {pending.length > 0 && (
            <span className="shrink-0 text-[11.5px] text-muted-ink">
              {t("ledger.waitingCount", { count: pending.length })}
            </span>
          )}
        </div>

        {balanceMin !== null && pending.length === 0 && decided.length === 0 && (
          <p className="mt-1 text-[12.5px] text-muted-ink">
            {t("ledger.noTimeOffRequests", { name: helper.short })}
          </p>
        )}

        {pending.length > 0 && (
          <ul className="divide-y divide-neutral-tint">
            {pending.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 pb-0 pt-2.5">
                <div className="min-w-0 flex-1 basis-40">
                  <div className="text-[13.5px] font-bold tabular-nums text-foreground">
                    {formatRequestDate(r.rest_date, locale)} · {fmtHoursMinutes(r.minutes)}
                  </div>
                  <div className="text-[11.5px] tabular-nums text-muted-ink">
                    {shownHM(r.start_time)} – {shownHM(r.end_time)}
                  </div>
                  {r.note ? (
                    <div className="text-[12.5px] text-muted-ink [overflow-wrap:anywhere]">
                      {t("ledger.quotedNote", { note: r.note })}
                    </div>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    variant="secondary"
                    className={`${ACTION_BUTTON} text-muted-ink`}
                    onClick={() => decide(r.id, "declined")}
                    disabled={deciding !== null}
                  >
                    {t("ledger.decline")}
                  </Button>
                  <Button
                    className={ACTION_BUTTON}
                    onClick={() => decide(r.id, "approved")}
                    disabled={deciding !== null}
                  >
                    {t("ledger.approve")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {decided.length > 0 && (
          <ul className="mt-1 divide-y divide-neutral-tint">
            {decided.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <div className="text-item text-foreground tabular-nums">
                    {formatRequestDate(r.rest_date, locale)} · {fmtHoursMinutes(r.minutes)}
                  </div>
                  {r.decline_reason ? (
                    <div className="text-small text-muted-ink [overflow-wrap:anywhere]">
                      {t("ledger.quotedNote", { note: r.decline_reason })}
                    </div>
                  ) : null}
                </div>
                <StatusChip status={STATUS_CHIP[r.status]}>{STATUS_LABEL[r.status]}</StatusChip>
              </li>
            ))}
          </ul>
        )}
      </section>

      {offShift && <div className={divider}>{offShift}</div>}
    </Card>
  );
}
