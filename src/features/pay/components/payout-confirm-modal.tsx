import { currentT } from "@/lib/i18n/current-t";
import { AlertCircle, CheckCircle2, Loader2, X } from "lucide-react";
import { useState } from "react";

import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { fmtPeso } from "@/features/groceries/grocery.utils";

import type { PayoutChannelCode, Payslip } from "../pay.types";
import { useT } from "@/lib/i18n/locale-context";

const CHANNEL_LABEL: Record<PayoutChannelCode, string> = {
  PH_GCASH: "GCash",
  PH_PAYMAYA: "Maya",
};

type Phase =
  | { kind: "confirm" }
  | { kind: "sending" }
  | { kind: "done"; status: Payslip["payoutStatus"] }
  | { kind: "failed"; message: string };

/**
 * The step between "Pay via GCash" and real money moving (QA, 2026-10-02:
 * one click called Xendit straight away, and nothing said what happened).
 * Shows who, which number, which channel and roughly how much, then stays
 * open with the outcome until the manager closes it. No retry from here: a
 * payout that errored may still have reached Xendit, and the payslip row's
 * own status (and "Check with Xendit") is the safe way to find out.
 */
export function PayoutConfirmModal({
  helperName,
  phone,
  channel,
  periodLabel,
  estimate,
  onClose,
  onConfirm,
}: {
  helperName: string;
  /** Her number on file; the payout goes to this wallet. */
  phone: string;
  channel: PayoutChannelCode;
  /** "Oct 1 – Oct 15", or "13th-month pay 2026". */
  periodLabel: string;
  /** What Linara works out it will send, when known. */
  estimate?: number;
  onClose: () => void;
  onConfirm: () => Promise<{ status: Payslip["payoutStatus"] }>;
}) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ kind: "confirm" });
  const via = CHANNEL_LABEL[channel];
  const busy = phase.kind === "sending";

  const send = async () => {
    setPhase({ kind: "sending" });
    try {
      const result = await onConfirm();
      setPhase({ kind: "done", status: result.status });
    } catch (err) {
      setPhase({
        kind: "failed",
        message: err instanceof Error ? err.message : currentT()("pay.errPayoutFailed"),
      });
    }
  };

  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Modal onClose={close}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-card-title text-foreground">
          {phase.kind === "done" || phase.kind === "failed"
            ? t("pay.payoutTo", { name: helperName })
            : t("pay.sendPayVia", { name: helperName, via })}
        </h3>
        <button
          onClick={close}
          disabled={busy}
          aria-label={t("pay.close")}
          className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted-ink transition-colors duration-200 hover:bg-grey-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:bg-neutral-tint disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <dl className="mt-4 divide-y divide-neutral-tint text-body">
        {[
          [t("pay.to"), helperName],
          [t("pay.number"), phone || t("pay.noneOnFile")],
          [t("pay.through"), via],
          [t("pay.for"), periodLabel],
          [
            t("pay.amount"),
            estimate !== undefined
              ? t("pay.aboutAmount", { amount: fmtPeso(estimate) })
              : t("pay.workedOutOnSend"),
          ],
        ].map(([term, value]) => (
          <div key={term} className="flex items-baseline justify-between gap-4 py-2">
            <dt className="text-muted-ink">{term}</dt>
            <dd className="text-right text-item text-foreground">{value}</dd>
          </div>
        ))}
      </dl>

      {phase.kind === "confirm" && (
        <p className="mt-3 text-small text-muted-ink">{t("pay.thisSendsRealMoneyThrough")}</p>
      )}

      {phase.kind === "done" && phase.status !== "needs_review" && (
        <p
          role="status"
          className="mt-4 flex items-start gap-2 rounded-field bg-sage-tint px-3 py-2.5 text-body text-foreground"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-header-green" />
          {phase.status === "succeeded"
            ? t("pay.sentConfirmed", { via })
            : t("pay.sentToXendit", { via })}
        </p>
      )}
      {phase.kind === "done" && phase.status === "needs_review" && (
        <p
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-field bg-apricot-tint px-3 py-2.5 text-body text-apricot-deep"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {t("pay.xenditCouldnTConfirmIt")}
        </p>
      )}
      {phase.kind === "failed" && (
        <p
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-field bg-rose-chip px-3 py-2.5 text-body text-rose-ink"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {phase.message}
        </p>
      )}

      <div className="mt-5 flex items-center justify-end gap-2">
        {phase.kind === "confirm" || phase.kind === "sending" ? (
          <>
            <Button variant="outline" onClick={close} disabled={busy}>
              {t("pay.cancel")}
            </Button>
            <Button onClick={send} disabled={busy || !phone}>
              {busy && <Loader2 className="animate-spin motion-reduce:animate-none" />}
              {busy
                ? t("pay.sending")
                : estimate !== undefined
                  ? t("pay.sendAmount", { amount: fmtPeso(estimate) })
                  : t("pay.sendVia", { via })}
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>{t("pay.done")}</Button>
        )}
      </div>
    </Modal>
  );
}
