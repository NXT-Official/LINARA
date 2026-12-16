// Runs fix-member-writes-appointments-utos.sql against a real Postgres
// (PGlite), on the live policy chain (fix-household-rls-recursion.sql, the
// C72 write rules, household managers, shared staff, coworker reads, the
// appointment functions), acting as the API's roles. A member's own login
// attacks appointments, house standards and quick requests; her one real
// write (Sige / Tapos na) must keep working; managers, the remote manager's
// limits and the SECURITY DEFINER paths must not change.
//
//   node supabase/tests/member-writes-appointments-utos.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/member-writes-appointments-utos.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-member-writes-appointments-utos.sql`;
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
const errorOf = async (fn) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e.message;
  }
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
/** Rows a statement changed (RETURNING), or the error it raised. */
const write = async (sql, params) => {
  try {
    return { n: (await q(`${sql} RETURNING 1`, params)).length };
  } catch (e) {
    return { error: e.message };
  }
};
const refused = (r) => r.n === 0 || /row-level security|only mark a request/.test(r.error ?? "");
const RLS = /row-level security/;

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
// The live columns these files read, the tables fix-household-rls-recursion.sql
// re-points, RLS on as live, and anon's table grants as live (06-permissions.sql).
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
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    standard_image_url TEXT,
    steps TEXT[] NOT NULL DEFAULT '{}',
    tools_required TEXT[] NOT NULL DEFAULT '{}',
    safety_protocol TEXT
  );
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
  $$ SELECT CASE WHEN p_helper_id = '20000000-0000-0000-0000-000000000002' THEN 'quiet_hours' END $$;
  CREATE TABLE account_deletion_requests_placeholder ();
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
  GRANT USAGE ON SCHEMA public TO anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.appointments, public.quick_utos, public.house_sops TO anon;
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
  "add-appointment-location.sql",
  "add-nightly-utos-purge.sql",
]) {
  await db.exec("RESET ROLE");
  // PGlite has no pg_cron: stop at the marker, as the other tests do.
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8").split("-- @schedule")[0]);
}
// Supabase grants anon the tables too (06-permissions.sql); RLS is what stops it.
await db.exec("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon");

const H1 = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002"; // same family (Ben runs both)
const H3 = "10000000-0000-0000-0000-000000000003"; // another family
const BEN = "00000000-0000-0000-0000-00000000000a"; // main manager of H1 and H2
const ANA = "00000000-0000-0000-0000-00000000000b"; // co-manager of H1
const TITO = "00000000-0000-0000-0000-00000000000c"; // remote manager of H1
const ROSA = "00000000-0000-0000-0000-00000000000d"; // member, H1 (also works in H2)
const NENA = "00000000-0000-0000-0000-00000000000e"; // member, H1 (Rosa's coworker)
const JOY = "00000000-0000-0000-0000-00000000000f"; // main manager of H3
const HP_ROSA = "20000000-0000-0000-0000-000000000001";
const HP_NENA = "20000000-0000-0000-0000-000000000002";
const A1 = "30000000-0000-0000-0000-000000000001";
const A3 = "30000000-0000-0000-0000-000000000003";
const S1 = "40000000-0000-0000-0000-000000000001";
const S3 = "40000000-0000-0000-0000-000000000003";
const Q_ROSA = "50000000-0000-0000-0000-000000000001";
const Q_NENA = "50000000-0000-0000-0000-000000000002";
const Q_ROSA_H2 = "50000000-0000-0000-0000-000000000003";
const Q_ROSA2 = "50000000-0000-0000-0000-000000000004";

