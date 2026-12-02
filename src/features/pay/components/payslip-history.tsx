import { currentT } from "@/lib/i18n/current-t";
import { useState } from "react";
import { Banknote, RefreshCw, Smartphone, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Avatar } from "@/components/shared/avatar";
import { HelpTip } from "@/components/shared/help-tip";
import { ListRow } from "@/components/shared/list-row";
import { StatusChip, type ChipStatus } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { fmtPeso } from "@/features/groceries/grocery.utils";
import type { Helper } from "@/features/people/people.types";

import type { HouseholdCutoff } from "../pay.actions";
import {
  METHOD_LABEL,
  type ManualPayment,
  type Payslip,
  type PayoutChannelCode,
} from "../pay.types";
import { formatAge, payoutStaleness } from "../payout-staleness";
import { formatCutoffRange } from "../pay.utils";
import { manualAckState } from "../payslip-ack";
import { payslipCovering } from "../payslip-match";
import { XENDIT_PAYOUTS_ON } from "../payout-mode";
import { PayDirectModal } from "./pay-direct-modal";
import { PayoutConfirmModal } from "./payout-confirm-modal";
import { RecordPaymentModal } from "./record-payment-modal";
import { useT } from "@/lib/i18n/locale-context";
import { lazyMessages } from "@/lib/i18n/lazy-messages";
import { richText } from "@/lib/i18n/rich-text";

/** Where an outside-Linara payment stands with the helper. */
export function AckChip({ payslip }: { payslip: Payslip }) {
  if (payslip.payoutProvider !== "manual" || !payslip.helperAck) return null;
  const { label, status } =
    payslip.helperAck === "confirmed"
      ? { label: currentT()("pay.ackConfirmed"), status: "done" as const }
      : payslip.helperAck === "disputed"
        ? { label: currentT()("pay.ackSaysNotReceived"), status: "onhold" as const }
        : { label: currentT()("pay.ackAwaiting"), status: "onit" as const };
  return <StatusChip status={status}>{label}</StatusChip>;
}

const STATUS_LABEL: Record<Payslip["payoutStatus"], string> = lazyMessages({
  pending_send: "pay.statusSending",
  processing: "pay.statusProcessing",
  succeeded: "pay.statePaid",
  failed: "pay.statusFailed",
  needs_review: "pay.stateNeedsReview",
});

const STATUS_CHIP: Record<Payslip["payoutStatus"], ChipStatus> = {
  pending_send: "onit",
  processing: "onit",
  succeeded: "done",
  failed: "onhold",
  needs_review: "onhold",
};

function StatusBadge({ status }: { status: Payslip["payoutStatus"] }) {
  return <StatusChip status={STATUS_CHIP[status]}>{STATUS_LABEL[status]}</StatusChip>;
}

/** The current cutoff's state: "Recorded" rather than "Paid" until an outside-Linara payment is confirmed. */
function CutoffBadge({ payslip }: { payslip: Payslip }) {
  const t = useT();
  const ack = manualAckState(payslip);
  if (!ack) return <StatusBadge status={payslip.payoutStatus} />;
  return ack === "disputed" ? (
    <StatusChip status="onhold">{t("pay.notReceived")}</StatusChip>
  ) : (
    <StatusChip status="onit">{t("pay.recorded")}</StatusChip>
  );
}

/**
 * The real "Pay Now" action + payslip history, replacing
 * architecture.md Section 5.3's "Future Phase 3" placeholder (KNOWN_GAPS.md
 * gap #9). Only shown for a real active helper -- payNow's channelCode
 * choice mirrors LegalContributionSplitCard's channel picker precedent
 * (GCash/Maya are the only two channels verified live against Xendit's
 * sandbox, see supabase/add-payslips-table.sql).
 */
