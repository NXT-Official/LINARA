import { currentT } from "@/lib/i18n/current-t";
import { Plus, ShoppingCart } from "lucide-react";
import { useState } from "react";

import { ListFilter } from "@/components/shared/list-filter";
import { ListRows } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FILTER_FROM, matchesQuery } from "@/components/shared/list-filter.utils";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { PANTRY_CATEGORIES } from "@/features/pantry/pantry.types";
import { groupByPantryCategory, parseAmount } from "@/features/pantry/pantry.utils";

import { useGrocery } from "../grocery-context";
import { GroceryRow } from "./grocery-row";
import { useT } from "@/lib/i18n/locale-context";

type GroceryFilter = "all" | "to_buy" | "bought";

/**
 * The Needed pool: what's running low, "Ubos na" from staff, and anything
 * added by hand, grouped by the pantry shelf it restocks. Lines can still be
 * ticked bought straight from here; once runs exist, "Plan a run" takes
 * lines from here onto one. Before add-grocery-runs.sql this is the whole
 * list, as it always was.
 */
export function NeededList({ onPlanRun }: { onPlanRun?: () => void }) {
  const t = useT();
  const ctx = useGrocery();
  const { pantry } = useAppStores();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<GroceryFilter>("all");
  const [name, setName] = useState("");
  const [qty, setQty] = useState("1");
  const [unit, setUnit] = useState("pcs");
  const [addError, setAddError] = useState<string | null>(null);

  // Below FILTER_FROM the controls are hidden, so a leftover search can't hide lines.
  const showFilter = ctx.needed.length >= FILTER_FROM;
  const activeQuery = showFilter ? query : "";
  const activeFilter = showFilter ? filter : "all";
  const shown = ctx.needed.filter((g) => matchesQuery(g.name, activeQuery));
  const toBuy = activeFilter === "bought" ? [] : shown.filter((g) => !g.bought);
  const bought = activeFilter === "to_buy" ? [] : shown.filter((g) => g.bought);
  const filtering = activeQuery.trim() !== "" || activeFilter !== "all";
  const toBuyGroups = groupByPantryCategory(toBuy, pantry.items, PANTRY_CATEGORIES);
  const chips: { key: GroceryFilter; label: string }[] = [
    { key: "all", label: currentT()("groceries.chipAll") },
    { key: "to_buy", label: currentT()("groceries.chipToBuy") },
    {
      key: "bought",
      label: ctx.runsAvailable ? t("groceries.chipBoughtToday") : t("groceries.chipBought"),
    },
  ];

  const submit = () => {
    const n = parseAmount(qty);
    if (!name.trim()) return setAddError(currentT()("groceries.typeWhatToBuy"));
    if (n === null || n === 0) return setAddError(currentT()("groceries.qtyAboveZero"));
    setAddError(null);
    ctx.addManual(name, n, unit);
    setName("");
    setQty("1");
    setUnit("pcs");
  };

  return (
    <div>
      {onPlanRun && ctx.toBuyCount > 0 && (
        <div className="mb-3">
          <Button type="button" variant="outline" onClick={onPlanRun} className="w-full">
            <ShoppingCart /> {t("groceries.planARun")}
          </Button>
        </div>
      )}

      {showFilter && (
        <ListFilter
          query={query}
          onQuery={setQuery}
          chips={chips}
          active={filter}
          onChip={setFilter}
          label={t("groceries.searchGroceryList")}
        />
      )}

      <div className="mt-2 space-y-3">
        {toBuy.length === 0 && bought.length === 0 && (
          <div className="py-4 text-center text-body text-muted-ink">
            {filtering
              ? t("groceries.nothingMatches")
              : pantry.items.length === 0
                ? t("groceries.setUpThePantryAbove")
                : t("groceries.nothingIsRunningLowAdd")}
          </div>
        )}
        {toBuyGroups.map(({ section, items }) => (
          <div key={section.key}>
            {/* One heading is noise; sections only help once there are two. */}
            {toBuyGroups.length > 1 && (
              <div className="pt-1 text-small font-semibold text-muted-ink">{section.label}</div>
            )}
            <ListRows>
              {items.map((g) => (
                <GroceryRow
                  key={g.id}
                  item={g}
                  onRemove={() => ctx.remove(g)}
                  onEdit={(patch) => ctx.edit(g, patch)}
                  onAddSuggestion={() => void ctx.addSuggestion(g).catch(() => {})}
                  onToggleBought={() => ctx.toggleBought(g)}
                />
              ))}
            </ListRows>
          </div>
        ))}
      </div>

      {bought.length > 0 && (
        <div className="mt-4">
          <div className="text-small font-semibold text-muted-ink">
            {ctx.runsAvailable ? t("groceries.boughtToday") : t("groceries.bought")} ·{" "}
            {bought.length}
          </div>
          <ListRows>
            {bought.map((g) => (
              <GroceryRow
                key={g.id}
                item={g}
                onToggleBought={() => ctx.toggleBought(g)}
                onCost={ctx.runsAvailable ? (cost) => ctx.setCost(g, cost) : undefined}
              />
            ))}
          </ListRows>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-neutral-tint pt-4">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
          }}
          placeholder={t("groceries.addAnItemPlaceholder")}
          aria-label={t("groceries.addItem")}
          className="basis-full"
        />
        <label className="w-16">
          <span className="mb-1 block text-small font-semibold text-muted-ink">
            {t("groceries.qty")}
          </span>
          <Input
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            inputMode="decimal"
            className="px-2 text-center tabular-nums"
          />
        </label>
        <label className="w-20">
          <span className="mb-1 block text-small font-semibold text-muted-ink">
            {t("groceries.unit")}
          </span>
          <Input
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            className="px-2 text-center"
          />
        </label>
        <Button type="button" onClick={submit} className="ml-auto">
          <Plus /> {t("groceries.add")}
        </Button>
        {addError && (
          <p role="alert" className="basis-full text-small font-semibold text-destructive">
            {addError}
          </p>
        )}
      </div>
    </div>
  );
}
