import { canAdd, type AddCheck } from "../plan.logic";
import { useT } from "@/lib/i18n/locale-context";

import { usePlan } from "../plan.store";
import type { LimitKey } from "../plan.types";
import { usePlanUsage } from "./use-plan-usage";

/** Whether one more household, kasambahay or co-manager fits the plan. */
export function useCanAdd(key: LimitKey): AddCheck {
  const { subscription, known } = usePlan();
  const usage = usePlanUsage();
  const t = useT();
  // Until the plan is known nothing is refused or warned about from it: the
  // database enforces the limits whichever way the answer goes.
  if (!known) return { ok: true };
  return canAdd(subscription, usage, key, t);
}
