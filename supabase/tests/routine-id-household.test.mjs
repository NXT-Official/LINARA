// Runs fix-routine-id-household.sql against a real Postgres (PGlite), on the
// repeating-task and billing chain as it is on dev today (add-repeating-tasks.sql
// and fix-billing-loopholes.sql applied, as billing-loopholes.test.mjs builds
// it), as an attacker would (KNOWN_GAPS.md O75, "left open"):
//   tickets_one_per_series_day was unique on (routine_id, occurrence_date)
//   across ALL households and routine_id is free text, so anyone who knows
//   another household's routine id (a ticket uuid) could put a ticket with
//   that routine_id and tomorrow's date in their own household, and the
//   victim's spawn silently skipped that day.
// Attacked: the squat by another household's manager (insert, update, upsert,
// with and without the day), a co-manager, a member who works in two houses,
// the family's own manager from the other house, a deleted first task's id,
// another household's one-off ticket id; a squat already in the data before
// the file (it must apply, keep the row, say so, and stop blocking). Kept:
// own routines spawn every day once, a second spawn makes nothing, new
// routines, the web's fallback insert, editing and stopping, a paused
// household (M5 of fix-billing-loopholes.sql), shared staff with a routine in
// each house of one family.
//
//   node supabase/tests/routine-id-household.test.mjs
//   MIGRATION=/path/to/empty-or-broken.sql node supabase/tests/routine-id-household.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-routine-id-household.sql`;
const db = new PGlite();
let failures = 0;
let passes = 0;

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const check = (label, ok, detail) => {
  if (ok) passes++;
  else failures++;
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
// A signed-in user (API caller) or, with no uid, the owner (SQL editor, definer jobs).
const as = async (uid) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  if (uid) await db.exec("SET ROLE authenticated");
};
const owner = async (sql, params) => {
  await as(null);
  return q(sql, params);
};
// Each scenario runs even when an earlier one threw; a throw is one failure.
const scenario = async (name, fn) => {
  console.log(`\n--- ${name}`);
  try {
    await fn();
  } catch (e) {
    check(`${name}: ran to the end`, false, e.message);
  }
  await db.exec("RESET ROLE");
};

// --- The chain: billing-loopholes.test.mjs's, which ends with add-repeating-tasks.sql
// --- and fix-billing-loopholes.sql (today's file), plus the member's shared-house
// --- ticket policies as live (staging-migration/01-schema.sql).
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
await db.exec(`GRANT ALL ON public.app_switches TO authenticated`);
await db.exec(readFileSync(`${REPO}/fix-billing-loopholes.sql`, "utf8"));
// A member's own tasks in a house she's shared to, as live.
await db.exec(`
  CREATE OR REPLACE FUNCTION public.is_own_helper_profile(p_helper_id UUID) RETURNS BOOLEAN
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p_helper_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.helper_profiles WHERE id = p_helper_id AND user_id = auth.uid());
  $$;
  CREATE OR REPLACE FUNCTION public.my_household_ids() RETURNS SETOF UUID
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.current_household_id() WHERE public.current_household_id() IS NOT NULL
    UNION
    SELECT hh.household_id FROM public.helper_households hh
      JOIN public.helper_profiles hp ON hp.id = hh.helper_id
     WHERE hp.user_id = auth.uid() AND hp.status = 'ACTIVE';
  $$;
  GRANT EXECUTE ON FUNCTION public.is_own_helper_profile(UUID), public.my_household_ids() TO authenticated;
  DROP POLICY IF EXISTS tickets_own_read ON public.tickets;
  DROP POLICY IF EXISTS tickets_own_insert_shared ON public.tickets;
  DROP POLICY IF EXISTS tickets_own_update_shared ON public.tickets;
  CREATE POLICY tickets_own_read ON public.tickets FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.helper_profiles hp WHERE hp.id = tickets.helper_id AND hp.user_id = auth.uid()));
  CREATE POLICY tickets_own_insert_shared ON public.tickets FOR INSERT WITH CHECK (
    public.is_own_helper_profile(helper_id) AND household_id IN (SELECT public.my_household_ids()));
  CREATE POLICY tickets_own_update_shared ON public.tickets FOR UPDATE
    USING (public.is_own_helper_profile(helper_id) AND household_id IN (SELECT public.my_household_ids()))
    WITH CHECK (public.is_own_helper_profile(helper_id) AND household_id IN (SELECT public.my_household_ids()));
`);
console.log("chain applied");

