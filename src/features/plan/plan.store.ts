import { useSyncExternalStore } from "react";

import type { BillingPayment, MyBilling } from "./plan.actions";
import {
  addonChange,
  dayText,
  checkSelection,
  nextPeriod,
  periodRunning,
  planById,
  planMove,
  quote,
  type SelectionCheck,
} from "./plan.logic";
import { SAMPLE_SUBSCRIPTION, setCatalog } from "./plan.sample";
import {
  SUB_STATUSES,
  type ActiveSelection,
  type AddonLine,
  type Cycle,
  type MySubscription,
  type SubStatus,
  type Usage,
} from "./plan.types";
import { tFor, type MessageKey, type Translate } from "@/lib/i18n/instance";
import { readLocale } from "@/lib/i18n/locale-cookie";

export const PAYMENT_METHODS = ["gcash", "maya", "card", "qrph", "otc", "card_decline"] as const;
/** Xendit's channels for the Philippines, plus a test card that always declines. */
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** A channel's name (brand names stay as they are) and hint, in `t`'s language. */
export const METHOD_LABEL: Record<PaymentMethod, { name: MessageKey | string; hint: MessageKey }> =
  {
    gcash: { name: "GCash", hint: "plan.methodGcashHint" },
    maya: { name: "Maya", hint: "plan.methodMayaHint" },
    card: { name: "plan.methodCard", hint: "plan.methodCardHint" },
    qrph: { name: "QR Ph", hint: "plan.methodQrphHint" },
    otc: { name: "plan.methodOtc", hint: "plan.methodOtcHint" },
    card_decline: { name: "plan.methodDecline", hint: "plan.methodDeclineHint" },
  };

/** The channel's name in `t`'s language: brand names as they are, the rest translated. */
export function methodLabel(method: PaymentMethod, t: Translate): string {
  const name = METHOD_LABEL[method].name;
  return name.startsWith("plan.") ? t(name as MessageKey) : name;
}

/** `t` in the reader's language, for messages made outside a component. */
const tt = () => tFor(readLocale());

export type SamplePayment = {
  id: string;
  /** A plan (change or what's owed) or add-ons bought on the plan it has. */
  kind: "plan" | "addons";
  reference: string;
  planId: string;
  cycle: Cycle;
  /** Centavos. */
  amount: number;
  method: PaymentMethod;
  status: "paid" | "failed";
  at: string;
  failureReason: string | null;
};

/** A payment in the history: a sample one, or a real one through Xendit. */
export type PlanPayment = SamplePayment | BillingPayment;

type PlanState = {
  subscription: MySubscription;
  selection: ActiveSelection | null;
  /** Newest first. */
  payments: PlanPayment[];
  /**
   * Billing is set up in this database: the plan is the one it holds, and
   * paying goes through Xendit. False: the sample preview, in this browser.
   */
  live: boolean;
  /** Live through Xendit's test mode, so nothing real is charged. */
  testMode: boolean;
  /** Live: what's in use across every household the manager owns. */
  usage: Usage | null;
  /** The signed-in account pays for the plan; false for a co-manager or remote admin. */
  owner: boolean;
  /** Live: a first-plan trial can be started. Never in the sample. */
  trialAvailable: boolean;
  /** Paying, trials and buying add-ons are open. False: the plan can be seen, not bought. */
  paymentsOpen: boolean;
  /**
   * Which plan this is has been settled: the live one, the sample preview
   * (billing not set up), a saved sample, or the plan remembered from the last
   * visit. False from the moment a signed-in account's plan starts loading
   * until the first answer, failed reads included: nothing that
   * depends on the plan may show a name, a lock or a prompt then, and
   * `subscription` is a placeholder, never the sample's Premium.
   */
  known: boolean;
  /**
   * `subscription` is the last live plan this account had, shown until the
   * real answer lands. Not live: nothing is paid, started or bought on it, and
   * the sample's own changes refuse.
   */
  remembered: boolean;
};

/**
 * The manager's sample plan. Billing isn't live; this is what the screens
 * will read once it is. The plan belongs to the manager's account, not to a
 * household, so it's kept per account in this browser: switching household
 * reloads the page, and the plan has to be the same after it. It never
 * leaves the browser, and anything saved that doesn't read back as a valid
 * plan is ignored in favour of the sample.
 */
