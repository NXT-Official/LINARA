import { Minus, Plus } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { StatusChip } from "@/components/shared/status-chip";
import { Ticker } from "@/components/shared/ticker";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { cn } from "@/lib/utils";

import type { PantryItem } from "../pantry.types";
import { STOCK_LABEL, stockState, unitFor } from "../pantry.utils";

/**
 * A 20px visual (the drawn stepper is a compact box). The 44px tall hit area
 * (the pseudo-element) grows outward only, so the three targets never overlap.
 */
const STEP =
  "relative grid size-5 shrink-0 place-items-center rounded-full text-foreground outline-none transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] after:absolute after:-top-3 after:-bottom-3 after:content-[''] hover:bg-foreground/10 active:scale-90 focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent motion-reduce:transition-none motion-reduce:active:scale-100";

/**
 * One line of a pantry card (hm-42): the name in Bold with a "Running low"
 * pill (apricot) or "Out" pill (rose), a muted "Keep at least" line, and the
 * count stepper on the right. Tapping the name opens the item editor, where
 * removing lives. The stepper is tinted apricot while the item needs buying.
 * The name wraps, so a long or CJK name never pushes the stepper off a phone.
 */
export function PantryRow({
  item,
  onAdjust,
  onSetQty,
  onEdit,
}: {
  item: PantryItem;
  onAdjust: (id: string, delta: number) => void;
  onSetQty: (id: string, qty: number) => void;
  onEdit: (item: PantryItem) => void;
}) {
  const t = useT();
  const state = stockState(item);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(item.qty));
  const noteId = useId();
  useEffect(() => {
    setDraft(String(item.qty));
  }, [item.qty]);
  const commit = () => {
    const n = parseFloat(draft);
    if (!isNaN(n)) onSetQty(item.id, n);
    setEditing(false);
  };
  return (
    <div className="flex items-center gap-3 py-3">
      <button
        type="button"
        onClick={() => onEdit(item)}
        aria-label={t("pantry.editItem", { name: item.name })}
        aria-describedby={noteId}
        className="-my-1 min-h-11 min-w-0 flex-1 rounded-field py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:opacity-70 lg:-ml-2 lg:hover:bg-background lg:px-2 motion-reduce:active:opacity-100"
      >
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words text-item font-bold text-foreground">
            {item.name}
          </span>
          {state !== "ok" && (
            <StatusChip status={state === "out" ? "onhold" : "onit"}>
              {STOCK_LABEL[state]}
            </StatusChip>
          )}
        </span>
        <span id={noteId} className="mt-0.5 block break-words text-small text-muted-ink">
          {richText(t("pantry.keepAtLeast2"), {
            par: item.par,
            value: unitFor(item.par, item.unit),
          })}
        </span>
      </button>
      <div
        className={cn(
          "flex h-7 shrink-0 items-center rounded-field px-1",
          state === "ok" ? "bg-grey-chip" : "bg-apricot-tint",
        )}
      >
        <button
          type="button"
          onClick={() => onAdjust(item.id, -1)}
          disabled={item.qty <= 0}
          aria-label={t("pantry.oneLess", { name: item.name })}
          className={`${STEP} after:-left-3 after:right-0`}
        >
          <Minus aria-hidden className="size-3" />
        </button>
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
            className="h-9 w-16 px-1 text-center tabular-nums"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label={t("pantry.editOnHand", { name: item.name })}
            className="relative min-w-[2.125rem] whitespace-nowrap rounded-field px-1 text-center text-body tabular-nums text-foreground outline-none after:absolute after:-inset-y-2 after:inset-x-0 after:content-[''] focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          >
            <span className="font-bold">
              <Ticker value={item.qty} />
            </span>{" "}
            <span className="font-normal text-muted-ink">{unitFor(item.qty, item.unit)}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onAdjust(item.id, 1)}
          aria-label={t("pantry.oneMore", { name: item.name })}
          className={`${STEP} after:-right-3 after:left-0`}
        >
          <Plus aria-hidden className="size-3" />
        </button>
      </div>
    </div>
  );
}