// --- People and houses ---------------------------------------------------------------
const K = "00000000-0000-0000-0000-00000000000a"; // primary of KH1 and KH2 (one family)
const KC = "00000000-0000-0000-0000-00000000000b"; // co-manager of KH1
const E = "00000000-0000-0000-0000-00000000000c"; // primary of EH (another family): the attacker
const EC = "00000000-0000-0000-0000-00000000000d"; // co-manager of EH
const US = "00000000-0000-0000-0000-00000000000e"; // Sonia: employed in KH1, shared to KH2
const UE = "00000000-0000-0000-0000-00000000000f"; // Lita: employed in EH
const KH1 = "10000000-0000-0000-0000-000000000001";
const KH2 = "10000000-0000-0000-0000-000000000002";
const EH = "10000000-0000-0000-0000-000000000003";
const S = "20000000-0000-0000-0000-000000000001"; // Sonia's employment (KH1)
const L = "20000000-0000-0000-0000-000000000002"; // Lita's employment (EH)
const N = "20000000-0000-0000-0000-000000000003"; // Nena, KH2's own
const RK1 = "30000000-0000-0000-0000-000000000001"; // KH1 daily, Sonia
const RK1_FIRST_GONE = "30000000-0000-0000-0000-000000000002"; // KH1 daily, first task deleted
const RK1_GONE_NEXT = "30000000-0000-0000-0000-000000000003";
const RK2 = "30000000-0000-0000-0000-000000000004"; // KH2 daily, Sonia (shared)
const RK2N = "30000000-0000-0000-0000-000000000005"; // KH2 daily, Nena
const RE = "30000000-0000-0000-0000-000000000006"; // EH daily, Lita
const ONE_K = "30000000-0000-0000-0000-00000000abcd"; // KH1 one-off
const ONE_E = "30000000-0000-0000-0000-000000000008"; // EH one-off, the attacker's to re-point
const OLD_SQUAT = "30000000-0000-0000-0000-000000000009"; // EH, put there before the file

await owner(
  `INSERT INTO auth.users VALUES ('${K}'), ('${KC}'), ('${E}'), ('${EC}'), ('${US}'), ('${UE}')`,
);
await owner(
  `INSERT INTO households (id, name) VALUES ('${KH1}', 'Santos Main'), ('${KH2}', 'Santos Batangas'), ('${EH}', 'Cruz')`,
);
await owner(`INSERT INTO user_profiles VALUES
  ('${K}', '${KH1}', 'Rico Santos', 'primary_manager', now()),
  ('${KC}', '${KH1}', 'Ana Santos', 'co_manager', now()),
  ('${E}', '${EH}', 'Joy Cruz', 'primary_manager', now()),
  ('${EC}', '${EH}', 'Ben Cruz', 'co_manager', now()),
  ('${US}', '${KH1}', 'Sonia', 'helper', now()),
  ('${UE}', '${EH}', 'Lita', 'helper', now())`);
// K needs Premium to own two households.
const setSub = (who, endSql) =>
  owner(
    `INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, status, current_period_start, current_period_end)
     VALUES ($1, billing_current_version('premium'), 'monthly', 'active', (${endSql}) - interval '1 month', ${endSql})
     ON CONFLICT (manager_id) DO UPDATE SET plan_version_id = EXCLUDED.plan_version_id, addons = '[]',
       status = 'active', current_period_start = EXCLUDED.current_period_start,
       current_period_end = EXCLUDED.current_period_end, cancel_at_period_end = false`,
    [who],
  );
await setSub(K, "now() + interval '20 days'");
await setSub(E, "now() + interval '20 days'");
await owner(`INSERT INTO household_managers (household_id, user_id, role, added_at) VALUES
  ('${KH1}', '${K}', 'primary_manager', '2026-01-01'), ('${KH2}', '${K}', 'primary_manager', '2026-06-01'),
  ('${KH1}', '${KC}', 'co_manager', '2026-01-02'),
  ('${EH}', '${E}', 'primary_manager', '2026-01-01'), ('${EH}', '${EC}', 'co_manager', '2026-01-02')
  ON CONFLICT DO NOTHING`);
await owner(`INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status, created_at) VALUES
  ('${S}', '${US}', '${KH1}', 'Sonia', 'Yaya', 8000, 'monthly', 'ACTIVE', '2026-02-01'),
  ('${L}', '${UE}', '${EH}', 'Lita', 'House', 8000, 'monthly', 'ACTIVE', '2026-02-01'),
  ('${N}', NULL, '${KH2}', 'Nena', 'Cook', 8000, 'monthly', 'ACTIVE', '2026-07-01')`);