const SAMPLE_STATE: PlanState = {
  subscription: SAMPLE_SUBSCRIPTION,
  selection: null,
  payments: [],
  live: false,
  testMode: false,
  usage: null,
  owner: true,
  trialAvailable: false,
  paymentsOpen: true,
  known: true,
  remembered: false,
};
/** While a signed-in account's plan is loading: no plan is shown, nothing is open. */
const UNKNOWN_STATE: PlanState = {
  ...SAMPLE_STATE,
  subscription: {
    planId: "free",
    planVersion: 1,
    cycle: "monthly",
    addons: [],
    status: "active",
    cancelAtPeriodEnd: false,
    periodStart: null,
    periodEnd: null,
  },
  owner: false,
  paymentsOpen: false,
  known: false,
};
const MAX_SAVED_PAYMENTS = 200;
const storageKey = (accountId: string) => `linara_plan_preview:${accountId}`;
/** The last live plan of an account (the subscription only), apart from the sample preview's key. */
const lastKey = (accountId: string) => `linara_plan_last:${accountId}`;

let state: PlanState = SAMPLE_STATE;
/** Whose plan is loaded; null before sign-in (nothing is saved then). */
let accountId: string | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function save() {
  if (!accountId || state.live || state.remembered || !state.known) return;
  try {
    window.localStorage.setItem(storageKey(accountId), JSON.stringify(state));
  } catch {
    // Storage full or blocked: the plan still works for this page.
  }
}

function set(next: PlanState) {
  state = next;
  save();
  emit();
}

const isString = (v: unknown): v is string => typeof v === "string";
const isIsoDate = (v: unknown) => isString(v) && !Number.isNaN(Date.parse(v));
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function readSubscription(v: unknown): MySubscription | null {
  if (!isRecord(v)) return null;
  const { planId, planVersion, cycle, addons, status, cancelAtPeriodEnd, periodStart, periodEnd } =
    v;
  if (!isString(planId) || !planById(planId)) return null;
  if (cycle !== "monthly" && cycle !== "annual" && cycle !== "one_time") return null;
  if (!Array.isArray(addons)) return null;
  const lines: AddonLine[] = [];
  for (const a of addons) {
    if (!isRecord(a) || !isString(a.addonId) || typeof a.quantity !== "number") return null;
    lines.push({ addonId: a.addonId, quantity: a.quantity });
  }
  // The same check a real change goes through: a priced cycle, add-ons in range.
  if (!quote(planId, cycle, lines).ok) return null;
  if (!SUB_STATUSES.includes(status as SubStatus)) return null;
  if (typeof cancelAtPeriodEnd !== "boolean") return null;
  if (periodEnd !== null && !isIsoDate(periodEnd)) return null;
  // Older saved previews have no start; a bad one is dropped, not trusted.
  if (periodStart !== undefined && periodStart !== null && !isIsoDate(periodStart)) return null;
  if (typeof planVersion !== "number" || !Number.isInteger(planVersion) || planVersion < 1) {
    return null;
  }
  return {
    planId,
    planVersion,
    cycle,
    addons: lines,
    status: status as SubStatus,
    cancelAtPeriodEnd,
    periodStart: (periodStart as string | null | undefined) ?? null,
    periodEnd: periodEnd as string | null,
  };
}

function readSelection(v: unknown): ActiveSelection | null | undefined {
  if (v === null) return null;
  if (!isRecord(v)) return undefined;
  const { households, kasambahay } = v;
  if (!Array.isArray(households) || !households.every(isString)) return undefined;
  if (!Array.isArray(kasambahay) || !kasambahay.every(isString)) return undefined;
  return { households, kasambahay };
}

function readPayment(v: unknown): SamplePayment | null {
  if (!isRecord(v)) return null;
  const {
    id,
    kind = "plan",
    reference,
    planId,
    cycle,
    amount,
    method,
    status,
    at,
    failureReason,
  } = v;
  if (kind !== "plan" && kind !== "addons") return null;
  if (!isString(id) || !isString(reference) || !isString(planId) || !isIsoDate(at)) return null;
  if (cycle !== "monthly" && cycle !== "annual" && cycle !== "one_time") return null;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0) return null;
  if (!PAYMENT_METHODS.includes(method as PaymentMethod)) return null;
  if (status !== "paid" && status !== "failed") return null;
  if (failureReason !== null && !isString(failureReason)) return null;
  return {
    id,
    kind,
    reference,
    planId,
    cycle,
    amount,
    method: method as PaymentMethod,
    status,
    at: at as string,
    failureReason: failureReason as string | null,
  };
}

