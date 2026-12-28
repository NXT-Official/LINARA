import { Check, Info, Loader2, Lock, Minus, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { PageColumns, Stack } from "@/components/shared/desktop-layout";
import { Modal } from "@/components/shared/modal";
import { HelpTip } from "@/components/shared/help-tip";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { SkeletonListCard, SkeletonRegion } from "@/components/shared/skeletons";
import { StatusChip } from "@/components/shared/status-chip";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { inMobileApp } from "@/lib/mobile-app";
import { cn } from "@/lib/utils";

import { usePaymentConfirm } from "../hooks/use-plan-recheck";
import { usePlanUsage } from "../hooks/use-plan-usage";
import {
  addonFor,
  addonsBlocked,
  cycleName,
  cyclesOf,
  dayText,
  formatCentavos,
  graceEndsAt,
  hasFeature,
  limitName,
  limitTitle,
  limitText,
  limitsFor,
  MAX_ADDON_QUANTITY,
  nextPeriod,
  overLimits,
  periodRunning,
  planById,
  planMove,
  priceText,
  quote,
} from "../plan.logic";
import { planDescription } from "../plan-description";
import { photosText } from "../plan-lines";
import { ADDONS, CATALOG, SHOWN_FEATURES } from "../plan.sample";
import { AddonsSection } from "../components/addons-section";
import { PlanCards } from "../components/plan-cards";
import { PaymentDone, PlanPaymentStep } from "../components/payment-step";
import {
  cancelPlan,
  cancelPlanLive,
  changeToFree,
  changeToFreeLive,
  forgetReturn,
  getPlanState,
  isCurrentPlan,
  METHOD_LABEL,
  methodLabel,
  previewStatus,
  resetPlan,
  resumePlan,
  resumePlanLive,
  returnFeatureOf,
  setPayingFrom,
  startTrialLive,
  usePlan,
  type PaymentMethod,
  type PlanPayment,
  type ReturnFeature,
  type SamplePayment,
} from "../plan.store";
import type { Cycle, LimitKey, MySubscription, SubStatus, Usage } from "../plan.types";
import type { MessageKey, Translate } from "@/lib/i18n/instance";
import { useIntlLocale, useListText, useT } from "@/lib/i18n/locale-context";

/** Dates in the reader’s language, on Manila time. */
function useFmtDate(): (iso: string) => string {
  const locale = useIntlLocale();
  return useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "Asia/Manila",
    });
    return (iso: string) => fmt.format(new Date(iso));
  }, [locale]);
}

const card = "rounded-card bg-card p-3 shadow-soft";
const ghostBtn = cn(buttonVariants({ variant: "ghost" }), "whitespace-normal text-center");
const primaryBtn = cn(buttonVariants({ variant: "default" }), "whitespace-normal text-center");
const secondaryBtn = cn(buttonVariants({ variant: "outline" }), "whitespace-normal text-center");

function statusLine(
  sub: MySubscription,
  t: Translate,
  fmtDate: (iso: string) => string,
): { tone: "calm" | "warn" | "late"; text: string } {
  const grace = graceEndsAt(sub);
  switch (sub.status) {
    case "trialing":
      return {
        tone: "calm",
        text: sub.periodEnd
          ? t("plan.trialUntil", { date: fmtDate(sub.periodEnd) })
          : t("plan.trialPlain"),
      };
    case "past_due":
      return {
        tone: "warn",
        text: t("plan.pastDueNote", { date: grace ? fmtDate(grace) : t("plan.graceEnd") }),
      };
    case "restricted":
      return {
        tone: "late",
        text: t("plan.restrictedNote"),
      };
    case "active":
      if (!sub.periodEnd) return { tone: "calm", text: t("plan.nothingToRenew") };
      return {
        tone: "calm",
        text: sub.cancelAtPeriodEnd
          ? t("plan.endsMoves", { date: fmtDate(sub.periodEnd) })
          : t("plan.renewsOnDate", { date: fmtDate(sub.periodEnd) }),
      };
  }
}

function UsageRow({
  k,
  used,
  limit,
  canAddOn,
}: {
  k: LimitKey;
  used: number;
  limit: number | null;
  /** Add-ons can be bought on this plan (not on Free). */
  canAddOn: boolean;
}) {
  const t = useT();
  const over = limit !== null && used > limit;
  const pct = limit === null || limit === 0 ? 0 : Math.min(100, (used / limit) * 100);
  return (
    <li className="py-3.5 first:pt-0 last:pb-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-item text-foreground">{limitTitle(k, t)}</span>
        <span
          className={`text-body tabular-nums ${over ? "font-semibold text-rose-ink" : "text-foreground"}`}
        >
          {limit === null ? t("plan.usageNoLimit", { used }) : t("plan.usageOf", { used, limit })}
        </span>
      </div>
      {limit !== null && limit > 0 ? (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-tint" aria-hidden>
          <div
            className={`h-full origin-left rounded-full transition-transform duration-300 ease-out motion-reduce:transition-none ${over ? "bg-rose-ink" : "bg-primary"}`}
            style={{ transform: `scaleX(${pct / 100})` }}
          />
        </div>
      ) : null}
      {over ? (
        <p className="mt-1.5 text-small text-rose-ink">
          {t("plan.overBy", { count: used - limit })}{" "}
          {canAddOn ? t("plan.addMoreOrBigger") : t("plan.chooseBigger")}
        </p>
      ) : null}
    </li>
  );
}

