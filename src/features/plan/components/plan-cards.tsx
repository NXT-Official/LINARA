import { Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { cyclesOf, formatCentavos, planMove } from "../plan.logic";
import { planLines } from "../plan-lines";
import { CATALOG } from "../plan.sample";
import type { MySubscription } from "../plan.types";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * The plans as a stack of cards: what each one allows and adds, read from the
 * catalog the app loaded. The plan the household is on is marked. A card has
 * one green action (open Change plan on that plan) only where the manager can
 * move to it now; nothing is sold when payments are closed or in the app.
 */
export function PlanCards({
  sub,
  canBuy,
  owner,
  confirming,
  onChoose,
  className,
}: {
  className?: string;
  sub: MySubscription;
  /** Payments are open and this isn't the mobile app. */
  canBuy: boolean;
  /** The household's primary manager: the only one who pays. */
  owner: boolean;
  /** A payment is waiting to be confirmed. */
  confirming: boolean;
  onChoose: (planId: string) => void;
}) {
  const t = useT();
  const plans = [...CATALOG];
  return (
    <section
      aria-labelledby="plans-heading"
      className={cn("flex min-w-0 flex-col gap-2", className)}
    >
      <h2
        id="plans-heading"
        className="px-1 pt-2 text-date-line font-bold break-words text-foreground"
      >
        {richText(t("plan.plansHeading"), {
          word: <span className="text-accent-word">{t("plan.plansHeadingAccent")}</span>,
        })}
      </h2>
      <ul aria-label={t("plan.plansList")} className="flex flex-col gap-2">
        {plans.map((p, i) => {
          const current = p.id === sub.planId;
          const { limits, adds } = planLines(plans, i, t);
          const monthly = p.prices.monthly;
          // Free's price is always true; a paid price shows only where the plan
          // screen shows prices today (payments open).
          const showPrice = monthly !== null && monthly !== undefined && (monthly === 0 || canBuy);
          const cs = cyclesOf(p);
          const move =
            canBuy && owner && !current
              ? planMove(sub, p.id, cs.includes(sub.cycle) ? sub.cycle : cs[0], [], Date.now(), t)
              : null;
          return (
            <li key={p.id}>
              <Card
                aria-current={current ? "true" : undefined}
                className={cn(
                  "flex flex-col gap-2 border-2 border-transparent",
                  current && "border-header-green bg-sage-tint",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 break-words text-card-title font-semibold text-foreground">
                    {p.name}
                  </p>
                  {current ? (
                    <span className="inline-flex items-center gap-1.5 text-chip font-semibold text-header-green">
                      <span
                        aria-hidden="true"
                        className="grid size-5 shrink-0 place-items-center rounded-full bg-header-green text-white"
                      >
                        <Check className="size-3" />
                      </span>
                      {t("plan.planCurrent")}
                    </span>
                  ) : null}
                </div>
                {showPrice ? (
                  <p className="flex flex-wrap items-baseline gap-x-1.5 text-foreground">
                    <span className="text-date-line font-bold tabular-nums">
                      {formatCentavos(monthly)}
                    </span>
                    {monthly > 0 ? (
                      <span className="text-small text-muted-ink">{t("plan.aMonthShort")}</span>
                    ) : null}
                    {monthly > 0 && p.pricePlaceholder && !current ? (
                      <span className="text-small text-muted-ink">
                        {t("plan.placeholderPrice")}
                      </span>
                    ) : null}
                  </p>
                ) : null}
                <ul className="flex flex-col gap-1.5">
                  {limits.map((text) => (
                    <li key={text} className="flex items-start gap-2.5 text-body text-foreground">
                      <span
                        aria-hidden="true"
                        className="mt-[7px] size-2 shrink-0 rounded-full bg-ring-track"
                      />
                      <span className="min-w-0 break-words">{text}</span>
                    </li>
                  ))}
                  {adds.map((text) => (
                    <li
                      key={text}
                      className="flex items-start gap-2.5 text-body font-semibold text-header-green"
                    >
                      <span aria-hidden="true" className="size-2 shrink-0" />
                      <span className="min-w-0 break-words">{text}</span>
                    </li>
                  ))}
                </ul>
                {move?.ok ? (
                  <Button
                    disabled={confirming}
                    onClick={() => onChoose(p.id)}
                    className="whitespace-normal text-center"
                  >
                    {t("plan.choosePlan", { plan: p.name })}
                  </Button>
                ) : null}
                {move && !move.ok && move.lower ? (
                  <p className="text-small text-muted-ink">{t("plan.lowerThanYourPlanCancel")}</p>
                ) : null}
              </Card>
            </li>
          );
        })}
      </ul>
      <p className="px-1 text-body text-foreground">
        <strong className="font-semibold">{t("plan.everyPlanLead")}</strong>{" "}
        {t("plan.everyPlanBody")}
      </p>
    </section>
  );
}