/** What's saved for an account, or null when there's nothing usable. */
function readSaved(id: string): PlanState | null {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(storageKey(id));
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const subscription = readSubscription(parsed.subscription);
  const selection = readSelection(parsed.selection);
  if (!subscription || selection === undefined || !Array.isArray(parsed.payments)) return null;
  const payments: SamplePayment[] = [];
  for (const p of parsed.payments.slice(0, MAX_SAVED_PAYMENTS)) {
    const payment = readPayment(p);
    if (!payment) return null;
    payments.push(payment);
  }
  return { ...SAMPLE_STATE, subscription, selection, payments };
}

function readLast(id: string): MySubscription | null {
  try {
    const raw = window.localStorage.getItem(lastKey(id));
    return raw ? readSubscription(JSON.parse(raw)) : null;
  } catch {
    // Blocked storage or bad JSON: nothing remembered.
    return null;
  }
}

function writeLast(id: string, subscription: MySubscription) {
  try {
    window.localStorage.setItem(lastKey(id), JSON.stringify(subscription));
  } catch {
    // Storage full or blocked: the next load just waits for the real answer.
  }
}

function clearLast(id: string) {
  try {
    window.localStorage.removeItem(lastKey(id));
  } catch {
    // Blocked storage: nothing was saved there either.
  }
}

/** The sample preview (saved or fresh) is the plan: billing isn't set up. */
function settleSample(id: string) {
  accountId = id;
  paying = false;
  setCatalog(null);
  state = readSaved(id) || SAMPLE_STATE;
  emit();
}

/**
 * A signed-in account's plan starts loading: its remembered plan if there is a
 * valid one, else nothing is known. Already live, or already settled for this
 * account (a renewed token, a refresh), nothing goes back to unknown.
 */
function beginLoad(id: string) {
  if (accountId === id && (state.live || state.known)) return;
  accountId = id;
  paying = false;
  setCatalog(null);
  const last = readLast(id);
  state = last
    ? {
        ...SAMPLE_STATE,
        subscription: last,
        owner: false,
        paymentsOpen: false,
        known: true,
        remembered: true,
      }
    : UNKNOWN_STATE;
  emit();
}

/**
 * Loads the signed-in manager's plan (ManagerShell calls it as the session
 * resolves). Another account gets its own; signed out shows the sample.
 */
export function loadPlanFor(id: string | null) {
  if (id === accountId && !state.live && state.known && !state.remembered) return;
  // Signing out forgets the plan remembered for that account.
  if (id === null && accountId) clearLast(accountId);
  accountId = id;
  paying = false;
  setCatalog(null);
  state = (id && readSaved(id)) || SAMPLE_STATE;
  emit();
}

/** The server functions, loaded only once a signed-in manager needs them. */
const actions = () => import("./plan.actions");

let token: string | null = null;
/** Bumped per load, so an older answer arriving late can't overwrite a newer one. */
let loadSeq = 0;
/** Waits before reading the plan again after a failed read; the last one repeats. */
const RETRY_MS = [2_000, 5_000, 15_000, 60_000];

/** Reads the plan again later, unless a newer load (or a sign-out) has started by then. */
function retryLater(seq: number, id: string, sessionToken: string, failures: number) {
  const wait = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)];
  setTimeout(() => {
    if (seq === loadSeq) void connectPlan(id, sessionToken, failures + 1);
  }, wait);
}

function applyLive(billing: MyBilling) {
  const { catalog, plan: mine } = billing;
  // Their own plan is charged at the version they're on (billing_quote), so it's
  // shown at that one too, under the plan's current name.
  setCatalog({
    ...catalog,
    plans: catalog.plans.map((p) =>
      p.id === mine?.id ? { ...mine, name: p.name, description: p.description } : p,
    ),
  });
  state = {
    subscription: billing.subscription,
    selection: billing.selection,
    payments: billing.payments,
    live: true,
    testMode: billing.testMode,
    usage: billing.usage,
    owner: billing.owner,
    trialAvailable: billing.trialAvailable,
    paymentsOpen: billing.paymentsOpen,
    known: true,
    remembered: false,
  };
  if (accountId) writeLast(accountId, billing.subscription);
  emit();
}