await owner(
  `INSERT INTO auth.users VALUES ('${BEN}'), ('${ANA}'), ('${TITO}'), ('${ROSA}'), ('${NENA}'), ('${JOY}')`,
);
await owner(
  `INSERT INTO households (id, name) VALUES ('${H1}', 'Main House'), ('${H2}', 'Beach House'), ('${H3}', 'Cruz')`,
);
await owner(`INSERT INTO user_profiles VALUES
  ('${BEN}', '${H1}', 'Ben', 'primary_manager', now()), ('${ANA}', '${H1}', 'Ana', 'co_manager', now()),
  ('${TITO}', '${H1}', 'Tito', 'remote_admin', now()), ('${ROSA}', '${H1}', 'Rosa', 'helper', now()),
  ('${NENA}', '${H1}', 'Nena', 'helper', now()), ('${JOY}', '${H3}', 'Joy', 'primary_manager', now())`);
await owner(`INSERT INTO household_managers (household_id, user_id, role) VALUES
  ('${H1}', '${BEN}', 'primary_manager'), ('${H2}', '${BEN}', 'primary_manager'),
  ('${H1}', '${ANA}', 'co_manager'), ('${H1}', '${TITO}', 'remote_admin'), ('${H3}', '${JOY}', 'primary_manager')
  ON CONFLICT DO NOTHING`);
await owner(`INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status) VALUES
  ('${HP_ROSA}', '${ROSA}', '${H1}', 'Rosa', 'Driver', 9000, 'semi_monthly', 'ACTIVE'),
  ('${HP_NENA}', '${NENA}', '${H1}', 'Nena', 'Cook', 8000, 'semi_monthly', 'ACTIVE')`);
await owner(
  `INSERT INTO helper_households (helper_id, household_id) VALUES ('${HP_ROSA}', '${H2}')`,
);
await owner(`INSERT INTO appointments (id, household_id, title, scheduled_time) VALUES
  ('${A1}', '${H1}', 'Dentist', '2026-12-10 09:00+08'), ('${A3}', '${H3}', 'Vet', '2026-12-10 10:00+08')`);
await owner(`INSERT INTO house_sops (id, household_id, title, description) VALUES
  ('${S1}', '${H1}', 'Laundry', 'Whites separately'), ('${S3}', '${H3}', 'Garden', 'Water at 6')`);
await owner(`INSERT INTO quick_utos (id, recipient_id, sender_name, content, household_id) VALUES
  ('${Q_ROSA}', '${HP_ROSA}', 'Ben', 'Pakikuha ang sapatos', '${H1}'),
  ('${Q_NENA}', '${HP_NENA}', 'Ben', 'Pakiluto ang adobo', '${H1}'),
  ('${Q_ROSA_H2}', '${HP_ROSA}', 'Ben', 'Sunduin si Lola sa Beach House', '${H2}'),
  ('${Q_ROSA2}', '${HP_ROSA}', 'Ana', 'Pakidilig ang halaman', '${H1}')`);

// The remote-manager policies, read before the file.
const restrictive = async () =>
  owner(`SELECT tablename, policyname, cmd, qual, with_check FROM pg_policies
          WHERE tablename IN ('appointments', 'quick_utos', 'house_sops') AND permissive = 'RESTRICTIVE'
          ORDER BY 1, 2`);
const restrictiveBefore = await restrictive();
const sharedBefore = await owner(
  `SELECT qual, with_check FROM pg_policies WHERE policyname = 'quick_utos_shared'`,
);

// Before the file: the attack works (this is the finding).
await as(ROSA);
const pre = await write(`UPDATE appointments SET title = 'Cancelled' WHERE id = $1`, [A1]);
check(
  "before the file: a member's login can rename an appointment (the finding)",
  pre.n === 1,
  pre,
);
await owner(`UPDATE appointments SET title = 'Dentist' WHERE id = $1`, [A1]);
await as(ROSA);
const preNena = await write(`UPDATE quick_utos SET content = 'x' WHERE id = $1`, [Q_NENA]);
check(
  "before the file: she already can't reach Nena's request (coworker reads)",
  preNena.n === 0,
  preNena,
);
await as(null);
const anonUtosBefore = await errorOf(() => q(`SELECT 1 FROM quick_utos`));

await db.exec("RESET ROLE");
await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log("migration applied twice");

