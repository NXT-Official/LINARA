import { dateLocale } from "@/lib/i18n/date-locale";
import { ChevronLeft, ChevronRight, ReceiptText, Search } from "lucide-react";
import { useState, type ReactNode } from "react";

import {
  Bar,
  SkeletonLabel,
  SkeletonListCard,
  SkeletonRegion,
} from "@/components/shared/skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { RECEIPT_PHOTO_DAYS } from "@/lib/evidence-photo";
import { EmptyState } from "@/components/shared/empty-state";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { matchesQuery } from "@/components/shared/list-filter.utils";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { shortNameOf } from "@/features/people/people.utils";

import type { GroceryHistory } from "../grocery.types";
import { fmtPeso, fmtQty, monthBounds, reconcile, spentOn, unpricedCount } from "../grocery.utils";
import { useGroceryHistory } from "../hooks/use-grocery-history";
import { HistoryExport } from "./history-export";
import { MarketRunRow, ROW_CARD, RowIcon } from "./market-run-row";
import { AddReceiptButton, ReceiptSlot } from "./receipt-slot";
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
 * The drawn 28px square (back, previous and next month) with a 44px hit area
 * around it: the button is the target, the span is what is seen.
 */
function NavSquare({
  onClick,
  label,
  disabled,
  children,
}: {
  onClick: () => void;
  label: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="group -my-2 grid size-11 shrink-0 place-items-center rounded-field outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:cursor-not-allowed"
    >
      <span
        aria-hidden
        className="grid size-7 place-items-center rounded-field border border-neutral-tint bg-white text-foreground shadow-soft transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-hover:bg-background group-active:scale-90 group-disabled:text-faint group-disabled:opacity-60 motion-reduce:transition-none motion-reduce:group-active:scale-100 [&>svg]:size-4"
      >
        {children}
      </span>
    </button>
  );
}

const LABEL = "text-small font-semibold uppercase tracking-wide text-muted-ink";
// A history section heading: the small label on the phone, a real heading on desktop.
const SECTION_HEADING = `${LABEL} lg:text-[1.25rem] lg:font-bold lg:normal-case lg:leading-[1.2] lg:tracking-[-0.02em] lg:text-foreground`;

/**
 * Where the export section will stand: its rule, its heading and closing line
 * (static words, drawn as they will be, so the height matches), and its two
 * buttons as bars.
 */
function HistoryExportSkeleton() {
  const t = useT();
  return (
    <div aria-hidden className="flex flex-col gap-2 border-t border-neutral-tint pt-3 lg:gap-3">
      <h3 className="px-1 text-small font-semibold uppercase tracking-wide text-muted-ink lg:text-[1.25rem] lg:font-bold lg:normal-case lg:leading-[1.2] lg:tracking-[-0.02em] lg:text-foreground">
        {t("groceries.exportHeading")}
      </h3>
      <Skeleton className="h-11 w-full rounded-button" />
      <Skeleton className="h-11 w-full rounded-button" />
      <p className="px-1 text-small text-muted-ink">
        {t("groceries.retentionLine", { days: RECEIPT_PHOTO_DAYS })}
      </p>
    </div>
  );
}

/**
 * Grocery history (hm-30): a back button and title, a month switcher, a
 * search, then that month's closed runs (when each closed, who went, what it
 * cost against the cash and whether the change balanced) and what was bought
 * outside any run, with the receipts taken outside one (this month's can be
 * added to from the heading). Opening a run shows its lines and receipts
 * (receipts are kept two months; the figures stay).
 */
