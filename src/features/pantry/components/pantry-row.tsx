import { Minus, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { StatusChip } from "@/components/shared/status-chip";
import { ListRow } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

import type { PantryItem } from "../pantry.types";
import { STOCK_LABEL, stockState, unitFor } from "../pantry.utils";

/**
 * One line of the pantry: a list row (name, small "keep at least" line, a
 * rose chip when it is low or out) with the count controls under it. Rows
 * inside the card are split by dividers, never boxed. The name truncates;
 * the count controls sit on their own line so a long or CJK name never
 * pushes them off a phone.
 */
export function PantryRow({
  item,
  onAdjust,
  onSetQty,
  onEdit,
  onRemove,
}: {
  item: PantryItem;
  onAdjust: (id: string, delta: number) => void;
  onSetQty: (id: string, qty: number) => void;
  onEdit: (item: PantryItem) => void;
  onRemove: (id: string) => void;
}) {
  const t = useT();
  const state = stockState(item);
  const [editing, setEditing] = useState(false);
  // Removing takes a second click (client feedback, 2026-10-02: deletes
  // shouldn't be one tap).
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [draft, setDraft] = useState(String(item.qty));
  useEffect(() => {
    setDraft(String(item.qty));
  }, [item.qty]);
  const commit = () => {
    const n = parseFloat(draft);
    if (!isNaN(n)) onSetQty(item.id, n);
    setEditing(false);
  };
  return (
    <div className="py-1">
      <ListRow
        title={
          <button
            type="button"
            onClick={() => onEdit(item)}
            className="group -my-2 inline-flex max-w-full min-h-11 items-center gap-1 rounded-field text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            aria-label={t("pantry.editItem", { name: item.name })}
          >
            <span className="truncate group-hover:underline">{item.name}</span>
            <Pencil
              aria-hidden
              className="size-3 shrink-0 text-faint opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
            />
          </button>
        }
        meta={richText(t("pantry.keepAtLeast2"), {
          par: item.par,
          value: unitFor(item.par, item.unit),
        })}
        trailing={
          state !== "ok" ? <StatusChip status="onhold">{STOCK_LABEL[state]}</StatusChip> : null
        }
      />
      <div className="flex items-center justify-end gap-1">
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => onAdjust(item.id, -1)}
          disabled={item.qty <= 0}
          aria-label={t("pantry.oneLess", { name: item.name })}
        >
          <Minus />
        </Button>
        {editing ? (
          <Input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") {
                setDraft(String(item.qty));
                setEditing(false);
              }
            }}
            aria-label={`${item.name} on hand`}
            className="w-20 px-2 text-center tabular-nums"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="min-h-11 min-w-16 rounded-field px-2 text-center text-item font-semibold tabular-nums text-foreground transition-colors duration-200 hover:bg-background active:bg-grey-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none"
            aria-label={t("pantry.editOnHand", { name: item.name })}
          >
            {item.qty}{" "}
            <span className="text-small font-normal text-muted-ink">
              {unitFor(item.qty, item.unit)}
            </span>
          </button>
        )}
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => onAdjust(item.id, 1)}
          aria-label={t("pantry.oneMore", { name: item.name })}
        >
          <Plus />
        </Button>
        {confirmingRemove ? (
          <span className="ml-1 inline-flex items-center gap-1">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="min-h-11"
              onClick={() => onRemove(item.id)}
            >
              {t("pantry.remove")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11"
              onClick={() => setConfirmingRemove(false)}
            >
              {t("pantry.keep")}
            </Button>
          </span>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-ink"
            onClick={() => setConfirmingRemove(true)}
            aria-label={t("pantry.removeItem", { name: item.name })}
          >
            <Trash2 />
          </Button>
        )}
      </div>
    </div>
  );
}
