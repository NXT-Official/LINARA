import { ChevronDown, Languages } from "lucide-react";

import { useLocale, useT } from "@/lib/i18n/locale-context";
import { LOCALES, parseLocale } from "@/lib/i18n/locales";

/**
 * Picks the app's language, as the Business Console's menu does. A native
 * select, so phones show their own picker and screen readers know it; each
 * language is written in itself so anyone can find theirs. The choice is
 * kept in a cookie and the page re-renders in place (lib/i18n).
 *
 * Closed, it shows the language's two-letter tag at a fixed width; the
 * select is laid invisibly over it, so the chosen name ("Filipino",
 * "简体中文") never widens the bar, and the open list keeps full names.
 */
export function LanguageMenu({
  className = "",
  chevron = false,
}: {
  className?: string;
  /** A "v" after the tag, inside the chip, so the focus ring wraps it. */
  chevron?: boolean;
}) {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const current = LOCALES.find((l) => l.code === locale) ?? LOCALES[0];
  return (
    <label
      className={`relative inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-button px-2 text-body font-semibold text-muted-ink transition-[color,background-color,transform] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] focus-within:ring-2 focus-within:ring-header-green focus-within:ring-offset-2 hover:bg-grey-chip hover:text-foreground active:scale-[0.98] active:bg-neutral-tint motion-reduce:transition-none motion-reduce:active:scale-100 ${className}`}
    >
      <Languages className="h-4 w-4 shrink-0" aria-hidden />
      <span data-testid="language-tag" aria-hidden className="w-[2ch] text-center tabular-nums">
        {current.short}
      </span>
      {chevron && <ChevronDown className="-ml-0.5 h-4 w-4 shrink-0 text-muted-ink" aria-hidden />}
      <select
        value={locale}
        aria-label={`${t("common.language.label")}: ${current.label}`}
        onChange={(e) => setLocale(parseLocale(e.target.value))}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0 outline-none"
      >
        {LOCALES.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}