/**
 * Loads the signed-in manager's real plan (ManagerShell, as the session
 * resolves). Where billing isn't set up in the database yet, the sample
 * preview is used instead, as before. Resolves true once live.
 */
export async function connectPlan(
  id: string | null,
  sessionToken: string | null,
  /** Failed reads in a row before this one (retryLater). */
  failures = 0,
): Promise<boolean> {
  const seq = ++loadSeq;
  token = sessionToken;
  if (!id || !sessionToken) {
    loadPlanFor(id);
    return false;
  }
  beginLoad(id);
  let res: Awaited<ReturnType<Awaited<ReturnType<typeof actions>>["getMyBillingFn"]>>;
  try {
    res = await (await actions()).getMyBillingFn({ data: { token: sessionToken } });
  } catch (err) {
    // A network blip keeps what's showing: the live or remembered plan, or no
    // plan. Never the sample: a real account would read "Premium" and get a
    // checkout that only pretends. Until one is live, it's read again.
    console.warn("[plan] Couldn't load the plan:", err);
    if (seq === loadSeq && !state.live) retryLater(seq, id, sessionToken, failures);
    return false;
  }
  if (seq !== loadSeq) return state.live;
  if (res.missing) {
    clearLast(id);
    settleSample(id);
    return false;
  }
  accountId = id;
  paying = false;
  applyLive(res.billing);
  return true;
}

/** Reads the real plan again, e.g. while a Xendit payment is being confirmed. */
export async function refreshPlan(): Promise<boolean> {
  if (!state.live || !token) return false;
  return connectPlan(accountId, token);
}

const notSample = () => tt()("plan.billingLive");
/** Not the plain sample preview: live, a remembered plan, or not known yet. Its changes refuse. */
const frozen = () => state.live || state.remembered || !state.known;

/** Screens a plan locks that a payment started from goes back to, once it has opened them. */
export const RETURN_PAGES = { pantry: "/manager/pantry" } as const;
export type ReturnFeature = keyof typeof RETURN_PAGES;
export const isReturnFeature = (v: unknown): v is ReturnFeature =>
  typeof v === "string" && Object.hasOwn(RETURN_PAGES, v);

/**
 * The payment that was started from a locked screen, kept in this tab while
 * Xendit's page has it. Tied to the payment's id, so another payment never
 * moves anyone.
 */
const RETURN_KEY = "linara_plan_return";
let payingFrom: ReturnFeature | null = null;

/** Which locked screen Your plan was opened from, if any: the next payment remembers it. */
export function setPayingFrom(from: ReturnFeature | null) {
  payingFrom = from;
}

function rememberReturn(paymentId: string) {
  try {
    if (payingFrom) {
      const saved = JSON.stringify({ paymentId, from: payingFrom });
      window.sessionStorage.setItem(RETURN_KEY, saved);
    } else window.sessionStorage.removeItem(RETURN_KEY);
  } catch {
    // Blocked storage: they come back to Your plan and open the screen themselves.
  }
}

/** The locked screen this payment was started from, or null. */
export function returnFeatureOf(paymentId: string): ReturnFeature | null {
  try {
    const v: unknown = JSON.parse(window.sessionStorage.getItem(RETURN_KEY) ?? "null");
    return isRecord(v) && v.paymentId === paymentId && isReturnFeature(v.from) ? v.from : null;
  } catch {
    return null;
  }
}

export function forgetReturn() {
  try {
    window.sessionStorage.removeItem(RETURN_KEY);
  } catch {
    // Blocked storage: nothing was saved there either.
  }
}

export type CheckoutResult = { ok: true; invoiceUrl: string } | { ok: false; message: string };

/**
 * Live: opens a Xendit payment page for a plan (a change, or what's owed)
 * or add-ons, then sends the browser there. The amount is worked out in the
 * database, never here. A second tap while one is opening is refused.
 */
