// The stale-tab fix (src/lib/household-scope.server.ts) relies on the database
// for one thing: an insert that names the household the screen showed is
// refused, atomically, when the account has switched to another household in
// the meantime (the few milliseconds between the server's household check and
// its insert). Runs the live policy chain in PGlite, acting as the API's
// authenticated role: Ben's screen shows Main House (H1); his phone switches
// the account to Beach House (H2); then the stale screen's inserts arrive,
// each naming H1. Every one must be refused, and the same insert naming H2
// must go through (so the refusal is about the household, not the insert).
//
//   node supabase/tests/stale-household-writes.test.mjs
//   STALE_WRITES_BREAK=pantry_items node supabase/tests/stale-household-writes.test.mjs
//     (opens that table's policy, to watch the test fail)
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const BREAK = process.env.STALE_WRITES_BREAK ?? "";
const db = new PGlite();
let failures = 0;

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
  );
};
const as = async (uid) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec("SET ROLE authenticated");
};
const owner = async (sql, params) => {
  await db.exec("RESET ROLE");
  return q(sql, params);
};
/** The insert's outcome: the household the row landed in, or the error. */
const attempt = async (sql, params) => {
  try {
    const row = await one(`${sql} RETURNING household_id`, params);
    return { landed: row?.household_id ?? null };
  } catch (e) {
    return { error: e.message };
  }
};
const RLS = /row-level security/;

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
// The live columns these files read, the tables fix-household-rls-recursion.sql
// re-points, and RLS on as live (as member-writes-appointments-utos.test.mjs).
await db.exec(`
  ALTER TABLE user_profiles ALTER COLUMN household_id DROP NOT NULL;
  ALTER TABLE vales ADD COLUMN approved_by UUID, ADD COLUMN reason TEXT;
  ALTER TABLE households ADD COLUMN board_closed BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN petty_cash_budget NUMERIC(10,2) NOT NULL DEFAULT 1500;
  ALTER TABLE helper_profiles ADD COLUMN employment TEXT, ADD COLUMN break_start TIME,
                              ADD COLUMN break_end TIME, ADD COLUMN started_on DATE;
  ALTER TABLE rest_off_requests ADD COLUMN start_time TIME, ADD COLUMN end_time TIME;
  CREATE FUNCTION public.household_today() RETURNS DATE LANGUAGE sql STABLE AS
  $$ SELECT '2026-10-02'::date $$;
  GRANT EXECUTE ON FUNCTION public.household_today() TO authenticated;
  ALTER TABLE tickets ADD COLUMN suggested BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN is_after_hours BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN notes TEXT,
                      ADD COLUMN actual_end TIMESTAMPTZ,
                      ADD COLUMN photo_evidence_url TEXT,
                      ADD COLUMN reschedule_notice JSONB,
                      ADD COLUMN cancelled_at TIMESTAMPTZ,
                      ADD COLUMN cancelled_by UUID,
                      ADD COLUMN cancelled_by_name TEXT,
                      ADD COLUMN appointment_id TEXT,
                      ADD COLUMN appointment_title TEXT,
                      ADD COLUMN lead_minutes INT,
                      ALTER COLUMN helper_id DROP NOT NULL;
  ALTER TABLE quick_utos ADD COLUMN sender_name TEXT NOT NULL DEFAULT 'Ben',
                         ADD COLUMN ack_state TEXT NOT NULL DEFAULT 'sent',
                         ADD COLUMN after_hours BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN waiting BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE appointments ADD COLUMN scheduled_time TIMESTAMPTZ NOT NULL DEFAULT now(),
                           ADD COLUMN recipe_type TEXT;
  CREATE TABLE public.house_sops (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), household_id UUID NOT NULL,
    title TEXT NOT NULL, description TEXT NOT NULL, standard_image_url TEXT,
    steps TEXT[] NOT NULL DEFAULT '{}', tools_required TEXT[] NOT NULL DEFAULT '{}',
    safety_protocol TEXT);
  CREATE TABLE public.pantry_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), household_id UUID NOT NULL, name TEXT NOT NULL,
    qty NUMERIC(6,2) NOT NULL DEFAULT 0);
  CREATE TABLE public.grocery_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), household_id UUID NOT NULL, name TEXT NOT NULL,
    qty NUMERIC(6,2) NOT NULL DEFAULT 1, unit TEXT NOT NULL DEFAULT 'pcs',
    bought BOOLEAN NOT NULL DEFAULT false);
  CREATE TABLE public.invite_flags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(), invite_id UUID NOT NULL, field TEXT NOT NULL, note TEXT);
  ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
  ALTER TABLE quick_utos ENABLE ROW LEVEL SECURITY;
  ALTER TABLE house_sops ENABLE ROW LEVEL SECURITY;
  ALTER TABLE pantry_items ENABLE ROW LEVEL SECURITY;
  ALTER TABLE grocery_items ENABLE ROW LEVEL SECURITY;
  ALTER TABLE invite_flags ENABLE ROW LEVEL SECURITY;
  ALTER TABLE payout_attempts ENABLE ROW LEVEL SECURITY;
  ALTER TABLE vales ENABLE ROW LEVEL SECURITY;
  ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
  CREATE POLICY payout_attempts_isolation ON payout_attempts FOR ALL USING (
    EXISTS (SELECT 1 FROM payslips p JOIN helper_profiles hp ON hp.id = p.helper_id
            WHERE p.id = payout_attempts.payslip_id AND hp.household_id = public.current_household_id()));
  CREATE POLICY user_profiles_self_read ON user_profiles FOR SELECT USING (id = auth.uid());
  CREATE POLICY tickets_own_read ON tickets FOR SELECT USING (
    EXISTS (SELECT 1 FROM helper_profiles hp WHERE hp.id = tickets.helper_id AND hp.user_id = auth.uid()));
  CREATE FUNCTION public.ticket_ledger_source(p_helper_id UUID, p_at TIMESTAMPTZ, p_after_hours BOOLEAN, p_emergency BOOLEAN)
  RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT NULL::text $$;
  CREATE TABLE account_deletion_requests_placeholder ();
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
`);
for (const file of [
  "fix-household-rls-recursion.sql",
  "fix-helper-write-access.sql",
  "add-leave.sql",
  "add-account-deletion.sql",
  "add-household-managers.sql",
  "add-helper-task-edit.sql",
  "add-teams-and-labels.sql",
  "add-shared-staff-and-places.sql",
  "fix-label-policy-recursion.sql",
  "fix-helper-coworker-reads.sql",
]) {
  await db.exec("RESET ROLE");
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8").split("-- @schedule")[0]);
}
console.log("live policy chain applied");