const restrictiveAfter = await restrictive();
check(
  "the remote manager's RESTRICTIVE policies are untouched",
  JSON.stringify(restrictiveAfter) === JSON.stringify(restrictiveBefore) &&
    restrictiveBefore.length === 6,
  restrictiveAfter.map((p) => p.policyname),
);
check(
  "quick_utos_shared is untouched",
  JSON.stringify(
    await owner(`SELECT qual, with_check FROM pg_policies WHERE policyname = 'quick_utos_shared'`),
  ) === JSON.stringify(sharedBefore),
);
const forAll = await owner(
  `SELECT tablename, policyname FROM pg_policies
    WHERE tablename IN ('appointments', 'quick_utos', 'house_sops') AND cmd = 'ALL'
      AND permissive = 'PERMISSIVE' AND policyname <> 'quick_utos_shared'`,
);
check("no household-wide FOR ALL policy is left on the three tables", forAll.length === 0, forAll);

// --- A member's login: appointments -------------------------------------------------
await as(ROSA);
check(
  "member still reads her household's appointments",
  (await q(`SELECT id FROM appointments`)).length === 1,
);
let r = await write(
  `INSERT INTO appointments (household_id, title, scheduled_time) VALUES ($1, 'Party', now())`,
  [H1],
);
check("member can't add an appointment", RLS.test(r.error ?? ""), r);
for (const [label, set] of [
  ["title", `title = 'Cancelled'`],
  ["time", `scheduled_time = now() + interval '3 days'`],
  ["recipe", `recipe_type = 'x'`],
  ["location", `location = 'Somewhere else'`],
  ["household", `household_id = '${H3}'`],
]) {
  r = await write(`UPDATE appointments SET ${set} WHERE id = $1`, [A1]);
  check(`member can't change an appointment's ${label}`, refused(r), r);
}
r = await write(`DELETE FROM appointments WHERE id = $1`, [A1]);
check("member can't delete an appointment", refused(r), r);
r = await write(`UPDATE appointments SET title = 'x' WHERE id = $1`, [A3]);
check("nor touch another household's", refused(r), r);
check("nor see it", (await q(`SELECT 1 FROM appointments WHERE id = $1`, [A3])).length === 0);
r = await errorOf(() =>
  q(`SELECT create_appointment_with_preps('Party', now(), NULL, '[]'::jsonb)`),
);
check("and the functions still refuse her", /Forbidden/.test(r ?? ""), r);
check(
  "the appointment is exactly as it was",
  JSON.stringify(
    await owner(
      `SELECT title, recipe_type, location, household_id FROM appointments WHERE id = $1`,
      [A1],
    ),
  ) === JSON.stringify([{ title: "Dentist", recipe_type: null, location: null, household_id: H1 }]),
);

// --- A member's login: house standards ----------------------------------------------
await as(ROSA);
check(
  "member still reads her household's standards",
  (await q(`SELECT id FROM house_sops`)).length === 1,
);
r = await write(
  `INSERT INTO house_sops (household_id, title, description) VALUES ($1, 'Fake', 'x')`,
  [H1],
);
check("member can't add a house standard", RLS.test(r.error ?? ""), r);
r = await write(`UPDATE house_sops SET description = 'Skip the whites' WHERE id = $1`, [S1]);
check("member can't change one", refused(r), r);
r = await write(`DELETE FROM house_sops WHERE id = $1`, [S1]);
check("member can't delete one", refused(r), r);
r = await write(`UPDATE house_sops SET title = 'x' WHERE id = $1`, [S3]);
check("nor another household's", refused(r), r);

