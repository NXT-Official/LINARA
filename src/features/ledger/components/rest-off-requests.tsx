import { useCallback, useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { toast } from "sonner";

import { Avatar } from "@/components/shared/avatar";
import { HelpTip } from "@/components/shared/help-tip";
import { ListRow } from "@/components/shared/list-row";
import { StatusChip, type ChipStatus } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { fmtHM12 } from "@/lib/time";
import type { Helper } from "@/features/people/people.types";

import {
  decideRestOffRequestFn,
  getRestOwedBalanceFn,
  listRestOffRequestsFn,
  type RestOffRequestRow,
} from "../rest-off.actions";
import { fmtHoursMinutes } from "../ledger.utils";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { lazyMessages } from "@/lib/i18n/lazy-messages";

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
}: {
  helper: Helper | null;
  token: string | null;
  ready: boolean;
  /** After an approve or decline, so the calendars and availability catch up. */
  onDecided?: () => void;
}) {
  const t = useT();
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

  const title = t("ledger.restOffRequests");

  return (
    <Card>
      <div className="flex items-center gap-1.5">
        <CardTitle>{title}</CardTitle>
        <HelpTip
          title={title}
          body={t("ledger.timeOffInLieuAccrued")}
          label={t("dashboard.aboutScreen", { title })}
        />
      </div>
      <div className="mt-1 text-date-line font-bold tabular-nums text-foreground">
        {t("ledger.restOwed", {
          time: balanceMin === null ? "…" : fmtHoursMinutes(balanceMin),
        })}
      </div>

      {pending.length === 0 && decided.length === 0 && (
        <p className="mt-2 border-t border-neutral-tint pt-2 text-small text-muted-ink">
          {richText(t("ledger.walangRestOffRequestCan"), { short: helper.short })}
        </p>
      )}

      {pending.length > 0 && (
        <div className="mt-2 divide-y divide-neutral-tint border-t border-neutral-tint">
          {pending.map((r) => (
            <div key={r.id}>
              <ListRow
                leading={<Avatar initials={helper.initials} colorKey={helper.id} />}
                title={
                  <span className="tabular-nums">
                    {r.rest_date} · {fmtHM12(r.start_time)}–{fmtHM12(r.end_time)}
                  </span>
                }
                meta={
                  <span className="tabular-nums">
                    {fmtHoursMinutes(r.minutes)}
                    {r.note ? ` · ${r.note}` : ""}
                  </span>
                }
                trailing={
                  <StatusChip status={STATUS_CHIP[r.status]}>{STATUS_LABEL[r.status]}</StatusChip>
                }
              />
              <div className="flex flex-wrap gap-2 pb-2 pl-10">
                <Button onClick={() => decide(r.id, "approved")} disabled={deciding !== null}>
                  <Check aria-hidden /> {t("ledger.approve")}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => decide(r.id, "declined")}
                  disabled={deciding !== null}
                >
                  <X aria-hidden /> {t("ledger.decline")}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {decided.length > 0 && (
        <div className="mt-2 divide-y divide-neutral-tint border-t border-neutral-tint">
          {decided.map((r) => (
            <ListRow
              key={r.id}
              leading={<Avatar initials={helper.initials} colorKey={helper.id} />}
              title={<span className="tabular-nums">{r.rest_date}</span>}
              meta={
                <span className="tabular-nums">
                  {fmtHoursMinutes(r.minutes)}
                  {r.decline_reason ? ` · ${r.decline_reason}` : ""}
                </span>
              }
              trailing={
                <StatusChip status={STATUS_CHIP[r.status]}>{STATUS_LABEL[r.status]}</StatusChip>
              }
            />
          ))}
        </div>
      )}
    </Card>
  );
}
