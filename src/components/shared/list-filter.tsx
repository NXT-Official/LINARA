import { Search, X } from "lucide-react";
import { useT } from "@/lib/i18n/locale-context";

/**
 * Search box plus filter chips over a list. Pantry and the grocery list use
 * it (client feedback, 2026-10-02: lists need search and filter). The chips
 * are the quiet pills of the Presko Haven quick chips.
 */
export function ListFilter<K extends string>({
  query,
  onQuery,
  chips,
  active,
  onChip,
  label,
}: {
  query: string;
  onQuery: (q: string) => void;
  chips: { key: K; label: string }[];
  active: K;
  onChip: (key: K) => void;
  /** What's being searched, for screen readers: "Search pantry". */
  label: string;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 min-h-11 rounded-field border-[1.5px] border-neutral-tint bg-white px-3 focus-within:border-header-green">
        <Search className="h-4 w-4 shrink-0 text-muted-ink" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={t("common.search")}
          aria-label={label}
          className="min-w-0 flex-1 bg-transparent py-2 text-body outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQuery("")}
            aria-label={t("common.clearSearch")}
            className="grid h-11 w-11 -mr-3 shrink-0 place-items-center rounded-full text-muted-ink hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-x-1.5" role="group" aria-label={t("common.filter")}>
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            onClick={() => onChip(chip.key)}
            aria-pressed={chip.key === active}
            className="group inline-flex min-h-11 items-center rounded-full py-[7px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          >
            <span
              className={`inline-flex min-h-[30px] items-center whitespace-nowrap rounded-full px-3.5 text-body font-medium transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
                chip.key === active
                  ? "bg-header-green text-white"
                  : "border border-neutral-tint bg-background text-foreground group-hover:border-header-green"
              }`}
            >
              {chip.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