export async function checkout(
  kind: "plan" | "addons",
  planId: string | null,
  cycle: Cycle | null,
  addons: AddonLine[],
): Promise<CheckoutResult> {
  if (!state.live || !token) return { ok: false, message: tt()("plan.billingNotSetUp") };
  if (!state.paymentsOpen) return { ok: false, message: tt()("plan.paymentsNotOpen") };
  if (paying) return { ok: false, message: tt()("plan.paymentOpening") };
  paying = true;
  try {
    const res = await (
      await actions()
    ).startCheckoutFn({
      data: {
        token,
        kind,
        planId,
        cycle,
        addons: addons.filter((a) => a.quantity > 0),
        returnUrl: window.location.origin,
      },
    });
    if (!res.ok) return res;
    rememberReturn(res.paymentId);
    window.location.assign(res.invoiceUrl);
    return { ok: true, invoiceUrl: res.invoiceUrl };
  } catch {
    return { ok: false, message: tt()("plan.couldntStartPayment") };
  } finally {
    paying = false;
  }
}

async function liveChange(run: (token: string) => Promise<ChangeResult>): Promise<ChangeResult> {
  if (!state.live || !token) return { ok: false, message: tt()("plan.billingNotSetUp") };
  let res: ChangeResult;
  try {
    res = await run(token);
  } catch {
    return { ok: false, message: tt()("plan.couldntSave") };
  }
  if (res.ok) await refreshPlan();
  return res;
}

/** Live: moves to Free now (nothing to pay). */
export function changeToFreeLive(): Promise<ChangeResult> {
  return liveChange(async (t) => (await actions()).changeToFreeFn({ data: { token: t } }));
}

let startingTrial = false;

/** Live: starts the plan's free trial (nothing is charged). A second tap while one starts is refused. */
export async function startTrialLive(planId: string): Promise<ChangeResult> {
  if (state.live && !state.paymentsOpen)
    return { ok: false, message: tt()("plan.paymentsNotOpen") };
  if (startingTrial) return { ok: false, message: tt()("plan.trialStarting") };
  startingTrial = true;
  try {
    return await liveChange(async (t) =>
      (await actions()).startTrialFn({ data: { token: t, planId } }),
    );
  } finally {
    startingTrial = false;
  }
}

/** Live: the plan ends at its renewal date, then it's Free. */
export function cancelPlanLive(): Promise<ChangeResult> {
  return liveChange(async (t) => (await actions()).cancelPlanFn({ data: { token: t } }));
}

/** Live: keeps a cancelled plan after all, before its renewal date. */
export function resumePlanLive(): Promise<ChangeResult> {
  return liveChange(async (t) => (await actions()).resumePlanFn({ data: { token: t } }));
}

/** Live: fewer add-ons (nothing to pay, nothing refunded). */
export function removeAddonsLive(lines: AddonLine[]): Promise<ChangeResult> {
  return liveChange(async (t) =>
    (await actions()).removeAddonsFn({
      data: { token: t, addons: lines.filter((l) => l.quantity > 0) },
    }),
  );
}

/** Live: what stays active when over the limits. */
export function saveSelectionLive(selection: ActiveSelection): Promise<ChangeResult> {
  return liveChange(async (t) =>
    (await actions()).saveSelectionFn({ data: { token: t, selection } }),
  );
}

/** The current state, for code outside React. */
export function getPlanState(): PlanState {
  return state;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePlan(): PlanState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    // The server never knows whose plan it is: its render (and hydration)
    // shows none, never the sample's Premium.
    () => UNKNOWN_STATE,
  );
}

export type ChangeResult = { ok: true } | { ok: false; message: string };

/** The plan, cycle and add-ons it already has, and nothing is owed on it. */
export function isCurrentPlan(planId: string, cycle: Cycle, addons: AddonLine[]): boolean {
  const s = state.subscription;
  const lines = addons.filter((a) => a.quantity > 0);
  return (
    s.planId === planId &&
    s.cycle === cycle &&
    JSON.stringify(s.addons) === JSON.stringify(lines) &&
    s.status !== "restricted" &&
    s.status !== "past_due" &&
    s.status !== "trialing"
  );
}

/**
 * A plan change as the sample shows it: starts today, nothing is charged.
 * Sets the plan directly (tests and the preview's own setup); what a manager
 * can move to is planMove's call, checked by the screens and payForPlan.
 */
