// Runs fix-quick-utos-household-check.sql against a real Postgres (PGlite), on
// the live policy chain plus fix-member-writes-appointments-utos.sql, acting as
// the API's roles. A manager tries to file a quick request under a household
// she is not in (insert naming it, NULL, or an UPDATE moving one there); the
// web's two insert shapes (household named, and an older build leaving it to
// the column default), the home household's acks and "Start new day" on rows
// another house sent or rows from before the column, the member's Sige /
// Tapos na, a shared house's requests and the remote manager's emergency one
// must all keep working.
//
//   node supabase/tests/quick-utos-household-check.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/quick-utos-household-check.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-quick-utos-household-check.sql`;
const db = new PGlite();
let failures = 0;

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
  );
};
const as = async (uid) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.exec(uid ? "SET ROLE authenticated" : "SET ROLE anon");
};
const owner = async (sql, params) => {
  await db.exec("RESET ROLE");
  return q(sql, params);
};
/** Rows a statement changed, with the household they ended up in, or the error. */
const write = async (sql, params) => {
  try {
    const rows = await q(`${sql} RETURNING household_id`, params);
    return { n: rows.length, households: rows.map((r) => r.household_id) };
  } catch (e) {
    return { error: e.message };
  }
};
const refused = (r) =>
  r.n === 0 ||
  /row-level security|only be moved into the household|permission denied/.test(r.error ?? "");
const landed = (r, hh) => r.n === 1 && r.households[0] === hh;

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
// The live columns these files read, RLS on as live, and anon's table grants
// as live (06-permissions.sql), as member-writes-appointments-utos.test.mjs.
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
                         ADD COLUMN ack_state TEXT NOT NULL DEFAULT 'sent'
                           CHECK (ack_state IN ('sent', 'seen', 'done')),
                         ADD COLUMN after_hours BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN waiting BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE quick_utos ALTER COLUMN sender_name DROP DEFAULT;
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
  -- On shift unless she is Nena (the remote manager's emergency rule reads this).
  CREATE FUNCTION public.ticket_ledger_source(p_helper_id UUID, p_at TIMESTAMPTZ, p_after_hours BOOLEAN, p_emergency BOOLEAN)
  RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT CASE WHEN p_helper_id = '20000000-0000-0000-0000-000000000003' THEN 'quiet_hours' END $$;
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
  "add-nightly-utos-purge.sql",
]) {
  await db.exec("RESET ROLE");
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8").split("-- @schedule")[0]);
}
await db.exec("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon");

// --- On a database still on the FOR ALL policy, the file refuses to run --------------
{
  let err = null;
  try {
    await db.exec(readFileSync(MIGRATION, "utf8"));
  } catch (e) {
    err = e.message;
  }
  await db.exec("ROLLBACK");
  check(
    "without fix-member-writes-appointments-utos.sql the file refuses to run (and changes nothing)",
    /fix-member-writes-appointments-utos\.sql first/.test(err ?? "") &&
      (await owner(`SELECT 1 FROM pg_trigger WHERE tgname = 'quick_utos_zz_guard_household_move'`))
        .length === 0,
    err,
  );
}
await db.exec("RESET ROLE");
await db.exec(readFileSync(`${REPO}/fix-member-writes-appointments-utos.sql`, "utf8"));

const H1 = "10000000-0000-0000-0000-000000000001"; // Main House
const H2 = "10000000-0000-0000-0000-000000000002"; // Beach House (same family: Ben runs both)
const H3 = "10000000-0000-0000-0000-000000000003"; // another family
const BEN = "00000000-0000-0000-0000-00000000000a"; // main manager of H1 and H2
const ANA = "00000000-0000-0000-0000-00000000000b"; // co-manager of H2 only
const TITO = "00000000-0000-0000-0000-00000000000c"; // remote manager of H2
const LITA = "00000000-0000-0000-0000-00000000000d"; // member employed by H2, shared into H1
const ROSA = "00000000-0000-0000-0000-00000000000e"; // member employed by H1, shared into H2
const NENA = "00000000-0000-0000-0000-000000000010"; // member of H2, off shift
const JOY = "00000000-0000-0000-0000-00000000000f"; // main manager of H3
const HP_LITA = "20000000-0000-0000-0000-000000000001";
const HP_ROSA = "20000000-0000-0000-0000-000000000002";
const HP_NENA = "20000000-0000-0000-0000-000000000003";