await owner(`INSERT INTO helper_households (helper_id, household_id) VALUES ('${S}', '${KH2}')`);

const days = (
  await owner(`SELECT jsonb_build_object(
    'd3', (now() AT TIME ZONE 'Asia/Manila')::date - 3,
    'd2', (now() AT TIME ZONE 'Asia/Manila')::date - 2,
    'd1', (now() AT TIME ZONE 'Asia/Manila')::date - 1,
    'today', (now() AT TIME ZONE 'Asia/Manila')::date,
    'p1', (now() AT TIME ZONE 'Asia/Manila')::date + 1,
    'p2', (now() AT TIME ZONE 'Asia/Manila')::date + 2,
    'p3', (now() AT TIME ZONE 'Asia/Manila')::date + 3,
    'p4', (now() AT TIME ZONE 'Asia/Manila')::date + 4,
    'p5', (now() AT TIME ZONE 'Asia/Manila')::date + 5,
    'p6', (now() AT TIME ZONE 'Asia/Manila')::date + 6,
    'p7', (now() AT TIME ZONE 'Asia/Manila')::date + 7,
    'p8', (now() AT TIME ZONE 'Asia/Manila')::date + 8,
    'p9', (now() AT TIME ZONE 'Asia/Manila')::date + 9) AS d`)
)[0].d;
const at = (day, hm = "08:00") => `${day}T${hm}:00+08:00`;
await owner(`INSERT INTO tickets (id, household_id, title, helper_id, scheduled_start, recurrence, routine_id, created_by) VALUES
  ('${RK1}', '${KH1}', 'Sweep the porch', '${S}', '${at(days.d2)}', '{daily}', '${RK1}', '${K}'),
  ('${RK1_FIRST_GONE}', '${KH1}', 'Feed the dog', '${S}', '${at(days.d3, "07:00")}', '{daily}', '${RK1_FIRST_GONE}', '${K}'),
  ('${RK1_GONE_NEXT}', '${KH1}', 'Feed the dog', '${S}', '${at(days.d2, "07:00")}', '{daily}', '${RK1_FIRST_GONE}', '${K}'),
  ('${RK2}', '${KH2}', 'Water the ferns', '${S}', '${at(days.d2, "09:00")}', '{daily}', '${RK2}', '${K}'),
  ('${RK2N}', '${KH2}', 'Cook rice', '${N}', '${at(days.d2, "06:00")}', '{daily}', '${RK2N}', '${K}'),
  ('${RE}', '${EH}', 'Wash the car', '${L}', '${at(days.d2, "10:00")}', '{daily}', '${RE}', '${E}'),
  ('${ONE_K}', '${KH1}', 'Fix the gate', '${S}', '${at(days.d1, "11:00")}', NULL, NULL, '${K}'),
  ('${ONE_E}', '${EH}', 'Buy paint', '${L}', '${at(days.d1, "11:00")}', NULL, NULL, '${E}')`);
// The first task of a series deleted (the series goes on from its newest task).
await owner(`DELETE FROM tickets WHERE id = $1`, [RK1_FIRST_GONE]);
// A squat made before this file, as the old schema allowed: another household
// naming KH1's series for day p9, repeating daily (so EH's own spawn would try
// to continue it), so dev may hold such rows when the file is applied.
await owner(
  `INSERT INTO tickets (id, household_id, title, helper_id, scheduled_start, recurrence, routine_id, occurrence_date, created_by)
   VALUES ($1, $2, 'x', NULL, $3, '{daily}', $4, $5, $6)`,
  [OLD_SQUAT, EH, at(days.p9, "06:00"), RK1, days.p9, E],
);

