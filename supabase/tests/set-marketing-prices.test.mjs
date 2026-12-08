// Runs set-marketing-prices.sql against a real Postgres (PGlite): new sales
// get marketing's prices, people already paying keep theirs, nothing else in
// the plan changes, and running it twice changes nothing.
//
//   node supabase/tests/set-marketing-prices.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/set-marketing-prices.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = readFileSync(process.env.MIGRATION ?? `${REPO}/set-marketing-prices.sql`, "utf8");
const db = new PGlite();
let failures = 0;
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` -> ${JSON.stringify(detail)}`}`);
};

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
await db.exec(`
  CREATE ROLE service_role;
  CREATE TABLE public.pantry_items (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), household_id UUID NOT NULL, name TEXT NOT NULL);
  ALTER TABLE payslips DROP COLUMN payout_reference_id;
  ALTER TABLE user_profiles ALTER COLUMN household_id DROP NOT NULL;
  ALTER TABLE vales ADD COLUMN approved_by UUID, ADD COLUMN reason TEXT;
  ALTER TABLE households ADD COLUMN board_closed BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN petty_cash_budget NUMERIC(10,2) NOT NULL DEFAULT 1500;
  ALTER TABLE tickets ADD COLUMN suggested BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN routine_id TEXT;
  ALTER TABLE tickets ALTER COLUMN helper_id DROP NOT NULL;
  ALTER TABLE quick_utos ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE appointments ADD COLUMN scheduled_time TIMESTAMPTZ NOT NULL DEFAULT now();
  CREATE FUNCTION public.ticket_ledger_source(p UUID, a TIMESTAMPTZ, b BOOLEAN, c BOOLEAN)
  RETURNS TEXT LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
  GRANT USAGE ON SCHEMA public TO anon;
`);
for (const file of [
  "fix-helper-write-access.sql",
  "add-employment-end.sql",
  "add-pay-periods.sql",
  "add-account-deletion.sql",
  "add-household-managers.sql",
  "add-direct-gcash-pay.sql",
  "restrict-create-household.sql",
  "add-pay-hr-switch.sql",
  "add-billing.sql",
  "add-billing-idempotency.sql",
  "add-teams-and-labels.sql",
  "add-teams-plan-guard.sql",
  "add-billing-plan-changes.sql",
  "add-billing-pause.sql",
  "add-billing-renewal-and-trials.sql",
])
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));

// As on dev: version 2 renamed Normal to Pro, and someone pays on version 1.
await db.exec(`
  INSERT INTO billing_plan_versions (plan_id, version, name, description, price_monthly, price_annual,
      trial_days, features, limits, price_placeholder, published_at, summary)
  SELECT plan_id, 2, 'Pro', description, price_monthly, price_annual, trial_days, features, limits,
         true, now(), 'Renamed from Normal to Pro'
    FROM billing_plan_versions WHERE plan_id = 'normal';
`);
const PAYER = "00000000-0000-4000-8000-0000000000aa";
await q("INSERT INTO auth.users (id) VALUES ($1)", [PAYER]);
await q(
  `INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, current_period_start, current_period_end)
   VALUES ($1, billing_current_version('premium'), 'monthly', now(), now() + interval '30 days')`,
  [PAYER],
);

const versions = () => q("SELECT * FROM billing_plan_versions ORDER BY plan_id, version");
const catalog = async () => (await q("SELECT billing_catalog() c"))[0].c;
const payerPrice = async () =>
  Number(
    (
      await q(
        `SELECT billing_price(plan_version_id, cycle, addons) p FROM billing_subscriptions WHERE manager_id = $1`,
        [PAYER],
      )
    )[0].p,
  );
const before = { versions: await versions(), catalog: await catalog() };

await db.exec(MIGRATION);

const after = await catalog();
check(
  "the catalog sells marketing's prices",
  same(
    after.plans.map((p) => [p.id, p.prices.monthly, p.prices.annual, p.pricePlaceholder]),
    [
      ["free", 0, null, false],
      ["normal", 19900, 149900, false],
      ["premium", 34900, 249900, false],
    ],
  ),
  after.plans,
);
const rest = (c) => ({
  ...c,
  plans: c.plans.map((p) => ({ ...p, prices: null, pricePlaceholder: null, version: null })),
});
check(
  "names, features, limits, trials and add-ons stay",
  same(rest(after), rest(before.catalog)),
  after,
);
check("someone already paying keeps ₱399", (await payerPrice()) === 39900, await payerPrice());
const old = (await versions()).filter((v) => before.versions.some((b) => b.id === v.id));
check("no earlier version is touched", same(old, before.versions), old);

const once = await versions();
check(
  "one new version for each paid plan",
  once.length === before.versions.length + 2,
  once.length,
);
await db.exec(MIGRATION);
check("running it again adds nothing", same(await versions(), once), await versions());

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
