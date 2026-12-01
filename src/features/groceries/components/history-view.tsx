import { dateLocale } from "@/lib/i18n/date-locale";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useState } from "react";

import { matchesQuery } from "@/components/shared/list-filter.utils";
import { ListRow, ListRows } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { shortNameOf } from "@/features/people/people.utils";

import type { GroceryHistory } from "../grocery.types";
import { fmtPeso, fmtQty, monthBounds, reconcile, spentOn, unpricedCount } from "../grocery.utils";
import { useGroceryHistory } from "../hooks/use-grocery-history";
import { ReceiptSlot } from "./receipt-slot";
import { RunModal } from "./run-modal";
import { RunStatusPill } from "./run-status-pill";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(dateLocale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

/**
 * Past runs, a month at a time: when each closed, who went, what it cost
 * against the cash and whether the change balanced, and what was bought
 * outside any run, with the receipts taken outside one (this month's can be
 * added to here). Opening a run shows its lines and receipts (receipts are
 * kept two months; the figures stay).
 */
export function HistoryView() {
  const t = useT();
  const { teams, activeHelpers } = useAppStores();
  const [month, setMonth] = useState(() => monthBounds(new Date()).start);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<GroceryHistory["runs"][number] | null>(null);
  const { history, state, refresh } = useGroceryHistory(month);
  const { label } = monthBounds(month);
  const isThisMonth = month.getTime() === monthBounds(new Date()).start.getTime();
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  const runs = history.runs.filter(
    (r) => matchesQuery(r.title, query) || r.items.some((g) => matchesQuery(g.name, query)),
  );
  const outside = history.outside.filter((g) => matchesQuery(g.name, query));
  const runsSpent = history.runs.reduce((s, r) => s + spentOn(r.items), 0);
  const outsideSpent = spentOn(history.outside);
  const looseReceipts = history.outsideReceipts;
  // This month keeps the section for adding a receipt bought outside a run.
  const showOutside =
    outside.length > 0 || (!query.trim() && (looseReceipts.length > 0 || isThisMonth));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => shift(-1)}
          aria-label={t("groceries.previousMonth")}
        >
          <ChevronLeft />
        </Button>
        <div className="min-w-0 text-center">
          <div className="text-item font-bold text-foreground">{label}</div>
          {state === "ready" && (
            <div className="text-small tabular-nums text-muted-ink">
              {t("groceries.runsSpent", {
                count: history.runs.length,
                amount: fmtPeso(runsSpent + outsideSpent),
              })}
            </div>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => shift(1)}
          disabled={isThisMonth}
          aria-label={t("groceries.nextMonth")}
        >
          <ChevronRight />
        </Button>
      </div>

      {(history.runs.length > 0 || history.outside.length > 0 || looseReceipts.length > 0) && (
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("groceries.findARunOrAn")}
          aria-label={t("groceries.searchThisMonthSRuns")}
        />
      )}

      {state === "loading" ? (
        <div className="grid place-items-center py-6">
          <Loader2 className="size-5 animate-spin text-muted-ink motion-reduce:animate-none" />
        </div>
      ) : state === "error" ? (
        <p className="py-4 text-center text-body text-muted-ink">
          {richText(t("groceries.couldnTLoad"), {
            label: label,
            button: (
              <button
                type="button"
                onClick={() => void refresh()}
                className="inline-flex min-h-11 items-center font-semibold text-header-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
              >
                {t("groceries.tryAgain")}
              </button>
            ),
          })}
        </p>
      ) : runs.length === 0 && !showOutside ? (
        <p className="py-4 text-center text-body text-muted-ink">
          {query.trim() ? t("groceries.nothingMatches") : t("groceries.noRunsClosedIn", { label })}
        </p>
      ) : (
        <>
          {runs.length > 0 && (
            <ListRows>
              {runs.map((r) => {
                const spent = spentOn(r.items);
                const { gap } = reconcile(r, spent);
                // A gap with costs still missing is most likely those costs.
                const costsMissing = gap !== null && gap !== 0 && unpricedCount(r.items) > 0;
                const who = r.shopperIds
                  .map((id) => activeHelpers.find((h) => h.id === id))
                  .map((h) => h && shortNameOf(h.name))
                  .filter(Boolean);
                const meta = [
                  r.closedAt && day(r.closedAt),
                  r.teamId && teams.teamById.get(r.teamId)?.name,
                  who.length > 0 && who.join(", "),
                  r.receipts.length > 0 &&
                    t("groceries.receiptCount", { count: r.receipts.length }),
                ].filter(Boolean);
                return (
                  <ListRow
                    key={r.id}
                    onClick={() => setOpen(r)}
                    title={
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate">{r.title}</span>
                        {r.status === "cancelled" && <RunStatusPill status="cancelled" />}
                      </span>
                    }
                    meta={meta.join(" · ")}
                    trailing={
                      <span className="text-right text-small tabular-nums">
                        {(r.status === "done" || spent > 0) && (
                          <span className="block font-semibold text-foreground">
                            {fmtPeso(spent)}
                            {r.cashGiven !== null && (
                              <span className="font-normal text-muted-ink">
                                {" "}
                                / {fmtPeso(r.cashGiven)}
                              </span>
                            )}
                          </span>
                        )}
                        {costsMissing ? (
                          <span className="block font-semibold text-apricot-deep">
                            {t("groceries.costsMissing")}
                          </span>
                        ) : (
                          gap !== null && (
                            <span
                              className={`block font-semibold ${gap === 0 ? "text-header-green" : "text-status-late-ink"}`}
                            >
                              {gap === 0
                                ? t("groceries.balanced")
                                : gap > 0
                                  ? t("groceries.amountShort", { amount: fmtPeso(gap) })
                                  : t("groceries.amountOver", { amount: fmtPeso(-gap) })}
                            </span>
                          )
                        )}
                      </span>
                    }
                  />
                );
              })}
            </ListRows>
          )}
          {showOutside && (
            <div>
              <div className="pt-2 text-small font-semibold text-muted-ink">
                {richText(t("groceries.boughtOutsideARun"), {
                  value: outside.length > 0 && <> · {fmtPeso(outsideSpent)}</>,
                })}
              </div>
              <ListRows>
                {outside.map((g) => (
                  <ListRow
                    key={g.id}
                    title={g.name}
                    meta={[g.boughtAt ? day(g.boughtAt) : "", fmtQty(g.qty, g.unit)]
                      .filter(Boolean)
                      .join(" · ")}
                    trailing={
                      <span className="text-small tabular-nums text-muted-ink">
                        {g.costPHP != null ? fmtPeso(g.costPHP) : "—"}
                      </span>
                    }
                  />
                ))}
              </ListRows>
              {!query.trim() && (looseReceipts.length > 0 || isThisMonth) && (
                <div className="mt-2">
                  <ReceiptSlot
                    receipts={looseReceipts}
                    onAdded={isThisMonth ? () => void refresh() : undefined}
                  />
                </div>
              )}
            </div>
          )}
        </>
      )}

      {open && (
        <RunModal
          run={open}
          closedItems={open.items}
          closedReceipts={open.receipts}
          onClose={() => {
            setOpen(null);
            void refresh();
          }}
        />
      )}
    </div>
  );
}
