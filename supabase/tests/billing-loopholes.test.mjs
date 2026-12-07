// Runs fix-billing-loopholes.sql against a real Postgres (PGlite), on the
// billing chain as it is live, as an attacker would (audit 2026-12-03, M1, M2,
// M5):
//   M1  a late payer must not get a fresh period by moving to Free first and
//       buying again: the dates must be exactly those of paying late;
//   M2  nothing can be bought, and no trial started, through the API while the
//       database switch is off; the Business Console's complimentary change
//       still works;
//   M5  the over-limit pause must not be skipped by a made-up or borrowed
//       routine_id; a repeating task already set up keeps coming.
// The legitimate cases are checked next to each attack and must pass with or
// without the file.
//
//   node supabase/tests/billing-loopholes.test.mjs
//   MIGRATION=/path/to/empty-or-broken.sql node supabase/tests/billing-loopholes.test.mjs
//     (an empty file runs the same checks on the schema without the fix)
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-billing-loopholes.sql`;
const db = new PGlite();
const failed = { M1: 0, M2: 0, M5: 0 };
const passed = { M1: 0, M2: 0, M5: 0 };
let section = "M1";

const as = async (uid) => {
  await db.exec(uid ? "SET ROLE authenticated" : "RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
};
const asAnon = async () => {
  await db.exec("SET ROLE anon");
  await db.query("SELECT set_config('test.uid', '', false)");
};
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
// Through the server key (the billing_* internals, the Edge Functions, the console).
const srv = async (sql, params) => {
  await as(null);
  return one(sql, params);
};
const svc = async (sql, params) => {
  await as(null);
  return q(sql, params);
};
const check = (label, ok, detail) => {
  if (ok) passed[section]++;
  else failed[section]++;
  console.log(
    `${ok ? "ok  " : "FAIL"} [${section}] ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
  );
};
const expectError = async (label, fn, pattern) => {
  try {
    await fn();
    check(label, false, "no error");
  } catch (e) {
    check(label, pattern.test(e.message), e.message);
  }
};
const expectOk = async (label, fn) => {
  try {
    await fn();
    check(label, true);
  } catch (e) {
    check(label, false, e.message);
  }
};
const CLOSED =
  "Paid plans and add-ons aren't available yet. Your household keeps its current plan for now.";
const expectClosed = async (label, fn) => {
  try {
    await fn();
    check(label, false, "no error");
  } catch (e) {
    check(label, e.message === CLOSED, e.message);
  }
};

// --- The live chain (as fix-billing-wording.test.mjs), the repeating-task ---
// --- columns (as repeating-tasks.test.mjs), then the file, twice. ----------
await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
await db.exec("CREATE ROLE service_role");
await db.exec(`
  CREATE TABLE public.pantry_items (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), household_id UUID NOT NULL, name TEXT NOT NULL);
  ALTER TABLE payslips DROP COLUMN payout_reference_id;
  ALTER TABLE user_profiles ALTER COLUMN household_id DROP NOT NULL;
  ALTER TABLE vales ADD COLUMN approved_by UUID, ADD COLUMN reason TEXT;
  ALTER TABLE households ADD COLUMN board_closed BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN petty_cash_budget NUMERIC(10,2) NOT NULL DEFAULT 1500;
  ALTER TABLE tickets ADD COLUMN suggested BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN routine_id TEXT,
                      ADD COLUMN notes TEXT,
                      ADD COLUMN recurrence TEXT[],
                      ADD COLUMN duration_minutes INT,
                      ADD COLUMN from_household_id UUID,
                      ADD COLUMN from_place_id UUID,
                      ADD COLUMN to_household_id UUID,
                      ADD COLUMN to_place_id UUID;
  ALTER TABLE tickets ALTER COLUMN helper_id DROP NOT NULL;
  ALTER TABLE quick_utos ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE appointments ADD COLUMN scheduled_time TIMESTAMPTZ NOT NULL DEFAULT now();
  ALTER TABLE rest_off_requests ADD COLUMN start_time TIME, ADD COLUMN end_time TIME,
                                ADD COLUMN reason TEXT, ADD COLUMN created_at TIMESTAMPTZ DEFAULT now();
  CREATE FUNCTION public.ticket_ledger_source(p UUID, a TIMESTAMPTZ, b BOOLEAN, c BOOLEAN)
  RETURNS TEXT LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
  CREATE SCHEMA storage;
  CREATE TABLE storage.objects (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id TEXT NOT NULL, name TEXT NOT NULL);
  CREATE FUNCTION storage.foldername(name TEXT) RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS
  $$ SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT USAGE ON SCHEMA storage TO authenticated;
  GRANT EXECUTE ON FUNCTION storage.foldername(TEXT) TO authenticated;
  GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;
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
  "staff-pay-hr-linara-team.sql",
  "add-rest-off-validation.sql",
  "fix-billing-wording.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}
// What add-repeating-tasks.sql reads (as repeating-tasks.test.mjs stubs it).
await db.exec(`
  CREATE TABLE public.leave_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    helper_id UUID NOT NULL REFERENCES public.helper_profiles(id) ON DELETE CASCADE,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
  );
  CREATE TABLE public.helper_households (
    helper_id UUID NOT NULL REFERENCES public.helper_profiles(id) ON DELETE CASCADE,
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    PRIMARY KEY (helper_id, household_id)
  );
  CREATE FUNCTION public.helper_works_in(p_helper_id UUID, p_household_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.helper_profiles WHERE id = p_helper_id AND household_id = p_household_id)
        OR EXISTS (SELECT 1 FROM public.helper_households WHERE helper_id = p_helper_id AND household_id = p_household_id);
  $$;
