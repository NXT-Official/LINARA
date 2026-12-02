// Runs add-appointment-location.sql against a real Postgres (PGlite), on the
// manager, billing and appointment chain as live. Only a primary or
// co-manager of the event's household may set or clear its location (the
// people who may reschedule it today); a remote manager, a member, an ended
// member, another household and anon are refused; input is trimmed, blank
// is NULL, 120 characters is the limit; the three existing appointment
// functions and direct reads keep working for installed builds.
//
//   node supabase/tests/appointment-location.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/appointment-location.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/add-appointment-location.sql`;
const db = new PGlite();
let failures = 0;

const as = async (uid) => {
  await db.exec(uid ? "SET ROLE authenticated" : "RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
};
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const svc = async (sql, params) => {
  await as(null);
  return q(sql, params);
};
const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
  );
};
const expectMessage = async (label, fn, message) => {
  try {
    await fn();
    check(label, false, "no error");
  } catch (e) {
    check(label, e.message === message, e.message);
  }
};
const expectError = async (label, fn, pattern) => {
  try {
    await fn();
    check(label, false, "no error");
  } catch (e) {
    check(label, pattern.test(e.message), e.message);
  }
};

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
                      ADD COLUMN appointment_id TEXT,
                      ADD COLUMN appointment_title TEXT,
                      ADD COLUMN lead_minutes INT,
                      ADD COLUMN reschedule_notice JSONB;
  ALTER TABLE tickets ALTER COLUMN helper_id DROP NOT NULL;
  ALTER TABLE quick_utos ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE appointments ADD COLUMN scheduled_time TIMESTAMPTZ NOT NULL DEFAULT now(),
                           ADD COLUMN recipe_type TEXT;
  ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
  CREATE POLICY appointments_isolation ON appointments FOR ALL USING (household_id = public.current_household_id());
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
  "add-appointment-atomic-writes.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}

const M = "00000000-0000-0000-0000-00000000000a"; // primary of H (older) and H3
const CM = "00000000-0000-0000-0000-00000000000b"; // co-manager of H
const RA = "00000000-0000-0000-0000-00000000000c"; // remote manager of H
const U = "00000000-0000-0000-0000-00000000000d"; // member in H
const OLD = "00000000-0000-0000-0000-00000000000e"; // member whose employment in H ended
const X = "00000000-0000-0000-0000-00000000000f"; // primary of H2
const H = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const H3 = "10000000-0000-0000-0000-000000000003";
const HP = "20000000-0000-0000-0000-000000000001";
const HP_OLD = "20000000-0000-0000-0000-000000000002";
const A_H2 = "30000000-0000-0000-0000-000000000002";
const A_H3 = "30000000-0000-0000-0000-000000000003";

await svc(
  `INSERT INTO auth.users VALUES ('${M}'), ('${CM}'), ('${RA}'), ('${U}'), ('${OLD}'), ('${X}')`,
);
await svc(
  `INSERT INTO households (id, name) VALUES ('${H}', 'Reyes'), ('${H2}', 'Cruz'), ('${H3}', 'Batangas')`,
);
await svc(`INSERT INTO user_profiles VALUES
  ('${M}', '${H}', 'Ben', 'primary_manager', now()), ('${CM}', '${H}', 'Ana', 'co_manager', now()),
  ('${RA}', '${H}', 'Tito', 'remote_admin', now()), ('${U}', '${H}', 'Marites', 'helper', now()),
  ('${OLD}', NULL, 'Lina', 'helper', now()), ('${X}', '${H2}', 'Joy', 'primary_manager', now())`);
await svc(`INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, addons, status, current_period_start, current_period_end)
  VALUES ('${M}', billing_current_version('premium'), 'monthly', '[]', 'active', now() - interval '1 day', now() + interval '20 days')`);
await svc(`INSERT INTO household_managers (household_id, user_id, role, added_at) VALUES
  ('${H}', '${M}', 'primary_manager', '2026-01-01'), ('${H3}', '${M}', 'primary_manager', '2026-06-01'),
  ('${H}', '${CM}', 'co_manager', '2026-02-01'), ('${H}', '${RA}', 'remote_admin', '2026-02-02'),
  ('${H2}', '${X}', 'primary_manager', '2026-01-01') ON CONFLICT DO NOTHING`);
