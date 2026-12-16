import { Search } from "lucide-react";
import { useState } from "react";

import { matchesQuery } from "@/components/shared/list-filter.utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import type { GroceryItem } from "../grocery.types";
import { fmtQty } from "../grocery.utils";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * Choose lines from the Needed pool to put on a run. Suggestions (low
 * pantry items nobody listed yet) can be chosen too; they're listed as they
 * go on. Searchable once the pool is long.
 */
export function PoolPicker({
  items,
  picked,
  onPicked,
}: {
  items: GroceryItem[];
  picked: Set<string>;
  onPicked: (next: Set<string>) => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const shown = items.filter((g) => !g.bought && matchesQuery(g.name, query));
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onPicked(next);
  };
  const allShown = shown.length > 0 && shown.every((g) => picked.has(g.id));

  if (items.every((g) => g.bought)) {
    return <p className="text-body text-muted-ink">{t("groceries.nothingIsWaitingInNeeded")}</p>;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-small font-semibold text-muted-ink">
          {richText(t("groceries.fromNeededChosen"), { size: picked.size })}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            const next = new Set(picked);
            for (const g of shown) {
              if (allShown) next.delete(g.id);
              else next.add(g.id);
            }
            onPicked(next);
          }}
        >
          {allShown ? t("groceries.chooseNone") : t("groceries.chooseAll")}
        </Button>
      </div>
      {items.length > 8 && (
        <label className="relative mt-2 block">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-faint"
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("groceries.findAnItem")}
            aria-label={t("groceries.findAnItemInNeeded")}
            className="pl-9"
          />
        </label>
      )}
      <ul className="mt-2 max-h-56 divide-y divide-neutral-tint overflow-y-auto">
        {shown.map((g) => (
          <li key={g.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 py-2">
              <input
                type="checkbox"
                checked={picked.has(g.id)}
                onChange={() => toggle(g.id)}
                className="size-4 accent-header-green"
              />
              <span className="min-w-0 flex-1 truncate text-item text-foreground">{g.name}</span>
              <span className="shrink-0 text-small tabular-nums text-muted-ink">
                {fmtQty(g.qty, g.unit)}
                {g.id.startsWith("sug-") && t("groceries.commaSuggested")}
              </span>
            </label>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="py-2 text-small text-muted-ink">{t("groceries.nothingMatches")}</li>
        )}
      </ul>
    </div>
  );
}
