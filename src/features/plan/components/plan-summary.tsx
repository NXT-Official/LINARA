import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

import { Bar, SkeletonRegion } from "@/components/shared/skeletons";

import { usePlanUsage } from "../hooks/use-plan-usage";
import { overLimits, planById } from "../plan.logic";
import { usePlan } from "../plan.store";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/** One line on People: which plan, anything that needs a look, and the way to it. */
export function PlanSummary() {
  const t = useT();
  const { subscription: sub, known } = usePlan();
  const usage = usePlanUsage();
  // The real plan isn't known yet: a card of the same height, no name to be wrong.
  if (!known) {
    return (
      <SkeletonRegion className="flex min-h-14 items-center justify-between gap-3 rounded-card bg-card px-3 py-3 shadow-soft">
        <span className="flex min-w-0 flex-col gap-1.5">
          <Bar className="h-3.5 w-36" />
          <Bar className="h-3 w-52 max-w-full" />
        </span>
        <ChevronRight className="size-4 text-muted-ink" aria-hidden />
      </SkeletonRegion>
    );
  }
  const name = planById(sub.planId)?.name ?? t("plan.unknownPlan");
  const over = overLimits(sub, usage).length > 0;
  const note =
    sub.status === "restricted"
      ? t("plan.summaryOverdue")
      : sub.status === "past_due"
        ? t("plan.summaryPastDue")
        : over
          ? t("plan.summaryOver")
          : null;

  return (
    <Link
      to="/manager/plan"
      className="group flex min-h-14 items-center justify-between gap-3 rounded-card bg-card px-3 py-3 shadow-soft transition-colors duration-150 ease-out hover:bg-grey-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green"
    >
      <span className="min-w-0">
        <span className="block text-card-title font-semibold text-foreground lg:text-[1.0625rem] lg:font-bold lg:leading-[1.2]">
          {richText(t("plan.yourPlan2"), { name: name })}
        </span>
        <span className="block text-small text-muted-ink lg:text-[0.8125rem]">
          {note ?? t("plan.pricesLimitsIncluded")}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {note ? (
          <span
            className={`rounded-full px-2.5 py-0.5 text-small font-semibold ${sub.status === "restricted" ? "bg-rose-chip text-rose-ink" : "bg-apricot-tint text-apricot-deep"}`}
          >
            {t("plan.needsALook")}
          </span>
        ) : null}
        <ChevronRight
          className="size-4 text-muted-ink transition-transform duration-150 ease-out group-hover:translate-x-0.5 motion-reduce:transition-none"
          aria-hidden
        />
      </span>
    </Link>
  );
}