if (BREAK) {
  // Deliberately broken: anyone may write that table. The test must fail.
  await db.exec("RESET ROLE");
  const policies = await q(`SELECT policyname FROM pg_policies WHERE tablename = $1`, [BREAK]);
  for (const { policyname } of policies) {
    await db.exec(`DROP POLICY "${policyname}" ON public.${BREAK}`);
  }
  await db.exec(`CREATE POLICY broken ON public.${BREAK} FOR ALL USING (true) WITH CHECK (true)`);
  console.log(`BROKEN on purpose: ${BREAK} now lets any write through`);
}

const H1 = "10000000-0000-0000-0000-000000000001"; // Main House: what the stale screen shows
const H2 = "10000000-0000-0000-0000-000000000002"; // Beach House: where the phone moved the account
const BEN = "00000000-0000-0000-0000-00000000000a"; // primary manager of both
const ROSA = "00000000-0000-0000-0000-00000000000d"; // member employed by H1, also works in H2
const HP_ROSA = "20000000-0000-0000-0000-000000000001";

await owner(`INSERT INTO auth.users VALUES ('${BEN}'), ('${ROSA}')`);
await owner(
  `INSERT INTO households (id, name) VALUES ('${H1}', 'Main House'), ('${H2}', 'Beach House')`,
);
await owner(`INSERT INTO user_profiles VALUES
  ('${BEN}', '${H1}', 'Ben', 'primary_manager', now()), ('${ROSA}', '${H1}', 'Rosa', 'helper', now())`);
await owner(`INSERT INTO household_managers (household_id, user_id, role) VALUES
  ('${H1}', '${BEN}', 'primary_manager'), ('${H2}', '${BEN}', 'primary_manager')
  ON CONFLICT DO NOTHING`);
await owner(`INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status)
  VALUES ('${HP_ROSA}', '${ROSA}', '${H1}', 'Rosa', 'Driver', 9000, 'semi_monthly', 'ACTIVE')`);
await owner(
  `INSERT INTO helper_households (helper_id, household_id) VALUES ('${HP_ROSA}', '${H2}')`,
);

