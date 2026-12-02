import { dateLocale } from "@/lib/i18n/date-locale";
import { ChevronDown, ChevronUp, History } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { ListRow, ListRows } from "@/components/shared/list-row";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { ValeRequest } from "@/features/ledger/ledger.types";
import { MissedPeriodsCard } from "@/features/pay/components/missed-periods-card";
import { periodEstimate } from "@/features/pay/period-estimate";
import { PayslipHistory } from "@/features/pay/components/payslip-history";
import type { PayPeriodStore } from "@/features/pay/hooks/use-pay-periods";
import type { PaymentTarget } from "@/features/pay/hooks/use-payslips";
import { useUnpaidLeaveDue } from "@/features/pay/hooks/use-unpaid-leave-due";
import type { ManualPayment, Payslip, PayoutChannelCode } from "@/features/pay/pay.types";
import { PAY_HR_ENABLED } from "@/lib/pay-hr";

import type { Helper, Invite } from "../people.types";
import { findHelper, initialsOf } from "../people.utils";
import { SectionTitle } from "./people-ui";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const shortDate = (ymd: string) =>
  new Date(`${ymd}T00:00:00`).toLocaleDateString(dateLocale(), {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

/**
 * Members who have left (KNOWN_GAPS.md O4 / C60). The household's record of
 * them stays readable here -- RA 10361 makes keeping it the employer's job --
 * and this is where whatever they're still owed goes out: the final cutoff,
 * any period that closed unpaid, and 13th-month pay, each by GCash/Maya or
 * recorded as paid outside Linara for her to confirm. Someone who comes back
 * is invited again, as a new employment.
 */
export function PastStaffSection({
  pastStaff,
  helpers,
  payslips,
  payPeriods,
  vales,
  token,
  canPay,
  onPayNow,
  onReconcile,
  onRecordOffApp,
  onWithdrawOffApp,
}: {
  pastStaff: Invite[];
  helpers: Helper[];
  payslips: Payslip[];
  payPeriods: PayPeriodStore;
  vales: ValeRequest[];
  token: string | null;
  canPay: boolean;
  onPayNow: (
    helperId: string,
    channelCode: PayoutChannelCode,
    target?: PaymentTarget,
  ) => Promise<{ status: Payslip["payoutStatus"] }>;
  onReconcile: (payslipId: string) => Promise<{ status: string; changed: boolean }>;
  onRecordOffApp: (
    helperId: string,
    payment: ManualPayment,
    target?: PaymentTarget,
  ) => Promise<unknown>;
  onWithdrawOffApp: (payslipId: string) => Promise<void>;
}) {
  const t = useT();
  const [open, setOpen] = useState<string | null>(null);
  const payslipsVersion = payslips.map((p) => `${p.id}:${p.payoutStatus}`).join(",");
  // A final cutoff takes unpaid leave up to her last day, even leave that ran past it.
  const finalLeave = useUnpaidLeaveDue(
    token,
    pastStaff.flatMap((inv) => {
      const finalPeriod = (payPeriods.byHelper[inv.id] ?? []).find((p) => p.isFinal);
      return finalPeriod && !finalPeriod.payslipId
        ? [{ helperId: inv.id, cutoffEnd: finalPeriod.workedEnd, final: true }]
        : [];
    }),
    payslipsVersion,
  );

  if (pastStaff.length === 0) return null;

  return (
    <Card>
      <SectionTitle title={t("people.pastStaff")} tip={t("people.peopleWhoWorkedHereTheir")} />
      <ListRows>
        {pastStaff.map((inv) => {
          const helper = findHelper(inv.id, helpers);
          const periods = payPeriods.byHelper[inv.id] ?? [];
          const finalPeriod = periods.find((p) => p.isFinal) ?? null;
          const missed = payPeriods.missed(inv.id);
          const unsettledVales = vales
            .filter(
              (v) => v.helperId === inv.id && v.status === "approved" && !v.settledInPayslipId,
            )
            .reduce((sum, v) => sum + v.amount, 0);
          const owed = (finalPeriod && !finalPeriod.payslipId ? 1 : 0) + missed.length;
          const isOpen = open === inv.id;
          const name = inv.claimedName || inv.name;

          return (
            <div key={inv.id} className="py-1">
              <ListRow
                leading={<Avatar single initials={initialsOf(name)} colorKey={inv.id} size="md" />}
                title={name}
                meta={`${inv.station} · ${t("people.workedRange", {
                  start: inv.startedOn ? shortDate(inv.startedOn) : "—",
                  end: inv.endedOn ? shortDate(inv.endedOn) : "—",
                })}`}
                trailing={<StatusChip status="todo">{t("people.ended")}</StatusChip>}
              />
              {PAY_HR_ENABLED && (
                <div className="flex flex-wrap items-center gap-2 pb-1 pl-11">
                  {owed > 0 ? (
                    <StatusChip status="onhold">
                      {t("people.paymentsDue", { count: owed })}
                    </StatusChip>
                  ) : periods.length > 0 ? (
                    <StatusChip status="done">{t("people.paidUp")}</StatusChip>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    onClick={() => setOpen(isOpen ? null : inv.id)}
                    aria-expanded={isOpen}
                  >
                    {richText(t("people.payAndPayslips"), {
                      el1: <History />,
                      value: isOpen ? <ChevronUp /> : <ChevronDown />,
                    })}
                  </Button>
                </div>
              )}
              {isOpen && PAY_HR_ENABLED && (
                <div className="mt-2 space-y-3 pb-2">
                  <PayslipHistory
                    helper={helper}
                    payslips={payslips}
                    cutoff={
                      finalPeriod
                        ? { cutoffStart: finalPeriod.workedStart, cutoffEnd: finalPeriod.workedEnd }
                        : null
                    }
                    label={t("people.finalPay")}
                    estimate={
                      finalPeriod
                        ? Math.max(
                            0,
                            periodEstimate(helper, finalPeriod) -
                              unsettledVales -
                              finalLeave(inv.id, finalPeriod.workedEnd).deduction,
                          )
                        : undefined
                    }
                    onPayNow={onPayNow}
                    onReconcile={onReconcile}
                    onRecordOffApp={
                      canPay ? (id, payment) => onRecordOffApp(id, payment) : undefined
                    }
                    onWithdrawOffApp={canPay ? onWithdrawOffApp : undefined}
                  />
                  <MissedPeriodsCard
                    helper={helper}
                    missed={missed}
                    token={token}
                    payslipsVersion={payslipsVersion}
                    unsettledVales={unsettledVales}
                    canPay={canPay}
                    onPayNow={(id, channel, target) => onPayNow(id, channel, target)}
                    onRecordOffApp={(id, payment, target) => onRecordOffApp(id, payment, target)}
                  />
                </div>
              )}
            </div>
          );
        })}
      </ListRows>
    </Card>
  );
}