await owner(
  `INSERT INTO auth.users VALUES ('${BEN}'), ('${ANA}'), ('${TITO}'), ('${LITA}'), ('${ROSA}'), ('${NENA}'), ('${JOY}')`,
);
await owner(
  `INSERT INTO households (id, name) VALUES ('${H1}', 'Main House'), ('${H2}', 'Beach House'), ('${H3}', 'Cruz')`,
);
await owner(`INSERT INTO user_profiles VALUES
  ('${BEN}', '${H2}', 'Ben', 'primary_manager', now()), ('${ANA}', '${H2}', 'Ana', 'co_manager', now()),
  ('${TITO}', '${H2}', 'Tito', 'remote_admin', now()), ('${LITA}', '${H2}', 'Lita', 'helper', now()),
  ('${ROSA}', '${H1}', 'Rosa', 'helper', now()), ('${NENA}', '${H2}', 'Nena', 'helper', now()),
  ('${JOY}', '${H3}', 'Joy', 'primary_manager', now())`);
await owner(`INSERT INTO household_managers (household_id, user_id, role) VALUES
  ('${H1}', '${BEN}', 'primary_manager'), ('${H2}', '${BEN}', 'primary_manager'),
  ('${H2}', '${ANA}', 'co_manager'), ('${H2}', '${TITO}', 'remote_admin'), ('${H3}', '${JOY}', 'primary_manager')
  ON CONFLICT DO NOTHING`);
await owner(`INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status) VALUES
  ('${HP_LITA}', '${LITA}', '${H2}', 'Lita', 'Cook', 8000, 'semi_monthly', 'ACTIVE'),
  ('${HP_ROSA}', '${ROSA}', '${H1}', 'Rosa', 'Driver', 9000, 'semi_monthly', 'ACTIVE'),
  ('${HP_NENA}', '${NENA}', '${H2}', 'Nena', 'Yaya', 8000, 'semi_monthly', 'ACTIVE')`);
await owner(`INSERT INTO helper_households (helper_id, household_id) VALUES
  ('${HP_LITA}', '${H1}'), ('${HP_ROSA}', '${H2}')`);

const INSERT_NAMED = `INSERT INTO quick_utos (household_id, recipient_id, sender_name, content) VALUES ($1, $2, $3, $4)`;
const INSERT_OLD_WEB = `INSERT INTO quick_utos (recipient_id, sender_name, content, after_hours, emergency, waiting)
                        VALUES ($1, $2, $3, false, false, false)`;
const reset = () => owner(`DELETE FROM quick_utos WHERE content LIKE 'MT %'`);

// --- Before the file: the gap (this is the finding) ----------------------------------
await as(ANA);
let r = await write(INSERT_NAMED, [H1, HP_LITA, "Ana", "MT forged from Main House"]);
check(
  "before: a co-manager of Beach House only files a request under Main House (the gap)",
  landed(r, H1),
  r,
);
await as(BEN);
r = await write(INSERT_NAMED, [H1, HP_LITA, "Ben", "MT stale Main House screen"]);
check("before: a stale Main House screen's request lands in Main House", landed(r, H1), r);
r = await write(
  `INSERT INTO quick_utos (household_id, recipient_id, sender_name, content) VALUES (NULL, $1, 'Ben', 'MT null')`,
  [HP_LITA],
);
check("before: an explicit NULL household goes in", r.n === 1, r);
const moved = (
  await q(`${INSERT_NAMED} RETURNING id`, [H2, HP_LITA, "Ben", "MT Beach House request"])
)[0].id;
r = await write(`UPDATE quick_utos SET household_id = $1 WHERE id = $2`, [H1, moved]);
check("before: an UPDATE moves a Beach House request into Main House", landed(r, H1), r);
await reset();

// --- The file ------------------------------------------------------------------------
const policiesBefore = await owner(
  `SELECT policyname, cmd, permissive, qual, with_check FROM pg_policies
    WHERE tablename = 'quick_utos' AND policyname <> 'quick_utos_manager_insert' ORDER BY 1`,
);
await db.exec("RESET ROLE");
await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log("migration applied twice");
check(
  "every other quick_utos policy is untouched (update, delete, own ack, shared, isolation, remote)",
  JSON.stringify(
    await owner(
      `SELECT policyname, cmd, permissive, qual, with_check FROM pg_policies
        WHERE tablename = 'quick_utos' AND policyname <> 'quick_utos_manager_insert' ORDER BY 1`,
    ),
  ) === JSON.stringify(policiesBefore) && policiesBefore.length === 8,
  policiesBefore.map((p) => p.policyname),
);