export function PayslipHistory({
  helper,
  payslips,
  cutoff,
  label = currentT()("pay.currentCutoff"),
  estimate,
  onPayNow,
  onReconcile,
  onRecordOffApp,
  onWithdrawOffApp,
}: {
  helper: Helper | null;
  payslips: Payslip[];
  /**
   * The current cutoff, derived in Postgres and passed down -- never computed
   * here. `null` while it loads; the Pay buttons stay hidden until it arrives,
   * because without it we cannot tell whether this cutoff was already paid,
   * and showing "Pay via GCash" on a guess is exactly the bug Session B fixes.
   */
  cutoff: Pick<HouseholdCutoff, "cutoffStart" | "cutoffEnd"> | null;
  /** "Final pay" for a helper who has left; her cutoff ends on her last day. */
  label?: string;
  /** What the Pay buttons would send, when the caller knows it (final pay). */
  estimate?: number;
  onPayNow: (
    helperId: string,
    channelCode: PayoutChannelCode,
  ) => Promise<{ status: Payslip["payoutStatus"] }>;
  /** Asks Xendit what really happened to a stuck payout and writes the answer
   *  back. Offered only once `payoutStaleness` says the row has stopped
   *  moving -- see that module for why the two states get different fuses. */
  onReconcile: (payslipId: string) => Promise<{ status: string; changed: boolean }>;
  /** Records this cutoff as paid outside Linara (cash, bank, other). */
  onRecordOffApp?: (helperId: string, payment: ManualPayment) => Promise<unknown>;
  /** Takes back an outside-Linara record she hasn't confirmed. */
  onWithdrawOffApp?: (payslipId: string) => Promise<void>;
}) {
  const t = useT();
  /** The channel whose confirm step is open; nothing is sent until it's confirmed. */
  const [paying, setPaying] = useState<PayoutChannelCode | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [recording, setRecording] = useState(false);
  // Paying her GCash / Maya directly (KNOWN_GAPS O35).
  const [payingDirect, setPayingDirect] = useState(false);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);

  if (!helper) return null;

  const helperPayslips = payslips.filter((p) => p.helperId === helper.id);
  // By overlap: a first or final cutoff is stored with the days she worked.
  const currentCutoffPayslip = cutoff
    ? payslipCovering(helperPayslips, helper.id, cutoff.cutoffStart, cutoff.cutoffEnd)
    : undefined;

  const withdraw = async (payslipId: string) => {
    if (!onWithdrawOffApp) return;
    setWithdrawing(payslipId);
    try {
      await onWithdrawOffApp(payslipId);
      toast.success(t("pay.recordWithdrawnThePeriodIs"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("pay.couldntWithdraw"));
    } finally {
      setWithdrawing(null);
    }
  };

  // Recomputed on every render, which is enough: usePayslips polls every 15s
  // while anything is in flight, so the age refreshes with it rather than
  // needing a ticker of its own.
  const staleness = currentCutoffPayslip
    ? payoutStaleness(currentCutoffPayslip, Date.now())
    : { ageMinutes: 0, isStale: false, advice: null };

  const reconcile = async () => {
    if (!currentCutoffPayslip) return;
    setReconciling(true);
    try {
      const result = await onReconcile(currentCutoffPayslip.id);
      if (!result.changed) {
        toast.info(t("pay.walangPagbabagoGanoonPaRin"));
      } else if (result.status === "succeeded") {
        toast.success(t("pay.nakumpirmaNatanggapNaAngPayout"));
      } else if (result.status === "failed" || result.status === "cancelled") {
        toast.warning(t("pay.hindiNatuloyAngPayoutSa"));
      } else {
        toast.info(t("pay.nasaXenditPaRinAng"));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("pay.couldntCheckXendit"));
    } finally {
      setReconciling(false);
    }
  };

  const range = cutoff ? formatCutoffRange(cutoff.cutoffStart, cutoff.cutoffEnd) : "…";

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <CardTitle>{label}</CardTitle>
          <HelpTip
            title={label}
            body={t("pay.helpPayslips")}
            label={t("dashboard.aboutScreen", { title: label })}
          />
        </div>
        {!cutoff ? (
          <span className="shrink-0 text-small text-muted-ink">{t("pay.loadingCutoff")}</span>
        ) : currentCutoffPayslip ? (
          <CutoffBadge payslip={currentCutoffPayslip} />
        ) : null}
      </div>
      <div className="mt-1">
        <div className="text-date-line font-bold tabular-nums text-foreground">{range}</div>
        {estimate !== undefined && !currentCutoffPayslip && (
          <span className="text-small text-muted-ink">
            {richText(t("pay.aboutToSend"), {
              span: (
                <span className="font-semibold tabular-nums text-foreground">
                  {fmtPeso(estimate)}
                </span>
              ),
            })}
          </span>
        )}
      </div>

      {cutoff && currentCutoffPayslip && (
        <>
          {/* A payout that has stopped moving looks exactly like one that is
              merely young -- both render "Sending…" indefinitely. Past the
              threshold, say so and offer the only safe action: ask Xendit.
              NOT "retry": pending_send may already have reached them, and
              assuming otherwise is how a cutoff gets paid twice. */}
          {(currentCutoffPayslip.payoutStatus === "needs_review" || staleness.isStale) && (
            <AlertStrip
              tone={currentCutoffPayslip.payoutStatus === "needs_review" ? "rose" : "apricot"}
              className="mt-2"
            >
              {currentCutoffPayslip.payoutStatus === "needs_review" && (
                <p>{t("pay.reconcileAgainstXenditBeforeRetrying")}</p>
              )}
              {staleness.isStale && (
                <p>
                  {richText(t("pay.stuckFor"), {
                    value: formatAge(staleness.ageMinutes),
                    advice: staleness.advice,
                  })}
                </p>
              )}
            </AlertStrip>
          )}
          {staleness.isStale && (
            <div className="mt-2">
              <Button variant="outline" onClick={reconcile} disabled={reconciling}>
                <RefreshCw
                  className={reconciling ? "animate-spin motion-reduce:animate-none" : ""}
                  aria-hidden
                />
                {reconciling ? t("pay.checking") : t("pay.checkWithXendit")}
              </Button>
            </div>
          )}
        </>
      )}
      {cutoff && !currentCutoffPayslip && (
        <div className="mt-2 flex flex-wrap gap-2">
          {!XENDIT_PAYOUTS_ON && onRecordOffApp && (
            <Button onClick={() => setPayingDirect(true)}>
              <Smartphone aria-hidden />
              {t("pay.payByGcashOrMaya")}
            </Button>
          )}
          {XENDIT_PAYOUTS_ON && (
            <>
              <Button onClick={() => setPaying("PH_GCASH")} disabled={paying !== null}>
                <Smartphone aria-hidden />
                {t("pay.payViaGcash")}
              </Button>
              <Button
                variant="outline"
                onClick={() => setPaying("PH_PAYMAYA")}
                disabled={paying !== null}
              >
                <Smartphone aria-hidden />
                {t("pay.payViaMaya")}
              </Button>
            </>
          )}
          {onRecordOffApp && (
            <Button variant="outline" onClick={() => setRecording(true)} disabled={paying !== null}>
              <Banknote aria-hidden /> {t("pay.paidOutsideLinara")}
            </Button>
          )}
        </div>
      )}
      {paying && cutoff && (
        <PayoutConfirmModal
          helperName={helper.short}
          phone={helper.phone}
          channel={paying}
          periodLabel={formatCutoffRange(cutoff.cutoffStart, cutoff.cutoffEnd)}
          estimate={estimate}
          onClose={() => setPaying(null)}
          onConfirm={() => onPayNow(helper.id, paying)}
        />
      )}
      {payingDirect && cutoff && onRecordOffApp && (
        <PayDirectModal
          helperId={helper.id}
          helperName={helper.short}
          periodLabel={formatCutoffRange(cutoff.cutoffStart, cutoff.cutoffEnd)}
          onClose={() => setPayingDirect(false)}
          onSubmit={async (payment) => {
            const result = await onRecordOffApp(helper.id, payment);
            toast.success(t("pay.recordedWillBeAskedTo", { short: helper.short }));
            return result;
          }}
        />
      )}
      {recording && cutoff && onRecordOffApp && (
        <RecordPaymentModal
          helperName={helper.short}
          periodLabel={formatCutoffRange(cutoff.cutoffStart, cutoff.cutoffEnd)}
          estimate={estimate ?? 0}
          onClose={() => setRecording(false)}
          onSubmit={async (payment) => {
            await onRecordOffApp(helper.id, payment);
            toast.success(t("pay.recordedWillBeAskedTo2", { short: helper.short }));
          }}
        />
      )}

      {helperPayslips.length > 0 && (
        <div className="mt-3 divide-y divide-neutral-tint border-t border-neutral-tint">
          {helperPayslips.map((p) => {
            const manual = p.payoutProvider === "manual";
            return (
              <div key={p.id}>
                <ListRow
                  leading={<Avatar single initials={helper.initials} colorKey={helper.id} />}
                  title={
                    p.kind === "thirteenth_month"
                      ? `13th-month pay ${p.cutoffEnd.slice(0, 4)}`
                      : formatCutoffRange(p.cutoffStart, p.cutoffEnd)
                  }
                  meta={
                    <>
                      {METHOD_LABEL[p.payoutChannelCode] ?? p.payoutChannelCode}
                      {manual ? t("pay.outsideLinaraSuffix") : ""}
                    </>
                  }
                  trailing={
                    <span className="flex flex-col items-end gap-1">
                      <span className="text-item font-semibold tabular-nums text-foreground">
                        {fmtPeso(p.netPay)}
                      </span>
                      {manual ? <AckChip payslip={p} /> : <StatusBadge status={p.payoutStatus} />}
                    </span>
                  }
                />
                {(p.unpaidLeaveDeduction > 0 ||
                  (manual && (p.manualNote || p.helperAckNote)) ||
                  (manual && p.helperAck !== "confirmed" && onWithdrawOffApp)) && (
                  <div className="space-y-1 pb-2 pl-10 text-small text-muted-ink">
                    {p.unpaidLeaveDeduction > 0 && (
                      <p className="tabular-nums">
                        {t("pay.afterUnpaidLeave", {
                          amount: fmtPeso(p.unpaidLeaveDeduction),
                          count: p.unpaidLeaveDays,
                        })}
                      </p>
                    )}
                    {manual && (p.manualNote || p.helperAckNote) && (
                      <p className="break-words">
                        {p.manualNote ? t("pay.yourNote", { note: p.manualNote }) : ""}
                        {p.manualNote && p.helperAckNote ? " · " : ""}
                        {p.helperAckNote ? t("pay.theirNote", { note: p.helperAckNote }) : ""}
                      </p>
                    )}
                    {manual && p.helperAck !== "confirmed" && onWithdrawOffApp && (
                      <Button
                        variant="ghost"
                        onClick={() => withdraw(p.id)}
                        disabled={withdrawing === p.id}
                      >
                        <Undo2 aria-hidden /> {t("pay.withdraw")}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