// --- A member's login: quick requests -----------------------------------------------
await as(ROSA);
const mine = (await q(`SELECT id FROM quick_utos ORDER BY id`)).map((x) => x.id);
check(
  "member reads exactly the requests sent to her (all three, the Beach House one too)",
  JSON.stringify(mine) === JSON.stringify([Q_ROSA, Q_ROSA_H2, Q_ROSA2].sort()),
  mine,
);
r = await write(
  `INSERT INTO quick_utos (recipient_id, sender_name, content) VALUES ($1, 'Ben', 'Day off bukas')`,
  [HP_ROSA],
);
check(
  "member can't add a request to herself (e.g. one that looks like it's from Ben)",
  RLS.test(r.error ?? ""),
  r,
);
r = await write(
  `INSERT INTO quick_utos (recipient_id, sender_name, content) VALUES ($1, 'Ben', 'x')`,
  [HP_NENA],
);
check("nor one to a coworker", RLS.test(r.error ?? ""), r);
for (const [label, set] of [
  ["text", `content = 'Wala na'`],
  ["sender", `sender_name = 'Ana'`],
  ["recipient", `recipient_id = '${HP_NENA}'`],
  ["emergency flag", `emergency = true`],
  ["after-hours flag", `after_hours = true`],
  ["waiting flag", `waiting = true`],
  ["time", `created_at = now() - interval '2 days'`],
  ["household", `household_id = '${H3}'`],
  ["text along with a legal ack", `ack_state = 'seen', content = 'x'`],
]) {
  r = await write(`UPDATE quick_utos SET ${set} WHERE id = $1`, [Q_ROSA]);
  check(`member can't change her request's ${label}`, refused(r), r);
}
r = await write(`UPDATE quick_utos SET ack_state = 'sent' WHERE id = $1`, [Q_ROSA2]);
check("'sent' on a request still 'sent' is no change, so allowed", r.n === 1, r);
r = await write(`DELETE FROM quick_utos WHERE id = $1`, [Q_ROSA]);
check("member can't delete a request sent to her", refused(r), r);
r = await write(`UPDATE quick_utos SET ack_state = 'done' WHERE id = $1`, [Q_NENA]);
check("member can't answer a coworker's request", refused(r), r);
r = await write(`DELETE FROM quick_utos WHERE id = $1`, [Q_NENA]);
check("nor delete it", refused(r), r);
check(
  "the request is exactly as Ben sent it",
  JSON.stringify(
    await owner(
      `SELECT content, sender_name, recipient_id, emergency, after_hours, waiting, ack_state FROM quick_utos WHERE id = $1`,
      [Q_ROSA],
    ),
  ) ===
    JSON.stringify([
      {
        content: "Pakikuha ang sapatos",
        sender_name: "Ben",
        recipient_id: HP_ROSA,
        emergency: false,
        after_hours: false,
        waiting: false,
        ack_state: "sent",
      },
    ]),
);

// Her real write, as the installed app sends it: PATCH quick_utos?id=eq.X {ack_state}.
const ACK = `UPDATE quick_utos SET ack_state = $1 WHERE id = $2`;
await as(ROSA);
r = await write(ACK, ["seen", Q_ROSA]);
check("Sige: she marks her request seen", r.n === 1, r);
r = await write(ACK, ["seen", Q_ROSA]);
check("a double tap on Sige is fine", r.n === 1, r);
r = await write(ACK, ["done", Q_ROSA]);
check("Tapos na: she marks it done", r.n === 1, r);
r = await write(ACK, ["seen", Q_ROSA]);
check("a late 'seen' after 'done' is accepted without an error...", r.n === 1, r);
check(
  "...and leaves it done",
  (await owner(`SELECT ack_state FROM quick_utos WHERE id = $1`, [Q_ROSA]))[0].ack_state === "done",
);
await as(ROSA);
r = await write(ACK, ["sent", Q_ROSA]);
check("but she can't re-open it to 'sent'", refused(r), r);
r = await write(ACK, ["done", Q_ROSA2]);
check("Tapos na straight from 'sent' works", r.n === 1, r);
r = await write(ACK, ["seen", Q_ROSA_H2]);
check("she answers the Beach House's request too (sent to her home profile)", r.n === 1, r);
r = await errorOf(() => q(`SELECT ack_state FROM quick_utos WHERE id = $1`, [Q_ROSA]));
check("and still reads them", r === null, r);