// Rows the rest of the test works on.
const Q_FROM_H1 = "50000000-0000-0000-0000-000000000001"; // Main House's request to Lita
const Q_LEGACY = "50000000-0000-0000-0000-000000000002"; // from before the column (NULL)
const Q_H2 = "50000000-0000-0000-0000-000000000003"; // Beach House's own to Lita
await owner(`INSERT INTO quick_utos (id, household_id, recipient_id, sender_name, content) VALUES
  ('${Q_FROM_H1}', '${H1}', '${HP_LITA}', 'Ben', 'MT Sunduin si Lola'),
  ('${Q_LEGACY}', NULL, '${HP_LITA}', 'Ben', 'MT Old one'),
  ('${Q_H2}', '${H2}', '${HP_LITA}', 'Ana', 'MT Pakiluto')`);

// --- The attacks, after ----------------------------------------------------------------
await as(ANA);
r = await write(INSERT_NAMED, [H1, HP_LITA, "Ana", "MT forged from Main House"]);
check("a co-manager of Beach House only can't file a request under Main House", refused(r), r);
r = await write(INSERT_NAMED, [H3, HP_LITA, "Ana", "MT under another family"]);
check("nor under another family's household", refused(r), r);
r = await write(
  `INSERT INTO quick_utos (household_id, recipient_id, sender_name, content) VALUES (NULL, $1, 'Ana', 'MT null')`,
  [HP_LITA],
);
check("nor with an explicit NULL household", refused(r), r);
r = await write(`UPDATE quick_utos SET household_id = $1 WHERE id = $2`, [H1, Q_H2]);
check("nor move Beach House's request into Main House", refused(r), r);
r = await write(`UPDATE quick_utos SET household_id = NULL WHERE id = $1`, [Q_H2]);
check("nor out of any household (NULL)", refused(r), r);
r = await write(`UPDATE quick_utos SET household_id = $1, ack_state = 'seen' WHERE id = $2`, [
  H3,
  Q_FROM_H1,
]);
check("nor move Main House's request elsewhere along with an ack", refused(r), r);
await as(BEN);
r = await write(INSERT_NAMED, [H1, HP_LITA, "Ben", "MT stale Main House screen"]);
check(
  "Ben, switched to Beach House: a stale Main House screen's request is refused (atomic)",
  refused(r),
  r,
);
r = await write(INSERT_NAMED, [H1, HP_ROSA, "Ben", "MT stale, to Rosa"]);
check("the same for Rosa (refused before the file too)", refused(r), r);
check(
  "nothing new landed in Main House",
  (
    await owner(
      `SELECT 1 FROM quick_utos WHERE household_id = $1 AND content LIKE 'MT %' AND id <> $2`,
      [H1, Q_FROM_H1],
    )
  ).length === 0,
);

// --- The web, current and older build ------------------------------------------------
await as(BEN);
r = await write(INSERT_NAMED, [H2, HP_LITA, "Ben", "MT current web, to Lita"]);
check("web (insertUtoFn names its household): Beach House to Lita", landed(r, H2), r);
r = await write(INSERT_OLD_WEB, [HP_LITA, "Ben", "MT older web build"]);
check("an older web build that leaves the household out: default fills it", landed(r, H2), r);
r = await write(INSERT_NAMED, [H2, HP_ROSA, "Ben", "MT to Rosa, shared in"]);
check("Beach House to Rosa, who is shared in (quick_utos_shared)", landed(r, H2), r);
r = await write(INSERT_OLD_WEB, [HP_ROSA, "Ben", "MT older web, Rosa"]);
check("and the older build's shape for her", landed(r, H2), r);
await q(`SELECT * FROM switch_household($1)`, [H1]);
r = await write(INSERT_NAMED, [H1, HP_LITA, "Ben", "MT Main House to Lita (shared in)"]);
check("after switching to Main House: a request to Lita, shared in, files there", landed(r, H1), r);
r = await write(INSERT_NAMED, [H1, HP_ROSA, "Ben", "MT Main House to Rosa"]);
check("and to Rosa, its own member", landed(r, H1), r);
await q(`SELECT * FROM switch_household($1)`, [H2]);

