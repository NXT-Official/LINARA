import { dateLocale } from "@/lib/i18n/date-locale";
import { Banknote, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Avatar } from "@/components/shared/avatar";
import { CappedList } from "@/components/shared/capped-list";
import { HelpTip } from "@/components/shared/help-tip";
import { ListRow } from "@/components/shared/list-row";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { fmtPeso } from "@/features/groceries/grocery.utils";
import type { Helper } from "@/features/people/people.types";

import type { PaymentTarget } from "../hooks/use-payslips";
import { daysWorked } from "../net-pay";
import { periodEstimate } from "../period-estimate";
import { getThirteenthMonthFn } from "../pay.actions";
import type {
  ManualPayment,
  PayPeriod,
  Payslip,
  PayoutChannelCode,
  ThirteenthMonth,
} from "../pay.types";
import { formatCutoffRange } from "../pay.utils";
import { XENDIT_PAYOUTS_ON } from "../payout-mode";
import { PayDirectModal } from "./pay-direct-modal";
import { PayoutConfirmModal } from "./payout-confirm-modal";
import { RecordPaymentModal } from "./record-payment-modal";
import { richText } from "@/lib/i18n/rich-text";
import { useT } from "@/lib/i18n/locale-context";

const longDay = (ymd: string) =>
  new Date(`${ymd}T00:00:00`).toLocaleDateString(dateLocale(), { month: "short", day: "numeric" });

type Recording = { target: PaymentTarget; label: string; estimate: number };
type Paying = Recording & { channel: PayoutChannelCode };

/**
 * Pay periods that closed with nothing paid (KNOWN_GAPS.md O16), and her
 * 13th-month pay (O15). Each can go out through Linara (GCash/Maya) or be
 * recorded as paid outside it, for her to confirm. The current cutoff lives
 * in PayslipHistory above; this is everything else still owed.
 */