export function changePlan(planId: string, cycle: Cycle, addons: AddonLine[]): ChangeResult {
  if (frozen()) return { ok: false, message: notSample() };
  const t = tt();
  const q = quote(planId, cycle, addons, t);
  if (!q.ok) return q;
  const plan = planById(planId);
  if (!plan) return { ok: false, message: t("plan.errPlanNotOffered") };
  const lines = addons.filter((a) => a.quantity > 0);
  if (isCurrentPlan(planId, cycle, addons)) {
    return { ok: false, message: t("plan.alreadyHavePlan") };
  }
  const start = new Date();
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + (cycle === "annual" ? 12 : 1));
  const renews = q.amount > 0 && cycle !== "one_time";
  set({
    ...state,
    subscription: {
      planId,
      planVersion: plan.version,
      cycle,
      addons: lines,
      status: "active",
      cancelAtPeriodEnd: false,
      periodStart: renews ? start.toISOString() : null,
      periodEnd: renews ? end.toISOString() : null,
    },
    selection: null,
    payments: state.payments,
  });
  return { ok: true };
}

/** Sample: moves to Free now, only when no paid period runs (as billing_change_to_free). */
export function changeToFree(): ChangeResult {
  if (frozen()) return { ok: false, message: notSample() };
  const t = tt();
  const move = planMove(state.subscription, "free", "monthly", [], Date.now(), t);
  if (!move.ok) {
    return move.lower && state.subscription.periodEnd
      ? {
          ok: false,
          message: t("plan.moveFreeCancel", { date: dayText(state.subscription.periodEnd, t) }),
        }
      : move;
  }
  return changePlan("free", "monthly", []);
}

/** Sample: the plan ends at its renewal date (as billing_cancel_plan). */
export function cancelPlan(): ChangeResult {
  if (frozen()) return { ok: false, message: notSample() };
  const s = state.subscription;
  if (!periodRunning(s)) return { ok: false, message: tt()("plan.noPaidPlanToCancel") };
  if (s.cancelAtPeriodEnd) return { ok: false, message: tt()("plan.planAlreadyEnds") };
  set({ ...state, subscription: { ...s, cancelAtPeriodEnd: true } });
  return { ok: true };
}

/** Sample: keeps a cancelled plan (as billing_resume_plan). */
export function resumePlan(): ChangeResult {
  if (frozen()) return { ok: false, message: notSample() };
  const s = state.subscription;
  if (!periodRunning(s) || !s.cancelAtPeriodEnd) {
    return { ok: false, message: tt()("plan.planNotEnding") };
  }
  set({ ...state, subscription: { ...s, cancelAtPeriodEnd: false } });
  return { ok: true };
}

/** How long a sample payment takes to "go through", so the waiting state shows. */
export const PROCESSING_MS = 900;
let paying = false;

export type PayResult = { ok: true; payment: SamplePayment } | { ok: false; message: string };

/**
 * A sample payment: waits a moment, then succeeds and moves the household to
 * the plan, without charging anything. The test card always declines, so the
 * failure path can be tried; a declined payment changes nothing but the
 * history. A second tap while one is going through is refused.
 */
export async function payForPlan(
  planId: string,
  cycle: Cycle,
  addons: AddonLine[],
  method: PaymentMethod,
): Promise<PayResult> {
  if (frozen()) return { ok: false, message: notSample() };
  const t = tt();
  if (paying) return { ok: false, message: t("plan.paymentGoing") };
  if (!PAYMENT_METHODS.includes(method)) return { ok: false, message: t("plan.chooseHow") };
  const q = quote(planId, cycle, addons, t);
  if (!q.ok) return q;
  if (q.amount === 0) return { ok: false, message: t("plan.nothingToPayPlan") };
  // The same rule and price as the database: up only, prorated while a period runs.
  const move = planMove(state.subscription, planId, cycle, addons, Date.now(), t);
  if (!move.ok) return move;
  paying = true;
  try {
    await new Promise((r) => setTimeout(r, PROCESSING_MS));
    const declined = method === "card_decline";
    const payment: SamplePayment = {
      id: `sample-${state.payments.length + 1}`,
      kind: "plan",
      reference: `SAMPLE-${String(1001 + state.payments.length)}`,
      planId,
      cycle,
      amount: move.dueNow,
      method,
      status: declined ? "failed" : "paid",
      at: new Date().toISOString(),
      failureReason: declined ? t("plan.cardDeclined") : null,
    };
    if (declined) {
      set({ ...state, payments: [payment, ...state.payments] });
      return { ok: false, message: t("plan.cardDeclinedNothing") };
    }
    // From the old renewal date when late, past the trial's end in one (billing_next_period).
    const period = nextPeriod(state.subscription, cycle);
    const kept = move.keepsPeriod ? state.subscription : null;
    set({
      ...state,
      subscription: {
        planId,
        planVersion: planById(planId)?.version ?? 1,
        cycle,
        addons: addons.filter((a) => a.quantity > 0),
        status: "active",
        cancelAtPeriodEnd: false,
        periodStart: kept ? (kept.periodStart ?? null) : cycle === "one_time" ? null : period.start,
        periodEnd: kept ? kept.periodEnd : period.end,
      },
      selection: null,
      payments: [payment, ...state.payments],
    });
    return { ok: true, payment };
  } finally {
    paying = false;
  }
}

