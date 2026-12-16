import { tFor } from "@/lib/i18n/instance";
import { readLocale } from "@/lib/i18n/locale-cookie";
import { createServerFn } from "@tanstack/react-start";

import { createAuthedClient, supabaseClient } from "@/lib/supabase";

import type {
  ActiveSelection,
  AddonLine,
  CatalogAddon,
  CatalogPlan,
  Cycle,
  LimitKey,
  MySubscription,
  Usage,
} from "./plan.types";
import { safeMessage } from "@/lib/server-errors.server";
import { R } from "@/lib/input-rules";
import { input, list, nullable, obj, oneOf, uuid } from "@/lib/input-validation";

/**
 * Billing (supabase/add-billing.sql). Reads and the changes that cost nothing
 * are SECURITY DEFINER functions under the manager's own token; a payment
 * goes through the billing-checkout Edge Function, which works the amount
 * out in the database and opens a Xendit page. Their error messages are
 * written to be shown as they are.
 */

export type BillingPayment = {
  id: string;
  kind: "plan" | "addons";
  /** Xendit's invoice id. */
  reference: string;
  planId: string;
  cycle: Cycle;
  /** Centavos. */
  amount: number;
  /** Xendit's channel once paid ("GCASH", "CREDIT_CARD"), else null. */
  method: string | null;
  /** cancelled: replaced by a newer payment before it was paid. */
  status: "pending" | "paid" | "failed" | "expired" | "review" | "cancelled";
  at: string;
  paidAt: string | null;
  failureReason: string | null;
  /** The Xendit page, while it can still be paid. */
  invoiceUrl: string | null;
};

export type BillingCatalog = {
  plans: CatalogPlan[];
  addons: CatalogAddon[];
  /** Household-facing global switches; none since staff_pay_hr became the Linara team's. */
  switches: Record<string, boolean>;
};

export type MyBilling = {
  subscription: MySubscription;
  /** The version they pay on, which keeps its price when the plan's changes; not sent to a co-manager. */
  plan?: CatalogPlan;
  limits: Record<LimitKey, number | null>;
  /** Across every household the manager owns; null for a co-manager. */
  usage: Usage | null;
  selection: ActiveSelection | null;
  payments: BillingPayment[];
  catalog: BillingCatalog;
  /** Xendit test mode: nothing real is charged. */
  testMode: boolean;
  /** The signed-in account pays for this plan (false: a co-manager or remote admin). */
  owner: boolean;
  /** A first-plan trial can be started (add-billing-renewal-and-trials.sql). */
  trialAvailable: boolean;
  /**
   * Payments, trials and add-on purchases are open (BILLING_CHECKOUT=on).
   * Off: the plan is shown, nothing can be bought or started.
   */
  paymentsOpen: boolean;
};

/** The functions aren't in this database yet (add-billing.sql not applied). */
const isMissing = (error: { code?: string; message?: string } | null) =>
  !!error &&
  (error.code === "PGRST202" ||
    /could not find the function|does not exist/i.test(error.message ?? ""));

const testMode = () => process.env.XENDIT_LIVE !== "true";

/** Off unless BILLING_CHECKOUT=on: production keeps every payment closed until Xendit is set up for it. */
export const paymentsOpen = () => process.env.BILLING_CHECKOUT === "on";

type BillingClient = Pick<ReturnType<typeof createAuthedClient>, "rpc">;
export type BillingLoad = { missing: true } | { missing: false; billing: MyBilling };

/**
 * The plan the signed-in manager sees, for the household they're in. Their
 * own (my_billing) when they're its main manager; otherwise the
 * household's, which is its owner's (R2), read-only.
 */
export async function loadMyBilling(client: BillingClient): Promise<BillingLoad> {
  const { data: row, error } = await client.rpc("my_billing");
  if (isMissing(error)) return { missing: true };
  if (error && !/(primary|main) manager/i.test(error.message)) throw new Error(error.message);
  // my_billing is theirs wherever they own a household; in one they only
  // co-manage, the household's plan is what applies (and what the database
  // checks), so their own mustn't unlock or lock anything there.
  let ownsHere = !error;
  if (ownsHere) {
    const { data: rows, error: householdsError } = await client.rpc("my_households");
    if (householdsError && !isMissing(householdsError)) throw new Error(householdsError.message);
    // Before add-household-managers.sql there's one household, and it's theirs.
    ownsHere =
      !!householdsError ||
      ((rows ?? []) as { role: string; is_current: boolean }[]).some(
        (h) => h.is_current && h.role === "primary_manager",
      );
  }
  if (!ownsHere) {
    // A co-manager or remote admin here: the household's plan is its owner's (R2).
    const [{ data: household, error: householdError }, { data: catalog, error: catalogError }] =
      await Promise.all([client.rpc("my_household_plan"), client.rpc("billing_catalog")]);
    if (householdError || catalogError) {
      throw new Error((householdError ?? catalogError)?.message);
    }
    const h = household as { subscription: MySubscription; limits: MyBilling["limits"] };
    return {
      missing: false,
      billing: {
        subscription: h.subscription,
        limits: h.limits,
        usage: null,
        selection: null,
        payments: [],
        catalog: catalog as BillingCatalog,
        testMode: testMode(),
        owner: false,
        trialAvailable: false,
        paymentsOpen: paymentsOpen(),
      },
    };
  }
  if (error) throw new Error(error.message);
  return {
    missing: false,
    billing: {
      ...(row as Omit<MyBilling, "testMode" | "owner" | "trialAvailable" | "paymentsOpen">),
      testMode: testMode(),
      owner: true,
      // Missing before add-billing-renewal-and-trials.sql: no trials then.
      trialAvailable:
        paymentsOpen() && (row as { trialAvailable?: boolean }).trialAvailable === true,
      paymentsOpen: paymentsOpen(),
    },
  };
}

