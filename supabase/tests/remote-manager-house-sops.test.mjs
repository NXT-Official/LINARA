// Runs fix-remote-manager-house-sops.sql against a real Postgres (PGlite),
// twice: on the live policy chain as it is before
// fix-member-writes-appointments-utos.sql (house_sops_isolation FOR ALL) and
// after it (per-command manager policies). A remote manager's login tries to
// add, rewrite and delete house standards; she must still read them, and the
// main and co-manager's saves (insertHouseSopFn's insert) and the members'
// reads (the Android app embeds house_sops in its ticket select) must not
// change. Another household's manager and anon get nothing.
//
//   node supabase/tests/remote-manager-house-sops.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/remote-manager-house-sops.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-remote-manager-house-sops.sql`;
let failures = 0;

const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
  );
};

const H1 = "10000000-0000-0000-0000-000000000001";
const H3 = "10000000-0000-0000-0000-000000000003";
const BEN = "00000000-0000-0000-0000-00000000000a"; // main manager of H1
const ANA = "00000000-0000-0000-0000-00000000000b"; // co-manager of H1
const TITO = "00000000-0000-0000-0000-00000000000c"; // remote manager of H1
const ROSA = "00000000-0000-0000-0000-00000000000d"; // member of H1
const JOY = "00000000-0000-0000-0000-00000000000f"; // main manager of H3
const S1 = "40000000-0000-0000-0000-000000000001";
const S3 = "40000000-0000-0000-0000-000000000003";

