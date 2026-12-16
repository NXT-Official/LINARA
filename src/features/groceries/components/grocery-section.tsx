import { ShoppingCart } from "lucide-react";
import { useEffect, useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { FilterPills } from "@/components/shared/filter-pills";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/locale-context";

import { useGrocery } from "../grocery-context";
import type { GroceryView } from "../grocery.utils";
import { useActionsSlot } from "./use-actions-slot";
import { BudgetBar } from "./budget-bar";
import { HistoryView } from "./history-view";
import { MonthBudget } from "./month-budget";
import { NeededList } from "./needed-list";
import { RepeatsList } from "./repeats-list";
import { RunModal } from "./run-modal";
import { RunsList } from "./runs-list";

/**
 * Phone: one column in DOM order (budget, pills, list). Desktop: the list on the left, the
 * month's spend and the actions in a 360px column on the right (hm-26).
 */
const LAYOUT =
  "flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:items-start lg:gap-6";

/**
 * The Grocery list tab, for a household of any size (supabase/add-grocery-runs.sql,
 * KNOWN_GAPS.md O40). This month's spend against the budget sits on top
 * (hm-26) with a History button; under it the pills pick the part:
 *
 *   Needed          -- the pool: what's low, "Ubos na", anything added by hand.
 *   Market runs     -- open shopping runs made from it: who goes, cash, approval.
 *   Repeating items -- runs made every week.
 *   History         -- closed runs a month at a time (opened from the card, hm-30).
 *
 * Which part is open is the page's search param (`view`), so links and Back
 * work. Before the SQL is applied it is the single list it always was.
 */
export function GrocerySection({
  view,
  onViewChange,
}: {
  view: GroceryView;
  onViewChange: (view: GroceryView) => void;
}) {
  const t = useT();
  const ctx = useGrocery();
  // Desktop: Needed's actions (Start shopping, Add new) sit under the budget, in the right
  // column; Learn more of Market runs and Repeating items sits at the right of the pills.
  const { slot: actionsSlot, element: actionsElement } = useActionsSlot();
  const [learnSlot, setLearnSlot] = useState<HTMLElement | null>(null);
  // "new", a run's id, or nothing open.
  const [openRun, setOpenRun] = useState<string | null>(null);
  // A new household has nothing here yet: one line and one action, not four
  // empty tabs, a budget and a form (audit 2026-10-29).
  const [startedByHand, setStartedByHand] = useState(false);
  const fresh =
    ctx.runsAvailable &&
    !startedByHand &&
    ctx.needed.length === 0 &&
    ctx.runs.length === 0 &&
    ctx.templates.length === 0 &&
    ctx.spent === 0;
  // A run opened from History or from a started repeat shows in Market runs.
  const openStarted = (id: string) => {
    onViewChange("runs");
    setOpenRun(id);
  };

  const run = openRun && openRun !== "new" ? ctx.runs.find((r) => r.id === openRun) : undefined;
  const pills: { key: Exclude<GroceryView, "history">; label: string; count?: number }[] = [
    { key: "needed", label: t("groceries.tabNeeded"), count: ctx.toBuyCount },
    { key: "runs", label: t("groceries.tabRuns") },
    { key: "repeats", label: t("groceries.tabRepeats") },
  ];

  return (
    <div className="space-y-3">
      {fresh ? (
        <div>
          <EmptyState
            icon={<ShoppingCart />}
            heading={t("groceries.nothingToBuyYet")}
            body={t("groceries.whatRunsLowInThe")}
            action={
              <Button type="button" onClick={() => setStartedByHand(true)}>
                {t("groceries.addAnItem")}
              </Button>
            }
          />
        </div>
      ) : ctx.runsAvailable ? (
        view === "history" ? (
          <HistoryView onBack={() => onViewChange("needed")} />
        ) : (
          <div className={LAYOUT}>
            <div className="flex min-w-0 flex-col gap-3 lg:col-start-2 lg:row-start-1 lg:gap-[18px]">
              <MonthBudget onHistory={() => onViewChange("history")} />
              {actionsElement}
            </div>
            <div className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-start-1 lg:gap-0">
              <div className="flex items-center gap-3 lg:mb-[18px]">
                <FilterPills
                  label={t("groceries.pillsLabel")}
                  pills={pills}
                  value={view}
                  onChange={onViewChange}
                  countTone="apricot"
                  className="min-w-0 lg:flex-wrap lg:overflow-visible"
                />
                <div
                  ref={setLearnSlot}
                  className="ml-auto hidden shrink-0 lg:block lg:empty:hidden"
                />
              </div>
              {view === "needed" && (
                <NeededList onPlanRun={() => setOpenRun("new")} actionsSlot={actionsSlot} />
              )}
              {view === "runs" && (
                <RunsList
                  onOpen={setOpenRun}
                  onNew={() => setOpenRun("new")}
                  learnSlot={learnSlot}
                />
              )}
              {view === "repeats" && <RepeatsList onStarted={openStarted} learnSlot={learnSlot} />}
            </div>
          </div>
        )
      ) : (
        <div className={LAYOUT}>
          <div className="flex min-w-0 flex-col gap-3 lg:col-start-2 lg:row-start-1 lg:gap-[18px]">
            <LegacyBudget />
            {actionsElement}
          </div>
          <div className="min-w-0 lg:col-start-1 lg:row-start-1">
            <NeededList actionsSlot={actionsSlot} />
          </div>
        </div>
      )}

      {openRun === "new" && <RunModal onClose={() => setOpenRun(null)} />}
      {run && <RunModal key={run.id} run={run} onClose={() => setOpenRun(null)} />}
    </div>
  );
}

/** Before add-grocery-runs.sql: the one petty-cash number, against everything bought. */
function LegacyBudget() {
  const t = useT();
  const ctx = useGrocery();
  const [draft, setDraft] = useState(String(ctx.budget));
  const budget = ctx.budget;
  useEffect(() => {
    setDraft(String(budget));
  }, [budget]);
  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-small font-semibold text-muted-ink">
          {t("groceries.pettyCashBudget")}
        </div>
        <label className="inline-flex items-center gap-1.5 text-small text-muted-ink">
          {t("groceries.text")}
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              const n = parseFloat(draft);
              if (!isNaN(n)) void ctx.setBudget(null, n).catch(() => {});
              else setDraft(String(ctx.budget));
            }}
            inputMode="numeric"
            aria-label={t("groceries.pettyCashBudget")}
            className="w-28 px-2 text-right tabular-nums"
          />
        </label>
      </div>
      <BudgetBar spent={ctx.spent} budget={ctx.budget} label={t("groceries.pettyCashBudget")} />
    </Card>
  );
}
