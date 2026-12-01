import { currentT } from "@/lib/i18n/current-t";
import { AlertCircle, Check } from "lucide-react";
import { useState } from "react";

import { HelpTip } from "@/components/shared/help-tip";
import { ListFilter } from "@/components/shared/list-filter";
import { ListRows } from "@/components/shared/list-row";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FILTER_FROM, matchesQuery } from "@/components/shared/list-filter.utils";

import type { PantryStore } from "../hooks/use-pantry";
import { PANTRY_CATEGORIES, type PantryCategory, type PantryItem } from "../pantry.types";
import { CATEGORY_LABEL, needsBuying } from "../pantry.utils";
import { PantryItemModal } from "./pantry-item-modal";
import { PantryRow } from "./pantry-row";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

type PantryFilter = "all" | "low" | PantryCategory;

/**
 * Stock levels grouped by category, lows first, with search and a filter.
 * Shown to managers and the Cook alike. An empty pantry offers the usual
 * staples to start from instead of a blank card.
 */
export function PantrySection({ pantry }: { pantry: PantryStore }) {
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
  // What was typed in the card's "Add an item…" field; the form opens with it.
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<PantryItem | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PantryFilter>("all");
  const lowCount = items.filter(needsBuying).length;
  // Below FILTER_FROM the controls are hidden, so a leftover search can't hide items.
  const showFilter = items.length >= FILTER_FROM;
  const activeQuery = showFilter ? query : "";
  // Only shelves that hold something: a chip that shows nothing is a dead end.
  const chips: { key: PantryFilter; label: string }[] = [
    { key: "all", label: currentT()("pantry.filterAll") },
    ...(lowCount > 0 ? [{ key: "low" as const, label: currentT()("pantry.runningLowLabel") }] : []),
    ...PANTRY_CATEGORIES.filter((c) => items.some((i) => i.category === c)).map((c) => ({
      key: c,
      label: CATEGORY_LABEL[c],
    })),
  ];
  // A chip that went away (the last low item restocked) stops filtering.
  const activeFilter = showFilter && chips.some((c) => c.key === filter) ? filter : "all";
  const shown = items.filter(
    (i) =>
      matchesQuery(i.name, activeQuery) &&
      (activeFilter === "all" ||
        (activeFilter === "low" ? needsBuying(i) : i.category === activeFilter)),
  );
  const grouped = PANTRY_CATEGORIES.map((cat) => ({
    cat,
    items: shown
      .filter((i) => i.category === cat)
      .sort((a, b) => (needsBuying(a) ? -1 : 1) - (needsBuying(b) ? -1 : 1)),
  })).filter((g) => g.items.length > 0);

  const openAdd = () => setAdding(true);

  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <CardTitle className="flex min-w-0 items-center gap-2">
          <h2 className="min-w-0 break-words">{t("pantry.pantry")}</h2>
          <HelpTip
            title={t("pantry.pantry")}
            body={t("pantry.sharedWithYourStaffWhat")}
            label={t("dashboard.aboutScreen", { title: t("pantry.pantry") })}
          />
        </CardTitle>
        {items.length === 0 ? null : lowCount > 0 ? (
          <StatusChip status="onhold">
            {richText(t("pantry.runningLow"), {
              el1: <AlertCircle aria-hidden className="mr-1 inline size-3 align-[-2px]" />,
              lowCount: lowCount,
            })}
          </StatusChip>
        ) : (
          <StatusChip status="done">
            <Check aria-hidden className="mr-1 size-3" /> {t("pantry.allStocked")}
          </StatusChip>
        )}
      </div>

      {showFilter && (
        <ListFilter
          query={query}
          onQuery={setQuery}
          chips={chips}
          active={activeFilter}
          onChip={setFilter}
          label={t("pantry.searchPantry")}
        />
      )}

      <div className="space-y-3">
        {/* Empty until the house adds its own; no pre-ticked starter list
            (user, 2026-10-07: it couldn't be dismissed, and empty is fine). */}
        {items.length === 0 && (
          <div className="py-2 text-center">
            <p className="text-item font-semibold text-foreground">
              {t("pantry.nothingInThePantryYet")}
            </p>
            <p className="mt-1 text-body text-muted-ink">{t("pantry.addWhatYourHomeKeeps")}</p>
          </div>
        )}
        {items.length > 0 && grouped.length === 0 && (
          <p className="py-4 text-center text-body text-muted-ink">{t("pantry.nothingMatches")}</p>
        )}
        {grouped.map((g) => (
          <div key={g.cat}>
            <div className="text-small font-semibold text-muted-ink">{CATEGORY_LABEL[g.cat]}</div>
            <ListRows>
              {g.items.map((i) => (
                <PantryRow
                  key={i.id}
                  item={i}
                  onAdjust={onAdjust}
                  onSetQty={onSetQty}
                  onEdit={setEditing}
                  onRemove={onRemove}
                />
              ))}
            </ListRows>
          </div>
        ))}
      </div>

      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          openAdd();
        }}
      >
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={t("pantry.addAnItemPlaceholder")}
          aria-label={t("pantry.addItem")}
          className="min-w-0 flex-1"
        />
        <Button type="submit" className="shrink-0">
          {t("pantry.addItem")}
        </Button>
      </form>

      {adding && (
        <PantryItemModal
          defaultName={newName}
          onClose={() => setAdding(false)}
          onSave={(item) => {
            onAdd(item);
            setAdding(false);
            setNewName("");
          }}
        />
      )}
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
        />
      )}
    </Card>
  );
}
