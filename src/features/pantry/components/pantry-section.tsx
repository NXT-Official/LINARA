import { ListFilter, Package, Plus, Search, X } from "lucide-react";
import { MotionList } from "@/components/shared/motion-list";
import { useState } from "react";

import { Col, PageColumns } from "@/components/shared/desktop-layout";
import { EmptyState } from "@/components/shared/empty-state";
import { FabSpacer, Fab } from "@/components/shared/fab";
import { matchesQuery } from "@/components/shared/list-filter.utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { cn } from "@/lib/utils";

import type { PantryStore } from "../hooks/use-pantry";
import { PANTRY_CATEGORIES, type PantryCategory, type PantryItem } from "../pantry.types";
import { CATEGORY_LABEL, needsBuying } from "../pantry.utils";
import { PantryItemModal } from "./pantry-item-modal";
import { PantryRow } from "./pantry-row";

type PantryFilter = "all" | "low" | PantryCategory;

/**
 * The Pantry tab (hm-42, hm-25): an apricot strip when anything is running
 * low, search with a filter button, then one card per category with its
 * count, lows first. Shown to managers and the Cook alike. "Add item"
 * (the floating button, or the empty state's) opens the add form; tapping a
 * row opens the editor, which also removes. `onViewGrocery` is the strip's
 * "View": it switches to the Grocery list tab.
 */