export function MissedPeriodsCard({
  id,
  helper,
  missed,
  token,
  payslipsVersion,
  unsettledVales,
  canPay,
  onPayNow,
  onRecordOffApp,
}: {
  /** For a link that scrolls here (Money opened from Needs You). */
  id?: string;
  helper: Helper;
  missed: PayPeriod[];
  token: string | null;
  /** Changes when a payslip is written, so 13th-month status refetches. */
  payslipsVersion: string;
  /** Approved vale not yet deducted: comes off whichever payment goes first. */
  unsettledVales: number;
  canPay: boolean;
  onPayNow: (
    helperId: string,
    channel: PayoutChannelCode,
    target: PaymentTarget,
  ) => Promise<{ status: Payslip["payoutStatus"] }>;
  onRecordOffApp: (
    helperId: string,
    payment: ManualPayment,
    target: PaymentTarget,
  ) => Promise<unknown>;
}) {
  const t = useT();
  const [thirteenth, setThirteenth] = useState<ThirteenthMonth | null>(null);
  /** The payment whose confirm step is open; nothing is sent until it's confirmed. */
  const [paying, setPaying] = useState<Paying | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  // Paying her GCash / Maya directly (KNOWN_GAPS O35).
  const [payingDirect, setPayingDirect] = useState<Recording | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getThirteenthMonthFn({ data: { token, helperId: helper.id } })
      .then((t) => !cancelled && setThirteenth(t))
      .catch(() => !cancelled && setThirteenth(null));
    return () => {
      cancelled = true;
    };
  }, [token, helper.id, payslipsVersion]);

  const showThirteenth = thirteenth && thirteenth.amount > 0;
  if (missed.length === 0 && !showThirteenth) return null;
  // Before vale: whatever is still owed comes off only the first payment.
  const missedTotal = missed.reduce((sum, p) => sum + periodEstimate(helper, p), 0);

  // A plain function, not a component: defined per render, it would remount.
  const actions = ({ target, label, estimate }: Recording) =>
    canPay ? (
      <div className="flex flex-wrap gap-2 pb-2 pl-10">
        {!XENDIT_PAYOUTS_ON && (
          <Button
            onClick={() => setPayingDirect({ target, label, estimate })}
            aria-label={t("pay.payByGcashOrMayaTo", { name: label })}
          >
            {richText(t("pay.gcashOrMaya"), { el1: <Smartphone aria-hidden /> })}
          </Button>
        )}
        {XENDIT_PAYOUTS_ON && (
          <>
            <Button
              onClick={() => setPaying({ target, label, estimate, channel: "PH_GCASH" })}
              aria-label={t("pay.payViaGcashTo", { name: label })}
            >
              {richText(t("pay.gcash"), { el1: <Smartphone aria-hidden /> })}
            </Button>
            <Button
              variant="outline"
              onClick={() => setPaying({ target, label, estimate, channel: "PH_PAYMAYA" })}
              aria-label={t("pay.payViaMayaTo", { name: label })}
            >
              {richText(t("pay.maya"), { el1: <Smartphone aria-hidden /> })}
            </Button>
          </>
        )}
        <Button variant="outline" onClick={() => setRecording({ target, label, estimate })}>
          {richText(t("pay.paidOutsideLinara2"), { el1: <Banknote aria-hidden /> })}
        </Button>
      </div>
    ) : null;

  const missedTitle = t("pay.unpaidPayPeriods", { count: missed.length });

  return (
    <Card id={id} className="scroll-mt-20">
      {missed.length > 0 && (
        <>
          <div className="flex items-center gap-1.5">
            <CardTitle>
              {missedTitle}
              {missed.length > 1 && (
                <span className="font-normal tabular-nums text-muted-ink">
                  {" · "}
                  {fmtPeso(missedTotal)}
                </span>
              )}
            </CardTitle>
            <HelpTip
              title={missedTitle}
              body={t("pay.helpMissed")}
              label={t("dashboard.aboutScreen", { title: missedTitle })}
            />
          </div>
          {unsettledVales > 0 && (
            <p className="mt-1 text-small tabular-nums text-muted-ink">
              {t("pay.valeStillOwedSuffix", { amount: fmtPeso(unsettledVales) }).trim()}
            </p>
          )}
          <CappedList
            noun={["period", "periods"]}
            className="mt-2 divide-y divide-neutral-tint border-t border-neutral-tint"
          >
            {missed.map((period) => {
              const estimate = periodEstimate(helper, period);
              const partial =
                period.workedStart !== period.fullStart || period.workedEnd !== period.fullEnd;
              const label = formatCutoffRange(period.workedStart, period.workedEnd);
              return (
                <div key={period.fullStart}>
                  <ListRow
                    leading={<Avatar single initials={helper.initials} colorKey={helper.id} />}
                    title={label}
                    meta={
                      partial
                        ? richText(t("pay.daysWorkedOfTheCutoff"), {
                            value: daysWorked(period.workedStart, period.workedEnd),
                          })
                        : undefined
                    }
                    trailing={
                      <span className="flex flex-col items-end gap-1">
                        <span className="text-item font-semibold tabular-nums text-foreground">
                          {fmtPeso(estimate)}
                        </span>
                        <StatusChip status="onhold">{t("pay.unpaidChip")}</StatusChip>
                      </span>
                    }
                  />
                  {actions({
                    target: { cutoffStart: period.fullStart },
                    label,
                    estimate,
                  })}
                </div>
              );
            })}
          </CappedList>
        </>
      )}

      {showThirteenth && thirteenth && (
        <div className={missed.length > 0 ? "mt-2 border-t border-neutral-tint pt-2" : ""}>
          <ListRow
            leading={<Avatar single initials={helper.initials} colorKey={helper.id} />}
            title={richText(t("pay.13thMonthPay"), { year: thirteenth.year })}
            trailing={
              <span className="text-item font-semibold tabular-nums text-foreground">
                {fmtPeso(thirteenth.amount)}
              </span>
            }
          />
          <p className="pb-2 pl-10 text-small tabular-nums text-muted-ink">
            {t("pay.twelfthOfBasicPay", {
              basic: fmtPeso(thirteenth.basicEarned),
              since: longDay(thirteenth.periodStart),
            })}{" "}
            {thirteenth.payslipId
              ? thirteenth.payslipStatus === "succeeded"
                ? t("pay.paidDot")
                : t("pay.onItsWayDot")
              : thirteenth.payable
                ? t("pay.dueByDate", { date: longDay(thirteenth.dueBy) })
                : t("pay.payableFromDueBy", {
                    from: longDay(thirteenth.payableFrom),
                    dueBy: longDay(thirteenth.dueBy),
                  })}
          </p>
          {thirteenth.payable &&
            actions({
              target: { kind: "thirteenth_month" },
              label: `13th-month pay ${thirteenth.year}`,
              estimate: thirteenth.amount,
            })}
        </div>
      )}

      {paying && (
        <PayoutConfirmModal
          helperName={helper.short}
          phone={helper.phone}
          channel={paying.channel}
          periodLabel={paying.label}
          estimate={paying.estimate}
          onClose={() => setPaying(null)}
          onConfirm={() => onPayNow(helper.id, paying.channel, paying.target)}
        />
      )}
      {payingDirect && (
        <PayDirectModal
          helperId={helper.id}
          helperName={helper.short}
          periodLabel={payingDirect.label}
          target={payingDirect.target}
          onClose={() => setPayingDirect(null)}
          onSubmit={async (payment) => {
            const result = await onRecordOffApp(helper.id, payment, payingDirect.target);
            toast.success(t("pay.recordedWillBeAskedTo", { short: helper.short }));
            return result;
          }}
        />
      )}
      {recording && (
        <RecordPaymentModal
          helperName={helper.short}
          periodLabel={recording.label}
          estimate={recording.estimate}
          onClose={() => setRecording(null)}
          onSubmit={async (payment) => {
            await onRecordOffApp(helper.id, payment, recording.target);
            toast.success(t("pay.recordedWillBeAskedTo2", { short: helper.short }));
          }}
        />
      )}
    </Card>
  );
}
