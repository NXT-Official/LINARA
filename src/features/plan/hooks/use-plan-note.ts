import { useT } from "@/lib/i18n/locale-context";

import { overLimits } from "../plan.logic";
import { usePlan } from "../plan.store";
import { usePlanUsage } from "./use-plan-usage";

/** What about the plan needs a look, if anything: the People card and the desktop side menu say it. */
export function usePlanNote(): string | null {
  const t = useT();
  const { subscription: sub, known } = usePlan();
  const usage = usePlanUsage();
  if (!known) return null;
  if (sub.status === "restricted") return t("plan.summaryOverdue");
  if (sub.status === "past_due") return t("plan.summaryPastDue");
  return overLimits(sub, usage).length > 0 ? t("plan.summaryOver") : null;
}