// --- The file, twice, collecting its notices ---------------------------------------------
const notices = [];
const migration = readFileSync(MIGRATION, "utf8");
const apply = async () => {
  await as(null);
  await db.exec(migration, { onNotice: (n) => notices.push(n.message) });
};
let applyErr = await errorOf(apply);
check("applies over a cross-household squat already in the data", applyErr === null, applyErr);
const reErr = await errorOf(apply);
check("and a second run is fine", reErr === null, reErr);
console.log(`migration applied twice: ${MIGRATION.split(/[\\/]/).pop()}`);
check(
  "it reports the old cross-household series with a NOTICE",
  notices.some((m) => /another household/i.test(m) && /\b1\b/.test(m)),
  notices,
);
check(
  "and deletes nothing",
  (await owner(`SELECT routine_id FROM tickets WHERE id = $1`, [OLD_SQUAT]))[0]?.routine_id === RK1,
);
const idx = await owner(
  `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'tickets'
    AND indexdef LIKE 'CREATE UNIQUE INDEX%' AND indexdef LIKE '%routine_id%'`,
);
check(
  "one unique series-day index, by household, under the old name",
  idx.length === 1 &&
    idx[0].indexname === "tickets_one_per_series_day" &&
    /\(routine_id, household_id, occurrence_date\)/.test(idx[0].indexdef) &&
    /WHERE \(\(routine_id IS NOT NULL\) AND \(occurrence_date IS NOT NULL\)\)/.test(
      idx[0].indexdef,
    ),
  idx,
);

// --- Helpers ---------------------------------------------------------------------------------
const spawn = async (household, day) =>
  Number((await owner(`SELECT spawn_routine_tasks_for($1, $2::date) AS n`, [household, day]))[0].n);
const occ = async (household, series, day) =>
  Number(
    (
      await owner(
        `SELECT count(*) AS n FROM tickets WHERE household_id = $1 AND routine_id = $2 AND occurrence_date = $3::date`,
        [household, series, day],
      )
    )[0].n,
  );
const ticketRow = async (id) =>
  (
    await owner(
      `SELECT household_id, routine_id, occurrence_date::text AS day, recurrence, title FROM tickets WHERE id = $1`,
      [id],
    )
  )[0] ?? null;
const countAll = async () => Number((await owner(`SELECT count(*) AS n FROM tickets`))[0].n);
// One write as uid: { err, n }.
const attempt = async (uid, sql, params = []) => {
  await as(uid);
  try {
    const res = await db.query(sql, params);
    return { err: null, n: res.affectedRows ?? 0 };
  } catch (e) {
    return { err: e.message, n: 0 };
  }
};
const OTHER = /another household/;

// --- The squat, by insert ----------------------------------------------------------------------
await scenario("another household's manager squats KH1's routine", async () => {
  for (const [who, uid, day, withDay] of [
    ["main manager", E, days.p1, true],
    ["main manager, day left to the trigger", E, days.p2, false],
    ["co-manager", EC, days.p4, true],
  ]) {
    const before = await countAll();
    const r = await attempt(
      uid,
      withDay
        ? `INSERT INTO tickets (household_id, title, scheduled_start, routine_id, occurrence_date, created_by)
           VALUES ($1, 'mine', $2, $3, $4::date, $5)`
        : `INSERT INTO tickets (household_id, title, scheduled_start, routine_id, created_by)
           VALUES ($1, 'mine', $2, $3, $4)`,
      withDay ? [EH, at(day, "08:00"), RK1, day, uid] : [EH, at(day, "08:00"), RK1, uid],
    );
    check(
      `${who}: the insert naming KH1's series is refused`,
      r.err !== null && OTHER.test(r.err),
      r,
    );
    check(`${who}: nothing was added`, (await countAll()) === before);
    check(
      `${who}: KH1's spawn still makes ${day}'s task`,
      (await spawn(KH1, day)) >= 1 && (await occ(KH1, RK1, day)) === 1,
      { day, occ: await occ(KH1, RK1, day) },
    );
  }
  // With repeat days, looking like a routine of her own.
  let r = await attempt(
    E,
    `INSERT INTO tickets (household_id, title, scheduled_start, recurrence, routine_id, occurrence_date, created_by)
     VALUES ($1, 'mine', $2, '{daily}', $3, $4::date, $5)`,
    [EH, at(days.p5), RK2, days.p5, E],
  );
  check("with recurrence, naming KH2's series: refused", r.err !== null && OTHER.test(r.err), r);
  // The series whose first task was deleted: its id is free as a ticket id.
  r = await attempt(
    E,
    `INSERT INTO tickets (id, household_id, title, scheduled_start, recurrence, routine_id, occurrence_date, created_by)
     VALUES ($1::uuid, $2, 'mine', $3, '{daily}', $6, $4::date, $5)`,
    [RK1_FIRST_GONE, EH, at(days.p5), days.p5, E, RK1_FIRST_GONE],
  );
  check(
    "taking a deleted first task's id as her own new routine's id: refused",
    r.err !== null && OTHER.test(r.err),
    r,
  );
  check(
    "and that series still spawns in KH1",
    (await spawn(KH1, days.p5)) >= 1 && (await occ(KH1, RK1_FIRST_GONE, days.p5)) === 1,
  );
  r = await attempt(
    E,
    `INSERT INTO tickets (household_id, title, scheduled_start, routine_id, created_by)
     VALUES ($1, 'mine', $2, $3, $4)`,
    [EH, at(days.p6), ONE_K, E],
  );
  check(
    "naming another household's one-off ticket id: refused",
    r.err !== null && OTHER.test(r.err),
    r,
  );
  r = await attempt(
    E,
    `INSERT INTO tickets (household_id, title, scheduled_start, routine_id, created_by)
     VALUES ($1, 'mine', $2, upper($3), $4)`,
    [EH, at(days.p7, "12:00"), ONE_K, E],
  );
  check("the same id in capitals: refused", r.err !== null && OTHER.test(r.err), r);
});