/** The manager's plan, usage and payments; `missing` before billing is set up here. */
export const getMyBillingFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(({ data }) => loadMyBilling(createAuthedClient(data.token)));

/** What's on sale, signed out (the landing page); null before billing is set up. */
export const getCatalogFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<BillingCatalog | null> => {
    const { data, error } = await supabaseClient.rpc("billing_catalog");
    if (isMissing(error)) return null;
    if (error) throw new Error(error.message);
    return data as BillingCatalog;
  },
);

type Done = { ok: true } | { ok: false; message: string };

export const changeToFreeFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }): Promise<Done> => {
    const { error } = await createAuthedClient(data.token).rpc("billing_change_to_free");
    return error ? { ok: false, message: safeMessage(error.message, "billing") } : { ok: true };
  });

/** Starts the plan's free trial (billing_start_trial): nothing is charged. */
export const startTrialFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; planId: string }>({
      token: R.token,
      planId: R.slug,
    }),
  )
  .handler(async ({ data }): Promise<Done> => {
    if (!paymentsOpen()) return { ok: false, message: tFor(readLocale())("plan.paymentsNotOpen") };
    const { error } = await createAuthedClient(data.token).rpc("billing_start_trial", {
      p_plan_id: data.planId,
    });
    return error ? { ok: false, message: safeMessage(error.message, "billing") } : { ok: true };
  });

export const cancelPlanFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }): Promise<Done> => {
    const { error } = await createAuthedClient(data.token).rpc("billing_cancel_plan");
    return error ? { ok: false, message: safeMessage(error.message, "billing") } : { ok: true };
  });

export const resumePlanFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string }>({
      token: R.token,
    }),
  )
  .handler(async ({ data }): Promise<Done> => {
    const { error } = await createAuthedClient(data.token).rpc("billing_resume_plan");
    return error ? { ok: false, message: safeMessage(error.message, "billing") } : { ok: true };
  });

export const removeAddonsFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; addons: AddonLine[] }>({
      token: R.token,
      addons: R.addons,
    }),
  )
  .handler(async ({ data }): Promise<Done> => {
    const { error } = await createAuthedClient(data.token).rpc("billing_remove_addons", {
      p_addons: data.addons,
    });
    return error ? { ok: false, message: safeMessage(error.message, "billing") } : { ok: true };
  });

export const saveSelectionFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; selection: ActiveSelection }>({
      token: R.token,
      selection: obj<ActiveSelection>({
        households: list(uuid, { max: 100 }),
        kasambahay: list(uuid, { max: 200 }),
      }),
    }),
  )
  .handler(async ({ data }): Promise<Done> => {
    const { error } = await createAuthedClient(data.token).rpc("billing_save_selection", {
      p_households: data.selection.households,
      p_kasambahay: data.selection.kasambahay,
    });
    return error ? { ok: false, message: safeMessage(error.message, "billing") } : { ok: true };
  });

export type CheckoutInput = {
  token: string;
  kind: "plan" | "addons";
  planId: string | null;
  cycle: Cycle | null;
  addons: AddonLine[];
  /** This page's origin, so Xendit sends the manager back here. */
  returnUrl: string;
};

/** Opens a Xendit payment page for a plan or add-ons; the amount is worked out in the database. */
export const startCheckoutFn = createServerFn({ method: "POST" })
  .validator(
    input<CheckoutInput>({
      token: R.token,
      kind: oneOf(["plan", "addons"] as const),
      planId: nullable(R.slug),
      cycle: nullable(oneOf(["monthly", "annual", "one_time"] as const)),
      addons: R.addons,
      returnUrl: R.url,
    }),
  )
  .handler(
    async ({
      data,
    }): Promise<
      { ok: true; invoiceUrl: string; paymentId: string } | { ok: false; message: string }
    > => {
      if (!paymentsOpen())
        return { ok: false, message: tFor(readLocale())("plan.paymentsNotOpen") };
      const { token, ...body } = data;
      let res: Response;
      try {
        res = await fetch(`${process.env.SUPABASE_URL}/functions/v1/billing-checkout`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            apikey: process.env.SUPABASE_ANON_KEY ?? "",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
        });
      } catch {
        return { ok: false, message: tFor(readLocale())("plan.couldntReachPayments") };
      }
      const json = (await res.json().catch(() => null)) as {
        invoiceUrl?: string;
        paymentId?: string;
        error?: string;
      } | null;
      if (!res.ok || !json?.invoiceUrl || !json.paymentId) {
        return {
          ok: false,
          message: safeMessage(json?.error, "startCheckoutFn"),
        };
      }
      // The browser goes straight to this address: only an https page.
      if (!/^https:\/\//i.test(json.invoiceUrl)) {
        return { ok: false, message: tFor(readLocale())("plan.couldntStartPayment") };
      }
      return { ok: true, invoiceUrl: json.invoiceUrl, paymentId: json.paymentId };
    },
  );