await svc(`INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status) VALUES
  ('${HP}', '${U}', '${H}', 'Marites', 'Yaya', 8000, 'monthly', 'ACTIVE'),
  ('${HP_OLD}', '${OLD}', '${H}', 'Lina', 'Cook', 8000, 'monthly', 'INACTIVE')`);
await svc(`INSERT INTO appointments (id, household_id, title, scheduled_time) VALUES
  ('${A_H2}', '${H2}', 'Dentist', now() + interval '2 days'),
  ('${A_H3}', '${H3}', 'Fiesta', now() + interval '3 days')`);

// An appointment made before the file, through the installed web's call.
await as(M);
const A = (
  await one(
    `SELECT create_appointment_with_preps('Check-up', now() + interval '1 day', NULL, $1::jsonb) AS id`,
    [
      JSON.stringify([
        {
          title: "Prepare the bag",
          helper_id: HP,
          scheduled_start: new Date().toISOString(),
          lead_minutes: 60,
        },
      ]),
    ],
  )
).id;

await as(null);
await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log("migration applied twice");
check(
  "an event from before has no location (NULL)",
  (await one(`SELECT location FROM appointments WHERE id = $1`, [A])).location === null,
);
const fn = await one(
  `SELECT p.prosecdef AS secdef, p.proconfig::text AS config, pg_get_function_result(p.oid) AS result,
          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
     FROM pg_proc p WHERE p.oid = 'public.set_appointment_location(uuid, text)'::regprocedure`,
);
check(
  "set_appointment_location: SECURITY DEFINER, search_path public, returns text, not anon's",
  fn.secdef && fn.config === "{search_path=public}" && fn.result === "text" && !fn.anon && fn.auth,
  fn,
);
const sigs = await q(
  `SELECT p.oid::regprocedure::text AS s FROM pg_proc p
    WHERE p.proname IN ('create_appointment_with_preps', 'reschedule_appointment_with_preps', 'delete_appointment_with_preps')
    ORDER BY 1`,
);
check(
  "the three appointment functions keep their signatures",
  JSON.stringify(sigs.map((r) => r.s)) ===
    JSON.stringify([
      "create_appointment_with_preps(text,timestamp with time zone,text,jsonb)",
      "delete_appointment_with_preps(uuid)",
      "reschedule_appointment_with_preps(uuid,text,timestamp with time zone,jsonb)",
    ]),
  sigs,
);

const setLoc = (id, value) => one(`SELECT set_appointment_location($1, $2) AS v`, [id, value]);
const locOf = async (id) =>
  (await svc(`SELECT location FROM appointments WHERE id = $1`, [id]))[0].location;

// --- Managers set and clear it -----------------------------------------------------
await as(M);
check(
  "the primary manager sets it, trimmed",
  (await setLoc(A, "  St. Luke's, BGC \n")).v === "St. Luke's, BGC",
);
check("stored trimmed", (await locOf(A)) === "St. Luke's, BGC");
await as(CM);
check("a co-manager changes it", (await setLoc(A, "Medical City")).v === "Medical City");
await as(U);
const read = await q(`SELECT * FROM appointments WHERE id = $1`, [A]);
check(
  "the web's select('*') returns it to anyone who reads the event",
  read[0]?.location === "Medical City",
  read,
);
await as(M);
check("blank clears it (NULL)", (await setLoc(A, " \t ")).v === null && (await locOf(A)) === null);
await as(M);
check("empty clears it", (await setLoc(A, "")).v === null);
check("NULL clears it", (await setLoc(A, null)).v === null);
check("exactly 120 characters is fine", (await setLoc(A, "z".repeat(120))).v === "z".repeat(120));
check(
  "120 emoji count as 120",
  (await setLoc(A, "\u{1F3E5}".repeat(120))).v === "\u{1F3E5}".repeat(120),
);
check(
  "Filipino and accents",
  (await setLoc(A, "Simbahan ng Quiapo, Maynila — Ñ")).v === "Simbahan ng Quiapo, Maynila — Ñ",
);
const sqlish = "'); DELETE FROM appointments; --";
check("SQL-looking text is stored as text", (await setLoc(A, sqlish)).v === sqlish);
check(
  "and nothing was deleted",
  Number((await svc(`SELECT count(*) AS n FROM appointments`))[0].n) === 3,
);
await as(M);
await expectMessage(
  "121 characters refused",
  () => setLoc(A, "z".repeat(121)),
  "Keep the location to 120 characters or fewer",
);
await expectMessage(
  "121 after trimming still refused; padding doesn't count",
  () => setLoc(A, `   ${"z".repeat(121)}   `),
  "Keep the location to 120 characters or fewer",
);
check("a refused value left the old one", (await locOf(A)) === sqlish);

