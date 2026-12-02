import { Check, Package, Pencil, Plus, Undo2, X } from "lucide-react";
import { useState } from "react";

import { ListRow } from "@/components/shared/list-row";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { fmtPeso, fmtQty } from "../grocery.utils";
import type { GroceryItem } from "../grocery.types";
import { useT } from "@/lib/i18n/locale-context";

type Patch = { name: string; qty: number; unit: string };

/**
 * One item. Bought/cost are real, mostly set by LINARA_MOBILE (see
 * KNOWN_GAPS.md Closed Gap C13); `onToggleBought` lets a manager who did the
 * shopping tick it here too. Edit and remove are only passed for
 * not-yet-bought items: curating the plan, not touching a completed
 * purchase. A
 * suggestion (from a low pantry item) lives only in this browser until it's
 * added, so it says so and offers "Add to list". On a run, `unlist` makes
 * the X put the line back in the Needed pool instead of deleting it, and
 * `onCost` lets whoever enters the figures type what a bought line cost.
 */
export function GroceryRow({
  item,
  onRemove,
  onEdit,
  onAddSuggestion,
  onToggleBought,
  onCost,
  unlist = false,
  tone,
}: {
  item: GroceryItem;
  onRemove?: () => void;
  onEdit?: (patch: Patch) => void;
  onAddSuggestion?: () => void;
  onToggleBought?: () => void;
  onCost?: (cost: number | null) => void;
  /** The X moves it back to Needed rather than deleting it. */
  unlist?: boolean;
  tone?: "light";
}) {
  const t = useT();
  const suggested = item.id.startsWith("sug-");
  const [editing, setEditing] = useState(false);

  if (editing && onEdit) {
    return (
      <GroceryEditRow
        item={item}
        onCancel={() => setEditing(false)}
        onSave={(patch) => {
          onEdit(patch);
          setEditing(false);
        }}
      />
    );
  }

  const canEdit = !!onEdit && !suggested && !item.bought;
  const circle = (
    <span
      className={`grid size-7 place-items-center rounded-full border-2 transition-colors duration-200 motion-reduce:transition-none ${
        item.bought
          ? "border-header-green bg-header-green text-white"
          : suggested
            ? "border-dashed border-ring-track bg-white text-transparent"
            : "border-ring-track bg-white text-transparent group-hover:border-header-green"
      }`}
    >
      <Check className="size-3.5" />
    </span>
  );
  const leading =
    onToggleBought && !suggested ? (
      <button
        type="button"
        role="checkbox"
        aria-checked={item.bought}
        aria-label={t("groceries.boughtItem", { name: item.name })}
        onClick={onToggleBought}
        className="group -ml-2 grid size-11 shrink-0 place-items-center rounded-full transition-transform duration-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:active:scale-100"
      >
        {circle}
      </button>
    ) : (
      <div aria-hidden className="-ml-2 grid size-11 shrink-0 place-items-center">
        {circle}
      </div>
    );
  const nameNode = (
    <span className="flex min-w-0 items-center gap-1.5">
      {canEdit ? (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="group inline-flex min-h-11 min-w-0 items-center gap-1 rounded-field text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          aria-label={t("groceries.editItem", { name: item.name })}
        >
          <span className="truncate group-hover:underline">{item.name}</span>
          <Pencil
            aria-hidden
            className="size-3 shrink-0 text-faint opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
          />
        </button>
      ) : (
        <span className="truncate">{item.name}</span>
      )}
      {item.pantryItemId && (
        <span className="shrink-0 text-muted-ink" title={t("groceries.restocksThePantry")}>
          <Package className="size-3.5" aria-hidden />
          <span className="sr-only">{t("groceries.restocksThePantry2")}</span>
        </span>
      )}
    </span>
  );
  const showCostInput = item.bought && !!onCost;
  const meta = (
    <>
      {fmtQty(item.qty, item.unit)}
      {!showCostInput && item.bought && item.costPHP != null && ` · ${fmtPeso(item.costPHP)}`}
      {suggested && !item.bought && ` · ${t("groceries.suggestedNotOnTheList")}`}
    </>
  );
  const trailing = (
    <span className="flex items-center gap-1">
      {suggested && onAddSuggestion ? (
        <Button type="button" variant="outline" size="sm" onClick={onAddSuggestion}>
          <Plus /> {t("groceries.addToList")}
        </Button>
      ) : item.bought ? (
        <StatusChip status="done">{t("groceries.chipBought")}</StatusChip>
      ) : !suggested ? (
        <StatusChip status="todo">{t("groceries.chipToBuy")}</StatusChip>
      ) : null}
      {onRemove && !item.bought && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-mr-2 shrink-0 text-muted-ink"
          onClick={onRemove}
          aria-label={
            suggested
              ? t("groceries.dismissItem", { name: item.name })
              : unlist
                ? t("groceries.moveBackNeeded", { name: item.name })
                : t("groceries.removeItem", { name: item.name })
          }
          title={unlist ? t("groceries.backToNeeded") : undefined}
        >
          {unlist ? <Undo2 /> : <X />}
        </Button>
      )}
    </span>
  );
  return (
    <div className={tone === "light" ? "px-2" : undefined}>
      <ListRow
        leading={leading}
        title={nameNode}
        meta={meta}
        trailing={trailing}
        done={item.bought}
      />
      {showCostInput && (
        <div className="flex justify-end pb-2">
          <CostInput key={item.costPHP ?? "none"} item={item} onCost={onCost} />
        </div>
      )}
    </div>
  );
}