export function PantrySection({
  pantry,
  onViewGrocery,
}: {
  pantry: PantryStore;
  onViewGrocery?: () => void;
}) {
  const t = useT();
  const {
    items,
    adjust: onAdjust,
    setQty: onSetQty,
    add: onAdd,
    edit: onEdit,
    remove: onRemove,
  } = pantry;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PantryItem | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PantryFilter>("all");
  const lowCount = items.filter(needsBuying).length;
  // Only shelves that hold something: an option that shows nothing is a dead end.
  const options: { key: PantryFilter; label: string }[] = [
    { key: "all", label: t("pantry.filterAll") },
    ...(lowCount > 0 ? [{ key: "low" as const, label: t("pantry.runningLowLabel") }] : []),
    ...PANTRY_CATEGORIES.filter((c) => items.some((i) => i.category === c)).map((c) => ({
      key: c,
      label: CATEGORY_LABEL[c],
    })),
  ];
  // A filter that went away (the last low item restocked) stops filtering.
  const activeFilter = options.some((c) => c.key === filter) ? filter : "all";
  const shown = items.filter(
    (i) =>
      matchesQuery(i.name, query) &&
      (activeFilter === "all" ||
        (activeFilter === "low" ? needsBuying(i) : i.category === activeFilter)),
  );
  const grouped = PANTRY_CATEGORIES.map((cat) => ({
    cat,
    items: shown
      .filter((i) => i.category === cat)
      .sort((a, b) => (needsBuying(a) ? -1 : 1) - (needsBuying(b) ? -1 : 1)),
  })).filter((g) => g.items.length > 0);

  const addForm = adding && (
    <PantryItemModal
      onClose={() => setAdding(false)}
      onSave={(item) => {
        onAdd(item);
        setAdding(false);
      }}
    />
  );

  if (items.length === 0) {
    return (
      <>
        <div className="lg:mx-auto lg:w-full lg:max-w-[40rem]">
          <EmptyState
            icon={<Package />}
            heading={richText(t("pantry.emptyHeading"), {
              word: <span className="text-accent-word">{t("pantry.emptyWord")}</span>,
            })}
            body={t("pantry.emptyBody")}
            action={
              <Button type="button" onClick={() => setAdding(true)}>
                <Plus /> {t("pantry.addItem")}
              </Button>
            }
          />
        </div>
        {addForm}
      </>
    );
  }

  // Phone: one stack, 12px apart, in the drawn order. Desktop: the strip, search
  // and filter in a left column, the shelves in the right (two shelves side by
  // side from 1280px so a row never runs wider than its name and stepper need).
  return (
    <div className="space-y-3">
      <PageColumns className="gap-3 lg:gap-6">
        <Col span={4} sticky className="gap-3 lg:gap-3">
          {lowCount > 0 && (
            <div
              role="status"
              className="flex min-h-11 items-center gap-2 rounded-button bg-apricot-tint px-3 py-2 text-body text-foreground"
            >
              <span
                aria-hidden
                className="grid size-5 shrink-0 place-items-center rounded-full bg-apricot text-chip font-bold text-white"
              >
                {"!"}
              </span>
              <span className="min-w-0 flex-1 break-words">
                {richText(t("pantry.lowStrip"), {
                  low: <strong>{t("pantry.lowStripLow", { count: lowCount })}</strong>,
                  list: <strong>{t("pantry.groceryListWord")}</strong>,
                })}
              </span>
              {onViewGrocery && (
                <button
                  type="button"
                  onClick={onViewGrocery}
                  className="-my-1 -mr-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-field px-2 text-item font-bold text-apricot-deep outline-none transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:underline focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
                >
                  {t("pantry.viewList")}
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-2">
            <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-button border border-neutral-tint bg-white px-3 shadow-soft focus-within:border-header-green">
              <Search aria-hidden className="size-4 shrink-0 text-muted-ink" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("pantry.searchThePantry")}
                aria-label={t("pantry.searchPantry")}
                className="min-w-0 flex-1 bg-transparent py-2 text-item outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label={t("common.clearSearch")}
                  className="-mr-3 grid size-11 shrink-0 place-items-center rounded-full text-muted-ink hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              )}
            </div>
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label={t("pantry.filterButton")}
                  className="relative grid size-11 shrink-0 place-items-center rounded-button border border-neutral-tint bg-white text-foreground shadow-soft outline-none transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:border-header-green focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
                >
                  <ListFilter aria-hidden className="size-4" />
                  {activeFilter !== "all" && (
                    <span
                      aria-hidden
                      className="absolute right-1.5 top-1.5 size-2 rounded-full bg-apricot"
                    />
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-56 p-1">
                <div role="group" aria-label={t("common.filter")} className="flex flex-col">
                  {options.map((o) => (
                    <button
                      key={o.key}
                      type="button"
                      aria-pressed={o.key === activeFilter}
                      onClick={() => setFilter(o.key)}
                      className={cn(
                        "min-h-11 rounded-field px-3 text-left text-item outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-header-green",
                        o.key === activeFilter ? "bg-sage-tint font-bold" : "font-semibold",
                      )}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </Col>
        <Col span={8} className="gap-3 lg:gap-0">
          {grouped.length === 0 && (
            <p className="py-4 text-center text-body text-muted-ink">
              {t("pantry.nothingMatches")}
            </p>
          )}
          <div
            className={
              // Shelves flow into two columns from xl; one shelf alone would leave the second
              // column empty, so it takes the width up to the readable limit instead.
              grouped.length > 1
                ? "space-y-3 xl:columns-2 xl:gap-4 xl:space-y-0 [&>section]:break-inside-avoid xl:[&>section]:mb-4"
                : "space-y-3 xl:max-w-[40rem]"
            }
          >
            {grouped.map((g) => (
              <section key={g.cat} aria-label={CATEGORY_LABEL[g.cat]}>
                <div className="mb-1.5 flex items-baseline justify-between gap-2 px-1">
                  <h3 className="min-w-0 break-words text-small font-semibold uppercase tracking-wide text-muted-ink">
                    {CATEGORY_LABEL[g.cat]}
                  </h3>
                  <span className="shrink-0 text-small text-muted-ink">
                    {t("pantry.itemsCount", { count: g.items.length })}
                  </span>
                </div>
                <MotionList className="divide-y divide-neutral-tint rounded-card bg-card px-3 shadow-soft">
                  {g.items.map((i) => (
                    <PantryRow
                      key={i.id}
                      item={i}
                      onAdjust={onAdjust}
                      onSetQty={onSetQty}
                      onEdit={setEditing}
                    />
                  ))}
                </MotionList>
              </section>
            ))}
          </div>
        </Col>
      </PageColumns>
      <FabSpacer />

      <Fab onClick={() => setAdding(true)}>{t("pantry.addItem")}</Fab>

      {addForm}
      {editing && (
        <PantryItemModal
          initial={editing}
          onClose={() => setEditing(null)}
          onSave={(item) => {
            onEdit(editing.id, {
              name: item.name,
              unit: item.unit,
              par: item.par,
              category: item.category,
            });
            setEditing(null);
          }}
          onRemove={() => {
            onRemove(editing.id);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
