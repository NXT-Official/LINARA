import { currentT } from "@/lib/i18n/current-t";
import { useEffect, useState } from "react";

import { HelpTip } from "@/components/shared/help-tip";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

import { useGrocery } from "../grocery-context";
import { BudgetBar } from "./budget-bar";
import { HistoryView } from "./history-view";
import { MonthBudget } from "./month-budget";
import { NeededList } from "./needed-list";
import { RepeatsList } from "./repeats-list";
import { RunModal } from "./run-modal";
import { RunsList } from "./runs-list";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

type Tab = "needed" | "runs" | "repeats" | "history";
const TAB_KEY = "linara.groceryTab";

const readTab = (): Tab => {
  try {
    const v = window.localStorage.getItem(TAB_KEY);
    return v === "runs" || v === "repeats" || v === "history" ? v : "needed";
  } catch {
    return "needed";
  }
};

/**
 * The palengke, for a household of any size (supabase/add-grocery-runs.sql,
 * KNOWN_GAPS.md O40):
 *
 *   Needed   -- the pool: what's low, "Ubos na", anything added by hand.
 *   Runs     -- open shopping runs made from it: who goes, cash, approval.
 *   Repeats  -- runs made every week.
 *   History  -- closed runs a month at a time, with what they cost.
 *
 * This month's spend against the budgets sits on top. Before the SQL is
 * applied it is the single list it always was.
 */
export function GrocerySection() {
  const t = useT();
  const ctx = useGrocery();
  const [tab, setTab] = useState<Tab>("needed");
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
  useEffect(() => setTab(readTab()), []);
  const choose = (t: Tab) => {
    setTab(t);
    try {
      window.localStorage.setItem(TAB_KEY, t);
    } catch {
      // Private window: it just won't be remembered.
    }
  };

  const pending = ctx.runs.filter((r) => r.status === "pending").length;
  const run = openRun && openRun !== "new" ? ctx.runs.find((r) => r.id === openRun) : undefined;
  const openStarted = (id: string) => {
    choose("runs");
    setOpenRun(id);
  };

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "needed", label: currentT()("groceries.tabNeeded"), count: ctx.toBuyCount },
    { key: "runs", label: currentT()("groceries.tabRuns"), count: ctx.runs.length },
    { key: "repeats", label: currentT()("groceries.tabRepeats") },
    { key: "history", label: currentT()("groceries.tabHistory") },
  ];

  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <CardTitle className="flex min-w-0 items-center gap-2">
          <h2 className="min-w-0 break-words">{t("groceries.groceryList")}</h2>
          <HelpTip
            title={t("groceries.groceryList")}
            body={
              ctx.runsAvailable
                ? t("groceries.helpBody")
                : t("groceries.autoSuggestedFromPantryLows")
            }
            label={t("dashboard.aboutScreen", { title: t("groceries.groceryList") })}
          />
        </CardTitle>
        {/* With runs, the tabs say what's here and Needed carries the count. */}
        {!ctx.runsAvailable && (
          <StatusChip status="todo">
            {richText(t("groceries.toBuy"), { toBuyCount: ctx.toBuyCount })}
          </StatusChip>
        )}
      </div>

      {fresh ? (
        <div>
          <p className="text-body text-muted-ink">{t("groceries.whatRunsLowInThe")}</p>
          <Button type="button" onClick={() => setStartedByHand(true)} className="mt-3">
            {t("groceries.addAnItem")}
          </Button>
        </div>
      ) : ctx.runsAvailable ? (
        <>
          <MonthBudget />
          <div
            className="flex gap-1.5 overflow-x-auto"
            role="tablist"
            aria-label={t("groceries.groceries")}
          >
            {tabs.map(({ key, label, count }) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => choose(key)}
                  className="group inline-flex min-h-11 shrink-0 items-center rounded-full py-[7px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
                >
                  <span
                    className={`inline-flex min-h-[30px] items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-body font-medium transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
                      active
                        ? "bg-header-green text-white"
                        : "border border-neutral-tint bg-background text-foreground group-hover:border-header-green"
                    }`}
                  >
                    {label}
                    {count !== undefined && count > 0 && (
                      <span className="tabular-nums">{count}</span>
                    )}
                    {key === "runs" && pending > 0 && (
                      <>
                        <span className="size-2 rounded-full bg-apricot" aria-hidden />
                        <span className="sr-only">
                          {richText(t("groceries.waitingForApproval"), { pending: pending })}
                        </span>
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <div role="tabpanel">
            {tab === "needed" && <NeededList onPlanRun={() => setOpenRun("new")} />}
            {tab === "runs" && <RunsList onOpen={setOpenRun} onNew={() => setOpenRun("new")} />}
            {tab === "repeats" && <RepeatsList onStarted={openStarted} />}
            {tab === "history" && <HistoryView />}
          </div>
        </>
      ) : (
        <>
          <LegacyBudget />
          <NeededList />
        </>
      )}

      {openRun === "new" && <RunModal onClose={() => setOpenRun(null)} />}
      {run && <RunModal key={run.id} run={run} onClose={() => setOpenRun(null)} />}
    </Card>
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
    <div>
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
    </div>
  );
}