await as(ANA);
r = await write(INSERT_NAMED, [H2, HP_NENA, "Ana", "MT co-manager to Nena"]);
check("a co-manager sends to her own member", landed(r, H2), r);
r = await write(`UPDATE quick_utos SET ack_state = 'seen' WHERE id = $1`, [Q_FROM_H1]);
check(
  "the home household acks a request Main House sent her member (ackUtoFn; no move)",
  r.n === 1,
  r,
);
r = await write(
  `UPDATE quick_utos SET content = 'MT Sunduin si Lola, 3pm', ack_state = 'sent' WHERE id = $1`,
  [Q_FROM_H1],
);
check("and edits it, its household unchanged", landed(r, H1), r);
r = await write(`UPDATE quick_utos SET household_id = household_id WHERE id = $1`, [Q_FROM_H1]);
check("a no-op write of household_id is fine", landed(r, H1), r);
r = await write(`UPDATE quick_utos SET ack_state = 'done' WHERE id = $1`, [Q_LEGACY]);
check("a request from before the column (NULL) is still acked", r.n === 1, r);
r = await write(
  `DELETE FROM quick_utos WHERE (household_id = $1 OR household_id IS NULL) AND recipient_id = ANY($2::uuid[])`,
  [H2, [HP_LITA, HP_NENA]],
);
check(
  `"Start new day" (clearAllUtosForHelpersFn) clears the house's and the NULL ones, not Main House's`,
  r.n >= 3 &&
    (await owner(`SELECT 1 FROM quick_utos WHERE id = $1`, [Q_LEGACY])).length === 0 &&
    (await owner(`SELECT 1 FROM quick_utos WHERE id = $1`, [Q_FROM_H1])).length === 1,
  r,
);
await owner(`INSERT INTO quick_utos (id, household_id, recipient_id, sender_name, content)
  VALUES ('${Q_LEGACY}', NULL, '${HP_LITA}', 'Ben', 'MT Old one')`);
await as(ANA);
r = await write(`UPDATE quick_utos SET household_id = $1 WHERE id = $2`, [H2, Q_LEGACY]);
check("moving a NULL-household row into her current household is allowed", landed(r, H2), r);

// --- The member: Sige / Tapos na, nothing else ----------------------------------------
await as(LITA);
r = await write(`UPDATE quick_utos SET ack_state = $1 WHERE id = $2`, ["seen", Q_FROM_H1]);
check("Lita: Sige on Main House's request", r.n === 1, r);
r = await write(`UPDATE quick_utos SET ack_state = $1 WHERE id = $2`, ["done", Q_FROM_H1]);
check("Lita: Tapos na", r.n === 1, r);
r = await write(INSERT_OLD_WEB, [HP_LITA, "Ben", "MT self-sent"]);
check("Lita still can't add a request", refused(r), r);
r = await write(`UPDATE quick_utos SET household_id = $1 WHERE id = $2`, [H2, Q_FROM_H1]);
check("nor move one", refused(r) || /only mark a request/.test(r.error ?? ""), r);

// --- Remote manager --------------------------------------------------------------------
await as(TITO);
r = await write(
  `INSERT INTO quick_utos (recipient_id, sender_name, content, emergency) VALUES ($1, 'Tito', 'MT Emergency!', true)`,
  [HP_LITA],
);
check("remote manager: an emergency to an on-shift member (default household)", landed(r, H2), r);
r = await write(
  `INSERT INTO quick_utos (household_id, recipient_id, sender_name, content, emergency) VALUES ($1, $2, 'Tito', 'MT Emergency!', true)`,
  [H2, HP_LITA],
);
check("and with the household named", landed(r, H2), r);
r = await write(
  `INSERT INTO quick_utos (household_id, recipient_id, sender_name, content, emergency) VALUES ($1, $2, 'Tito', 'MT Emergency!', true)`,
  [H1, HP_LITA],
);
check("but not filed under Main House", refused(r), r);
r = await write(
  `INSERT INTO quick_utos (recipient_id, sender_name, content, emergency) VALUES ($1, 'Tito', 'MT ordinary', false)`,
  [HP_LITA],
);
check("an ordinary one is still refused", refused(r), r);
r = await write(
  `INSERT INTO quick_utos (recipient_id, sender_name, content, emergency) VALUES ($1, 'Tito', 'MT Emergency!', true)`,
  [HP_NENA],
);
check("and an emergency to someone off shift", refused(r), r);

// --- Another household's manager, anon ------------------------------------------------
await as(JOY);
for (const hh of [H3, H2, H1]) {
  r = await write(INSERT_NAMED, [hh, HP_LITA, "Joy", "MT from Cruz"]);
  check(`another family's manager can't send Lita a request naming ${hh.slice(-1)}`, refused(r), r);
}
await as(null);
r = await write(INSERT_NAMED, [H2, HP_LITA, "x", "MT anon"]);
check("anon can't", refused(r), r);

// --- SECURITY DEFINER paths --------------------------------------------------------------
await owner(`UPDATE quick_utos SET created_at = now() - interval '2 days' WHERE id = $1`, [
  Q_FROM_H1,
]);
await db.exec("RESET ROLE");
r = await write(`UPDATE quick_utos SET household_id = $1 WHERE id = $2`, [H3, Q_FROM_H1]);
check("the owner (SQL editor, functions) may still move a row: the trigger skips it", r.n === 1, r);
let purge = null;
try {
  await owner(`SELECT purge_stale_quick_utos()`);
} catch (e) {
  purge = e.message;
}
check("the hourly purge still runs", purge === null, purge);

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