// --- Everyone else is refused --------------------------------------------------------
await as(RA);
await expectMessage(
  "the remote manager (RLS's restrictive rule, mirrored)",
  () => setLoc(A, "Somewhere"),
  "Forbidden: only managers can change an appointment's location",
);
await as(U);
await expectMessage(
  "a member",
  () => setLoc(A, "Somewhere"),
  "Forbidden: only managers can change an appointment's location",
);
await as(OLD);
await expectMessage(
  "a member whose employment ended",
  () => setLoc(A, "Somewhere"),
  "Not authenticated",
);
await as(X);
await expectMessage(
  "another household's manager",
  () => setLoc(A, "Somewhere"),
  "Appointment not found",
);
await as(M);
await expectMessage(
  "Ben, while he's in H, can't set it on H3's event (switch household first, as with rescheduling)",
  () => setLoc(A_H3, "Somewhere"),
  "Appointment not found",
);
await expectMessage(
  "a made-up id",
  () => setLoc("99999999-9999-9999-9999-999999999999", "x"),
  "Appointment not found",
);
await expectError(
  "a non-uuid id",
  () => setLoc("St. Luke's", "x"),
  /invalid input syntax for type uuid/,
);
await as("");
await expectMessage("signed in as nobody", () => setLoc(A, "x"), "Not authenticated");
await db.exec("SET ROLE anon");
await db.query("SELECT set_config('test.uid', '', false)");
await expectError(
  "anon can't call it",
  () => setLoc(A, "x"),
  /permission denied for function set_appointment_location/,
);
check("after all that, unchanged", (await locOf(A)) === sqlish);

// --- Direct writes still meet the rule -----------------------------------------------
await as(RA);
check(
  "the remote manager's direct UPDATE changes nothing (restrictive policy)",
  (await q(`UPDATE appointments SET location = 'x' WHERE id = $1 RETURNING 1`, [A])).length === 0,
);
await as(M);
await expectError(
  "a direct UPDATE can't store a padded value",
  () => q(`UPDATE appointments SET location = ' padded' WHERE id = $1`, [A]),
  /appointments_location_check/,
);
await expectError(
  "nor an empty one",
  () => q(`UPDATE appointments SET location = '' WHERE id = $1`, [A]),
  /appointments_location_check/,
);

// --- Installed builds: the three functions keep working ------------------------------
await as(M);
await q(`SELECT set_appointment_location($1, 'Asian Hospital')`, [A]);
await q(
  `SELECT reschedule_appointment_with_preps($1, 'Check-up (moved)', now() + interval '4 days', '[]'::jsonb)`,
  [A],
);
check("rescheduling keeps the location", (await locOf(A)) === "Asian Hospital");
await as(M);
const B = (
  await one(
    `SELECT create_appointment_with_preps('Haircut', now() + interval '5 days', NULL, '[]'::jsonb) AS id`,
  )
).id;
check("creating one (old call) still works, with no location", (await locOf(B)) === null);
await as(M);
await q(`SELECT delete_appointment_with_preps($1)`, [B]);
check(
  "deleting still works",
  (await svc(`SELECT 1 FROM appointments WHERE id = $1`, [B])).length === 0,
);

// --- A paused household: a location is an edit, not something new ---------------------
await svc(
  `UPDATE billing_subscriptions SET plan_version_id = billing_current_version('free') WHERE manager_id = $1`,
  [M],
);
await svc(`UPDATE user_profiles SET household_id = $1 WHERE id = $2`, [H3, M]);
await as(M);
await expectError(
  "setup: H3 is paused (a new event there is refused)",
  () =>
    q(`SELECT create_appointment_with_preps('New', now() + interval '1 day', NULL, '[]'::jsonb)`),
  /household is paused/,
);
check("but its existing event's location can be set", (await setLoc(A_H3, "Plaza")).v === "Plaza");

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
