import { currentT } from "@/lib/i18n/current-t";
import { AlertCircle, Loader2, X } from "lucide-react";
import { useState } from "react";

import { Field } from "@/components/shared/field";
import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmtPeso } from "@/features/groceries/grocery.utils";
import { householdNow, toISODate } from "@/lib/time";

import type { OffAppMethod } from "../pay.types";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const METHODS: { value: OffAppMethod; label: string }[] = [
  {
    value: "CASH",
    get label() {
      return currentT()("pay.methodCash");
    },
  },
  {
    value: "BANK_TRANSFER",
    get label() {
      return currentT()("pay.methodBank");
    },
  },
  {
    value: "OTHER",
    get label() {
      return currentT()("pay.methodOther");
    },
  },
];

/**
 * Records a payment the household made outside Linara, so the period is
 * settled on the record either way. She is asked in her app whether it
 * arrived; until she confirms, it can be withdrawn from the payslip list.
 */
export function RecordPaymentModal({
  helperName,
  periodLabel,
  estimate,
  onClose,
  onSubmit,
}: {
  helperName: string;
  /** "Aug 16 – Aug 31", or "13th-month pay 2026". */
  periodLabel: string;
  /** What Linara works out she's owed for it. */
  estimate: number;
  onClose: () => void;
  onSubmit: (payment: { method: OffAppMethod; paidOn: string; note?: string }) => Promise<void>;
}) {
  const t = useT();
  const today = toISODate(householdNow());
  const [method, setMethod] = useState<OffAppMethod>("CASH");
  const [paidOn, setPaidOn] = useState(today);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({ method, paidOn, note: note.trim() || undefined });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : currentT()("pay.errRecordPayment"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-card-title text-foreground">{t("pay.paidOutsideLinara")}</h3>
          <p className="mt-1 text-small text-muted-ink">
            {richText(t("pay.forItGoesOnBoth"), {
              periodLabel: periodLabel,
              span: <span className="font-semibold text-foreground">{fmtPeso(estimate)}</span>,
              helperName: helperName,
              helperName2: helperName,
            })}
          </p>
        </div>
        <button
          onClick={onClose}
          aria-label={t("pay.close")}
          className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted-ink transition-colors duration-200 hover:bg-grey-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:bg-neutral-tint motion-reduce:transition-none"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 space-y-3">
        <fieldset>
          <legend className="mb-1.5 block text-small font-semibold text-foreground">
            {t("pay.howItWasPaid")}
          </legend>
          <div className="flex flex-wrap gap-2">
            {METHODS.map((m) => (
              <label
                key={m.value}
                className={`flex min-h-11 cursor-pointer items-center rounded-button border-[1.5px] px-3 py-2 text-item transition-colors duration-200 motion-reduce:transition-none focus-within:ring-2 focus-within:ring-header-green focus-within:ring-offset-2 ${
                  method === m.value
                    ? "border-header-green bg-sage-tint text-header-green"
                    : "border-neutral-tint bg-card text-foreground hover:bg-background"
                }`}
              >
                <input
                  type="radio"
                  name="method"
                  value={m.value}
                  checked={method === m.value}
                  onChange={() => setMethod(m.value)}
                  className="sr-only"
                />
                {m.label}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label={t("pay.datePaid")}>
          <Input
            type="date"
            value={paidOn}
            max={today}
            onChange={(e) => e.target.value && setPaidOn(e.target.value)}
          />
        </Field>
        <Field label={t("pay.noteOptional")}>
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={200}
            placeholder={t("pay.eGHandedOverIn")}
          />
        </Field>
        {error && (
          <p className="flex items-start gap-2 rounded-field bg-rose-chip px-3 py-2.5 text-small text-rose-ink">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
          </p>
        )}
      </div>

      <div className="mt-5 flex items-center justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={submitting}>
          {t("pay.cancel")}
        </Button>
        <Button onClick={submit} disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 className="animate-spin motion-reduce:animate-none" /> {t("pay.recording")}
            </>
          ) : (
            t("pay.recordPayment")
          )}
        </Button>
      </div>
    </Modal>
  );
}