/**
 * Buys add-ons on the plan it has, as a sample: charges the added ones for
 * the period that's running and keeps the plan and its renewal date. The
 * test card declines; a second tap while one is going through is refused.
 */
export async function payForAddons(lines: AddonLine[], method: PaymentMethod): Promise<PayResult> {
  if (frozen()) return { ok: false, message: notSample() };
  const t = tt();
  if (paying) return { ok: false, message: t("plan.paymentGoing") };
  if (!PAYMENT_METHODS.includes(method)) return { ok: false, message: t("plan.chooseHow") };
  const change = addonChange(state.subscription, lines, t);
  if (!change.ok) return change;
  if (change.dueNow === 0) return { ok: false, message: t("plan.nothingToPayChange") };
  paying = true;
  try {
    await new Promise((r) => setTimeout(r, PROCESSING_MS));
    const sub = state.subscription;
    // The plan may have changed while this was going through.
    const again = addonChange(sub, lines, t);
    if (!again.ok) return again;
    const declined = method === "card_decline";
    const payment: SamplePayment = {
      id: `sample-${state.payments.length + 1}`,
      kind: "addons",
      reference: `SAMPLE-${String(1001 + state.payments.length)}`,
      planId: sub.planId,
      cycle: sub.cycle,
      amount: again.dueNow,
      method,
      status: declined ? "failed" : "paid",
      at: new Date().toISOString(),
      failureReason: declined ? t("plan.cardDeclined") : null,
    };
    if (declined) {
      set({ ...state, payments: [payment, ...state.payments] });
      return { ok: false, message: t("plan.cardDeclinedNothing") };
    }
    set({
      ...state,
      subscription: { ...sub, addons: lines.filter((l) => l.quantity > 0) },
      payments: [payment, ...state.payments],
    });
    return { ok: true, payment };
  } finally {
    paying = false;
  }
}

/** Removes add-ons (nothing to pay, nothing refunded). Refuses a change that costs more. */
export function removeAddons(lines: AddonLine[]): ChangeResult {
  if (frozen()) return { ok: false, message: notSample() };
  const t = tt();
  const change = addonChange(state.subscription, lines, t);
  if (!change.ok) return change;
  if (change.dueNow > 0) return { ok: false, message: t("plan.addsAddons") };
  set({
    ...state,
    subscription: { ...state.subscription, addons: lines.filter((l) => l.quantity > 0) },
  });
  return { ok: true };
}

/** Preview only: see the screens as a household on another status would. */
export function previewStatus(status: SubStatus) {
  if (frozen()) return;
  set({ ...state, subscription: { ...state.subscription, status }, selection: null });
}

export function saveSelection(
  selection: ActiveSelection,
  available: { households: string[]; kasambahay: string[] },
  t?: Translate,
): SelectionCheck {
  if (frozen()) return { ok: false, message: notSample() };
  const check = checkSelection(state.subscription, selection, available, t);
  if (check.ok) set({ ...state, selection });
  return check;
}

export function resetPlan() {
  if (frozen()) return;
  paying = false;
  if (accountId) {
    try {
      window.localStorage.removeItem(storageKey(accountId));
    } catch {
      // Blocked storage: nothing was saved there either.
    }
  }
  state = SAMPLE_STATE;
  emit();
}

/**
 * A page load with a manager signed in (e.g. back from the payment page)
 * starts on that account's remembered plan, or on no plan, until the read
 * lands: never on the sample's Premium. Same keys as use-session.ts.
 */
function startingAccount(): string | null {
  if (typeof window === "undefined") return null;
  try {
    if (!window.localStorage.getItem("linara_manager_token")) return null;
    return window.localStorage.getItem("linara_manager_user_id");
  } catch {
    return null;
  }
}
const firstAccount = startingAccount();
if (firstAccount) beginLoad(firstAccount);