// --- The squat, by update and upsert --------------------------------------------------------------
await scenario("another household's manager re-points a ticket of their own", async () => {
  for (const [label, set, params] of [
    ["routine_id and the day", `SET routine_id = $2, occurrence_date = $3::date`, [RK1, days.p6]],
    [
      "routine_id, day and repeat",
      `SET routine_id = $2, occurrence_date = $3::date, recurrence = '{daily}'`,
      [RK2, days.p6],
    ],
    ["routine_id only (day set separately later)", `SET routine_id = $2`, [RK2N]],
  ]) {
    const before = await ticketRow(ONE_E);
    const r = await attempt(E, `UPDATE tickets ${set} WHERE id = $1`, [ONE_E, ...params]);
    const after = await ticketRow(ONE_E);
    check(
      `update ${label}: refused, the row unchanged`,
      r.err !== null && OTHER.test(r.err) && JSON.stringify(before) === JSON.stringify(after),
      { r, after },
    );
  }
  check(
    "KH1 still spawns that day",
    (await spawn(KH1, days.p6)) >= 1 && (await occ(KH1, RK1, days.p6)) === 1,
  );
  check("so does KH2", (await spawn(KH2, days.p6)) >= 1 && (await occ(KH2, RK2, days.p6)) === 1);
  // PostgREST upsert (Prefer: resolution=merge-duplicates) over her own ticket.
  const before = await ticketRow(ONE_E);
  const r = await attempt(
    E,
    `INSERT INTO tickets (id, household_id, title, scheduled_start, routine_id, occurrence_date)
     VALUES ($1, $2, 'Buy paint', $3, $4, $5::date)
     ON CONFLICT (id) DO UPDATE SET routine_id = EXCLUDED.routine_id, occurrence_date = EXCLUDED.occurrence_date`,
    [ONE_E, EH, at(days.p7), RK1, days.p7],
  );
  check(
    "upsert over her own ticket naming KH1's series: refused",
    r.err !== null &&
      OTHER.test(r.err) &&
      JSON.stringify(before) === JSON.stringify(await ticketRow(ONE_E)),
    r,
  );
  check("KH1 spawns p7", (await spawn(KH1, days.p7)) >= 1 && (await occ(KH1, RK1, days.p7)) === 1);
});

// --- Members and the family's own manager ------------------------------------------------------------
await scenario(
  "a member shared to KH2 names KH1's series there; K names KH1's in KH2",
  async () => {
    let r = await attempt(
      US,
      `INSERT INTO tickets (household_id, title, helper_id, scheduled_start, routine_id, occurrence_date)
     VALUES ($1, 'mine', $2, $3, $4, $5::date)`,
      [KH2, S, at(days.p8), RK1, days.p8],
    );
    check(
      "the member, in the house she's shared to: refused",
      r.err !== null && OTHER.test(r.err),
      r,
    );
    // K's account is in KH1 now; move it to KH2 as switch_household would.
    await owner(`UPDATE user_profiles SET household_id = $1 WHERE id = $2`, [KH2, K]);
    r = await attempt(
      K,
      `INSERT INTO tickets (household_id, title, scheduled_start, routine_id, occurrence_date, created_by)
     VALUES ($1, 'copy', $2, $3, $4::date, $5)`,
      [KH2, at(days.p9), RK1, days.p9, K],
    );
    check(
      "the family's manager, from the other house: refused (a series is one household's)",
      r.err !== null && OTHER.test(r.err),
      r,
    );
    await owner(`UPDATE user_profiles SET household_id = $1 WHERE id = $2`, [KH1, K]);
    check(
      "KH1 spawns p8",
      (await spawn(KH1, days.p8)) >= 1 && (await occ(KH1, RK1, days.p8)) === 1,
    );
  },
);

