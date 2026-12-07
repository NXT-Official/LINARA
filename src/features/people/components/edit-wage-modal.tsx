import { currentT } from "@/lib/i18n/current-t";
import { Loader2 } from "lucide-react";
import { useState } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Field } from "@/components/shared/field";
import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PayPeriod } from "@/features/pay/pay.types";
import { formatCutoffDay, formatCutoffRange } from "@/features/pay/pay.utils";

import { REGIONAL_MINIMUM_WAGE } from "../people.constants";
import { LegalContributionSplitCard } from "./legal-contribution-split-card";
import { SheetHeader } from "./people-ui";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const dayAfter = (ymd: string) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Lets a manager change a helper's wage after invite -- previously
 * monthly_rate was write-once (only set at invite creation), see
 * KNOWN_GAPS.md's helper-wage-editing gap. A new wage starts at the cutoff
 * open now or the next one; closed periods keep the wage they had, paid or
 * not (add-wage-history.sql, KNOWN_GAPS O50). */
export function EditWageModal({
  name,
  initialWagePHP,
  currentPeriod,
  onClose,
  onSubmit,
}: {
  name: string;
  initialWagePHP: number;
  /** The cutoff open now; none for an invite not yet claimed. */
  currentPeriod?: PayPeriod;
  onClose: () => void;
  onSubmit: (wagePHP: number, effectiveFrom?: string) => Promise<void>;
}) {
  const t = useT();
  const [wage, setWage] = useState(String(initialWagePHP));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const thisPaid = Boolean(currentPeriod?.payslipId);
  const nextStart = currentPeriod ? dayAfter(currentPeriod.fullEnd) : null;
  const [startsNext, setStartsNext] = useState(thisPaid);

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const effectiveFrom = currentPeriod
        ? startsNext && nextStart
          ? nextStart
          : currentPeriod.fullStart
        : undefined;
      await onSubmit(parseInt(wage, 10) || 0, effectiveFrom);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : currentT()("people.errUpdateWage"));
    } finally {
      setSubmitting(false);
    }
  };

  const wageNum = parseInt(wage, 10);
  return (
    <Modal onClose={onClose}>
      <SheetHeader
        title={richText(t("people.editSWage"), { name: name })}
        intro={t("people.payPeriodsThatAlreadyClosed")}
        onClose={onClose}
      />
      <div className="mt-4 space-y-3">
        <Field label={t("people.monthlyWage")}>
          <Input
            inputMode="numeric"
            value={wage}
            onChange={(e) => setWage(e.target.value.replace(/\D/g, ""))}
            className="tabular-nums"
          />
        </Field>

        {currentPeriod && nextStart && (
          <fieldset>
            <legend className="mb-1.5 text-small font-semibold text-foreground">
              {t("people.startsFrom")}
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <WhenOption
                checked={!startsNext}
                disabled={thisPaid}
                onSelect={() => setStartsNext(false)}
                title={t("people.thisCutoff")}
                body={
                  thisPaid
                    ? currentT()("people.alreadyPaid")
                    : formatCutoffRange(currentPeriod.fullStart, currentPeriod.fullEnd)
                }
              />
              <WhenOption
                checked={startsNext}
                onSelect={() => setStartsNext(true)}
                title={t("people.nextCutoff")}
                body={currentT()("people.fromDay", { day: formatCutoffDay(nextStart) })}
              />
            </div>
          </fieldset>
        )}

        {wageNum < REGIONAL_MINIMUM_WAGE && (
          <AlertStrip tone="rose">
            {richText(t("people.angSweldongAyMababaSa"), {
              span: (
                <span className="mb-0.5 block font-semibold">
                  {t("people.batasKasambahayComplianceWarning")}
                </span>
              ),
              value: (wageNum || 0).toLocaleString(),
              span2: (
                <span className="font-semibold tabular-nums">
                  ₱{REGIONAL_MINIMUM_WAGE.toLocaleString()}
                </span>
              ),
            })}
          </AlertStrip>
        )}

        <LegalContributionSplitCard wagePHP={wageNum || 0} />

        {error && <AlertStrip tone="rose">{error}</AlertStrip>}
      </div>
      <div className="mt-5 flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
          {t("people.cancel")}
        </Button>
        <Button type="button" onClick={submit} disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 className="animate-spin motion-reduce:animate-none" /> {t("people.saving")}
            </>
          ) : (
            t("people.saveWage")
          )}
        </Button>
      </div>
    </Modal>
  );
}

function WhenOption({
  checked,
  disabled = false,
  onSelect,
  title,
  body,
}: {
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
  title: string;
  body: string;
}) {
  return (
    <label
      className={`flex items-start gap-2.5 rounded-field border-[1.5px] px-3 py-2.5 text-item transition-[border-color,opacity] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-header-green has-[:focus-visible]:ring-offset-2 ${
        checked ? "border-header-green bg-sage-tint/40" : "border-neutral-tint bg-white"
      } ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:border-header-green/60"}`}
    >
      <input
        type="radio"
        name="wage-starts"
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
        className="mt-0.5 accent-header-green"
      />
      <span className="min-w-0">
        <span className="block font-semibold text-foreground">{title}</span>
        <span className="block text-small text-muted-ink">{body}</span>
      </span>
    </label>
  );
}
