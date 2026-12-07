import { Check, Plus, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";

import type { GroceryItem } from "../grocery.types";
import { fmtPeso, fmtQty } from "../grocery.utils";
import { CostInput, GroceryEditRow } from "./grocery-row";

type Patch = { name: string; qty: number; unit: string };

/**
 * One line of the Needed card (hm-26): a rounded-square checkbox (tap to
 * check off), the name in Bold, a second line ("Running low" in apricot when
 * it restocks a pantry item), and the quantity in Bold on the right.
 *
 * Kept from before: the name opens the inline editor (which also deletes) for
 * a line not yet bought; a bought line is struck through, shows what it cost
 * and takes a cost when `onCost` is given; a suggestion from a low pantry
 * item can't be ticked until it is added, so it offers "Add to list" and
 * dismiss instead of a working checkbox. `addedBy` is the ready-made line
 * ("Added by you", "Added by Lourdes"); it is the second line only when the
 * row has no other (Running low, or what a bought line cost), as drawn.
 */
export function NeededRow({
  item,
  onRemove,
  onEdit,
  onAddSuggestion,
  onToggleBought,
  onCost,
  addedBy,
}: {
  item: GroceryItem;
  onRemove?: () => void;
  onEdit?: (patch: Patch) => void;
  onAddSuggestion?: () => void;
  onToggleBought?: () => void;
  onCost?: (cost: number | null) => void;
  addedBy?: string | null;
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
        onRemove={
          onRemove
            ? () => {
                onRemove();
                setEditing(false);
              }
            : undefined
        }
      />
    );
  }

  const canEdit = !!onEdit && !suggested && !item.bought;
  const box = (
    <span
      className={cn(
        "grid size-7 place-items-center rounded-[9px] border-2 transition-colors duration-200 motion-reduce:transition-none",
        item.bought
          ? "border-header-green bg-header-green text-white"
          : suggested
            ? "border-dashed border-ring-track bg-white text-transparent"
            : "border-ring-track bg-white text-transparent group-hover:border-header-green",
      )}
    >
      <Check aria-hidden className="size-4" />
    </span>
  );
  const checkbox =
    onToggleBought && !suggested ? (
      <button
        type="button"
        role="checkbox"
        aria-checked={item.bought}
        aria-label={t("groceries.boughtItem", { name: item.name })}
        onClick={onToggleBought}
        className="group -ml-2 grid size-11 shrink-0 place-items-center rounded-field outline-none transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-95 focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:active:scale-100"
      >
        {box}
      </button>
    ) : (
      <div aria-hidden className="-ml-2 grid size-11 shrink-0 place-items-center">
        {box}
      </div>
    );

  const nameClass = cn(
    "min-w-0 break-words text-left text-item font-bold",
    item.bought ? "text-faint line-through" : "text-foreground",
  );
  const stateNote = item.bought
    ? item.costPHP != null && !onCost
      ? fmtPeso(item.costPHP)
      : null
    : item.pantryItemId
      ? t("pantry.runningLowLabel")
      : null;
  const author = !stateNote && !suggested && addedBy ? addedBy : null;
  const note = stateNote ?? author;
  // Apricot marks "Running low"; who added it is plain muted text.
  const noteTone = author ? "text-muted-ink" : "text-apricot-deep";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-2 py-2">
        {checkbox}
        <div className="min-w-[6rem] flex-1">
          {canEdit ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-label={t("groceries.editItem", { name: item.name })}
              className={cn(
                nameClass,
                "-my-1 block min-h-11 w-full rounded-field py-1 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2",
              )}
            >
              <span className="block">{item.name}</span>
              {note && (
                <span
                  className={cn("block break-words text-body font-normal no-underline", noteTone)}
                >
                  {note}
                </span>
              )}
            </button>
          ) : (
            <>
              <span className={cn(nameClass, "block")}>{item.name}</span>
              {note && (
                <span
                  className={cn(
                    "block break-words text-body",
                    item.bought ? "text-muted-ink" : noteTone,
                  )}
                >
                  {note}
                </span>
              )}
              {suggested && <span className="sr-only">{t("groceries.suggestedNotOnTheList")}</span>}
            </>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <span className="text-item font-bold tabular-nums text-muted-ink lg:text-foreground">
            {fmtQty(item.qty, item.unit)}
          </span>
        </div>
        {suggested && (onAddSuggestion || onRemove) && (
          <div className="flex basis-full items-center justify-end gap-1 pb-1 pl-9">
            {suggested && onAddSuggestion && (
              <Button type="button" variant="outline" size="sm" onClick={onAddSuggestion}>
                <Plus aria-hidden /> {t("groceries.addToList")}
              </Button>
            )}
            {onRemove && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-mr-2 shrink-0 text-muted-ink"
                onClick={onRemove}
                aria-label={t("groceries.dismissItem", { name: item.name })}
              >
                <X aria-hidden />
              </Button>
            )}
          </div>
        )}
      </div>
      {item.bought && onCost && (
        <div className="flex justify-end pb-2">
          <CostInput key={item.costPHP ?? "none"} item={item} onCost={onCost} />
        </div>
      )}
    </div>
  );
}