// --- The squat already in the data before the file -------------------------------------------------------
await scenario("the old squat stops blocking", async () => {
  const made = await spawn(KH1, days.p9);
  check(
    "KH1 gets its p9 task although another household already holds that series and day",
    (await occ(KH1, RK1, days.p9)) === 1,
    { made },
  );
  const r = await attempt(
    E,
    `INSERT INTO tickets (household_id, title, scheduled_start, routine_id, occurrence_date, created_by)
     VALUES ($1, 'mine', $2, $3, $4::date, $5)`,
    [EH, at(days.p8, "06:00"), RK1, days.p8, E],
  );
  check(
    "EH can't add to the squatted series through the API although it holds a row of it",
    r.err !== null && OTHER.test(r.err),
    r,
  );
  // EH's newest task of the squat is p9 and repeats: its spawn will continue it.
  const day = (await one(`SELECT ($1::date + 1)::text AS d`, [days.p9])).d;
  const err = await errorOf(() => spawn(EH, day));
  check("EH's own spawn doesn't fail on its old repeating squat", err === null, err);
  check("EH's own routine comes that day", (await occ(EH, RE, day)) === 1);
  const all = await errorOf(() => owner(`SELECT spawn_routine_tasks_everywhere()`));
  check("nor does the hourly every-household job", all === null, all);
  await as(E);
  const probe = await errorOf(() =>
    q(`SELECT tickets_series_household_ok($1, $2, gen_random_uuid(), true) AS ok`, [RK1, EH]),
  );
  check(
    "the cross-household lookup can't be called through the API to probe",
    probe !== null,
    probe,
  );
});

// --- A made-up id ---------------------------------------------------------------------------------------
await scenario("made-up routine ids", async () => {
  for (const id of ["made-up-routine", "30000000-0000-0000-0000-0000000000ff"]) {
    const r = await attempt(
      E,
      `INSERT INTO tickets (household_id, title, scheduled_start, routine_id, created_by)
       VALUES ($1, 'mine', $2, $3, $4)`,
      [EH, at(days.p1, "15:00"), id, E],
    );
    check(
      `"${id}" names nobody's series: a new series of her own household (as before)`,
      r.err === null && r.n === 1,
      r,
    );
  }
  check(
    "and KH1 is untouched by them",
    (await spawn(KH1, days.p1)) === 0 && (await occ(KH1, RK1, days.p1)) === 1,
  );
});

// --- Own routines every day, once ---------------------------------------------------------------------------
await scenario("each household's routines spawn every day, once", async () => {
  const series = [
    [KH1, RK1],
    [KH1, RK1_FIRST_GONE],
    [KH2, RK2],
    [KH2, RK2N],
    [EH, RE],
  ];
  let bad = [];
  // After every day the scenarios above already asked for (the spawn only goes forward).
  const loop = (
    await owner(
      `SELECT array_agg(($1::date + g)::text ORDER BY g) AS d FROM generate_series(10, 19) g`,
      [days.today],
    )
  )[0].d;
  for (const day of loop) {
    for (const h of [KH1, KH2, EH]) await spawn(h, day);
    const again = (await spawn(KH1, day)) + (await spawn(KH2, day)) + (await spawn(EH, day));
    if (again !== 0) bad.push({ day, again });
    for (const [h, s] of series) {
      const n = await occ(h, s, day);
      if (n !== 1) bad.push({ day, h, s, n });
    }
  }
  check(
    "one task per series per day, ten days, and a second spawn makes nothing",
    bad.length === 0,
    bad,
  );
  const dups = await owner(
    `SELECT household_id, routine_id, occurrence_date FROM tickets WHERE routine_id IS NOT NULL AND occurrence_date IS NOT NULL
      GROUP BY 1, 2, 3 HAVING count(*) > 1`,
  );
  check("no household holds two of one series on one day", dups.length === 0, dups);
  const sonia = await owner(
    `SELECT household_id, count(*)::int AS n FROM tickets WHERE helper_id = $1 AND occurrence_date = $2::date
      GROUP BY household_id ORDER BY household_id`,
    [S, loop[9]],
  );
  check(
    "shared staff: Sonia gets KH1's chores and KH2's own, each from its own house",
    JSON.stringify(sonia) ===
      JSON.stringify([
        { household_id: KH1, n: 2 },
        { household_id: KH2, n: 1 },
      ]),
    sonia,
  );
  // The database still refuses a second one in the same household.
  const r = await attempt(
    K,
    `INSERT INTO tickets (household_id, title, scheduled_start, routine_id, occurrence_date, recurrence, created_by)
     VALUES ($1, 'Sweep the porch', $2, $3, $4::date, '{daily}', $5)`,
    [KH1, at(loop[9], "17:00"), RK1, loop[9], K],
  );
  check(
    "a second of a series on one day in its own house: unique violation",
    /duplicate key|unique/.test(r.err ?? ""),
    r,
  );
  check(
    "spawn_routine_tasks() (the web's call) still answers",
    await (async () => {
      await as(K);
      const n = (await one(`SELECT spawn_routine_tasks() AS n`)).n;
      return Number(n) === 0;
    })(),
  );
});

