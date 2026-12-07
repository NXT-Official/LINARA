import { currentT } from "@/lib/i18n/current-t";
import { useState } from "react";
import { toast } from "sonner";

import type { PantryRole } from "../people.types";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const OPTIONS: { role: PantryRole; label: string; hint: string }[] = [
  {
    role: "lead",
    get label() {
      return currentT()("people.pantryLead");
    },
    get hint() {
      return currentT()("people.pantryLeadHint");
    },
  },
  {
    role: "runner",
    get label() {
      return currentT()("people.pantryRunner");
    },
    get hint() {
      return currentT()("people.pantryRunnerHint");
    },
  },
];

/** "In charge" / "Buys from the list", for a line of text about a member. */
export const PANTRY_ROLE_LABEL: Record<PantryRole, string> = Object.fromEntries(
  OPTIONS.map((o) => [o.role, o.label]),
) as Record<PantryRole, string>;

/**
 * Who keeps the pantry, per member (client feedback, 2026-10-02: some homes
 * have a mayordoma, others someone who just does the pabili). Any number of
 * members can be in charge. Read-only for anyone who can't change it.
 */
export function PantryRolePicker({
  name,
  role,
  canChange,
  onChange,
}: {
  name: string;
  role: PantryRole;
  canChange: boolean;
  onChange: (role: PantryRole) => Promise<void>;
}) {
  const t = useT();
  const [saving, setSaving] = useState(false);
  const current = OPTIONS.find((o) => o.role === role) ?? OPTIONS[1];

  if (!canChange) {
    return (
      <div className="mt-1 text-body text-muted-ink">
        {richText(t("people.pantry2"), {
          span: <span className="font-semibold text-foreground">{current.label}</span>,
        })}
      </div>
    );
  }

  const choose = async (next: PantryRole) => {
    if (next === role || saving) return;
    setSaving(true);
    try {
      await onChange(next);
    } catch {
      toast.error(t("people.couldnTChangeSPantry", { name }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-item font-semibold text-foreground">{t("people.pantry")}</span>
        <div
          role="radiogroup"
          aria-label={t("people.pantryAccessFor", { name })}
          className="inline-flex rounded-button bg-grey-chip p-0.5"
        >
          {OPTIONS.map((o) => {
            const on = o.role === role;
            return (
              <button
                key={o.role}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={saving}
                onClick={() => void choose(o.role)}
                className={`min-h-11 rounded-[10px] px-3 text-small font-semibold transition-[background-color,color,transform] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
                  on
                    ? "bg-white text-foreground shadow-soft"
                    : "text-muted-ink hover:bg-white/60 hover:text-foreground"
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </div>
      <p className="mt-2 text-small text-muted-ink">{current.hint}</p>
    </div>
  );
}