/** What a bought line cost; saved when the field is left. Keyed by the saved cost upstream. */
export function CostInput({
  item,
  onCost,
}: {
  item: GroceryItem;
  onCost: (cost: number | null) => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState(item.costPHP != null ? String(item.costPHP) : "");
  const commit = () => {
    const t = draft.trim();
    if (t === "") return item.costPHP != null && onCost(null);
    const n = Number(t.replace(/[,₱\s]/g, ""));
    if (Number.isFinite(n) && n >= 0 && n !== item.costPHP) onCost(n);
    else if (!Number.isFinite(n) || n < 0)
      setDraft(item.costPHP != null ? String(item.costPHP) : "");
  };
  return (
    <label className="inline-flex shrink-0 items-center gap-1.5 text-small text-muted-ink">
      {t("groceries.text")}
      <Input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        inputMode="decimal"
        placeholder="—"
        aria-label={t("groceries.whatItCost", { name: item.name })}
        className="w-28 px-2 text-right tabular-nums"
      />
    </label>
  );
}

/** The inline editor for a line. `onRemove`, when given, adds a Delete button (Needed's rows keep removing here). */
export function GroceryEditRow({
  item,
  onSave,
  onCancel,
  onRemove,
}: {
  item: GroceryItem;
  onSave: (patch: Patch) => void;
  onCancel: () => void;
  onRemove?: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(item.name);
  const [qty, setQty] = useState(String(item.qty));
  const [unit, setUnit] = useState(item.unit);
  const qtyN = parseFloat(qty);
  const valid = name.trim().length > 0 && !isNaN(qtyN) && qtyN >= 0;
  const save = () => valid && onSave({ name, qty: qtyN, unit });

  return (
    <div
      className="flex flex-wrap items-center gap-2 py-2.5"
      onKeyDown={(e) => {
        if (e.key === "Enter") save();
        if (e.key === "Escape") onCancel();
      }}
    >
      <Input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label={t("groceries.item")}
        className="min-w-0 flex-1 basis-40"
      />
      <Input
        value={qty}
        onChange={(e) => setQty(e.target.value)}
        inputMode="decimal"
        aria-label={t("groceries.qty")}
        className="w-16 px-2 text-center tabular-nums"
      />
      <Input
        value={unit}
        onChange={(e) => setUnit(e.target.value)}
        aria-label={t("groceries.unit")}
        className="w-20 px-2 text-center"
      />
      <Button type="button" onClick={save} disabled={!valid}>
        {t("groceries.save")}
      </Button>
      <Button type="button" variant="outline" onClick={onCancel}>
        {t("groceries.cancel")}
      </Button>
      {onRemove && (
        <Button
          type="button"
          variant="ghost"
          className="text-muted-ink hover:text-destructive"
          onClick={onRemove}
          aria-label={t("groceries.removeItem", { name: item.name })}
        >
          {t("groceries.delete")}
        </Button>
      )}
    </div>
  );
}