`);
await db.exec(readFileSync(`${REPO}/add-repeating-tasks.sql`, "utf8").split("-- @schedule")[0]);
// Supabase's default privileges: every public table is granted to the API
// roles, and RLS is what stops writes. app_switches has a read policy only.
await db.exec(`GRANT ALL ON public.app_switches TO authenticated`);
const migration = readFileSync(MIGRATION, "utf8");
await db.exec(migration);
await db.exec(migration);
console.log(`migrations applied (${MIGRATION.split(/[\\/]/).pop()} twice)`);

// The Business Console's complimentary change, copied verbatim from
// LINARA_ADMIN/supabase/018-billing.sql (staff_billing_audit and
// staff_billing_set_plan; server key only). Support "grants" a plan this way.
await db.exec(`
  CREATE TABLE public.staff_audit_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_user_id UUID, action TEXT, target_type TEXT, target_id TEXT, metadata JSONB
  );
  CREATE FUNCTION public.staff_billing_audit(p_actor UUID, p_action TEXT, p_type TEXT, p_id TEXT,
                                             p_metadata JSONB DEFAULT '{}')
  RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
      INSERT INTO public.staff_audit_log (actor_user_id, action, target_type, target_id, metadata)
      VALUES (p_actor, p_action, p_type, p_id, coalesce(p_metadata, '{}'::JSONB))
  $$;
  CREATE FUNCTION public.staff_billing_set_plan(p_actor UUID, p_manager UUID, p_plan TEXT,
                                                p_cycle TEXT, p_addons JSONB)
  RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
  DECLARE
      v_version UUID := public.billing_current_version(p_plan);
      v_lines JSONB := public.billing_clean_addons(p_addons);
      v_months INT := CASE p_cycle WHEN 'monthly' THEN 1 WHEN 'annual' THEN 12 END;
      v_amount BIGINT;
  BEGIN
      IF v_version IS NULL OR NOT EXISTS (SELECT 1 FROM public.billing_plans
                                           WHERE id = p_plan AND status = 'published') THEN
          RAISE EXCEPTION 'That plan isn''t offered.';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.billing_owned_households(p_manager)) THEN
          RAISE EXCEPTION 'This account isn''t a household''s primary manager.';
      END IF;
      v_amount := public.billing_price(v_version, p_cycle, v_lines);
      PERFORM pg_advisory_xact_lock(hashtext('billing:' || p_manager::text));
      INSERT INTO public.billing_subscriptions AS s
          (manager_id, plan_version_id, cycle, addons, status, current_period_start,
           current_period_end, cancel_at_period_end, updated_at)
      VALUES (p_manager, v_version, p_cycle, v_lines, 'active', now(),
              CASE WHEN v_amount = 0 OR v_months IS NULL THEN NULL
                   ELSE now() + make_interval(months => v_months) END, false, now())
      ON CONFLICT (manager_id) DO UPDATE SET plan_version_id = EXCLUDED.plan_version_id,
          cycle = EXCLUDED.cycle, addons = EXCLUDED.addons, status = 'active',
          current_period_start = EXCLUDED.current_period_start,
          current_period_end = EXCLUDED.current_period_end, cancel_at_period_end = false,
          updated_at = now();
      DELETE FROM public.billing_active_selection WHERE manager_id = p_manager;
      PERFORM public.staff_billing_audit(p_actor, 'subscription.plan_set', 'subscription',
                                         p_manager::text, jsonb_build_object('plan', p_plan, 'cycle', p_cycle));
  END;
  $$;
  REVOKE ALL ON FUNCTION public.staff_billing_set_plan(uuid, uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
`);

const M = "00000000-0000-0000-0000-00000000000a"; // primary of H: the late payer
const P = "00000000-0000-0000-0000-00000000000e"; // primary of H2: never paid
const T = "00000000-0000-0000-0000-00000000000f"; // primary of H4: a trial user
const K = "00000000-0000-0000-0000-000000000010"; // primary of HK1 (older) and HK2 (newer)
const STAFF = "00000000-0000-0000-0000-0000000000ff"; // a Linara support account
const H = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const H4 = "10000000-0000-0000-0000-000000000004";
const HK1 = "10000000-0000-0000-0000-000000000011";
const HK2 = "10000000-0000-0000-0000-000000000012";

await svc(`INSERT INTO auth.users VALUES ('${M}'), ('${P}'), ('${T}'), ('${K}'), ('${STAFF}')`);
await svc(`INSERT INTO households (id, name) VALUES ('${H}', 'Reyes Household'),
  ('${H2}', 'Cruz Household'), ('${H4}', 'Lim Household'),
  ('${HK1}', 'Santos Main'), ('${HK2}', 'Santos Batangas')`);
await svc(`INSERT INTO user_profiles VALUES
  ('${M}', '${H}', 'Ben Reyes', 'primary_manager', now()),
  ('${P}', '${H2}', 'Joy Cruz', 'primary_manager', now()),
  ('${T}', '${H4}', 'Ana Lim', 'primary_manager', now()),
  ('${K}', '${HK1}', 'Rico Santos', 'primary_manager', now())`);
// K needs Premium to own two households.
await svc(`INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, status,
                                             current_period_start, current_period_end)
  VALUES ('${K}', billing_current_version('premium'), 'monthly', 'active', now(), now() + interval '20 days')`);
await svc(`INSERT INTO household_managers (household_id, user_id, role, added_at) VALUES
  ('${H}', '${M}', 'primary_manager', '2026-01-01'), ('${H2}', '${P}', 'primary_manager', '2026-01-01'),
  ('${H4}', '${T}', 'primary_manager', '2026-01-01'),
  ('${HK1}', '${K}', 'primary_manager', '2026-01-01'), ('${HK2}', '${K}', 'primary_manager', '2026-06-01')`);

const setSwitch = (on) =>
  svc(
    `INSERT INTO app_switches (key, enabled, note) VALUES ('billing_checkout', $1, 'test')
     ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`,
    [on],
  );
const sub = async (who = M) => (await srv(`SELECT billing_subscription_json($1) AS s`, [who])).s;
const row = async (who = M) =>
  srv(`SELECT to_jsonb(s) AS r FROM billing_subscriptions s WHERE manager_id = $1`, [who]).then(
    (r) => r?.r ?? null,
  );
// The subscription, its period ending (or having ended) at endSql.
const setSub = async (
  planId,
  endSql,
  { who = M, cycle = "monthly", status = "active", cancel = false } = {},
) => {
  await svc(`DELETE FROM billing_payments WHERE manager_id = $1 AND status = 'pending'`, [who]);
  await svc(
    `INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, status,
                                        current_period_start, current_period_end, cancel_at_period_end)
     VALUES ($1, billing_current_version($2), $3, $4,
             (${endSql}) - CASE $3 WHEN 'annual' THEN interval '1 year' ELSE interval '1 month' END,
             ${endSql}, $5)
     ON CONFLICT (manager_id) DO UPDATE SET plan_version_id = EXCLUDED.plan_version_id,
       cycle = EXCLUDED.cycle, addons = '[]', status = EXCLUDED.status,
       current_period_start = EXCLUDED.current_period_start,
       current_period_end = EXCLUDED.current_period_end,
       cancel_at_period_end = EXCLUDED.cancel_at_period_end`,
    [who, planId, cycle, status, cancel],
  );
};
const toFree = async (who = M) => {
  await as(who);
  return (await one(`SELECT billing_change_to_free() AS s`)).s;
};
const MONTHS = { monthly: 1, annual: 12 };
const nextPeriod = async (cycle, who = M) =>
  (await srv(`SELECT billing_next_period($1, $2) AS p`, [who, MONTHS[cycle]])).p;
let invoiceN = 0;
/** Pays for a plan as billing-checkout and Xendit would: opens it, pays it in full, applies it. */
const payPlan = async (planId, cycle, who = M) => {
  const p = (
    await srv(`SELECT billing_create_payment($1, 'plan', $2, $3, '[]'::jsonb) AS p`, [
      who,
      planId,
      cycle,
    ])
  ).p;
  const id = `inv_${++invoiceN}`;
  await svc(`SELECT billing_attach_invoice($1, $2, 'https://x', now() + interval '1 day')`, [
    p.id,
    id,
  ]);
  const pesos = p.amount / 100;
  const invoice = JSON.stringify({
    id,
    status: "PAID",
    amount: pesos,
    paid_amount: pesos,
    currency: "PHP",
  });
  const o = (await srv(`SELECT billing_apply_invoice($1::jsonb) AS o`, [invoice])).o;
  return { payment: p, outcome: o, invoice };
};
const at = (v) => new Date(v).getTime();
const near = (a, b, ms = 5_000) => Math.abs(at(a) - at(b)) <= ms;
const nowIso = async () => (await srv(`SELECT now() AS t`)).t;
const plus = async (iso, months) =>
  (await srv(`SELECT ($1::timestamptz + make_interval(months => $2)) AS t`, [iso, months])).t;
const sameDates = (a, b) => near(a.start, b.start, 1_000) && near(a.end, b.end, 1_000);
const fromNow = async (p, cycle) => {
  const now = await nowIso();
  return near(p.start, now, 10_000) && near(p.end, await plus(now, MONTHS[cycle]), 10_000);
};
/** The period a payment would buy now: late (direct) vs. moved to Free first (detour). */
const directVsDetour = async (planId, lapsedCycle, endSql, buyCycle) => {
  await setSub(planId, endSql, { cycle: lapsedCycle });
  const direct = await nextPeriod(buyCycle);
  const lapsedEnd = (await sub()).periodEnd;
  await toFree();
  const detour = await nextPeriod(buyCycle);
  return { direct, detour, lapsedEnd };
};

// ====================================================================================
// M1. Moving to Free while late must not reset the renewal date.
// ====================================================================================
section = "M1";
await setSwitch(true);

// The exploit: three days late on a monthly plan, Move to Free, buy again.
await setSub("normal", "now() - interval '3 days'");
check("3 days late: past due", (await sub()).status === "past_due");
let oldEnd = (await sub()).periodEnd;
const free1 = await toFree();
check("past due, moved to Free: on Free", free1.planId === "free", free1);
let bought = await payPlan("normal", "monthly");
check("bought again after the detour: applied", bought.outcome === "applied", bought.outcome);
let s1 = await sub();
check(
  "EXPLOIT past due -> Free -> buy monthly: the month runs from the missed renewal date, not today",
  near(s1.periodStart, oldEnd) && near(s1.periodEnd, await plus(oldEnd, 1)),
  { start: s1.periodStart, end: s1.periodEnd, oldEnd },
);
check(
  "after buying: the remembered date is gone (it's a paid plan now)",
  (await row())?.lapsed_period_end === null && s1.lapsedPeriodEnd === null,
  await row(),
);
// Redelivered webhook: nothing moves.
check(
  "the same invoice delivered again: duplicate, dates unchanged",
  (await srv(`SELECT billing_apply_invoice($1::jsonb) AS o`, [bought.invoice])).o === "duplicate" &&
    sameDates(
      { start: (await sub()).periodStart, end: (await sub()).periodEnd },
      { start: s1.periodStart, end: s1.periodEnd },
    ),
);

// Restricted (20 days late), detour, monthly.
await setSub("normal", "now() - interval '20 days'");
check("20 days late: restricted", (await sub()).status === "restricted");
oldEnd = (await sub()).periodEnd;
await toFree();
check(
  "restricted, moved to Free: the app is told which date a purchase runs from",
  near((await sub()).lapsedPeriodEnd ?? 0, oldEnd),
  (await sub()).lapsedPeriodEnd,
);
await as(M);
check(
  "and my_billing carries it to the web",
  near((await one(`SELECT my_billing() AS b`)).b.subscription.lapsedPeriodEnd ?? 0, oldEnd),
);
// Pressing Move to Free again: refused, and nothing is forgotten.
await expectError("Move to Free twice: the second is refused", () => toFree(), /already have/);
bought = await payPlan("premium", "monthly");
s1 = await sub();
check(
  "EXPLOIT restricted -> Free (twice) -> buy another plan: still from the missed renewal date",
  bought.outcome === "applied" &&
    near(s1.periodStart, oldEnd) &&
    near(s1.periodEnd, await plus(oldEnd, 1)),
  { start: s1.periodStart, end: s1.periodEnd, oldEnd },
);

// Yearly lapsed, detour, yearly.
let r = await directVsDetour("normal", "annual", "now() - interval '40 days'", "annual");
check(
  "EXPLOIT yearly, 40 days late -> Free -> buy yearly: the year runs from the missed date",
  sameDates(r.detour, r.direct) && near(r.detour.start, r.lapsedEnd),
  r,
);
// Yearly lapsed, detour, monthly 100 days later: whole months on, same day.
r = await directVsDetour("normal", "annual", "now() - interval '100 days'", "monthly");
check(
  "EXPLOIT yearly, 100 days late -> Free -> buy monthly: whole months on from the missed date",
  sameDates(r.detour, r.direct) &&
    near(r.detour.start, await plus(r.lapsedEnd, 3)) &&
    near(r.detour.end, await plus(r.lapsedEnd, 4)),
  r,
);
// Monthly lapsed, detour, yearly.
r = await directVsDetour("normal", "monthly", "now() - interval '5 days'", "annual");
check(
  "EXPLOIT monthly, 5 days late -> Free -> buy yearly: the year from the missed date",
  sameDates(r.detour, r.direct) && near(r.detour.end, await plus(r.lapsedEnd, 12)),
  r,
);
// Yearly lapsed 300 days: still inside its year.
r = await directVsDetour("premium", "annual", "now() - interval '300 days'", "annual");
check(
  "EXPLOIT yearly, 300 days late -> Free -> buy yearly: inside the lapsed year, from the missed date",
  sameDates(r.detour, r.direct) && near(r.detour.start, r.lapsedEnd),
  r,
);

// Month ends and the Manila/UTC day edge (16:00Z is midnight in Manila). Both
// paths use Postgres's month arithmetic; they must give the same dates.
const anchors = (
  await srv(`
    WITH b AS (SELECT date_trunc('month', now() AT TIME ZONE 'UTC') AS m)
    SELECT jsonb_build_object(
      'prevMonthEnd1559', ((m - interval '1 day') + time '15:59:59') AT TIME ZONE 'UTC',
      'prevMonthEnd1600', ((m - interval '1 day') + time '16:00:00') AT TIME ZONE 'UTC',
      'last31st', (SELECT (d + time '16:00') AT TIME ZONE 'UTC' FROM generate_series(m - interval '3 months', m, interval '1 day') d
                    WHERE extract(day FROM d) = 31 AND (d + time '16:00') AT TIME ZONE 'UTC' < now() - interval '1 day'
                    ORDER BY d DESC LIMIT 1),
      'lastFebEnd', (SELECT (d + time '16:00') AT TIME ZONE 'UTC' FROM generate_series(m - interval '13 months', m, interval '1 day') d
                      WHERE extract(month FROM d) = 2 AND extract(month FROM d + interval '1 day') = 3
                        AND (d + time '16:00') AT TIME ZONE 'UTC' < now() - interval '1 day'
                      ORDER BY d DESC LIMIT 1)) AS a FROM b`)
).a;
for (const tz of ["UTC", "Asia/Manila"]) {
  await db.exec(`SET TIME ZONE '${tz}'`);
  for (const [name, iso] of Object.entries(anchors)) {
    for (const [lapsed, buy] of [
      ["monthly", "monthly"],
      ["annual", "annual"],
      ["annual", "monthly"],
      ["monthly", "annual"],
    ]) {
      const inWindow = (
        await srv(`SELECT now() < $1::timestamptz + make_interval(months => $2) AS w`, [
          iso,
          MONTHS[lapsed],
        ])
      ).w;
      r = await directVsDetour("normal", lapsed, `'${iso}'::timestamptz`, buy);
      if (inWindow) {
        check(
          `EXPLOIT ${tz}, lapsed ${name} (${lapsed}), buy ${buy}: detour = paying late`,
          sameDates(r.detour, r.direct) &&
            at(r.detour.start) <= Date.now() + 5_000 &&
            at(r.detour.end) > Date.now(),
          { iso, ...r },
        );
      } else {
        check(
          `${tz}, lapsed ${name} (${lapsed}) over a whole cycle ago, buy ${buy}: starts when paid`,
          await fromNow(r.detour, buy),
          { iso, ...r },
        );
      }
    }
  }
}
await db.exec(`SET TIME ZONE 'UTC'`);
// The 31st, bought monthly, really lands on the clamped month ends.
r = await directVsDetour("normal", "annual", `'${anchors.last31st}'::timestamptz`, "monthly");
check(
  "EXPLOIT from a 31st, yearly lapsed, buy monthly: same dates as paying late",
  sameDates(r.detour, r.direct),
  r,
);
{
  let k = 0;
  while (at(await plus(anchors.last31st, k + 1)) <= Date.now()) k++;
  check(
    "EXPLOIT from a 31st: start and end are the 31st plus whole months",
    near(r.detour.start, await plus(anchors.last31st, k)) &&
      near(r.detour.end, await plus(anchors.last31st, k + 1)),
    { k, r },
  );
}

// The horizon: one whole cycle of the lapsed plan after the missed date.
const edge = async (offset) => {
  await setSub("normal", `now() - interval '1 month' + interval '${offset}'`, { cycle: "monthly" });
  const end = (await sub()).periodEnd;
  const inside = (await srv(`SELECT now() < $1::timestamptz + interval '1 month' AS w`, [end])).w;
  await toFree();
  return { end, inside, p: await nextPeriod("monthly") };
};
let e = await edge("1 hour");
check(
  "EXPLOIT an hour before a month since the missed date: still from the missed date",
  e.inside ? near(e.p.start, await plus(e.end, 0)) : await fromNow(e.p, "monthly"),
  e,
);
e = await edge("-1 hour");
check(
  "an hour past a month since the missed date: starts when paid (the horizon)",
  e.inside ? near(e.p.start, e.end) : await fromNow(e.p, "monthly"),
  e,
);
r = await directVsDetour("normal", "monthly", "now() - interval '40 days'", "monthly");
check("monthly, 40 days late, then Free: starts when paid", await fromNow(r.detour, "monthly"), r);
r = await directVsDetour("normal", "annual", "now() - interval '400 days'", "annual");
check("yearly, 400 days late, then Free: starts when paid", await fromNow(r.detour, "annual"), r);

// Legitimate cases, unchanged.
await svc(`DELETE FROM billing_subscriptions WHERE manager_id = $1`, [P]);
bought = await payPlan("normal", "monthly", P);
check(
  "never paid, from Free: starts when paid",
  bought.outcome === "applied" && near((await sub(P)).periodStart, await nowIso(), 10_000),
);
await setSub("premium", "now() - interval '3 days'", { who: P, cancel: true });
check("a cancelled plan that ran out is Free", (await sub(P)).planId === "free");
bought = await payPlan("normal", "monthly", P);
check(
  "after a cancelled plan ran out: starts when paid",
  near((await sub(P)).periodStart, await nowIso(), 10_000),
);
await setSub("premium", "now() - interval '90 days'", { who: P, cancel: true });
bought = await payPlan("normal", "annual", P);
check(
  "a cancelled plan bought again months later: starts when paid",
  near((await sub(P)).periodStart, await nowIso(), 10_000),
);
// A lapse remembered, then a paid plan, cancelled and run out: the old lapse
// must not come back.
await setSub("normal", "now() - interval '3 days'");
await toFree();
await payPlan("normal", "monthly");
await setSub("normal", "now() - interval '2 days'", { cancel: true });
check("lapse, paid, cancelled, ran out: Free", (await sub()).planId === "free");
check(
  "and buying again starts when paid (no stale lapse)",
  await fromNow(await nextPeriod("monthly"), "monthly"),
);
// A trial that ended unpaid.
await svc(`DELETE FROM billing_subscriptions WHERE manager_id = $1`, [T]);
await svc(`DELETE FROM billing_trials WHERE manager_id = $1`, [T]);
await setSub("premium", "now() - interval '1 day'", { who: T, status: "trialing" });
check("a trial that ran out: Free, not past due", (await sub(T)).status === "active");
check(
  "a trial that ran out unpaid: buying starts when paid",
  await fromNow(await nextPeriod("monthly", T), "monthly"),
);
// Moving to Free during a running trial remembers nothing.
await setSub("premium", "now() + interval '5 days'", { who: T, status: "trialing" });
await toFree(T);
check(
  "moved to Free during a trial: buying starts when paid",
  (await fromNow(await nextPeriod("monthly", T), "monthly")) &&
    (await sub(T)).lapsedPeriodEnd == null,
);
// The Business Console's complimentary plan clears a remembered lapse.
await setSub("normal", "now() - interval '3 days'");
await toFree();
await srv(`SELECT staff_billing_set_plan($1, $2, 'normal', 'monthly', '[]'::jsonb)`, [STAFF, M]);
check(
  "a console complimentary plan after a lapse: from now, lapse cleared",
  near((await sub()).periodStart, await nowIso(), 10_000) &&
    (await row())?.lapsed_period_end === null,
  await row(),
);
// Clients can't write the remembered date.
await as(M);
await expectError(
  "a manager can't clear the remembered date through the API",
  () => q(`UPDATE billing_subscriptions SET lapsed_period_end = NULL WHERE manager_id = $1`, [M]),
  /permission denied/,
);
await expectError(
  "nor work out a period themselves",
  () => q(`SELECT billing_next_period($1, 1)`, [M]),
  /permission denied/,
);

// ====================================================================================
// M2. Closed means closed, at the database.
// ====================================================================================
section = "M2";
await svc(`DELETE FROM app_switches WHERE key = 'billing_checkout'`);
await db.exec(migration); // as applied: the row back, at its default
check(
  "the switch is added OFF",
  (await srv(`SELECT enabled FROM app_switches WHERE key = 'billing_checkout'`))?.enabled === false,
);
await setSwitch(false);
await svc(`DELETE FROM billing_payments WHERE manager_id = $1`, [T]);
await svc(`DELETE FROM billing_subscriptions WHERE manager_id = $1`, [T]);
await svc(`DELETE FROM billing_trials WHERE manager_id = $1`, [T]);

await as(T);
check(
  "closed: no trial offered (my_billing)",
  (await one(`SELECT my_billing() AS b`)).b.trialAvailable === false,
);
await expectClosed("EXPLOIT closed: a manager starts a trial through the API", async () => {
  await as(T);
  await one(`SELECT billing_start_trial('premium') AS s`);
});
await expectClosed("EXPLOIT closed: and again (a second tap)", async () => {
  await as(T);
  await one(`SELECT billing_start_trial('normal') AS s`);
});
check(
  "closed: no trial was used up",
  Number((await srv(`SELECT count(*) AS n FROM billing_trials WHERE manager_id = $1`, [T])).n) ===
    0 && (await sub(T)).planId === "free",
);
await expectClosed("EXPLOIT closed: billing-checkout opens a plan payment", () =>
  srv(`SELECT billing_create_payment($1, 'plan', 'premium', 'monthly', '[]'::jsonb) AS p`, [T]),
);
check(
  "closed: no payment row to attach a Xendit page to",
  Number((await srv(`SELECT count(*) AS n FROM billing_payments WHERE manager_id = $1`, [T])).n) ===
    0,
);
// The attacker can't open it.
await as(T);
await expectOk("a manager's UPDATE of the switch is filtered by RLS", () =>
  q(`UPDATE app_switches SET enabled = true WHERE key = 'billing_checkout'`),
);
await expectError(
  "a manager can't insert switch rows",
  () => q(`INSERT INTO app_switches (key, enabled) VALUES ('billing_checkout_2', true)`),
  /row-level security|permission denied/,
);
await expectOk("a manager's DELETE of the switch is filtered by RLS", () =>
  q(`DELETE FROM app_switches WHERE key = 'billing_checkout'`),
);
check(
  "and it is still off",
  (await srv(`SELECT enabled FROM app_switches WHERE key = 'billing_checkout'`))?.enabled === false,
);
await expectClosed("closed after those attempts: still refused", async () => {
  await as(T);
  await one(`SELECT billing_start_trial('premium') AS s`);
});
// A deleted row counts as off.
await svc(`DELETE FROM app_switches WHERE key = 'billing_checkout'`);
await expectClosed("EXPLOIT no switch row at all: counts as closed", async () => {
  await as(T);
  await one(`SELECT billing_start_trial('premium') AS s`);
});
await setSwitch(false);
await asAnon();
await expectError(
  "signed out: can't call the switch reader",
  () => q(`SELECT billing_checkout_open()`),
  /permission denied/,
);

// Open: trials and payments work. (From a clean state: on a schema without
// the fix the attacks above went through and left a trial and a payment.)
await svc(`DELETE FROM billing_payments WHERE manager_id = $1`, [T]);
await svc(`DELETE FROM billing_subscriptions WHERE manager_id = $1`, [T]);
await svc(`DELETE FROM billing_trials WHERE manager_id = $1`, [T]);
await setSwitch(true);
await as(T);
check(
  "open: a trial is offered",
  (await one(`SELECT my_billing() AS b`)).b.trialAvailable === true,
);
await expectOk("open: the trial starts", async () => {
  await as(T);
  await one(`SELECT billing_start_trial('premium') AS s`);
});
check("open: trialing", (await sub(T)).status === "trialing");
// A trial user when payments close again: the trial runs, nothing new is bought.
await setSwitch(false);
check(
  "trial user, closed: the trial keeps running with its features",
  (await sub(T)).status === "trialing" &&
    (await srv(`SELECT billing_household_has($1, 'pantry') AS p`, [H4])).p === true,
);
await expectClosed("EXPLOIT trial user, closed: paying for the trial's plan", () =>
  srv(`SELECT billing_create_payment($1, 'plan', 'premium', 'monthly', '[]'::jsonb) AS p`, [T]),
);
await expectClosed("EXPLOIT trial user, closed: add-ons", () =>
  srv(
    `SELECT billing_create_payment($1, 'addons', NULL, NULL,
            '[{"addonId":"extra_kasambahay","quantity":1}]'::jsonb) AS p`,
    [T],
  ),
);
// A page opened while open and paid after closing still applies. (Without the
// fix the attack above left a pending payment; clear it.)
await svc(`DELETE FROM billing_payments WHERE manager_id = $1 AND status = 'pending'`, [T]);
await setSwitch(true);
const opened = (
  await srv(`SELECT billing_create_payment($1, 'plan', 'premium', 'monthly', '[]'::jsonb) AS p`, [
    T,
  ])
).p;
await svc(`SELECT billing_attach_invoice($1, 'inv_late', 'https://x', now() + interval '1 day')`, [
  opened.id,
]);
await setSwitch(false);
check(
  "opened while open, paid after closing: applied (the money was taken)",
  (
    await srv(`SELECT billing_apply_invoice($1::jsonb) AS o`, [
      JSON.stringify({
        id: "inv_late",
        status: "PAID",
        amount: opened.amount / 100,
        paid_amount: opened.amount / 100,
        currency: "PHP",
      }),
    ])
  ).o === "applied" && (await sub(T)).status === "active",
);
// Free changes still work while closed.
await as(T);
await expectOk("closed: cancelling still works", () => q(`SELECT billing_cancel_plan()`));
await expectOk("closed: and taking it back", () => q(`SELECT billing_resume_plan()`));
// The Business Console's complimentary change works while closed.
await svc(`DELETE FROM billing_subscriptions WHERE manager_id = $1`, [P]);
await expectOk("closed: support grants a plan from the console (server key)", () =>
  srv(`SELECT staff_billing_set_plan($1, $2, 'premium', 'monthly', '[]'::jsonb)`, [STAFF, P]),
);
check(
  "closed: the granted plan is live",
  (await sub(P)).planId === "premium" && (await sub(P)).status === "active",
  await sub(P),
);
await as(P);
await expectError(
  "a manager can't call the console's function",
  () => q(`SELECT staff_billing_set_plan($1, $1, 'premium', 'monthly', '[]'::jsonb)`, [P]),
  /permission denied/,
);

// ====================================================================================
// M5. Only a genuine next occurrence of a repeating task skips the pause.
// ====================================================================================
section = "M5";
await setSwitch(false);
const A = "20000000-0000-0000-0000-0000000000a1"; // HK2, the usual helper
const B = "20000000-0000-0000-0000-0000000000b1"; // HK2, another helper
const X = "20000000-0000-0000-0000-0000000000c1"; // HK1 (kept active)
const C = "20000000-0000-0000-0000-0000000000e1"; // HK2, on approved leave today
const MAY = "20000000-0000-0000-0000-0000000000d1"; // H2 (Joy's, another household)
const R1 = "30000000-0000-0000-0000-000000000001"; // HK2 daily, A
const R2 = "30000000-0000-0000-0000-000000000002"; // HK2 daily, first day A, then handed to B
const R2b = "30000000-0000-0000-0000-000000000003";
const R3 = "30000000-0000-0000-0000-000000000004"; // HK2 daily, stopped
const R4 = "30000000-0000-0000-0000-000000000005"; // HK2 daily, C (on leave today)
const ONE = "30000000-0000-0000-0000-000000000006"; // HK2 one-off
const ONE2 = "30000000-0000-0000-0000-000000000009"; // HK2, repeat set by an edit, in no series
const SX = "30000000-0000-0000-0000-000000000007"; // H2's daily series
const RK1 = "30000000-0000-0000-0000-000000000008"; // HK1 daily, X

// Premium while setting up: both households and the staff fit.
await setSub("premium", "now() + interval '20 days'", { who: K });
await setSub("premium", "now() + interval '20 days'", { who: P });
await svc(`INSERT INTO helper_profiles (id, household_id, name, station, monthly_rate, payday_interval, status, created_at) VALUES
  ('${X}', '${HK1}', 'Lorna', 'Cook', 8000, 'monthly', 'ACTIVE', '2026-02-01'),
  ('${A}', '${HK2}', 'Marites', 'Yaya', 8000, 'monthly', 'ACTIVE', '2026-07-01'),
  ('${B}', '${HK2}', 'Nena', 'Laundry', 8000, 'monthly', 'ACTIVE', '2026-07-02'),
  ('${C}', '${HK2}', 'Rosa', 'Cook', 8000, 'monthly', 'ACTIVE', '2026-07-04'),
  ('${MAY}', '${H2}', 'May', 'House', 8000, 'monthly', 'ACTIVE', '2026-07-03')`);
// Manila days: today, and the days before.
const days = (
  await srv(`SELECT jsonb_build_object(
    'today', (now() AT TIME ZONE 'Asia/Manila')::date,
    'd1', (now() AT TIME ZONE 'Asia/Manila')::date - 1,
    'd2', (now() AT TIME ZONE 'Asia/Manila')::date - 2,
    'd3', (now() AT TIME ZONE 'Asia/Manila')::date - 3,
    'tomorrow', (now() AT TIME ZONE 'Asia/Manila')::date + 1,
    'after', (now() AT TIME ZONE 'Asia/Manila')::date + 2) AS d`)
).d;
const atDay = (day, hm = "08:00") => `${day}T${hm}:00+08:00`;
await svc(`INSERT INTO tickets (id, household_id, title, helper_id, scheduled_start, recurrence, routine_id, created_by) VALUES
  ('${R1}', '${HK2}', 'Sweep the porch', '${A}', '${atDay(days.d2)}', '{daily}', '${R1}', '${K}'),
  ('${R2}', '${HK2}', 'Water the plants', '${A}', '${atDay(days.d3, "09:00")}', '{daily}', '${R2}', '${K}'),
  ('${R2b}', '${HK2}', 'Water the plants', '${B}', '${atDay(days.d2, "09:00")}', '{daily}', '${R2}', '${K}'),
  ('${R3}', '${HK2}', 'Polish shoes', '${A}', '${atDay(days.d2, "10:00")}', '{daily}', '${R3}', '${K}'),
  ('${R4}', '${HK2}', 'Feed the dog', '${C}', '${atDay(days.d2, "07:00")}', '{daily}', '${R4}', '${K}'),
  ('${ONE}', '${HK2}', 'Fix the gate', '${A}', '${atDay(days.d1, "11:00")}', NULL, NULL, '${K}'),
  ('${SX}', '${H2}', 'Joy''s chore', '${MAY}', '${atDay(days.d2)}', '{daily}', '${SX}', '${P}'),
  ('${RK1}', '${HK1}', 'Cook rice', '${X}', '${atDay(days.d2, "06:00")}', '{daily}', '${RK1}', '${K}')`);
await svc(`UPDATE tickets SET recurrence = NULL WHERE routine_id = $1`, [R3]); // stopped
// The web's edit can set a repeat on a one-off; it gets no routine_id (no series).
await svc(`INSERT INTO tickets (id, household_id, title, helper_id, scheduled_start, created_by)
  VALUES ('${ONE2}', '${HK2}', 'Wash the car', '${A}', '${atDay(days.d1, "15:00")}', '${K}')`);
await svc(`UPDATE tickets SET recurrence = '{daily}' WHERE id = $1`, [ONE2]);
await svc(
  `INSERT INTO leave_requests (helper_id, start_date, end_date, status) VALUES ($1, $2, $2, 'approved')`,
  [C, days.today],
);

// Lapse past grace: restricted is Free, one household. HK2 (newer) is paused.
await setSub("premium", "now() - interval '30 days'", { who: K });
check(
  "restricted: the newer household is paused",
  (await srv(`SELECT billing_household_paused($1) AS p`, [HK2])).p === true &&
    (await srv(`SELECT billing_household_paused($1) AS p`, [HK1])).p === false,
);
const insertTask = (
  household,
  {
    id = null,
    helper = null,
    routine = null,
    day = days.today,
    hm = "13:00",
    recurrence = null,
  } = {},
) =>
  svc(
    `INSERT INTO tickets (id, household_id, title, helper_id, scheduled_start, routine_id, recurrence, created_by)
     VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, 'Anything I like', $3, $4, $5, $6, $7)`,
    [id, household, helper, atDay(day, hm), routine, recurrence, K],
  );
const PAUSED = /household is paused/;

// What's already set up keeps coming, as the spawn makes it.
const spawned = Number(
  (await srv(`SELECT spawn_routine_tasks_for($1, $2) AS n`, [HK2, days.today])).n,
);
check("paused: the spawn still makes today's tasks for every live series", spawned === 3, spawned);
const today = await svc(
  `SELECT routine_id, helper_id FROM tickets WHERE household_id = $1 AND occurrence_date = $2 ORDER BY routine_id`,
  [HK2, days.today],
);
check(
  "paused: each goes to the series' helper: R1 to A, R2 to B (handed over), R4 Unassigned (C on leave)",
  JSON.stringify(today) ===
    JSON.stringify([
      { routine_id: R1, helper_id: A },
      { routine_id: R2, helper_id: B },
      { routine_id: R4, helper_id: null },
    ]),
  today,
);
check(
  "paused: asking again makes nothing twice",
  Number((await srv(`SELECT spawn_routine_tasks_for($1, $2) AS n`, [HK2, days.today])).n) === 0,
);
check(
  "paused: and tomorrow's come too",
  Number((await srv(`SELECT spawn_routine_tasks_for($1, $2) AS n`, [HK2, days.tomorrow])).n) === 3,
);
await expectError(
  "EXPLOIT paused: a task with a made-up routine_id",
  () => insertTask(HK2, { routine: "made-up-routine" }),
  PAUSED,
);
await expectError(
  "EXPLOIT paused: a made-up routine_id that looks like a uuid",
  () => insertTask(HK2, { routine: "30000000-0000-0000-0000-0000000000ff" }),
  PAUSED,
);
await expectError(
  "EXPLOIT paused: another household's ticket id (a live series there)",
  () => insertTask(HK2, { routine: SX }),
  PAUSED,
);
await expectError(
  "EXPLOIT paused: a one-off ticket's id from this household",
  () => insertTask(HK2, { routine: ONE }),
  PAUSED,
);
await expectError(
  "paused: its own id (a new repeating task) is new",
  () =>
    insertTask(HK2, {
      id: "30000000-0000-0000-0000-0000000000aa",
      routine: "30000000-0000-0000-0000-0000000000aa",
      recurrence: "{daily}",
    }),
  PAUSED,
);
await expectError(
  "EXPLOIT paused: a real routine, but given to a different helper",
  () => insertTask(HK2, { routine: R1, helper: B, day: days.after }),
  PAUSED,
);
await expectError(
  "EXPLOIT paused: a real routine handed to B, given back to its first helper A",
  () => insertTask(HK2, { routine: R2, helper: A, day: days.after }),
  PAUSED,
);
await expectError(
  "EXPLOIT paused: a real routine, back-filled before its newest day",
  () => insertTask(HK2, { routine: R1, helper: A, day: days.d3 }),
  PAUSED,
);
await expectError(
  "EXPLOIT paused: a routine whose repeat was stopped",
  () => insertTask(HK2, { routine: R3, day: days.after }),
  PAUSED,
);
// Turning an existing task into a routine is setting one up.
await expectError(
  "EXPLOIT paused: an existing one-off made into a daily routine by an update",
  () =>
    svc(`UPDATE tickets SET routine_id = id::text, recurrence = '{daily}' WHERE id = $1`, [ONE]),
  PAUSED,
);
await expectError(
  "EXPLOIT paused: a stopped routine restarted by an update",
  () => svc(`UPDATE tickets SET recurrence = '{daily}' WHERE id = $1`, [R3]),
  PAUSED,
);
await expectError(
  "EXPLOIT paused: a task moved into another series by an update",
  () => svc(`UPDATE tickets SET routine_id = $1 WHERE id = $2`, [R1, ONE2]),
  PAUSED,
);

await expectError(
  "paused: a second task for the same series and day is refused",
  () => insertTask(HK2, { routine: R1, helper: A, day: days.tomorrow }),
  /duplicate|unique|household is paused/,
);
// Known residual (documented): the next day of a live series, for its usual
// helper, typed in by hand, is indistinguishable from the spawn's own insert.
// One per series and day (the unique index), what the routine makes anyway.
await expectOk("residual: a hand-made next occurrence for the usual helper goes in", () =>
  insertTask(HK2, { routine: R4, helper: C, day: days.after }),
);
// Editing what's there stays allowed.
await expectOk("paused: changing a routine's days", () =>
  svc(`UPDATE tickets SET recurrence = '{Mon,Wed}' WHERE routine_id = $1`, [R1]),
);
await expectOk("paused: stopping a routine", () =>
  svc(`UPDATE tickets SET recurrence = NULL WHERE routine_id = $1`, [R1]),
);
await expectOk("paused: editing a task's title", () =>
  svc(`UPDATE tickets SET title = 'Fix the side gate' WHERE id = $1`, [ONE]),
);
await expectOk("paused: taking a task off someone", () =>
  svc(`UPDATE tickets SET helper_id = NULL WHERE id = $1`, [ONE]),
);
await expectError(
  "paused: an ordinary new task is still refused",
  () => insertTask(HK2, {}),
  PAUSED,
);

// Active households: unchanged.
await expectOk("active: an ordinary task", () => insertTask(HK1, { helper: X }));
await expectOk("active: a new repeating task (its own id)", () =>
  insertTask(HK1, {
    id: "30000000-0000-0000-0000-0000000000bb",
    routine: "30000000-0000-0000-0000-0000000000bb",
    recurrence: "{daily}",
    helper: X,
  }),
);
await expectOk("active: the spawn there", async () => {
  const n = Number((await srv(`SELECT spawn_routine_tasks_for($1, $2) AS n`, [HK1, days.today])).n);
  if (n !== 1) throw new Error(`made ${n}`);
});
await expectOk("active: a task with any routine_id goes through the normal check", () =>
  insertTask(HK1, { routine: "made-up-routine-active", helper: X }),
);
await expectOk("active: making a one-off repeat by an update", () =>
  svc(
    `UPDATE tickets SET routine_id = id::text, recurrence = '{daily}'
      WHERE household_id = $1 AND routine_id IS NULL AND title = 'Anything I like'`,
    [HK1],
  ),
);
await expectOk("another household (active): its own series", () =>
  insertTask(H2, { routine: SX, helper: MAY, day: days.tomorrow }),
);

const report = (k) => `${k}: ${passed[k]} ok, ${failed[k]} failed`;
console.log(`\n${report("M1")}\n${report("M2")}\n${report("M5")}`);
if (failed.M1 + failed.M2 + failed.M5) {
  process.exit(1);
}
console.log("\nall passed");