export function HistoryView({ onBack }: { onBack?: () => void }) {
  const t = useT();
  const desktop = useIsDesktop();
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
  const showReceipts = !query.trim() && (looseReceipts.length > 0 || isThisMonth);
  // This month keeps the section for adding a receipt bought outside a run.
  const showOutside = outside.length > 0 || showReceipts;

  const exportBlock =
    state === "ready" ? (
      <HistoryExport history={history} month={month} label={label} />
    ) : state === "loading" ? (
      <HistoryExportSkeleton />
    ) : null;

  return (
    <div className="space-y-3 lg:space-y-6">
      {/* One column. Phone: title, month, search, "Keep a copy", then the lists (the drawn
          order). Desktop: the title row on top, then a centred 44rem column with the month and
          search, the sections 32px apart, and "Keep a copy" last. One column scales with a long
          month where two cramped ones did not. */}
      <div className="flex items-center gap-3">
        {onBack && (
          <NavSquare onClick={onBack} label={t("groceries.back")}>
            <ChevronLeft />
          </NavSquare>
        )}
        <h2 className="min-w-0 break-words text-date-line font-bold leading-[1.1] tracking-[-0.02em] text-foreground">
          {t("groceries.groceryHistory")}
        </h2>
      </div>

      <div className="mx-auto w-full space-y-3 lg:max-w-[44rem] lg:space-y-8">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <NavSquare onClick={() => shift(-1)} label={t("groceries.previousMonth")}>
              <ChevronLeft />
            </NavSquare>
            <div className="min-w-0 text-center">
              <div className="text-date-line font-bold text-foreground">{label}</div>
              {state === "ready" ? (
                <div className="text-item font-normal tabular-nums text-muted-ink">
                  {t("groceries.runsSpent", {
                    count: history.runs.length,
                    amount: fmtPeso(runsSpent + outsideSpent),
                  })}
                </div>
              ) : state === "loading" ? (
                // The totals line's own height, so it lands without moving anything.
                <div aria-hidden className="flex h-[19.5px] items-center justify-center">
                  <Bar className="h-2.5 w-28" />
                </div>
              ) : null}
            </div>
            <NavSquare
              onClick={() => shift(1)}
              disabled={isThisMonth}
              label={t("groceries.nextMonth")}
            >
              <ChevronRight />
            </NavSquare>
          </div>

          {state !== "error" && (
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-ink"
              />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("groceries.findARunOrAn")}
                aria-label={t("groceries.searchThisMonthSRuns")}
                className="rounded-button pl-9 shadow-soft [&::-webkit-search-cancel-button]:hidden"
              />
            </div>
          )}
        </div>
        {!desktop && exportBlock}
        <div className="space-y-3 lg:space-y-8">
          {state === "loading" ? (
            <SkeletonRegion className="flex flex-col gap-3">
              <div>
                <SkeletonLabel className="mb-1.5" />
                <SkeletonListCard title={false} rows={2} rowHeight={64} />
              </div>
            </SkeletonRegion>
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
          ) : runs.length === 0 && !showOutside && desktop && !query.trim() ? (
            <EmptyState
              icon={<ReceiptText />}
              heading={t("groceries.historyEmptyHeading")}
              body={
                <span className="block text-balance">
                  {t("groceries.noRunsClosedIn", { label })}
                </span>
              }
            />
          ) : runs.length === 0 && !showOutside ? (
            <p className="py-4 text-center text-body text-muted-ink">
              {query.trim()
                ? t("groceries.nothingMatches")
                : t("groceries.noRunsClosedIn", { label })}
            </p>
          ) : (
            <>
              {runs.length > 0 && (
                <section aria-label={t("groceries.marketRunsLabel")}>
                  <h3 className={`mb-1.5 px-1 ${SECTION_HEADING}`}>
                    {t("groceries.marketRunsLabel")}
                  </h3>
                  <div className={ROW_CARD}>
                    {runs.map((r) => {
                      const spent = spentOn(r.items);
                      const { gap } = reconcile(r, spent);
                      // A gap with costs still missing is most likely those costs.
                      const costsMissing = gap !== null && gap !== 0 && unpricedCount(r.items) > 0;
                      const who = r.shopperIds
                        .map((id) => activeHelpers.find((h) => h.id === id))
                        .map((h) => h && shortNameOf(h.name))
                        .filter(Boolean);
                      // The day is the Bold line; a run that never got a close date shows its name there instead.
                      const sub = [
                        r.closedAt && r.title,
                        r.teamId && teams.teamById.get(r.teamId)?.name,
                        who.length > 0 && who.join(", "),
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      const notes: ReactNode[] = [];
                      if (r.receipts.length > 0) {
                        notes.push(t("groceries.receiptCount", { count: r.receipts.length }));
                      }
                      if (r.cashGiven !== null) {
                        notes.push(t("groceries.cash", { value: fmtPeso(r.cashGiven) }));
                      }
                      if (costsMissing) {
                        notes.push(
                          <span className="font-semibold text-apricot-deep">
                            {t("groceries.costsMissing")}
                          </span>,
                        );
                      } else if (gap !== null) {
                        notes.push(
                          <span
                            className={`font-semibold ${gap === 0 ? "text-header-green" : "text-status-late-ink"}`}
                          >
                            {gap === 0
                              ? t("groceries.balanced")
                              : gap > 0
                                ? t("groceries.amountShort", { amount: fmtPeso(gap) })
                                : t("groceries.amountOver", { amount: fmtPeso(-gap) })}
                          </span>,
                        );
                      }
                      return (
                        <MarketRunRow
                          key={r.id}
                          tone={r.status === "cancelled" ? "neutral" : "sage"}
                          title={r.closedAt ? day(r.closedAt) : r.title}
                          pill={
                            r.status === "cancelled" ? <RunStatusPill status="cancelled" /> : null
                          }
                          sub={sub}
                          count={t("groceries.itemCount", { count: r.items.length })}
                          amount={r.status === "done" || spent > 0 ? fmtPeso(spent) : undefined}
                          notes={notes}
                          onOpen={() => setOpen(r)}
                        />
                      );
                    })}
                  </div>
                </section>
              )}
              {showOutside && (
                <section>
                  <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                    <h3 className={`min-w-0 break-words ${SECTION_HEADING}`}>
                      {richText(t("groceries.boughtOutsideARun"), {
                        value: outside.length > 0 && <> · {fmtPeso(outsideSpent)}</>,
                      })}
                    </h3>
                    {showReceipts && isThisMonth && (
                      <AddReceiptButton variant="link" onAdded={() => void refresh()} />
                    )}
                  </div>
                  {outside.length > 0 && (
                    <div className={ROW_CARD}>
                      {outside.map((g) => (
                        <div key={g.id} className="flex items-center gap-3 py-3">
                          <RowIcon tone="neutral">
                            <ReceiptText />
                          </RowIcon>
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="break-words text-item font-bold text-foreground">
                              {g.name}
                            </span>
                            <span className="truncate text-small text-muted-ink">
                              {[g.boughtAt ? day(g.boughtAt) : "", fmtQty(g.qty, g.unit)]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </span>
                          <span className="shrink-0 text-item font-bold tabular-nums text-foreground">
                            {g.costPHP != null ? fmtPeso(g.costPHP) : "—"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {showReceipts && (
                    <div className="mt-2">
                      <ReceiptSlot
                        receipts={looseReceipts}
                        onAdded={isThisMonth ? () => void refresh() : undefined}
                        hideAdd
                      />
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
        {desktop && exportBlock}
      </div>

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