// The stale screen loaded H1. Then the phone switches the account to H2.
await as(BEN);
check(
  "the screen loaded Main House",
  (await one(`SELECT public.current_household_id() AS h`)).h === H1,
);
await q(`SELECT * FROM switch_household($1)`, [H2]);
check(
  "the phone moved the account to Beach House",
  (await one(`SELECT public.current_household_id() AS h`)).h === H2,
);

/** Each insert the server functions make, naming a household. */
const INSERTS = [
  [
    "tickets (an unassigned task)",
    (hh) =>
      attempt(
        `INSERT INTO tickets (household_id, title, helper_id, created_by) VALUES ($1, $2, NULL, $3)`,
        [hh, "MT stale task", BEN],
      ),
  ],
  [
    "tickets (a task for Rosa, who works in both)",
    (hh) =>
      attempt(
        `INSERT INTO tickets (household_id, title, helper_id, created_by) VALUES ($1, $2, $3, $4)`,
        [hh, "MT stale task for Rosa", HP_ROSA, BEN],
      ),
  ],
  [
    "pantry_items",
    (hh) =>
      attempt(`INSERT INTO pantry_items (household_id, name) VALUES ($1, $2)`, [
        hh,
        "MT stale write",
      ]),
  ],
  [
    "grocery_items",
    (hh) =>
      attempt(`INSERT INTO grocery_items (household_id, name) VALUES ($1, $2)`, [
        hh,
        "MT stale item",
      ]),
  ],
  [
    "quick_utos (to Rosa, who works in both)",
    (hh) =>
      attempt(
        `INSERT INTO quick_utos (household_id, recipient_id, sender_name, content) VALUES ($1, $2, 'Ben', $3)`,
        [hh, HP_ROSA, "MT stale request"],
      ),
  ],
  [
    "helper_profiles (a member invite)",
    (hh) =>
      attempt(
        `INSERT INTO helper_profiles (household_id, name, station, monthly_rate, payday_interval, invite_code, status)
         VALUES ($1, 'MT Joy', 'Yaya', 7000, 'monthly', $2, 'PENDING_CLAIM')`,
        [hh, hh === H1 ? "MTSTL1" : "MTSTL2"],
      ),
  ],
];

const run = async (chain) => {
  for (const [label, insert] of INSERTS) {
    await as(BEN);
    const stale = await insert(H1);
    check(
      `${chain}: ${label} naming the stale household (H1) is refused`,
      !!stale.error && RLS.test(stale.error),
      stale,
    );
    const current = await insert(H2);
    check(
      `${chain}: ${label} naming the current household (H2) goes in there`,
      current.landed === H2,
      current,
    );
  }
  const strays = await owner(
    `SELECT 'tickets' AS t FROM tickets WHERE household_id = $1 AND title LIKE 'MT %'
     UNION ALL SELECT 'pantry_items' FROM pantry_items WHERE household_id = $1
     UNION ALL SELECT 'grocery_items' FROM grocery_items WHERE household_id = $1
     UNION ALL SELECT 'quick_utos' FROM quick_utos WHERE household_id = $1
     UNION ALL SELECT 'helper_profiles' FROM helper_profiles WHERE household_id = $1 AND name LIKE 'MT %'`,
    [H1],
  );
  check(`${chain}: nothing landed in Main House`, strays.length === 0, strays);
  await owner(`DELETE FROM tickets WHERE title LIKE 'MT %'`);
  await owner(`DELETE FROM pantry_items`);
  await owner(`DELETE FROM grocery_items`);
  await owner(`DELETE FROM quick_utos`);
  await owner(`DELETE FROM helper_profiles WHERE name LIKE 'MT %'`);
};

await run("live chain");

// The quick-request write rules from fix-member-writes-appointments-utos.sql
// (built 2026-12-02) replace quick_utos' FOR ALL policy: the same must hold.
await db.exec("RESET ROLE");
await db.exec(
  readFileSync(`${REPO}/fix-member-writes-appointments-utos.sql`, "utf8").split("-- @schedule")[0],
);
if (BREAK) {
  // The file re-creates its own policies; break the table again.
  const policies = await q(`SELECT policyname FROM pg_policies WHERE tablename = $1`, [BREAK]);
  for (const { policyname } of policies)
    await db.exec(`DROP POLICY "${policyname}" ON public.${BREAK}`);
  await db.exec(`CREATE POLICY broken ON public.${BREAK} FOR ALL USING (true) WITH CHECK (true)`);
}
await run("with the member-write rules");

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
