import { currentT } from "@/lib/i18n/current-t";
import { ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Avatar } from "@/components/shared/avatar";
import { HelpTip } from "@/components/shared/help-tip";
import { Segmented } from "@/components/shared/segmented";
import { StatusChip, type ChipStatus } from "@/components/shared/status-chip";
import { Card, CardTitle } from "@/components/ui/card";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { fmtPeso } from "@/features/groceries/grocery.utils";
import { StaffScopeBar } from "@/features/teams/components/staff-scope-bar";
import { useStaffScope } from "@/features/teams/hooks/use-staff-scope";
import { LARGE_STAFF } from "@/features/teams/teams.constants";

import { useHouseholdPayroll, type PayrollState } from "../hooks/use-household-payroll";
import { formatCutoffRange } from "../pay.utils";
import { manualAckState } from "../payslip-ack";
import { earlierOwed } from "../period-estimate";
import { useT } from "@/lib/i18n/locale-context";
import { lazyMessages } from "@/lib/i18n/lazy-messages";
import { richText } from "@/lib/i18n/rich-text";

const STATE_LABEL: Record<PayrollState, string> = lazyMessages({
  due: "pay.stateDue",
  in_flight: "pay.stateSending",
  needs_review: "pay.stateNeedsReview",
  paid: "pay.statePaid",
});

const STATE_CHIP: Record<PayrollState, ChipStatus> = {
  due: "onit",
  in_flight: "onit",
  needs_review: "onhold",
  paid: "done",
};

/** A paid row whose payment was recorded outside Linara and not yet confirmed. */
const ACK_LABEL = lazyMessages({ recorded: "pay.ackRecorded", disputed: "pay.ackDisputed" });
const ACK_CHIP: Record<"recorded" | "disputed", ChipStatus> = {
  recorded: "onit",
  disputed: "onhold",
};

/**
 * Every helper's pay for their current cutoff, on one card (client feedback,
 * 2026-10-02: "option to view total staff salaries due. Right now shows one
 * by one", and say which cutoff it is). Same numbers as the Pass's payroll
 * dial (useHouseholdPayroll). A row opens that helper's payslips and pay
 * buttons below; nothing is paid from here.
 */
