import { currentT } from "@/lib/i18n/current-t";
import { ChevronRight, Loader2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Modal } from "@/components/shared/modal";
import { ProgressBar } from "@/components/shared/progress-bar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { dateLocale } from "@/lib/i18n/date-locale";
import { useAppStores } from "@/features/dashboard/app-store-context";

import { useGrocery } from "../grocery-context";
import { fmtPeso, monthBounds } from "../grocery.utils";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * The card on top of the Grocery list tab (hm-26): "November spend - Edit
 * budget", what was spent in Bold with the budget muted beside it, an apricot
 * bar, and a "History" button. Over budget the amount and a "over by" line go
 * rose, and the bar stays full. Each team's spend against its own budget sits
 * under a divider. Spend counts what was ticked bought this month (on a run
 * or not); the budgets are set from "Edit budget".
 */
export function MonthBudget({ onHistory }: { onHistory?: () => void }) {
  const t = useT();
  const ctx = useGrocery();
  const { teams } = useAppStores();
  const [editing, setEditing] = useState(false);
  const label = monthBounds(new Date()).label;
  const month = new Date().toLocaleDateString(dateLocale(), { month: "long" });
  const teamRows = teams.available
    ? teams.teams.filter(
        (t) => ctx.budgets.byTeam[t.id] !== undefined || (ctx.month.byTeam[t.id] ?? 0) > 0,
      )
    : [];

  const house = ctx.budgets.house;
  const hasBudget = house !== null || teamRows.some((t) => ctx.budgets.byTeam[t.id] !== undefined);
  const over = house !== null && ctx.month.total > house;

  return (
    <Card className="lg:p-5">
      <div className="flex items-center gap-1 text-body text-muted-ink">
        <span className="min-w-0 break-words">{t("groceries.monthSpend", { month })}</span>
        <span aria-hidden className="lg:hidden">
          {"-"}
        </span>
        <span aria-hidden className="hidden lg:inline">
          {"·"}
        </span>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="-my-3 inline-flex min-h-11 items-center rounded-field px-1 text-body font-bold text-accent-word outline-none transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:underline focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          {hasBudget ? t("groceries.editBudget") : t("groceries.setABudget")}
        </button>
      </div>
      <div className="mt-1 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span
              className={`text-screen-title font-bold tabular-nums lg:text-[1.625rem] ${over ? "text-status-late-ink" : "text-foreground"}`}
            >
              {fmtPeso(ctx.month.total)}
            </span>
            {house !== null && (
              <span className="text-body tabular-nums text-muted-ink">{fmtPeso(house)}</span>
            )}
          </div>
          {house !== null && (
            <div className="mt-2">
              <ProgressBar value={ctx.month.total} max={house} label={label} tone="apricot" />
              {over && (
                <p className="mt-1 text-small font-semibold tabular-nums text-status-late-ink">
                  {t("groceries.overBy", { amount: fmtPeso(ctx.month.total - house) })}
                </p>
              )}
            </div>
          )}
        </div>
        {onHistory && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onHistory}
            className="min-h-11 shrink-0 font-bold"
          >
            {t("groceries.history")} <ChevronRight aria-hidden />
          </Button>
        )}
      </div>
      {teamRows.length > 0 && (
        <ul className="mt-3 divide-y divide-neutral-tint border-t border-neutral-tint">
          {teamRows.map((t) => {
            const spent = ctx.month.byTeam[t.id] ?? 0;
            const budget = ctx.budgets.byTeam[t.id];
            const overTeam = budget !== undefined && spent > budget;
            return (
              <li key={t.id} className="flex items-center justify-between gap-2 py-2 text-body">
                <span className="truncate font-semibold text-foreground">{t.name}</span>
                <span
                  className={`tabular-nums ${overTeam ? "font-semibold text-status-late-ink" : "text-muted-ink"}`}
                >
                  {fmtPeso(spent)}
                  {budget !== undefined && ` of ${fmtPeso(budget)}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {editing && <BudgetsModal onClose={() => setEditing(false)} />}
    </Card>
  );
}

const toAmount = (s: string): number | null | "bad" => {
  if (s.trim() === "") return null;
  const n = Number(s.replace(/[,₱\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : "bad";
};

/** The house's monthly budget and each team's. Empty means none. */
function BudgetsModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const ctx = useGrocery();
  const { teams } = useAppStores();
  const teamList = teams.available ? teams.teams : [];
  const initial = (n: number | null | undefined) =>
    n === null || n === undefined ? "" : String(n);
  const [house, setHouse] = useState(initial(ctx.budgets.house));
  const [byTeam, setByTeam] = useState<Record<string, string>>(
    Object.fromEntries(teamList.map((t) => [t.id, initial(ctx.budgets.byTeam[t.id])])),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const houseAmount = toAmount(house);
    const teamAmounts = teamList.map((t) => [t.id, toAmount(byTeam[t.id] ?? "")] as const);
    if (houseAmount === "bad" || teamAmounts.some(([, a]) => a === "bad")) {
      setError(currentT()("groceries.budgetsAmounts"));
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const writes: Promise<void>[] = [];
      if (houseAmount !== ctx.budgets.house) writes.push(ctx.setBudget(null, houseAmount));
      for (const [id, amount] of teamAmounts) {
        if (amount !== (ctx.budgets.byTeam[id] ?? null)) {
          writes.push(ctx.setBudget(id, amount as number | null));
        }
      }
      await Promise.all(writes);
      toast.success(t("groceries.budgetsSaved"));
      onClose();
    } catch {
      // useGroceryList already said what went wrong.
    } finally {
      setSaving(false);
    }
  };

  const input = "w-28 text-right tabular-nums";

  return (
    <Modal onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-card-title font-semibold text-foreground">
            {t("groceries.monthlyBudgets")}
          </h3>
          <p className="mt-1 text-body text-muted-ink">{t("groceries.whatThePalengkeMayCost")}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-mr-2 -mt-2 shrink-0 text-muted-ink"
          onClick={onClose}
          aria-label={t("groceries.close")}
        >
          <X />
        </Button>
      </div>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!saving) void save();
        }}
      >
        <div className="mt-4 divide-y divide-neutral-tint">
          <label className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-item font-semibold text-foreground">
              {t("groceries.theWholeHouse")}
            </span>
            <span className="inline-flex items-center gap-1 text-item text-muted-ink">
              {t("groceries.text")}
              <Input
                value={house}
                onChange={(e) => setHouse(e.target.value)}
                inputMode="decimal"
                placeholder={t("groceries.none")}
                className={input}
              />
            </span>
          </label>
          {teamList.map((team) => (
            <label key={team.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0 truncate text-item text-foreground">{team.name}</span>
              <span className="inline-flex items-center gap-1 text-item text-muted-ink">
                {t("groceries.text")}
                <Input
                  value={byTeam[team.id] ?? ""}
                  onChange={(e) => setByTeam((prev) => ({ ...prev, [team.id]: e.target.value }))}
                  inputMode="decimal"
                  placeholder={t("groceries.none")}
                  aria-label={`${team.name} monthly budget`}
                  className={input}
                />
              </span>
            </label>
          ))}
        </div>
        {teamList.length > 0 && (
          <p className="mt-2 text-small text-muted-ink">{t("groceries.aTeamSSpendIs")}</p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-small font-semibold text-destructive">
            {error}
          </p>
        )}
        <div className="mt-5 flex items-center justify-end gap-2 border-t border-neutral-tint pt-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            {t("groceries.cancel")}
          </Button>
          <Button type="submit" disabled={saving}>
            {richText(t("groceries.save2"), {
              value: saving && <Loader2 className="animate-spin motion-reduce:animate-none" />,
            })}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
