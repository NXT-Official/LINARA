import { X } from "lucide-react";
import { useState } from "react";

import { PANTRY_CATEGORIES, type PantryCategory, type PantryItem } from "../pantry.types";
import { CATEGORY_LABEL, pantryItemErrors, parseAmount } from "../pantry.utils";

import { Field } from "@/components/shared/field";
import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/locale-context";

const SELECT =
  "flex h-11 w-full rounded-field border-[1.5px] border-neutral-tint bg-white px-3 text-item text-foreground focus-visible:border-header-green focus-visible:outline-none";

/**
 * Add a pantry item, or edit one (`initial`). Editing leaves the stock
 * count alone: that's the row's − / + and its own number field. Save says
 * what's wrong, field by field, rather than staying greyed out (QA,
 * 2026-10-02).
 */
export function PantryItemModal({
  initial,
  defaultName,
  onClose,
  onSave,
}: {
  initial?: PantryItem;
  /** A name typed in the card's add field, for a new item. */
  defaultName?: string;
  onClose: () => void;
  onSave: (item: Omit<PantryItem, "id">) => void;
}) {
  const t = useT();
  const [name, setName] = useState(initial?.name ?? defaultName ?? "");
  const [qty, setQty] = useState(String(initial?.qty ?? 1));
  const [unit, setUnit] = useState(initial?.unit ?? "pcs");
  const [par, setPar] = useState(String(initial?.par ?? 1));
  const [category, setCategory] = useState<PantryCategory>(initial?.category ?? "Pantry");
  // Errors show once she's tried to save, and then follow her typing.
  const [tried, setTried] = useState(false);
  const errors = tried ? pantryItemErrors({ name, qty, unit, par }) : {};

  const save = () => {
    setTried(true);
    if (Object.keys(pantryItemErrors({ name, qty, unit, par })).length > 0) return;
    onSave({
      name: name.trim(),
      qty: parseAmount(qty) ?? 0,
      unit: unit.trim() || "pcs",
      par: parseAmount(par) ?? 0,
      category,
    });
  };

  return (
    <Modal onClose={onClose}>
      <div className="flex items-start justify-between">
        <h3 className="min-w-0 break-words text-card-title font-semibold text-foreground">
          {initial ? t("pantry.editItem", { name: initial.name }) : t("pantry.addPantryItem")}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-mr-2 -mt-2 shrink-0 text-muted-ink"
          onClick={onClose}
          aria-label={t("pantry.close")}
        >
          <X />
        </Button>
      </div>
      <div className="mt-4 space-y-3">
        <Field label={t("pantry.name")} error={errors.name}>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("pantry.eGToiletPaper")}
            aria-invalid={!!errors.name}
          />
        </Field>
        <div className={`grid gap-2 ${initial ? "grid-cols-2" : "grid-cols-3"}`}>
          {!initial && (
            <Field label={t("pantry.onHand")} error={errors.qty}>
              <Input
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                aria-invalid={!!errors.qty}
                className="tabular-nums"
              />
            </Field>
          )}
          <Field label={t("pantry.unit")}>
            <Input
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder={t("pantry.pcsKgL")}
            />
          </Field>
          <Field label={t("pantry.keepAtLeast")} error={errors.par}>
            <Input
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              value={par}
              onChange={(e) => setPar(e.target.value)}
              aria-invalid={!!errors.par}
              className="tabular-nums"
            />
          </Field>
        </div>
        <Field label={t("pantry.category")}>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as PantryCategory)}
            className={SELECT}
          >
            {PANTRY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="mt-5 flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          {t("pantry.cancel")}
        </Button>
        <Button type="button" onClick={save}>
          {initial ? t("pantry.save") : t("pantry.add")}
        </Button>
      </div>
    </Modal>
  );
}
