// Runs add-place-detail.sql against a real Postgres (PGlite), on the
// shared-staff chain as live (same setup as shared-staff-and-places.test.mjs).
// A place's second line: only the household's primary and co-managers write
// it (or rename the place), never a member, a remote manager, an ended member
// or another household; blank, padded or over-long text can't be stored; a
// rename onto a name the household has fails as before; trips keep working.
//
//   node supabase/tests/place-detail.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/place-detail.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/add-place-detail.sql`;
const db = new PGlite();
let failures = 0;

const as = async (uid) => db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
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
const changes = async (sql, params) => (await q(`${sql} RETURNING 1`, params)).length;
const asOwner = async (fn) => {
  await db.exec("RESET ROLE");
  try {
    return await fn();
  } finally {
    await db.exec("SET ROLE authenticated");
  }
};
const CHECK = /violates check constraint "household_places_detail_check"/;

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
                      ADD COLUMN notes TEXT,
                      ADD COLUMN actual_end TIMESTAMPTZ,
                      ADD COLUMN photo_evidence_url TEXT,
                      ADD COLUMN reschedule_notice JSONB,
                      ADD COLUMN cancelled_at TIMESTAMPTZ,
                      ADD COLUMN cancelled_by UUID,
                      ADD COLUMN cancelled_by_name TEXT,
                      ALTER COLUMN helper_id DROP NOT NULL;
  ALTER TABLE quick_utos ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN ack_state TEXT NOT NULL DEFAULT 'sent';
  ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
  ALTER TABLE quick_utos ENABLE ROW LEVEL SECURITY;
  ALTER TABLE payout_attempts ENABLE ROW LEVEL SECURITY;
  CREATE POLICY appointments_isolation ON appointments FOR ALL USING (household_id = public.current_household_id());
  CREATE POLICY quick_utos_isolation ON quick_utos FOR ALL USING (
    EXISTS (SELECT 1 FROM helper_profiles hp WHERE hp.id = quick_utos.recipient_id AND hp.household_id = public.current_household_id()));
  CREATE POLICY payout_attempts_isolation ON payout_attempts FOR ALL USING (
    EXISTS (SELECT 1 FROM payslips p JOIN helper_profiles hp ON hp.id = p.helper_id
            WHERE p.id = payout_attempts.payslip_id AND hp.household_id = public.current_household_id()));
  CREATE POLICY user_profiles_self_read ON user_profiles FOR SELECT USING (id = auth.uid());
  CREATE POLICY tickets_own_read ON tickets FOR SELECT USING (
    EXISTS (SELECT 1 FROM helper_profiles hp WHERE hp.id = tickets.helper_id AND hp.user_id = auth.uid()));
  CREATE FUNCTION public.ticket_ledger_source(p_helper_id UUID, p_at TIMESTAMPTZ, p_after_hours BOOLEAN, p_emergency BOOLEAN)
  RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT NULL::text $$;
  CREATE TABLE public.pantry_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL,
    name TEXT NOT NULL,
    qty NUMERIC(6,2) NOT NULL DEFAULT 0
  );
  ALTER TABLE public.pantry_items ENABLE ROW LEVEL SECURITY;
  CREATE POLICY pantry_items_isolation ON public.pantry_items
    FOR ALL USING (household_id = public.current_household_id());
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.pantry_items TO authenticated;
`);
for (const file of [
  "fix-helper-write-access.sql",
  "add-leave.sql",
  "add-account-deletion.sql",
  "add-household-managers.sql",
  "add-helper-task-edit.sql",
  "add-teams-and-labels.sql",
  "add-shared-staff-and-places.sql",
  "fix-label-policy-recursion.sql",
  "add-shared-staff-availability.sql",
  "add-ticket-comments.sql",
  "add-task-length-and-leave-unassign.sql",
  "fix-trip-places-guard.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}

const H1 = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const H3 = "10000000-0000-0000-0000-000000000003"; // another family
const BEN = "00000000-0000-0000-0000-00000000000a"; // primary of H1 and H2
const ANA = "00000000-0000-0000-0000-00000000000b"; // co-manager of H2 only
const JOY = "00000000-0000-0000-0000-00000000000c"; // primary of H3
const ROSA = "00000000-0000-0000-0000-00000000000d"; // member, H1
const TITO = "00000000-0000-0000-0000-00000000000e"; // remote manager of H1
const LINA = "00000000-0000-0000-0000-00000000000f"; // H1 before; employment ended
const HP_ROSA = "20000000-0000-0000-0000-000000000001";
const HP_LINA = "20000000-0000-0000-0000-000000000002";
const P_SCHOOL = "40000000-0000-0000-0000-000000000001"; // H1
const P_OFFICE = "40000000-0000-0000-0000-000000000002"; // H1
const P_BEACH = "40000000-0000-0000-0000-000000000003"; // H2
const P_H3 = "40000000-0000-0000-0000-000000000004"; // H3
const TRIP = "50000000-0000-0000-0000-000000000001";

await db.exec(`
  INSERT INTO auth.users VALUES ('${BEN}'), ('${ANA}'), ('${JOY}'), ('${ROSA}'), ('${TITO}'), ('${LINA}');
  INSERT INTO households (id, name) VALUES ('${H1}', 'Main House'), ('${H2}', 'Beach House'), ('${H3}', 'Cruz Household');
  INSERT INTO user_profiles VALUES ('${BEN}', '${H1}', 'Ben', 'primary_manager', now()),
                                   ('${ANA}', '${H2}', 'Ana', 'co_manager', now()),
                                   ('${JOY}', '${H3}', 'Joy', 'primary_manager', now()),
                                   ('${ROSA}', '${H1}', 'Rosa', 'helper', now()),
                                   ('${TITO}', '${H1}', 'Tito', 'remote_admin', now()),
                                   ('${LINA}', NULL, 'Lina', 'helper', now());
  INSERT INTO household_managers (household_id, user_id, role) VALUES
    ('${H1}', '${BEN}', 'primary_manager'), ('${H2}', '${BEN}', 'primary_manager'),
    ('${H2}', '${ANA}', 'co_manager'), ('${H3}', '${JOY}', 'primary_manager'),
    ('${H1}', '${TITO}', 'remote_admin')
    ON CONFLICT DO NOTHING;
  INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status)
    VALUES ('${HP_ROSA}', '${ROSA}', '${H1}', 'Rosa', 'Driver', 9000, 'semi_monthly', 'ACTIVE'),
           ('${HP_LINA}', '${LINA}', '${H1}', 'Lina', 'Yaya', 8000, 'semi_monthly', 'INACTIVE');
  INSERT INTO household_places (id, household_id, name) VALUES
    ('${P_SCHOOL}', '${H1}', 'School'), ('${P_OFFICE}', '${H1}', 'Office'),
    ('${P_BEACH}', '${H2}', 'Palengke'), ('${P_H3}', '${H3}', 'Office');
  INSERT INTO tickets (id, household_id, title, helper_id, to_place_id)
    VALUES ('${TRIP}', '${H1}', 'Fetch the kids', '${HP_ROSA}', '${P_SCHOOL}');