// --- Main and co-manager: unchanged ---------------------------------------------------
for (const [label, uid] of [
  ["main manager", BEN],
  ["co-manager", ANA],
]) {
  await as(uid);
  const appt = await one(
    `INSERT INTO appointments (household_id, title, scheduled_time) VALUES ($1, $2, now()) RETURNING id`,
    [H1, `${label} event`],
  );
  check(`${label} adds an appointment directly`, Boolean(appt?.id));
  r = await write(`UPDATE appointments SET title = title || '!' WHERE id = $1`, [appt.id]);
  check(`${label} changes it`, r.n === 1, r);
  r = await write(`DELETE FROM appointments WHERE id = $1`, [appt.id]);
  check(`${label} deletes it`, r.n === 1, r);
  const viaRpc = await one(
    `SELECT create_appointment_with_preps($1, now(), NULL, '[]'::jsonb) AS id`,
    [`${label} rpc`],
  );
  check(`${label} creates one through the web's function`, Boolean(viaRpc?.id));
  r = await errorOf(() =>
    q(
      `SELECT reschedule_appointment_with_preps($1, 'Moved', now() + interval '1 day', '[]'::jsonb)`,
      [viaRpc.id],
    ),
  );
  check(`${label} reschedules it`, r === null, r);
  r = await errorOf(() => q(`SELECT set_appointment_location($1, 'St. Luke''s')`, [viaRpc.id]));
  check(`${label} sets its location`, r === null, r);
  r = await errorOf(() => q(`SELECT delete_appointment_with_preps($1)`, [viaRpc.id]));
  check(`${label} deletes it through the function`, r === null, r);

  // insertHouseSopFn's insert.
  const sop = await one(
    `INSERT INTO house_sops (household_id, title, description, steps, tools_required, safety_protocol)
     VALUES ($1, 'Dishes', 'Hot water', ARRAY['Scrape','Wash'], ARRAY['Sponge'], 'Gloves') RETURNING id`,
    [H1],
  );
  check(`${label} saves a house standard`, Boolean(sop?.id));
  r = await write(`UPDATE house_sops SET title = 'Dishes (new)' WHERE id = $1`, [sop.id]);
  check(`${label} changes it`, r.n === 1, r);
  r = await write(`DELETE FROM house_sops WHERE id = $1`, [sop.id]);
  check(`${label} deletes it`, r.n === 1, r);

  // insertUtoFn, ackUtoFn, an edit, clearAllUtosForHelpersFn.
  const uto = await one(
    `INSERT INTO quick_utos (recipient_id, sender_name, content, after_hours, emergency, waiting)
     VALUES ($1, $2, 'Paki-check ang gas', false, false, false) RETURNING id`,
    [HP_NENA, label],
  );
  check(`${label} sends a quick request`, Boolean(uto?.id));
  r = await write(ACK, ["seen", uto.id]);
  check(`${label} marks it seen (ackUtoFn)`, r.n === 1, r);
  r = await write(
    `UPDATE quick_utos SET content = 'Paki-check ang gas at tubig', ack_state = 'sent' WHERE id = $1`,
    [uto.id],
  );
  check(`${label} edits it, any column, any state`, r.n === 1, r);
  r = await write(`DELETE FROM quick_utos WHERE recipient_id = ANY($1::uuid[]) AND id = $2`, [
    [HP_NENA],
    uto.id,
  ]);
  check(`${label} clears it ("Start new day")`, r.n === 1, r);
}