// --- New routines, the web's fallback, edits and stopping ------------------------------------------------------
await scenario("creating, editing and stopping a routine", async () => {
  // The web: a random id that is also the routine_id (task.actions.ts insertTicketFn).
  const id = "30000000-0000-0000-0000-0000000000a1";
  let r = await attempt(
    K,
    `INSERT INTO tickets (id, household_id, title, helper_id, scheduled_start, recurrence, routine_id, created_by)
     VALUES ($1::uuid, $2, 'Iron the shirts', $3, $4, '{daily}', $6, $5)`,
    [id, KH1, S, at(days.today, "14:00"), K, id],
  );
  check("a new routine the web's way (routine_id = its own id)", r.err === null && r.n === 1, r);
  await as(KC);
  const viaTrigger = await one(
    `INSERT INTO tickets (household_id, title, helper_id, scheduled_start, recurrence, created_by)
     VALUES ($1, 'Mop the floor', $2, $3, '{Mon,Thu}', $4) RETURNING id, routine_id`,
    [KH1, S, at(days.today, "16:00"), KC],
  );
  check(
    "a new routine with no routine_id (the trigger names it), by the co-manager",
    viaTrigger.routine_id === viaTrigger.id,
    viaTrigger,
  );
  check(
    "the new routine spawns tomorrow",
    (await spawn(KH1, days.p1)) >= 1 && (await occ(KH1, id, days.p1)) === 1,
  );
  // The web's fallback (insertRoutineTasksFn): the next day of its own series.
  r = await attempt(
    K,
    `INSERT INTO tickets (household_id, title, helper_id, scheduled_start, recurrence, routine_id, created_by)
     VALUES ($1, 'Iron the shirts', $2, $3, '{daily}', $4, $5)`,
    [KH1, S, at(days.p2, "14:00"), id, K],
  );
  check("the web's fallback insert of its own series' next day", r.err === null && r.n === 1, r);
  // Editing the newest task (Pass page): title and time; the web sends routine_id unchanged too.
  const newest = (
    await owner(
      `SELECT id FROM tickets WHERE routine_id = $1 ORDER BY occurrence_date DESC LIMIT 1`,
      [id],
    )
  )[0].id;
  r = await attempt(
    K,
    `UPDATE tickets SET title = 'Iron and fold', scheduled_start = $2, routine_id = routine_id, household_id = household_id WHERE id = $1`,
    [newest, at(days.p2, "15:00")],
  );
  check(
    "editing a routine's newest task (routine_id and household sent unchanged)",
    r.err === null && r.n === 1,
    r,
  );
  await spawn(KH1, days.p3);
  check(
    "the edit carries to the next day",
    (
      await owner(
        `SELECT title FROM tickets WHERE routine_id = $1 AND occurrence_date = $2::date`,
        [id, days.p3],
      )
    )[0]?.title === "Iron and fold",
  );
  // A one-off of its own household joining its own series by update (apps don't, owner may).
  r = await attempt(
    K,
    `UPDATE tickets SET routine_id = $2, occurrence_date = $3::date WHERE id = $1`,
    [ONE_K, id, days.d1],
  );
  check(
    "re-pointing a ticket at a series of its own household still works",
    r.err === null && r.n === 1,
    r,
  );
  // Stopping (task.actions.ts stopRepeatFn).
  r = await attempt(
    K,
    `UPDATE tickets SET recurrence = NULL WHERE household_id = $1 AND (routine_id = $2 OR id::text = $2)`,
    [KH1, id],
  );
  check("stopping the routine", r.err === null && r.n >= 3, r);
  check(
    "nothing comes after it is stopped",
    (await spawn(KH1, days.p4)) >= 0 && (await occ(KH1, id, days.p4)) === 0,
  );
});

