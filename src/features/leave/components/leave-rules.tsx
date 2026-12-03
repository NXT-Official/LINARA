import { useState } from "react";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";

import type { LeavePolicy } from "../leave.types";
import { useT } from "@/lib/i18n/locale-context";

/**
 * The household's service incentive leave rule (client feedback, 2026-10-02:
 * whether to follow the one-year rule should be the manager's call). The law
 * is the floor: it can start sooner and give more days, never fewer.
 */
export function LeaveRules({
  policy,
  canChange,
  onChange,
  showTitle = true,
}: {
  policy: LeavePolicy;
  canChange: boolean;
  onChange: (next: LeavePolicy) => Promise<void>;
  /** Desktop draws "Leave rules" as a heading above the card, so the card leaves it out. */
  showTitle?: boolean;
}) {
  const t = useT();
  const [saving, setSaving] = useState(false);
  const [daysDraft, setDaysDraft] = useState(String(policy.silDaysPerYear));

  const save = async (next: LeavePolicy) => {
    setSaving(true);
    try {
      await onChange(next);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("leave.couldntSaveRules"));
      setDaysDraft(String(policy.silDaysPerYear));
    } finally {
      setSaving(false);
    }
  };

  const commitDays = () => {
    const n = Number(daysDraft);
    if (!Number.isInteger(n) || n < 5 || n > 30) {
      toast.error(t("leave.serviceIncentiveLeaveIs5"));
      setDaysDraft(String(policy.silDaysPerYear));
      return;
    }
    if (n !== policy.silDaysPerYear) void save({ ...policy, silDaysPerYear: n });
  };

  return (
    <div>
      {showTitle && (
        <div className="text-card-title font-bold text-foreground">{t("leave.leaveRules")}</div>
      )}
      <label
        className={`${showTitle ? "mt-2 " : ""}flex min-h-11 cursor-pointer items-start gap-2.5 text-body text-foreground`}
      >
        <input
          type="checkbox"
          checked={policy.silWaitsFirstYear}
          disabled={!canChange || saving}
          onChange={(e) => void save({ ...policy, silWaitsFirstYear: e.target.checked })}
          className="mt-0.5 h-4 w-4 accent-header-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
        />
        <span>
          {t("leave.silStartsAfterFirstYear")}
          <span className="block text-small text-muted-ink">
            {policy.silWaitsFirstYear
              ? t("leave.asRa10361HasIt")
              : t("leave.yourHouseholdGivesItFrom")}
          </span>
        </span>
      </label>
      <label className="mt-1 flex flex-wrap items-center gap-2 text-body text-foreground">
        <Input
          type="number"
          min={5}
          max={30}
          step={1}
          inputMode="numeric"
          value={daysDraft}
          disabled={!canChange || saving}
          onChange={(e) => setDaysDraft(e.target.value)}
          onBlur={commitDays}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitDays();
          }}
          aria-label={t("leave.serviceIncentiveLeaveDaysA")}
          className="w-20 px-2 text-center tabular-nums"
        />
        <span>{t("leave.daysAServiceYear")}</span>
        <span className="text-small text-muted-ink">{t("leave.5IsTheLawS")}</span>
      </label>
    </div>
  );
}