// --- Remote manager: the same limits as before ---------------------------------------
await as(TITO);
check("remote manager reads appointments", (await q(`SELECT id FROM appointments`)).length >= 1);
r = await write(
  `INSERT INTO appointments (household_id, title, scheduled_time) VALUES ($1, 'x', now())`,
  [H1],
);
check("remote manager still can't add an appointment", RLS.test(r.error ?? ""), r);
r = await write(`UPDATE appointments SET title = 'x' WHERE id = $1`, [A1]);
check("nor change one", refused(r), r);
r = await write(`DELETE FROM appointments WHERE id = $1`, [A1]);
check("nor delete one", refused(r), r);
r = await write(
  `INSERT INTO quick_utos (recipient_id, sender_name, content, emergency) VALUES ($1, 'Tito', 'Normal lang', false)`,
  [HP_ROSA],
);
check("remote manager still can't send an ordinary quick request", RLS.test(r.error ?? ""), r);
r = await write(
  `INSERT INTO quick_utos (recipient_id, sender_name, content, emergency) VALUES ($1, 'Tito', 'Emergency!', true)`,
  [HP_ROSA],
);
check("but can send an emergency one while she's on shift (as before)", r.n === 1, r);
r = await write(
  `INSERT INTO quick_utos (recipient_id, sender_name, content, emergency) VALUES ($1, 'Tito', 'Emergency!', true)`,
  [HP_NENA],
);
check("and not to someone off shift", RLS.test(r.error ?? ""), r);
r = await write(`UPDATE quick_utos SET ack_state = 'done' WHERE id = $1`, [Q_ROSA2]);
check("remote manager still can't change a quick request", refused(r), r);
r = await write(`DELETE FROM quick_utos WHERE id = $1`, [Q_ROSA2]);
check("nor delete one", refused(r), r);
const tsop = await write(
  `INSERT INTO house_sops (household_id, title, description) VALUES ($1, 'Remote', 'x')`,
  [H1],
);
check(
  "remote manager writes house standards as before (no restrictive policy there)",
  tsop.n === 1,
  tsop,
);

// --- Another household's manager, and anon --------------------------------------------
await as(JOY);
check(
  "another household's manager sees none of H1's rows",
  (await q(`SELECT 1 FROM appointments WHERE household_id = $1`, [H1])).length === 0 &&
    (await q(`SELECT 1 FROM quick_utos WHERE id = $1`, [Q_ROSA])).length === 0 &&
    (await q(`SELECT 1 FROM house_sops WHERE id = $1`, [S1])).length === 0,
);
r = await write(`UPDATE appointments SET title = 'x' WHERE id = $1`, [A1]);
check("and changes none", refused(r), r);
r = await write(
  `INSERT INTO quick_utos (recipient_id, sender_name, content) VALUES ($1, 'Joy', 'x')`,
  [HP_ROSA],
);
check("nor sends H1's member a request", RLS.test(r.error ?? ""), r);
check(
  "but still writes her own household's",
  (await write(`UPDATE appointments SET title = 'Vet!' WHERE id = $1`, [A3])).n === 1,
);

await as(null);
check(
  "anon reads no appointments or house standards",
  (await q(`SELECT 1 FROM appointments`)).length === 0 &&
    (await q(`SELECT 1 FROM house_sops`)).length === 0,
);
const anonUtos = await errorOf(() => q(`SELECT 1 FROM quick_utos`));
check(
  "anon reading quick requests is refused exactly as before (quick_utos_shared calls current_user_type)",
  anonUtos === anonUtosBefore && /permission denied/.test(anonUtos ?? ""),
  { before: anonUtosBefore, after: anonUtos },
);
for (const sql of [
  `INSERT INTO appointments (household_id, title, scheduled_time) VALUES ('${H1}', 'x', now())`,
  `INSERT INTO quick_utos (recipient_id, sender_name, content) VALUES ('${HP_ROSA}', 'x', 'x')`,
  `INSERT INTO house_sops (household_id, title, description) VALUES ('${H1}', 'x', 'x')`,
]) {
  r = await write(sql);
  check(
    `anon can't: ${sql.slice(0, 32)}...`,
    refused(r) || /permission denied/.test(r.error ?? ""),
    r,
  );
}

// --- SECURITY DEFINER paths that write these tables ------------------------------------
await owner(`UPDATE quick_utos SET created_at = now() - interval '2 days' WHERE id = $1`, [Q_ROSA]);
r = await errorOf(() => owner(`SELECT purge_stale_quick_utos()`));
check("the hourly purge (SECURITY DEFINER, cron) still runs", r === null, r);

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