async function chain(withMemberWrites) {
  const db = new PGlite();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const as = async (uid) => {
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
    await db.exec(uid ? "SET ROLE authenticated" : "SET ROLE anon");
  };
  const owner = async (sql, params) => {
    await db.exec("RESET ROLE");
    return q(sql, params);
  };
  const write = async (sql, params) => {
    try {
      return { n: (await q(`${sql} RETURNING 1`, params)).length };
    } catch (e) {
      return { error: e.message };
    }
  };
  await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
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
                        ADD COLUMN notes TEXT, ADD COLUMN actual_end TIMESTAMPTZ,
                        ADD COLUMN photo_evidence_url TEXT, ADD COLUMN reschedule_notice JSONB,
                        ADD COLUMN cancelled_at TIMESTAMPTZ, ADD COLUMN cancelled_by UUID,
                        ADD COLUMN cancelled_by_name TEXT, ADD COLUMN appointment_id TEXT,
                        ADD COLUMN appointment_title TEXT, ADD COLUMN lead_minutes INT,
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
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), household_id UUID NOT NULL, name TEXT NOT NULL);
    CREATE TABLE public.grocery_items (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(), household_id UUID NOT NULL, name TEXT NOT NULL);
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
    GRANT USAGE ON SCHEMA public TO anon;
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
    "add-appointment-atomic-writes.sql",
    ...(withMemberWrites ? ["fix-member-writes-appointments-utos.sql"] : []),
  ]) {
    await db.exec("RESET ROLE");
    await db.exec(readFileSync(`${REPO}/${file}`, "utf8").split("-- @schedule")[0]);
  }
  await db.exec("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon");

  await owner(
    `INSERT INTO auth.users VALUES ('${BEN}'), ('${ANA}'), ('${TITO}'), ('${ROSA}'), ('${JOY}')`,
  );
  await owner(
    `INSERT INTO households (id, name) VALUES ('${H1}', 'Main House'), ('${H3}', 'Cruz')`,
  );
  await owner(`INSERT INTO user_profiles VALUES
    ('${BEN}', '${H1}', 'Ben', 'primary_manager', now()), ('${ANA}', '${H1}', 'Ana', 'co_manager', now()),
    ('${TITO}', '${H1}', 'Tito', 'remote_admin', now()), ('${ROSA}', '${H1}', 'Rosa', 'helper', now()),
    ('${JOY}', '${H3}', 'Joy', 'primary_manager', now())`);
  await owner(`INSERT INTO household_managers (household_id, user_id, role) VALUES
    ('${H1}', '${BEN}', 'primary_manager'), ('${H1}', '${ANA}', 'co_manager'),
    ('${H1}', '${TITO}', 'remote_admin'), ('${H3}', '${JOY}', 'primary_manager') ON CONFLICT DO NOTHING`);
  await owner(`INSERT INTO helper_profiles (user_id, household_id, name, station, monthly_rate, payday_interval, status)
    VALUES ('${ROSA}', '${H1}', 'Rosa', 'Driver', 9000, 'semi_monthly', 'ACTIVE')`);
  await owner(`INSERT INTO house_sops (id, household_id, title, description) VALUES
    ('${S1}', '${H1}', 'Laundry', 'Whites separately'), ('${S3}', '${H3}', 'Garden', 'Water at 6')`);

  const label = withMemberWrites
    ? "after fix-member-writes-appointments-utos.sql"
    : "before fix-member-writes-appointments-utos.sql";
  const INSERT_WEB = `INSERT INTO house_sops (household_id, title, description, steps, tools_required, safety_protocol)
    VALUES ($1, $2, 'Hot water', ARRAY['Scrape','Wash'], ARRAY['Sponge'], 'Gloves')`;

  // Before the file: the gap.
  await as(TITO);
  let r = await write(INSERT_WEB, [H1, "MT remote"]);
  check(`${label}: before, the remote manager adds a standard (the gap)`, r.n === 1, r);
  r = await write(`UPDATE house_sops SET description = 'x' WHERE id = $1`, [S1]);
  check(`${label}: before, she rewrites one`, r.n === 1, r);
  await owner(`UPDATE house_sops SET description = 'Whites separately' WHERE id = $1`, [S1]);
  await owner(`DELETE FROM house_sops WHERE title LIKE 'MT %'`);

  const permissiveBefore = await owner(
    `SELECT policyname, cmd, qual, with_check FROM pg_policies
      WHERE tablename = 'house_sops' AND permissive = 'PERMISSIVE' ORDER BY 1`,
  );
  await db.exec("RESET ROLE");
  await db.exec(readFileSync(MIGRATION, "utf8"));
  await db.exec(readFileSync(MIGRATION, "utf8"));
  check(
    `${label}: applied twice; the permissive policies are untouched`,
    JSON.stringify(
      await owner(
        `SELECT policyname, cmd, qual, with_check FROM pg_policies
          WHERE tablename = 'house_sops' AND permissive = 'PERMISSIVE' ORDER BY 1`,
      ),
    ) === JSON.stringify(permissiveBefore),
  );

  // The remote manager: reads, never writes.
  await as(TITO);
  check(
    `${label}: remote manager still reads her household's standards`,
    (await q(`SELECT id FROM house_sops`)).length === 1,
  );
  r = await write(INSERT_WEB, [H1, "MT remote"]);
  check(`${label}: remote manager can't add one`, /row-level security/.test(r.error ?? ""), r);
  r = await write(`UPDATE house_sops SET description = 'Skip the whites' WHERE id = $1`, [S1]);
  check(`${label}: nor rewrite one`, r.n === 0, r);
  r = await write(`DELETE FROM house_sops WHERE id = $1`, [S1]);
  check(`${label}: nor delete one`, r.n === 0, r);
  check(
    `${label}: the standard is as it was`,
    (await owner(`SELECT description FROM house_sops WHERE id = $1`, [S1]))[0].description ===
      "Whites separately",
  );

  // Main and co-manager: insertHouseSopFn, and direct edits, as before.
  for (const [who, uid] of [
    ["main manager", BEN],
    ["co-manager", ANA],
  ]) {
    await as(uid);
    r = await write(INSERT_WEB, [H1, `MT ${who}`]);
    check(`${label}: ${who} saves a standard (insertHouseSopFn)`, r.n === 1, r);
    r = await write(`UPDATE house_sops SET title = title || '!' WHERE title = $1`, [`MT ${who}`]);
    check(`${label}: ${who} edits it`, r.n === 1, r);
    r = await write(`DELETE FROM house_sops WHERE title = $1`, [`MT ${who}!`]);
    check(`${label}: ${who} deletes it`, r.n === 1, r);
  }

  // The member: reads (the app's ticket embed). Her writes are whatever the
  // chain gives (fix-member-writes-appointments-utos.sql closes them).
  await as(ROSA);
  check(
    `${label}: member still reads the standards`,
    (await q(`SELECT id FROM house_sops`)).length === 1,
  );
  if (withMemberWrites) {
    r = await write(INSERT_WEB, [H1, "MT member"]);
    check(`${label}: member still can't add one`, /row-level security/.test(r.error ?? ""), r);
  }

  // Another household, anon.
  await as(JOY);
  r = await write(`UPDATE house_sops SET title = 'x' WHERE id = $1`, [S1]);
  check(`${label}: another household's manager changes nothing`, r.n === 0, r);
  check(
    `${label}: but writes her own`,
    (await write(`UPDATE house_sops SET title = 'Garden!' WHERE id = $1`, [S3])).n === 1,
  );
  await as(null);
  r = await write(INSERT_WEB, [H1, "MT anon"]);
  check(
    `${label}: anon can't`,
    /row-level security|permission denied/.test(r.error ?? "") || r.n === 0,
    r,
  );
  await db.close();
}

await chain(false);
await chain(true);

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