export function PayrollSummary({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (helperId: string) => void;
}) {
  const t = useT();
  // Staff shared in from another household are paid there, not here.
  const {
    vales,
    payslips,
    payPeriods,
    employedHelpers: activeHelpers,
    session,
    timeOff,
  } = useAppStores();
  const payroll = useHouseholdPayroll({
    token: session.token,
    ready: session.status === "authed",
    helpers: activeHelpers,
    vales: vales.vales,
    payslips: payslips.payslips,
    payPeriods: payPeriods.byHelper,
    leaveVersion: timeOff.leave,
  });

  // Cutoffs before this one that closed unpaid. The card is about the current
  // cutoff, but "Still to pay ₱0" while earlier ones were owed sent managers
  // away thinking nothing was due. Estimates before vale, as the unpaid
  // periods card shows them.
  const earlier = new Map(
    activeHelpers.map((h) => [h.id, earlierOwed(h, payPeriods.missed(h.id))]),
  );
  const earlierTotal = [...earlier.values()].reduce((sum, n) => sum + n, 0);

  const staff = useStaffScope();
  const [stateFilter, setStateFilter] = useState<"all" | "unpaid">("all");

  if (activeHelpers.length === 0) return null;

  // A large payroll narrows by name, team and label, and to what's still
  // unpaid, and subtotals by team. The heading's figures stay the household's.
  const rows = staff
    .apply(
      payroll.rows.map((r) => ({
        ...r,
        id: r.helper.id,
        name: r.helper.name,
        teamId: r.helper.teamId,
      })),
    )
    .filter(
      (r) => stateFilter === "all" || r.state !== "paid" || (earlier.get(r.helper.id) ?? 0) > 0,
    );
  const groups = staff.group(rows);
  const large = payroll.rows.length > LARGE_STAFF;

  const ranges = new Set(
    payroll.rows.flatMap((r) =>
      r.cutoff ? [formatCutoffRange(r.cutoff.cutoffStart, r.cutoff.cutoffEnd)] : [],
    ),
  );
  // Semi-monthly and monthly helpers can be on different cutoffs at once.
  const heading = ranges.size === 1 ? [...ranges][0] : currentT()("pay.currentCutoffs");
  const total = payroll.rows.reduce((sum, r) => sum + r.netPay, 0);
  const paidCount = payroll.rows.filter((r) => r.state === "paid").length;

  const title = t("pay.payrollHeading", { heading: payroll.loading ? "…" : heading });

  return (
    <Card aria-labelledby="payroll-summary-title" role="region">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <CardTitle id="payroll-summary-title">{title}</CardTitle>
            <HelpTip
              title={title}
              body={t("pay.helpPayroll")}
              label={t("dashboard.aboutScreen", { title })}
            />
          </div>
          <p className="mt-0.5 text-small tabular-nums text-muted-ink">
            {payroll.loading
              ? t("pay.checkingThisCutoff")
              : t("pay.paidThisCutoffSummary", {
                  paidCount,
                  totalCount: payroll.rows.length,
                  totalAmount: fmtPeso(total),
                })}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-small text-muted-ink">{t("pay.stillToPay")}</div>
          <div className="text-date-line font-bold tabular-nums text-foreground">
            {payroll.loading ? "—" : fmtPeso(payroll.dueTotal + earlierTotal)}
          </div>
          {!payroll.loading && earlierTotal > 0 && (
            <div className="text-small font-semibold tabular-nums text-rose-ink">
              {t("pay.fromEarlierCutoffs", {
                amount: payroll.dueTotal === 0 ? t("pay.all") : fmtPeso(earlierTotal),
              })}
            </div>
          )}
        </div>
      </div>

      {staff.show && (
        <div className="mt-2">
          <StaffScopeBar api={staff} shown={rows.length} total={payroll.rows.length} />
        </div>
      )}
      {large && (
        <div className="mt-2">
          <Segmented
            label={t("pay.whichPayToShow")}
            options={[
              { key: "all", label: t("pay.everyone") },
              { key: "unpaid", label: t("pay.stillToPay") },
            ]}
            value={stateFilter}
            onChange={setStateFilter}
          />
        </div>
      )}

      {groups ? (
        groups.map((g) => {
          const due = g.items.reduce(
            (n, r) => n + (r.state !== "paid" ? r.netPay : 0) + (earlier.get(r.helper.id) ?? 0),
            0,
          );
          return (
            <PayGroup
              key={g.key}
              title={g.title}
              subtitle={
                payroll.loading ? "…" : currentT()("pay.stillToPayAmount", { amount: fmtPeso(due) })
              }
            >
              {g.items.map(payRow)}
            </PayGroup>
          );
        })
      ) : (
        <PayGroup>{rows.map(payRow)}</PayGroup>
      )}
      {rows.length === 0 && (
        <p className="py-4 text-center text-body text-muted-ink">{t("pay.nobodyToShow")}</p>
      )}
    </Card>
  );

  function payRow(r: (typeof rows)[number]) {
    const selected = r.helper.id === selectedId;
    const ack = r.state === "paid" ? manualAckState(r.payslip) : null;
    const owedBefore = earlier.get(r.helper.id) ?? 0;
    return (
      <button
        key={r.helper.id}
        type="button"
        onClick={() => onSelect(r.helper.id)}
        aria-current={selected ? "true" : undefined}
        className={`-mx-1 flex min-h-11 w-[calc(100%+0.5rem)] items-center gap-3 rounded-field px-1 py-2 text-left transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100 ${
          selected ? "bg-sage-tint/50" : ""
        }`}
      >
        <Avatar single initials={r.helper.initials} colorKey={r.helper.id} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="block truncate text-item font-semibold text-foreground">
            {r.helper.name}
          </span>
          <span className="line-clamp-2 break-words text-small text-muted-ink">
            {r.cutoff ? formatCutoffRange(r.cutoff.cutoffStart, r.cutoff.cutoffEnd) : "…"}
            {r.valeDeductions > 0 ? ` · −${fmtPeso(r.valeDeductions)} vale` : ""}
            {r.unpaidLeaveDeduction > 0
              ? t("pay.unpaidLeaveCut", { amount: fmtPeso(r.unpaidLeaveDeduction) })
              : ""}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="block text-item font-semibold tabular-nums text-foreground">
            {payroll.loading ? "—" : fmtPeso(r.netPay)}
          </span>
          <StatusChip status={ack ? ACK_CHIP[ack] : STATE_CHIP[r.state]}>
            {ack ? ACK_LABEL[ack] : STATE_LABEL[r.state]}
          </StatusChip>
          {!payroll.loading && owedBefore > 0 && (
            <span className="block text-small font-semibold tabular-nums text-rose-ink">
              {richText(t("pay.earlier"), { value: fmtPeso(owedBefore) })}
            </span>
          )}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-ink" aria-hidden />
      </button>
    );
  }
}

/** A team's rows on the payroll card, under its name and what it's still owed. */
function PayGroup({
  title,
  subtitle,
  children,
}: {
  title?: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="mt-2">
      {title && (
        <h3 className="flex items-baseline justify-between gap-2 pb-1 text-item font-semibold text-foreground">
          {title}
          {subtitle && (
            <span className="text-small font-semibold tabular-nums text-muted-ink">{subtitle}</span>
          )}
        </h3>
      )}
      <div className="divide-y divide-neutral-tint border-t border-neutral-tint">{children}</div>
    </div>
  );
}