`);

await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log("migration applied twice");
check(
  "places from before keep no detail (NULL)",
  (await q(`SELECT detail FROM household_places`)).every((r) => r.detail === null),
);
check(
  "one detail check, however often it's run",
  Number(
    (
      await one(
        `SELECT count(*) AS n FROM pg_constraint WHERE conname = 'household_places_detail_check'`,
      )
    ).n,
  ) === 1,
);
check(
  "no new policy on household_places",
  JSON.stringify(
    (
      await q(`SELECT policyname FROM pg_policies WHERE tablename = 'household_places' ORDER BY 1`)
    ).map((r) => r.policyname),
  ) === JSON.stringify(["household_places_read", "household_places_write"]),
);

await db.exec(`SET ROLE authenticated`);
const detailOf = async (id) =>
  asOwner(async () => one(`SELECT name, detail FROM household_places WHERE id = $1`, [id]));

// --- Old clients ---------------------------------------------------------------
await as(BEN);
const [gym] = await q(
  `INSERT INTO household_places (household_id, name) VALUES ($1, 'Gym') RETURNING id, detail`,
  [H1],
);
check("adding a place by name only (the installed web) still works", gym.detail === null, gym);
check(
  "and select('id, name') still reads",
  (await q(`SELECT id, name FROM household_places ORDER BY name`)).length === 3,
);

// --- A manager names and describes a place ----------------------------------------
check(
  "the primary manager renames School and gives it a second line",
  (await changes(
    `UPDATE household_places SET name = 'Ateneo', detail = 'Grade School, Katipunan' WHERE id = $1`,
    [P_SCHOOL],
  )) === 1,
);
check(
  "stored as sent",
  JSON.stringify(await detailOf(P_SCHOOL)) ===
    JSON.stringify({ name: "Ateneo", detail: "Grade School, Katipunan" }),
);
await as(ROSA);
check(
  "a member of the house reads the new line",
  (await one(`SELECT detail FROM household_places WHERE id = $1`, [P_SCHOOL]))?.detail ===
    "Grade School, Katipunan",
);
await as(ANA);
check(
  "a co-manager edits a place in her own household",
  (await changes(`UPDATE household_places SET detail = 'Tabing-dagat' WHERE id = $1`, [
    P_BEACH,
  ])) === 1,
);
await as(BEN);
check(
  "and the detail can be cleared",
  (await changes(`UPDATE household_places SET detail = NULL WHERE id = $1`, [P_SCHOOL])) === 1,
);
check("cleared to NULL", (await detailOf(P_SCHOOL)).detail === null);

// --- Nobody else writes ------------------------------------------------------------
const tries = [
  ["a member", ROSA],
  ["the remote manager", TITO],
  ["a member whose employment ended", LINA],
  ["another household's manager", JOY],
  ["a co-manager of another of Ben's houses", ANA],
  ["signed out", null],
];
for (const [who, uid] of tries) {
  await as(uid);
  let n;
  try {
    n = await changes(`UPDATE household_places SET name = 'Hacked', detail = 'x' WHERE id = $1`, [
      P_OFFICE,
    ]);
  } catch (e) {
    n = e.message;
  }
  check(`${who} updates nothing (as RLS does today)`, n === 0, n);
}
check(
  "the place is untouched",
  JSON.stringify(await detailOf(P_OFFICE)) === JSON.stringify({ name: "Office", detail: null }),
);
await as(TITO);
await expectError(
  "the remote manager can't add a place with a detail either",
  () =>
    q(`INSERT INTO household_places (household_id, name, detail) VALUES ($1, 'Mall', 'SM North')`, [
      H1,
    ]),
  /row-level security/,
);
await db.exec("SET ROLE anon");
await expectError(
  "the anon role: nothing",
  () => q(`UPDATE household_places SET detail = 'x' WHERE id = $1`, [P_OFFICE]),
  /permission denied/,
);
await db.exec("SET ROLE authenticated");

// --- What can't be stored -----------------------------------------------------------
await as(BEN);
const bad = [
  ["empty", ""],
  ["only spaces", "   "],
  ["a tab and a newline", "\t\n"],
  ["leading space", " Katipunan"],
  ["trailing newline", "Katipunan\n"],
  ["81 characters", "x".repeat(81)],
  ["81 emoji", "\u{1F3EB}".repeat(81)],
];
for (const [label, value] of bad) {
  await expectError(
    `detail ${label}: refused`,
    () => q(`UPDATE household_places SET detail = $1 WHERE id = $2`, [value, P_OFFICE]),
    CHECK,
  );
}
await expectError(
  "or slipped in when adding a place",
  () =>
    q(`INSERT INTO household_places (household_id, name, detail) VALUES ($1, 'Mall', '  ')`, [H1]),
  CHECK,
);
const good = [
  ["80 characters", "y".repeat(80)],
  ["80 emoji (characters, not bytes)", "\u{1F3EB}".repeat(80)],
  ["Filipino and accents", "Parañaque, tabi ng simbahan"],
  ["SQL-looking text, stored as text", "'); DROP TABLE household_places; --"],
  ["a space inside", "Unit 3, 2nd floor"],
];
for (const [label, value] of good) {
  await q(`UPDATE household_places SET detail = $1 WHERE id = $2`, [value, P_OFFICE]);
  check(`detail ${label}: stored exactly`, (await detailOf(P_OFFICE)).detail === value);
}
check(
  "the table is still there after the SQL-looking one",
  Number((await one(`SELECT count(*) AS n FROM household_places`)).n) >= 3,
);

// --- Renaming onto a name that's taken ---------------------------------------------
await expectError(
  "renaming Gym to ' office ' (an existing name, any case or spacing) fails as adding it would",
  () => q(`UPDATE household_places SET name = ' office ' WHERE id = $1`, [gym.id]),
  /duplicate key value violates unique constraint "household_places_name_key"/,
);
await expectError(
  "the name keeps its own limit",
  () => q(`UPDATE household_places SET name = $1 WHERE id = $2`, ["n".repeat(41), gym.id]),
  /household_places_name_check|check constraint/,
);
await expectOk("renaming to a name the household doesn't have works", () =>
  q(`UPDATE household_places SET name = 'Office annex' WHERE id = $1`, [gym.id]),
);

// --- Trips that point at a place keep working --------------------------------------
await q(`UPDATE household_places SET name = 'Ateneo GS', detail = 'Katipunan' WHERE id = $1`, [
  P_SCHOOL,
]);
check(
  "the trip still points at the renamed place",
  (await one(`SELECT to_place_id FROM tickets WHERE id = $1`, [TRIP]))?.to_place_id === P_SCHOOL,
);
await expectOk("and the trip can still be edited", () =>
  q(`UPDATE tickets SET title = 'Fetch the kids early' WHERE id = $1`, [TRIP]),
);
check(
  "deleting a place with a detail still clears the trip's end",
  (await changes(`DELETE FROM household_places WHERE id = $1`, [P_SCHOOL])) === 1 &&
    (await one(`SELECT to_place_id FROM tickets WHERE id = $1`, [TRIP]))?.to_place_id === null,
);

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