function Stepper({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  const t = useT();
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={t("plan.fewer", { label })}
        disabled={value <= 0}
        onClick={() => onChange(value - 1)}
        className="grid size-11 place-items-center rounded-full text-muted-ink transition-colors hover:bg-grey-chip disabled:opacity-40"
      >
        <Minus className="size-4" />
      </button>
      <span className="w-6 text-center text-item tabular-nums" aria-live="polite">
        {value}
      </span>
      <button
        type="button"
        aria-label={t("plan.more", { label })}
        disabled={value >= MAX_ADDON_QUANTITY}
        onClick={() => onChange(value + 1)}
        className="grid size-11 place-items-center rounded-full text-muted-ink transition-colors hover:bg-grey-chip disabled:opacity-40"
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

function ChangePlanModal({
  sub,
  usage,
  initialPlanId,
  onClose,
}: {
  sub: MySubscription;
  usage: Usage;
  /** Picked to start with (from a lock's "Upgrade to"). */
  initialPlanId?: string;
  onClose: () => void;
}) {
  const t = useT();
  const listText = useListText();
  const [planId, setPlanId] = useState(initialPlanId ?? sub.planId);
  const plan = planById(planId) ?? CATALOG[0];
  const cycles = cyclesOf(plan);
  const [cycleState, setCycle] = useState<Cycle>(sub.cycle);
  const cycle = cycles.includes(cycleState) ? cycleState : cycles[0];
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(sub.addons.map((a) => [a.addonId, a.quantity])),
  );
  const paid = (plan.prices[cycle] ?? 0) > 0 && cycle !== "one_time";
  const addons = paid ? ADDONS.map((a) => ({ addonId: a.id, quantity: qty[a.id] ?? 0 })) : [];
  const q = quote(planId, cycle, addons, t);
  // Up only while a paid period runs, at the price the database charges (planMove).
  const running = periodRunning(sub);
  const move = planMove(sub, planId, cycle, addons, Date.now(), t);
  const current = isCurrentPlan(planId, cycle, addons);
  const live = getPlanState().live;
  const { owner, trialAvailable } = usePlan();
  // A first plan can start as its free trial (billing_start_trial).
  const trialOffered =
    live &&
    owner &&
    trialAvailable &&
    planId !== "free" &&
    plan.trialDays > 0 &&
    q.ok &&
    q.amount > 0;
  const [startingTrial, setStartingTrial] = useState(false);
  // Late (or moved to Free while late) or in a trial, a payment's period
  // isn't from today (billing_next_period).
  const owesOrTrial =
    sub.status === "past_due" ||
    sub.status === "restricted" ||
    sub.status === "trialing" ||
    (sub.planId === "free" && !!sub.lapsedPeriodEnd);
  const period = nextPeriod(sub, cycle);
  const lowerThanNow = (id: string) => {
    if (!running || id === sub.planId) return false;
    const p = planById(id);
    if (!p) return true;
    const cs = cyclesOf(p);
    const m = planMove(sub, id, cs.includes(sub.cycle) ? sub.cycle : cs[0], [], Date.now(), t);
    return !m.ok && !!m.lower;
  };
  const after = overLimits({ ...sub, planId, addons }, usage);
  // Paid add-ons left out of an upgrade go with it, unrefunded (as Remove does).
  const dropped = running
    ? ADDONS.flatMap((a) => {
        const had = sub.addons
          .filter((l) => l.addonId === a.id)
          .reduce((n, l) => n + l.quantity, 0);
        const keep = addons.find((l) => l.addonId === a.id)?.quantity ?? 0;
        const n = had - keep;
        if (n <= 0) return [];
        const name = a.name.toLowerCase();
        return [`${n} ${n === 1 ? name : name.replace("household", "households")}`];
      })
    : [];
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<"choose" | "pay">("choose");
  // A payment going through can't be closed away: it would finish unseen.
  const [busy, setBusy] = useState(false);
  const close = () => {
    if (!busy) onClose();
  };
  const [receipt, setReceipt] = useState<SamplePayment | null>(null);
  const needsPayment = move.ok && move.dueNow > 0;
  const fullPrice = q.ok ? priceText(q.amount, cycle, t) : "";
  const summary = current
    ? t("plan.yourPlanNow", { price: fullPrice })
    : !move.ok
      ? move.message
      : move.keepsPeriod && sub.periodEnd
        ? t("plan.nowRestThen", {
            amount: formatCentavos(move.dueNow),
            price: fullPrice,
            date: dayText(sub.periodEnd, t),
          })
        : move.prorated
          ? t("plan.nowYearLessThen", { amount: formatCentavos(move.dueNow), price: fullPrice })
          : owesOrTrial && needsPayment && period.end
            ? t("plan.priceForRange", {
                price: fullPrice,
                from: dayText(period.start, t),
                to: dayText(period.end, t),
              })
            : fullPrice;

  if (receipt) {
    return (
      <Modal onClose={onClose}>
        <PaymentDone payment={receipt} onDone={onClose} />
      </Modal>
    );
  }

  if (step === "pay") {
    return (
      <Modal onClose={close}>
        <h3 className="text-card-title font-semibold text-foreground">
          {t("plan.payForPlan", { plan: plan.name })}
        </h3>
        <div className="mt-4">
          <PlanPaymentStep
            planId={planId}
            cycle={cycle}
            addons={addons}
            onBack={() => setStep("choose")}
            onPaid={setReceipt}
            onBusyChange={setBusy}
          />
        </div>
      </Modal>
    );
  }

  return (
    <Modal onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-card-title font-semibold text-foreground">{t("plan.changePlan")}</h3>
        <button
          onClick={onClose}
          aria-label={t("plan.close")}
          className="rounded-full p-1.5 text-muted-ink hover:bg-grey-chip"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <p className="mt-1 text-body text-muted-ink">
        {running && sub.periodEnd
          ? t("plan.moveUpAnyTime", { date: dayText(sub.periodEnd, t) })
          : owesOrTrial
            ? ""
            : t("plan.startsOncePaid")}
        {live ? t("plan.payOnXendit") : t("plan.paymentsSample")}
      </p>

      <fieldset className="mt-4">
        <legend className="text-small font-semibold text-muted-ink">{t("plan.plan")}</legend>
        <div className="mt-1.5 divide-y divide-border rounded-card border border-border">
          {CATALOG.map((p) => {
            const chosen = p.id === planId;
            const lower = lowerThanNow(p.id);
            return (
              <label
                key={p.id}
                className={`flex min-h-14 items-start gap-3 px-4 py-3 transition-colors first:rounded-t-card last:rounded-b-card ${lower ? "cursor-not-allowed opacity-60" : chosen ? "cursor-pointer bg-grey-chip" : "cursor-pointer hover:bg-grey-chip"}`}
              >
                <input
                  type="radio"
                  name="plan"
                  value={p.id}
                  checked={chosen}
                  disabled={lower}
                  onChange={() => {
                    setPlanId(p.id);
                    setError(null);
                  }}
                  className="mt-1 size-4 accent-primary"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="text-item text-foreground">{p.name}</span>
                    <span className="text-body text-foreground tabular-nums">
                      {priceText(p.prices.monthly ?? 0, "monthly", t)}
                    </span>
                  </span>
                  <span className="block text-small text-muted-ink">
                    {limitText("households", p.limits.households, t)},{" "}
                    {limitText("kasambahay", p.limits.kasambahay, t)},{" "}
                    {[limitText("co_managers", p.limits.co_managers, t), photosText(p, t)]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                  {lower ? (
                    <span className="block text-small text-muted-ink">
                      {t("plan.lowerThanYourPlanCancel")}
                    </span>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {cycles.length > 1 ? (
        <fieldset className="mt-4">
          <legend className="text-small font-semibold text-muted-ink">{t("plan.billed")}</legend>
          <div
            className="mt-1.5 inline-flex rounded-button border border-border bg-card p-1"
            role="group"
          >
            {cycles.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={cycle === c}
                // Yearly to monthly is a move down: it waits for the year to end.
                disabled={running && sub.cycle === "annual" && c === "monthly"}
                onClick={() => setCycle(c)}
                className={`rounded-button px-3 py-1.5 text-item transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${cycle === c ? "bg-primary text-primary-foreground shadow-soft" : "text-muted-ink hover:text-foreground"}`}
              >
                {cycleName(c, t)}, {formatCentavos(plan.prices[c] ?? 0)}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}

      {paid ? (
        <fieldset className="mt-4">
          <legend className="text-small font-semibold text-muted-ink">{t("plan.addOns")}</legend>
          <ul className="mt-1 divide-y divide-border">
            {ADDONS.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-1.5">
                <span className="min-w-0 text-body text-foreground">
                  {a.name}
                  <span className="block text-small text-muted-ink">
                    {t("plan.aMonthEach", { price: formatCentavos(a.monthlyPrice) })}
                  </span>
                </span>
                <Stepper
                  label={a.name}
                  value={qty[a.id] ?? 0}
                  onChange={(n) => setQty({ ...qty, [a.id]: n })}
                />
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}

      {dropped.length && !current ? (
        <p className="mt-4 rounded-button bg-apricot-tint px-3 py-2 text-body text-apricot-deep">
          {t("plan.dropsPaid", { items: listText(dropped) })}
        </p>
      ) : null}

      {after.length ? (
        <p className="mt-4 rounded-button bg-apricot-tint px-3 py-2 text-body text-apricot-deep">
          {t("plan.overAfterChange", {
            items: listText(after.map((k) => limitName(k, t))),
          })}
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-button bg-rose-chip px-3 py-2 text-body text-rose-ink"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-5 flex flex-col gap-3">
        <p
          className={`text-item ${move.ok ? "text-foreground" : "text-muted-ink"}`}
          aria-live="polite"
        >
          {q.ok ? summary : q.message}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryBtn}>
            {t("plan.cancel")}
          </button>
          {trialOffered ? (
            <button
              type="button"
              disabled={startingTrial}
              onClick={async () => {
                if (startingTrial) return;
                setStartingTrial(true);
                setError(null);
                const res = await startTrialLive(planId);
                setStartingTrial(false);
                if (!res.ok) {
                  setError(res.message);
                  return;
                }
                const ends = getPlanState().subscription.periodEnd;
                toast.success(t("plan.trialStarted", { plan: plan.name }), {
                  description: ends ? t("plan.trialEnds", { date: dayText(ends, t) }) : undefined,
                });
                onClose();
              }}
              className={secondaryBtn}
            >
              {startingTrial ? (
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
              ) : null}
              {t("plan.startTrial", { plan: plan.name, days: plan.trialDays })}
            </button>
          ) : null}
          <button
            type="button"
            disabled={!q.ok || (!move.ok && !current)}
            onClick={async () => {
              if (current) {
                setError(t("plan.alreadyHavePlan"));
                return;
              }
              if (!move.ok) return;
              if (needsPayment) {
                setStep("pay");
                return;
              }
              const res = live ? await changeToFreeLive() : changeToFree();
              if (!res.ok) {
                setError(res.message);
                return;
              }
              toast.success(t("plan.youReOn", { name: plan.name }), {
                description: live ? t("common.nothingWasCharged") : t("plan.billingNotLiveCharged"),
              });
              onClose();
            }}
            className={primaryBtn}
          >
            {/* A paid plan goes to payment; moving to Free with nothing running doesn't. */}
            {needsPayment || (q.ok && q.amount > 0)
              ? t("plan.continueToPayment")
              : t("plan.changePlan")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Cancelling: asks first. The plan stays until its renewal date, then it's Free. */
function CancelPlanModal({ sub, onClose }: { sub: MySubscription; onClose: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = planById(sub.planId)?.name ?? "your plan";
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Modal onClose={close}>
      <h3 className="text-card-title font-semibold text-foreground">
        {t("plan.cancelPlanTitle", { plan: name })}
      </h3>
      <p className="mt-2 text-body text-muted-ink">
        {t("plan.keepUntil", {
          plan: name,
          date: sub.periodEnd ? dayText(sub.periodEnd, t) : t("plan.itEnds"),
        })}
      </p>
      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-button bg-rose-chip px-3 py-2 text-body text-rose-ink"
        >
          {error}
        </p>
      ) : null}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={close} disabled={busy} className={secondaryBtn}>
          {t("plan.keepPlan", { plan: name })}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const res = getPlanState().live ? await cancelPlanLive() : cancelPlan();
            setBusy(false);
            if (!res.ok) {
              setError(res.message);
              return;
            }
            toast.success(
              sub.periodEnd
                ? t("plan.ends", { name, day: dayText(sub.periodEnd, t) })
                : t("plan.endsSoon", { name }),
              {
                description: t("plan.nothingChangesUntilThen"),
              },
            );
            onClose();
          }}
          className={primaryBtn}
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : null}
          {t("plan.cancelPlan")}
        </button>
      </div>
    </Modal>
  );
}

function PayNowModal({ sub, onClose }: { sub: MySubscription; onClose: () => void }) {
  const t = useT();
  const [paid, setPaid] = useState<SamplePayment | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal onClose={() => !busy && onClose()}>
      {paid ? (
        <PaymentDone payment={paid} onDone={onClose} />
      ) : (
        <>
          <h3 className="text-card-title font-semibold text-foreground">{t("plan.payNow")}</h3>
          <p className="mt-1 text-body text-muted-ink">{t("plan.paysWhatSOwedAnd")}</p>
          <div className="mt-4">
            <PlanPaymentStep
              planId={sub.planId}
              cycle={sub.cycle}
              addons={sub.addons}
              onPaid={setPaid}
              onBusyChange={setBusy}
            />
          </div>
        </>
      )}
    </Modal>
  );
}

const PAYMENT_STATUS: Record<PlanPayment["status"], { label: MessageKey; tone: string }> = {
  paid: { label: "plan.statusPaid", tone: "bg-sage-tint text-header-green" },
  failed: { label: "plan.statusDeclined", tone: "bg-rose-chip text-rose-ink" },
  pending: { label: "plan.statusWaiting", tone: "bg-apricot-tint text-apricot-deep" },
  expired: { label: "plan.statusNotPaid", tone: "bg-grey-chip text-header-green" },
  review: { label: "plan.statusChecking", tone: "bg-apricot-tint text-apricot-deep" },
  cancelled: { label: "plan.statusReplaced", tone: "bg-grey-chip text-header-green" },
};

/** "GCash", or Xendit's channel ("CREDIT_CARD" reads "Credit card"). */
function methodName(method: string | null, t: Translate): string | null {
  if (!method) return null;
  if (method in METHOD_LABEL) return methodLabel(method as PaymentMethod, t);
  const known: Record<string, string> = { GCASH: "GCash", PAYMAYA: "Maya", QRPH: "QR Ph" };
  if (known[method]) return known[method];
  const words = method.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function PaymentRow({ p }: { p: PlanPayment }) {
  const t = useT();
  const fmtDate = useFmtDate();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
      <span className="min-w-0 text-body">
        <span className="font-semibold text-foreground tabular-nums">
          {formatCentavos(p.amount)}
        </span>{" "}
        <span className="text-muted-ink">
          {[
            p.kind === "addons" ? t("plan.addOns") : (planById(p.planId)?.name ?? p.planId),
            methodName(p.method, t),
            fmtDate(p.at),
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
        {p.failureReason ? (
          <span className="block text-small text-rose-ink">{p.failureReason}</span>
        ) : null}
        {/* For support and receipts, on its own quiet line. */}
        {p.reference ? (
          <span className="block text-small text-muted-ink tabular-nums">
            {t("plan.ref", { reference: p.reference })}
          </span>
        ) : null}
      </span>
      <span className="flex items-center gap-2">
        {"invoiceUrl" in p && p.invoiceUrl ? (
          <a
            href={p.invoiceUrl}
            className="inline-flex min-h-11 items-center text-small font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green"
          >
            {t("plan.finishPaying")}
          </a>
        ) : null}
        <span
          className={`rounded-full px-2.5 py-0.5 text-small font-semibold ${PAYMENT_STATUS[p.status].tone}`}
        >
          {t(PAYMENT_STATUS[p.status].label)}
        </span>
      </span>
    </li>
  );
}

const RECENT_PAYMENTS = 3;

/**
 * Payments that went somewhere first. Pages replaced by a newer one changed
 * nothing and charged nothing, so they wait behind "Show N replaced".
 */
function PaymentHistory({ payments, live }: { payments: PlanPayment[]; live: boolean }) {
  const t = useT();
  const [showReplaced, setShowReplaced] = useState(false);
  const desktop = useIsDesktop();
  const [showAll, setShowAll] = useState(false);
  const all = payments.filter((p) => p.status !== "cancelled");
  const replaced = payments.filter((p) => p.status === "cancelled");
  // Desktop: the 3 newest (the list is newest first), the rest behind a toggle.
  const folded = desktop && all.length > RECENT_PAYMENTS;
  const shown = folded && !showAll ? all.slice(0, RECENT_PAYMENTS) : all;
  return (
    <section className={card} aria-labelledby="payments-heading">
      <h2
        id="payments-heading"
        className="mb-3 text-card-title font-semibold text-foreground lg:text-[1.25rem] lg:leading-[1.2] lg:font-bold"
      >
        {t("plan.payments")}
      </h2>
      {payments.length === 0 ? (
        <p className="text-body text-muted-ink">
          {live ? t("plan.noPaymentsYet") : t("plan.noPaymentsPreview")}
        </p>
      ) : (
        <>
          {shown.length ? (
            <ul className="divide-y divide-border">
              {shown.map((p) => (
                <PaymentRow key={p.id} p={p} />
              ))}
            </ul>
          ) : null}
          {folded ? (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
              className="mt-2 inline-flex min-h-11 items-center rounded-button px-1 text-item text-primary transition-colors duration-150 ease-out hover:bg-grey-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green motion-reduce:transition-none"
            >
              {showAll
                ? t("plan.showLatestPayments")
                : t("plan.showAllPayments", { count: all.length })}
            </button>
          ) : null}
          {replaced.length ? (
            <>
              <button
                type="button"
                aria-expanded={showReplaced}
                onClick={() => setShowReplaced((v) => !v)}
                className="mt-2 inline-flex min-h-11 items-center rounded-button px-1 text-item text-muted-ink transition-colors duration-150 ease-out hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green motion-reduce:transition-none"
              >
                {showReplaced
                  ? t("plan.hideReplaced")
                  : t("plan.showReplaced", { count: replaced.length })}
              </button>
              {showReplaced ? (
                <ul className="divide-y divide-border border-t border-border">
                  {replaced.map((p) => (
                    <PaymentRow key={p.id} p={p} />
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </section>
  );
}

const PREVIEW: { value: SubStatus; label: MessageKey }[] = [
  { value: "active", label: "plan.previewPaid" },
  { value: "trialing", label: "plan.previewTrial" },
  { value: "past_due", label: "plan.previewFailed" },
  { value: "restricted", label: "plan.previewGraceOver" },
];

/**
 * Back from Xendit's page: the plan changes only once Xendit's callback
 * reaches the database, so this asks again until that payment is settled,
 * and once more whenever the tab comes back. Sent back without paying
 * (result "failed"), there's nothing to wait for.
 */
function ReturnNotice({
  paymentId,
  result,
  onDismiss,
}: {
  paymentId: string;
  result?: "paid" | "failed";
  onDismiss?: () => void;
}) {
  const t = useT();
  const { payments, live } = usePlan();
  const payment = payments.find((p) => p.id === paymentId);
  const status = payment?.status ?? "pending";
  const waiting = live && status === "pending" && result !== "failed";
  const phase = usePaymentConfirm(waiting);
  if (!live) return null;
  const gaveUp = phase === "gave_up";
  const text =
    status === "paid"
      ? t("plan.returnPaid")
      : status === "review"
        ? t("plan.returnReview")
        : status === "failed" || status === "expired" || result === "failed"
          ? t("plan.returnFailed")
          : gaveUp
            ? t("plan.returnGaveUp")
            : phase === "slow"
              ? t("plan.returnSlow")
              : t("plan.returnWaiting");
  const tone =
    status === "paid"
      ? "bg-sage-tint text-header-green"
      : status === "failed" || status === "expired"
        ? "bg-rose-chip text-rose-ink"
        : "bg-grey-chip text-header-green";
  return (
    <p
      role="status"
      className={`flex items-center justify-between gap-3 rounded-card px-4 py-3 text-body ${tone}`}
    >
      <span className="flex items-center gap-2">
        {waiting && !gaveUp ? (
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
        ) : null}
        {text}
      </span>
      {onDismiss && !waiting ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("plan.dismiss")}
          className="rounded-button p-1 transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green"
        >
          <X className="size-4" aria-hidden />
        </button>
      ) : null}
    </p>
  );
}

/**
 * The manager's plan, usage and add-ons: the real ones where billing is live,
 * else a sample. Until the real answer lands (not known, or only the
 * remembered plan), a skeleton: this page sells and changes the plan, so
 * nothing on it is drawn from a guess.
 */
export function MyPlanPage(props: MyPlanPageProps = {}) {
  const { known, remembered } = usePlan();
  if (!known || remembered) {
    return (
      <SkeletonRegion className="flex flex-col gap-2 lg:gap-4">
        <SkeletonListCard rows={3} rowHeight={64} />
        <SkeletonListCard rows={2} rowHeight={56} />
      </SkeletonRegion>
    );
  }
  return <LoadedPlanPage {...props} />;
}

/**
 * Opened from a locked screen: once the plan has that feature, back to it. Back
 * from Xendit, only for the payment started there and only once it's confirmed.
 */
function useUnlockedReturn({
  from,
  paymentId,
  onUnlocked,
}: Pick<MyPlanPageProps, "from" | "paymentId" | "onUnlocked">) {
  const { subscription, payments, live } = usePlan();
  // Already open on arrival: they came to look at the plan, not to unlock it.
  const [waitingFor] = useState<ReturnFeature | null>(() => {
    if (paymentId) return returnFeatureOf(paymentId);
    return from && !hasFeature(getPlanState().subscription, from) ? from : null;
  });
  const gone = useRef(false);
  useEffect(() => {
    setPayingFrom(from ?? null);
    return () => setPayingFrom(null);
  }, [from]);
  const settled = !paymentId || payments.some((p) => p.id === paymentId && p.status === "paid");
  const open = live && settled && !!waitingFor && hasFeature(subscription, waitingFor);
  useEffect(() => {
    if (!open || !waitingFor || !onUnlocked || gone.current) return;
    gone.current = true;
    forgetReturn();
    onUnlocked(waitingFor);
  }, [open, waitingFor, onUnlocked]);
}

type MyPlanPageProps = {
  /** From a limit message: open the add-on purchase with this one already added. */
  buyAddon?: string;
  onBuyAddonUsed?: () => void;
  /** From a locked feature: open Change plan with this plan picked. */
  upgradeTo?: string;
  onUpgradeUsed?: () => void;
  /** Back from Xendit's page with this payment. */
  paymentId?: string;
  /** Which way Xendit sent them back. */
  paymentResult?: "paid" | "failed";
  onPaymentSeen?: () => void;
  /** The locked screen this page was opened from. */
  from?: ReturnFeature;
  /** That screen is open now (paid, or a trial started): go back to it. */
  onUnlocked?: (feature: ReturnFeature) => void;
};

function LoadedPlanPage({
  buyAddon,
  upgradeTo,
  onUpgradeUsed,
  onBuyAddonUsed,
  paymentId,
  paymentResult,
  onPaymentSeen,
  from,
  onUnlocked,
}: MyPlanPageProps) {
  const t = useT();
  const listText = useListText();
  const { subscription: sub, payments, live, testMode, owner, paymentsOpen } = usePlan();
  const usage = usePlanUsage();
  // A lock's "Upgrade to" lands here: open Change plan with that plan picked,
  // when it's one this manager can move to now (a move down waits for a cancel).
  const {
    subscription: start,
    owner: startOwner,
    paymentsOpen: startPaymentsOpen,
  } = getPlanState();
  const [changing, setChanging] = useState<{ planId?: string } | false>(() => {
    if (!upgradeTo || !startOwner || !startPaymentsOpen || inMobileApp()) return false;
    const p = planById(upgradeTo);
    if (!p) return false;
    const cs = cyclesOf(p);
    const move = planMove(start, upgradeTo, cs.includes(start.cycle) ? start.cycle : cs[0], []);
    return move.ok ? { planId: upgradeTo } : false;
  });
  // The link's job is done once it has opened the dialog; clear it so a reload doesn't reopen it.
  useEffect(() => {
    if (upgradeTo) onUpgradeUsed?.();
  }, [upgradeTo, onUpgradeUsed]);
  useUnlockedReturn({ from, paymentId, onUnlocked });
  const [payingNow, setPayingNow] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [keepError, setKeepError] = useState<string | null>(null);
  const owes = sub.status === "past_due" || sub.status === "restricted";
  const running = periodRunning(sub);
  // Paid on Xendit, not confirmed yet: another purchase now would only be
  // refused (billing-checkout won't open a second page over a paid one).
  const confirming =
    live &&
    !!paymentId &&
    paymentResult === "paid" &&
    payments.find((p) => p.id === paymentId)?.status === "pending";
  const inApp = inMobileApp();
  // Payments closed (production until Xendit is set up): the plan shows, nothing is sold.
  const canBuy = !inApp && paymentsOpen;
  const plan = planById(sub.planId);
  const limits = limitsFor(sub);
  const fmtDate = useFmtDate();
  const status = statusLine(sub, t, fmtDate);
  const amount = quote(sub.planId, sub.cycle, sub.addons);
  const addonLines = sub.addons.filter((a) => a.quantity > 0);

  const intro = !live
    ? t("plan.previewNotLive")
    : testMode && paymentsOpen
      ? t("plan.testModeNote")
      : owner
        ? t("plan.coversEveryHousehold")
        : t("plan.belongsToPrimary");
  // Notes about money or who pays stay in view; the plain description folds into the "?".
  const introVisible = !live || (testMode && paymentsOpen) || !owner;
  // Desktop: the test-mode sentence moves into the "?" beside the plan name; the
  // "Test mode" chip stays in view. Notes about who pays and the preview stay.
  const desktop = useIsDesktop();
  const tuckIntro = desktop && live && testMode && paymentsOpen;
  // Desktop: under the plans, filling the right column. Phone: the last card.
  const history = !inApp && owner ? <PaymentHistory payments={payments} live={live} /> : null;

  return (
    <>
      {paymentId ? (
        <ReturnNotice paymentId={paymentId} result={paymentResult} onDismiss={onPaymentSeen} />
      ) : null}

      <PageColumns className="lg:grid-rows-[auto_auto_auto_1fr]">
        <Card
          role="region"
          aria-labelledby="plan-heading"
          className="lg:col-span-7 lg:col-start-1 lg:row-start-1"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-small text-muted-ink">{t("plan.yourPlan")}</p>
              <div className="flex items-center gap-2">
                <h2
                  id="plan-heading"
                  className="min-w-0 break-words text-card-title font-semibold text-foreground lg:text-[1.25rem] lg:leading-[1.2] lg:font-bold"
                >
                  {plan?.name ?? t("plan.unknownPlan")}
                </h2>
                {introVisible && !tuckIntro ? null : (
                  <HelpTip
                    title={t("plan.yourPlan")}
                    body={intro}
                    label={t("plan.aboutYourPlan")}
                  />
                )}
              </div>
            </div>
            {!live || (testMode && paymentsOpen) ? (
              <StatusChip status="onit">{live ? t("plan.testMode") : t("plan.preview")}</StatusChip>
            ) : null}
          </div>
          {plan?.description ? (
            <p className="mt-1 text-body break-words text-muted-ink">
              {planDescription(plan.description, t)}
            </p>
          ) : null}
          {introVisible && !tuckIntro ? (
            <p className="mt-1 text-body text-muted-ink">{intro}</p>
          ) : null}
          {canBuy && amount.ok ? (
            <p className="mt-2 text-item text-foreground tabular-nums lg:text-date-line lg:font-bold">
              {priceText(amount.amount, sub.cycle, t)}
              {plan?.pricePlaceholder ? (
                <span className="ml-1.5 font-normal text-muted-ink lg:text-body">
                  {t("plan.placeholderPrice")}
                </span>
              ) : null}
            </p>
          ) : null}
          {canBuy && owner ? (
            <div className="mt-3 flex flex-col gap-2 lg:flex-row lg:flex-wrap">
              {owes && amount.ok && amount.amount > 0 ? (
                <button
                  type="button"
                  disabled={confirming}
                  onClick={() => setPayingNow(true)}
                  className={primaryBtn}
                >
                  {t("plan.payAmountNow", { amount: formatCentavos(amount.amount) })}
                </button>
              ) : null}
              <button
                type="button"
                disabled={confirming}
                onClick={() => setChanging({})}
                className={owes ? secondaryBtn : primaryBtn}
              >
                {t("plan.changePlan")}
              </button>
            </div>
          ) : null}
          <div
            className={`mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-button px-3 py-2 text-body ${
              status.tone === "late"
                ? "bg-rose-chip text-rose-ink"
                : status.tone === "warn"
                  ? "bg-apricot-tint text-apricot-deep"
                  : "bg-grey-chip text-foreground"
            }`}
          >
            <p className="min-w-0 break-words">{status.text}</p>
            {!inApp && owner && running ? (
              sub.cancelAtPeriodEnd ? (
                <button
                  type="button"
                  disabled={keeping}
                  onClick={async () => {
                    setKeeping(true);
                    setKeepError(null);
                    const res = live ? await resumePlanLive() : resumePlan();
                    setKeeping(false);
                    if (!res.ok) {
                      setKeepError(res.message);
                      return;
                    }
                    toast.success(
                      plan
                        ? t("plan.youReKeeping", { name: plan.name })
                        : t("plan.keepingYourPlan"),
                      {
                        description: sub.periodEnd
                          ? t("plan.renewsOn", { day: dayText(sub.periodEnd, t) })
                          : undefined,
                      },
                    );
                  }}
                  className={ghostBtn}
                >
                  {keeping ? (
                    <Loader2
                      className="size-4 animate-spin motion-reduce:animate-none"
                      aria-hidden
                    />
                  ) : null}
                  {t("plan.keepMyPlan")}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={confirming}
                  onClick={() => setCancelling(true)}
                  className={ghostBtn}
                >
                  {t("plan.cancelPlan")}
                </button>
              )
            ) : null}
          </div>
          {confirming ? (
            <p className="mt-2 text-body text-muted-ink">{t("plan.waitingForXenditToConfirm")}</p>
          ) : null}
          {keepError ? (
            <p role="alert" className="mt-2 text-body text-rose-ink">
              {keepError}
            </p>
          ) : null}
          {inApp || !paymentsOpen ? (
            <p className="mt-3 flex items-start gap-2 text-body text-muted-ink">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              {inApp ? t("plan.planChangesArenTAvailable") : t("plan.paymentsNotOpen")}
            </p>
          ) : null}
        </Card>

        <Stack className="lg:col-span-5 lg:col-start-8 lg:row-span-4 lg:row-start-1 lg:gap-6">
          <PlanCards
            sub={sub}
            canBuy={canBuy}
            owner={owner}
            confirming={confirming}
            onChoose={(planId) => setChanging({ planId })}
          />
          {desktop ? history : null}
        </Stack>

        <section
          className={cn(card, "lg:col-span-7 lg:col-start-1 lg:row-start-2")}
          aria-labelledby="usage-heading"
        >
          <div className="flex items-center gap-2">
            <h2
              id="usage-heading"
              className="text-card-title font-semibold text-foreground lg:text-[1.25rem] lg:leading-[1.2] lg:font-bold"
            >
              {t("plan.whatYouReUsing")}
            </h2>
            <HelpTip
              title={t("plan.whatYouReUsing")}
              body={live && owner ? t("plan.acrossHouseholds") : t("plan.countsThisHousehold")}
              label={t("plan.aboutUsage")}
            />
          </div>
          <ul className="mt-2 divide-y divide-border">
            {(Object.keys(limits) as LimitKey[]).map((k) => (
              <UsageRow
                key={k}
                k={k}
                used={usage[k]}
                limit={limits[k]}
                canAddOn={!addonsBlocked(sub) && !!addonFor(k)}
              />
            ))}
          </ul>
          {addonLines.length ? (
            <p className="mt-3 text-body text-foreground">
              {t("plan.addOnsLine", {
                items: listText(
                  addonLines.map((l) =>
                    t("plan.addonQty", {
                      name: ADDONS.find((a) => a.id === l.addonId)?.name ?? l.addonId,
                      count: l.quantity,
                    }),
                  ),
                ),
              })}
            </p>
          ) : null}
        </section>

        <IncludedSection
          sub={sub}
          className={cn(card, "lg:col-span-7 lg:col-start-1 lg:row-start-3")}
        />

        <div className="min-w-0 lg:col-span-7 lg:col-start-1 lg:row-start-4">
          <AddonsSection
            sub={sub}
            inApp={inApp}
            closed={!paymentsOpen}
            owner={owner}
            preset={buyAddon}
            waiting={confirming}
            onPresetUsed={onBuyAddonUsed}
          />
        </div>

        {desktop ? null : history}

        {live ? null : (
          <section
            className="rounded-card border border-dashed border-border p-3 lg:col-span-5 lg:col-start-8 lg:row-start-5"
            aria-labelledby="preview-heading"
          >
            <h2 id="preview-heading" className="text-card-title font-semibold text-foreground">
              {t("plan.previewControls")}
            </h2>
            <p className="mt-0.5 text-small text-muted-ink">{t("plan.seeHowTheAppLooks")}</p>
            <div className="mt-3 flex flex-col gap-2">
              <div
                className="inline-flex flex-wrap rounded-button border border-border bg-card p-1"
                role="group"
                aria-label={t("plan.paymentStatus")}
              >
                {PREVIEW.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    aria-pressed={sub.status === p.value}
                    onClick={() => previewStatus(p.value)}
                    className={`min-h-9 rounded-button px-3 py-1.5 text-item transition-colors ${sub.status === p.value ? "bg-primary text-primary-foreground shadow-soft" : "text-muted-ink hover:text-foreground"}`}
                  >
                    {t(p.label)}
                  </button>
                ))}
              </div>
              <button type="button" onClick={resetPlan} className={secondaryBtn}>
                {t("plan.resetPreview")}
              </button>
            </div>
          </section>
        )}
      </PageColumns>

      {changing ? (
        <ChangePlanModal
          sub={sub}
          usage={usage}
          initialPlanId={changing.planId}
          onClose={() => setChanging(false)}
        />
      ) : null}
      {payingNow ? <PayNowModal sub={sub} onClose={() => setPayingNow(false)} /> : null}
      {cancelling ? <CancelPlanModal sub={sub} onClose={() => setCancelling(false)} /> : null}
    </>
  );
}

/**
 * What the plan includes, folded to one line until asked for: ten rows on
 * every visit made Your plan three screens tall (UI/UX audit 2026-10-29).
 */
function IncludedSection({ sub, className }: { sub: MySubscription; className: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const onPlan = SHOWN_FEATURES.filter((f) => hasFeature(sub, f.key)).length;
  return (
    <section className={className} aria-labelledby="features-heading">
      <h2
        id="features-heading"
        className="text-card-title font-semibold text-foreground lg:text-[1.25rem] lg:leading-[1.2] lg:font-bold"
      >
        {t("plan.included")}
      </h2>
      <p className="mt-0.5 text-small text-muted-ink lg:text-[0.8125rem]">
        {t("plan.featuresOnPlan", { onPlan, total: SHOWN_FEATURES.length })}
      </p>
      {open && (
        <ul
          id="features-list"
          className="mt-3 divide-y divide-border xl:grid xl:grid-cols-2 xl:gap-x-6 xl:divide-y-0"
        >
          {SHOWN_FEATURES.map((f) => {
            const has = hasFeature(sub, f.key);
            return (
              <li
                key={f.key}
                className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0 xl:border-t xl:border-border xl:py-2.5 xl:first:pt-2.5 xl:last:pb-2.5 xl:nth-[-n+2]:border-t-0"
              >
                {has ? (
                  <Check className="mt-0.5 size-4 shrink-0 text-header-green" aria-hidden />
                ) : (
                  <Lock className="mt-0.5 size-4 shrink-0 text-muted-ink" aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                  <span className={`text-item ${has ? "text-foreground" : "text-muted-ink"}`}>
                    {f.name}
                  </span>
                  <span className="block text-small text-muted-ink">{f.description}</span>
                </span>
                {!has ? (
                  <span className="shrink-0 rounded-full bg-grey-chip px-2.5 py-0.5 text-small font-semibold text-header-green">
                    {f.offForEveryone ? t("plan.offForEveryone") : t("plan.notOnYourPlan")}
                  </span>
                ) : f.everyPlan ? (
                  <span
                    title={f.everyPlan}
                    className="shrink-0 rounded-full bg-sage-tint px-2.5 py-0.5 text-small font-semibold text-header-green"
                  >
                    {t("plan.everyPlan")}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="features-list"
        className="mt-2 -ml-2 inline-flex min-h-11 items-center rounded-button px-2 text-item text-primary transition-colors duration-150 ease-out hover:bg-grey-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green"
      >
        {open ? t("plan.hideTheList") : t("plan.showWhatsIncluded")}
      </button>
    </section>
  );
}
