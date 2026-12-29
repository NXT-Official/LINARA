import { ChevronDown, Plus, ShoppingCart } from "lucide-react";
import { MotionList } from "@/components/shared/motion-list";
import { useId, useRef, useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { LearnMore } from "@/components/shared/help-tip";
import { ListFilter } from "@/components/shared/list-filter";
import { FILTER_FROM, matchesQuery } from "@/components/shared/list-filter.utils";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { PANTRY_CATEGORIES } from "@/features/pantry/pantry.types";
import { groupByPantryCategory } from "@/features/pantry/pantry.utils";
import { useT } from "@/lib/i18n/locale-context";

import { useGrocery } from "../grocery-context";
import { checkGroceryQty, resolveAuthor, UNITS } from "../grocery.utils";
import { ActionsPortal } from "./actions-slot";
import { NeededRow } from "./needed-row";

type GroceryFilter = "all" | "to_buy" | "bought";

/**
 * The Needed pool (hm-26): what's running low, "Ubos na" from staff, and
 * anything added by hand. An add row on top (name, quantity, unit; Enter or
 * the quiet add button submits), then a "To buy" card of lines to tick off,
 * and below it what was bought today. Two buttons sit pinned above the tab
 * bar: "Start shopping" (plans a run from what's here) and "Add new" (jumps
 * to the add row). Before add-grocery-runs.sql this is the whole list, as it
 * always was, with no run to start.
 */
export function NeededList({
  onPlanRun,
  actionsSlot,
}: {
  onPlanRun?: () => void;
  /** Desktop: where the shopping card and "Add new" go (the right column); the phone pins them above the bar. */
  actionsSlot?: HTMLElement | null;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const ctx = useGrocery();
  const { pantry, session, staffProfiles } = useAppStores();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<GroceryFilter>("all");
  const [name, setName] = useState("");
  const [qty, setQty] = useState("1");
  const [unit, setUnit] = useState("pcs");
  const [addError, setAddError] = useState<string | null>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const unitListId = useId();

  // Below FILTER_FROM the controls are hidden, so a leftover search can't hide lines.
  const showFilter = ctx.needed.length >= FILTER_FROM;
  const activeQuery = showFilter ? query : "";
  const activeFilter = showFilter ? filter : "all";
  const shown = ctx.needed.filter((g) => matchesQuery(g.name, activeQuery));
  const toBuy = activeFilter === "bought" ? [] : shown.filter((g) => !g.bought);
  const bought = activeFilter === "to_buy" ? [] : shown.filter((g) => g.bought);
  const filtering = activeQuery.trim() !== "" || activeFilter !== "all";
  // Pantry shelf order, as before, in one card.
  const toBuyRows = groupByPantryCategory(toBuy, pantry.items, PANTRY_CATEGORIES).flatMap(
    (g) => g.items,
  );
  const chips: { key: GroceryFilter; label: string }[] = [
    { key: "all", label: t("groceries.chipAll") },
    { key: "to_buy", label: t("groceries.chipToBuy") },
    {
      key: "bought",
      label: ctx.runsAvailable ? t("groceries.chipBoughtToday") : t("groceries.chipBought"),
    },
  ];

  // Names the app already loaded: the managers, and members whose account id is known.
  const people = [
    ...session.admins.map((a) => ({ userId: a.id, name: a.name })),
    ...staffProfiles.map((p) => ({
      userId: (p as { user_id?: string | null }).user_id,
      name: p.name,
    })),
  ];
  const addedByLine = (g: { addedBy?: string }) => {
    const who = resolveAuthor(g.addedBy, { meId: session.userId, people });
    if (!who) return null;
    return "you" in who
      ? t("groceries.addedByYou")
      : t("groceries.addedByName", { name: who.name });
  };

  const submit = () => {
    const checked = checkGroceryQty(qty);
    if (!name.trim()) return setAddError(t("groceries.typeWhatToBuy"));
    if (!checked.ok) {
      return setAddError(
        t(
          checked.problem === "number"
            ? "groceries.qtyNeedsNumber"
            : checked.problem === "too-big"
              ? "groceries.qtyTooBig"
              : "groceries.qtyAboveZero",
        ),
      );
    }
    setAddError(null);
    ctx.addManual(name, checked.qty, unit.trim() || "pcs");
    setName("");
    setQty("1");
    setUnit("pcs");
  };

  const filterBar = showFilter && (
    <ListFilter
      query={query}
      onQuery={setQuery}
      chips={chips}
      active={filter}
      onChip={setFilter}
      label={t("groceries.searchGroceryList")}
    />
  );

  const startShopping = onPlanRun && ctx.toBuyCount > 0 ? onPlanRun : undefined;

  const buttons = (
    <>
      {startShopping && (
        <Button
          type="button"
          onClick={startShopping}
          className="pointer-events-auto min-w-0 flex-1 px-2 shadow-lift lg:shadow-none"
        >
          <ShoppingCart aria-hidden />
          <span className="min-w-0 whitespace-normal text-center leading-tight">
            {t("groceries.startShopping")}
          </span>
        </Button>
      )}
      <Button
        type="button"
        onClick={() => {
          nameField.current?.scrollIntoView?.({ block: "center" });
          nameField.current?.focus();
        }}
        className="pointer-events-auto min-w-0 flex-1 px-2 shadow-lift lg:shadow-none"
      >
        <Plus aria-hidden />
        <span className="min-w-0 whitespace-normal text-center leading-tight">
          {t("groceries.addAnItem")}
        </span>
      </Button>
    </>
  );

  // Desktop: the "Ready for the palengke?" card (Start shopping) and Add an item, in the right column.
  const desktopActions = (
    <>
      {startShopping && (
        <Card className="flex flex-col items-center gap-1.5 text-center lg:p-5">
          <span
            aria-hidden
            className="grid size-[3.25rem] place-items-center rounded-card bg-apricot-tint text-apricot-deep [&>svg]:size-6"
          >
            <ShoppingCart />
          </span>
          <h3 className="mt-1.5 text-card-title font-bold text-foreground">
            {t("groceries.readyForPalengke")}
          </h3>
          <p className="text-small text-muted-ink">
            {t("groceries.itemsOnList", { count: ctx.toBuyCount })}
          </p>
          <Button type="button" onClick={startShopping} className="mt-3 w-full">
            <ShoppingCart aria-hidden />
            {t("groceries.startShopping")}
          </Button>
        </Card>
      )}
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          nameField.current?.scrollIntoView?.({ block: "center" });
          nameField.current?.focus();
        }}
      >
        <Plus aria-hidden />
        {t("groceries.addAnItem")}
      </Button>
    </>
  );

  return (
    <div className="space-y-3 pb-[calc(9rem+env(safe-area-inset-bottom))] lg:pb-0">
      {/* Desktop: the find field leads the view (and the keyboard order); the phone keeps it under the add row. */}
      {desktop && filterBar}
      <div className="space-y-3 lg:rounded-card lg:border lg:border-neutral-tint lg:bg-card lg:p-3 lg:shadow-soft">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="flex items-start gap-2 lg:grid lg:grid-cols-[5rem_minmax(0,1fr)_auto] lg:items-center lg:gap-2.5 xl:grid-cols-[minmax(0,1fr)_5rem_6.875rem_auto]"
        >
          <div className="relative min-w-0 flex-1 lg:col-span-full xl:col-span-1">
            <Input
              ref={nameField}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("groceries.namePlaceholder")}
              aria-label={t("groceries.addItem")}
              className="w-full rounded-button pr-11 shadow-soft lg:border-transparent lg:bg-background lg:pr-3 lg:shadow-none"
            />
            {!desktop && (
              <button
                type="submit"
                aria-label={t("groceries.add")}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-button text-muted-ink outline-none transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:text-header-green focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
              >
                <Plus className="size-4" aria-hidden />
              </button>
            )}
          </div>
          <Input
            value={qty}
            onChange={(e) => {
              setQty(e.target.value);
              setAddError(null);
            }}
            inputMode="decimal"
            aria-invalid={!!addError && checkGroceryQty(qty).ok === false}
            aria-label={t("groceries.qty")}
            className="w-14 shrink-0 rounded-button px-1 text-center tabular-nums shadow-soft lg:w-full lg:border-transparent lg:bg-background lg:shadow-none"
          />
          <div className="relative w-[5.25rem] shrink-0 lg:w-full">
            <Input
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              list={unitListId}
              maxLength={20}
              autoComplete="off"
              aria-label={t("groceries.unit")}
              className="w-full rounded-button pl-3 pr-7 shadow-soft lg:border-transparent lg:bg-background lg:shadow-none [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:opacity-0"
            />
            <ChevronDown
              className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-ink"
              aria-hidden
            />
            <datalist id={unitListId}>
              {UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </div>
          {desktop && (
            <Button type="submit">
              <Plus aria-hidden />
              {t("groceries.add")}
            </Button>
          )}
        </form>
        {addError && (
          <p role="alert" className="text-small font-semibold text-destructive">
            {addError}
          </p>
        )}
      </div>

      {!desktop && filterBar}

      {toBuy.length === 0 && bought.length === 0 && desktop && !filtering && (
        <EmptyState
          icon={<ShoppingCart />}
          heading={t("groceries.nothingToBuyYet")}
          body={
            <span className="block text-balance">
              {pantry.items.length === 0
                ? t("groceries.setUpThePantryAbove")
                : t("groceries.nothingIsRunningLowAdd")}
            </span>
          }
        />
      )}
      {toBuy.length === 0 && bought.length === 0 && !(desktop && !filtering) && (
        <div className="py-4 text-center text-body text-muted-ink">
          {filtering
            ? t("groceries.nothingMatches")
            : pantry.items.length === 0
              ? t("groceries.setUpThePantryAbove")
              : t("groceries.nothingIsRunningLowAdd")}
        </div>
      )}

      {toBuyRows.length > 0 && (
        <section aria-label={t("groceries.toBuyLabel")}>
          <div className="mb-1.5 flex items-baseline justify-between gap-2 px-1">
            <h3 className="text-small font-semibold uppercase tracking-wide text-muted-ink">
              {t("groceries.toBuyLabel")}
            </h3>
            {desktop ? (
              <LearnMore linkLabel={t("groceries.learnMore")} body={t("groceries.toBuyHelp")} />
            ) : (
              <span className="text-small text-muted-ink">{t("groceries.tapToCheckOff")}</span>
            )}
          </div>
          <MotionList className="divide-y divide-neutral-tint rounded-card bg-card px-3 shadow-soft lg:border lg:border-neutral-tint lg:px-5">
            {toBuyRows.map((g) => (
              <NeededRow
                key={g.id}
                item={g}
                onRemove={() => ctx.remove(g)}
                onEdit={(patch) => ctx.edit(g, patch)}
                onAddSuggestion={() => void ctx.addSuggestion(g).catch(() => {})}
                onToggleBought={() => ctx.toggleBought(g)}
                addedBy={addedByLine(g)}
              />
            ))}
          </MotionList>
        </section>
      )}

      {bought.length > 0 && (
        <section
          aria-label={ctx.runsAvailable ? t("groceries.boughtToday") : t("groceries.bought")}
        >
          <div className="mb-1.5 px-1 text-small font-semibold uppercase tracking-wide text-muted-ink">
            {ctx.runsAvailable ? t("groceries.boughtToday") : t("groceries.bought")} ·{" "}
            {bought.length}
          </div>
          <div className="divide-y divide-neutral-tint rounded-card bg-card px-3 shadow-soft lg:border lg:border-neutral-tint lg:px-5">
            {bought.map((g) => (
              <NeededRow
                key={g.id}
                item={g}
                onToggleBought={() => ctx.toggleBought(g)}
                onCost={ctx.runsAvailable ? (cost) => ctx.setCost(g, cost) : undefined}
              />
            ))}
          </div>
        </section>
      )}

      <ActionsPortal
        slot={actionsSlot}
        fallback={
          <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30">
            <div className="mx-auto flex w-full max-w-[30rem] gap-2 px-3">{buttons}</div>
          </div>
        }
      >
        {desktopActions}
      </ActionsPortal>
    </div>
  );
}
