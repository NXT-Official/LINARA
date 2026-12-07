import { ProgressBar } from "@/components/shared/progress-bar";
import { useT } from "@/lib/i18n/locale-context";

import { fmtPeso } from "../grocery.utils";

/** Spent against an amount (a month's budget, or a run's cash), with what's left or over. */
export function BudgetBar({
  spent,
  budget,
  label,
}: {
  spent: number;
  budget: number;
  /** Accessible name of the bar. Defaults to "Spent". */
  label?: string;
  /** Kept so existing callers still compile; the bar is one size now. */
  compact?: boolean;
}) {
  const t = useT();
  const over = spent > budget;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
          <span className="text-date-line font-bold tabular-nums text-foreground">
            {fmtPeso(spent)}
          </span>
          <span className="text-small tabular-nums text-muted-ink">/ {fmtPeso(budget)}</span>
        </div>
        <span
          className={`shrink-0 text-small font-semibold tabular-nums ${over ? "text-status-late-ink" : "text-muted-ink"}`}
        >
          {over
            ? t("groceries.overBy", { amount: fmtPeso(spent - budget) })
            : t("groceries.amountLeft", { amount: fmtPeso(budget - spent) })}
        </span>
      </div>
      <div className="mt-2">
        <ProgressBar
          value={spent}
          max={budget}
          label={label ?? t("groceries.spent")}
          tone="apricot"
        />
      </div>
    </div>
  );
}