// --- A paused household (fix-billing-loopholes.sql M5 must still hold) -----------------------------------------
await scenario("a paused household", async () => {
  // Lapse past grace: restricted is Free, one household; KH2 (the newer) is paused.
  await setSub(K, "now() - interval '30 days'");
  const paused = (await owner(`SELECT billing_household_paused($1) AS p`, [KH2]))[0].p;
  check(
    "KH2 is paused, KH1 is not",
    paused === true &&
      (await owner(`SELECT billing_household_paused($1) AS p`, [KH1]))[0].p === false,
  );
  const day = (await one(`SELECT ($1::date + 20)::text AS d`, [days.today])).d;
  // The day after the ten above (the spawn reads the five weeks before p_day).
  const n = await spawn(KH2, day);
  check(
    "the spawn still makes KH2's routines in a paused house (shared staff included)",
    n === 2 && (await occ(KH2, RK2, day)) === 1 && (await occ(KH2, RK2N, day)) === 1,
    { n },
  );
  check("asked again: nothing twice", (await spawn(KH2, day)) === 0);
  await owner(`UPDATE user_profiles SET household_id = $1 WHERE id = $2`, [KH2, K]);
  let r = await attempt(
    K,
    `INSERT INTO tickets (household_id, title, scheduled_start, routine_id, created_by) VALUES ($1, 'x', $2, 'made-up-routine', $3)`,
    [KH2, at(day, "13:00"), K],
  );
  check(
    "paused: a made-up routine_id is still refused as paused (M5)",
    /household is paused/.test(r.err ?? ""),
    r,
  );
  r = await attempt(
    K,
    `INSERT INTO tickets (household_id, title, scheduled_start, routine_id, created_by) VALUES ($1, 'x', $2, $3, $4)`,
    [KH2, at(day, "13:00"), RE, K],
  );
  check("paused: another household's series is refused", r.err !== null, r);
  await owner(`UPDATE user_profiles SET household_id = $1 WHERE id = $2`, [KH1, K]);
  await setSub(K, "now() + interval '20 days'");
});

// --- Every writer, the owner included ------------------------------------------------------------------------------
await scenario("the SQL editor and definer functions are held to it too", async () => {
  let err = await errorOf(() =>
    owner(
      `INSERT INTO tickets (household_id, title, scheduled_start, routine_id, occurrence_date) VALUES ($1, 'x', $2, $3, $4::date)`,
      [EH, at(days.p9, "19:00"), RK2, days.p9],
    ),
  );
  check(
    "the owner naming another household's series: refused",
    err !== null && OTHER.test(err),
    err,
  );
  // Moving a series' task to another household, leaving its series behind.
  for (const [label, series] of [
    ["its first task stays behind", RK2N],
    ["its first task deleted, the others stay behind", RK1_FIRST_GONE],
  ]) {
    const lone = (
      await owner(
        `SELECT id FROM tickets WHERE routine_id = $1 ORDER BY occurrence_date DESC LIMIT 1`,
        [series],
      )
    )[0].id;
    err = await errorOf(() =>
      owner(`UPDATE tickets SET household_id = $2 WHERE id = $1`, [lone, EH]),
    );
    check(
      `moving a series' newest task to another household (${label}): refused`,
      err !== null && OTHER.test(err),
      err,
    );
  }
  // A routine's only task can move with its series.
  const solo = (
    await owner(
      `INSERT INTO tickets (household_id, title, scheduled_start, recurrence, created_by) VALUES ($1, 'solo', $2, '{daily}', $3) RETURNING id`,
      [KH1, at(days.today, "18:00"), K],
    )
  )[0].id;
  err = await errorOf(() =>
    owner(`UPDATE tickets SET household_id = $2 WHERE id = $1`, [solo, KH2]),
  );
  check("a series' only task moving to another household: allowed", err === null, err);
});

console.log(failures ? `\n${failures} FAILED, ${passes} passed` : `\nall ${passes} passed`);
process.exit(failures ? 1 : 0);
