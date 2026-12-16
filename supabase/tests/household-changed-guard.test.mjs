// Runs add-household-changed-guard.sql against a real Postgres (PGlite), on the
// manager, billing, appointment and repeating-task chain as live. The race it
// closes: Ben's screen shows Main House (H1), his phone switches the account to
// Beach House (H2), then the stale screen's call arrives. Each function that
// acts on "the household the account is in now" did it to Beach House; with
// the household the screen showed (p_household_id), it must refuse with
// HOUSEHOLD_CHANGED and change nothing, and act normally when it matches.
// Callers that don't send p_household_id (the live web until it is rewired)
// must get exactly today's behaviour. Both call shapes are resolved the way
// PostgREST resolves named arguments (by name set), which must never be
// ambiguous. The check must hold the caller's profile row locked until the
// transaction ends (that is what makes it atomic against a switch).
//
//   node supabase/tests/household-changed-guard.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/household-changed-guard.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/add-household-changed-guard.sql`;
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
  await db.exec(uid ? "SET ROLE authenticated" : "SET ROLE anon");
};
const owner = async (sql, params) => {
  await db.exec("RESET ROLE");
  return q(sql, params);
};
/** Puts a membership back as the SQL editor would, past the plan-limit trigger (setup only). */
const restoreMembership = async (values) => {
  await db.exec("RESET ROLE");
  await db.exec("SET session_replication_role = replica");
  try {
    await q(
      `INSERT INTO household_managers (household_id, user_id, role, added_at) VALUES ${values}`,
    );
  } finally {
    await db.exec("SET session_replication_role = origin");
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
                      ADD COLUMN reschedule_notice JSONB,
                      ADD COLUMN recurrence TEXT[],
                      ADD COLUMN duration_minutes INT,
                      ADD COLUMN from_household_id UUID,
                      ADD COLUMN from_place_id UUID,
                      ADD COLUMN to_household_id UUID,
                      ADD COLUMN to_place_id UUID;
  ALTER TABLE tickets ALTER COLUMN helper_id DROP NOT NULL;
  ALTER TABLE quick_utos ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE appointments ADD COLUMN scheduled_time TIMESTAMPTZ NOT NULL DEFAULT now(),
                           ADD COLUMN recipe_type TEXT;
  ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
  CREATE POLICY appointments_isolation ON appointments FOR ALL USING (household_id = public.current_household_id());
  ALTER TABLE rest_off_requests ADD COLUMN start_time TIME, ADD COLUMN end_time TIME,
                                ADD COLUMN reason TEXT, ADD COLUMN created_at TIMESTAMPTZ DEFAULT now();
  CREATE TABLE public.leave_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    helper_id UUID NOT NULL REFERENCES public.helper_profiles(id) ON DELETE CASCADE,
    start_date DATE NOT NULL, end_date DATE NOT NULL, status TEXT NOT NULL DEFAULT 'pending');
  CREATE TABLE public.helper_households (
    helper_id UUID NOT NULL REFERENCES public.helper_profiles(id) ON DELETE CASCADE,
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    PRIMARY KEY (helper_id, household_id));
  CREATE FUNCTION public.helper_works_in(p_helper_id UUID, p_household_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.helper_profiles WHERE id = p_helper_id AND household_id = p_household_id)
        OR EXISTS (SELECT 1 FROM public.helper_households WHERE helper_id = p_helper_id AND household_id = p_household_id);
  $$;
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
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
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
  "add-appointment-atomic-writes.sql",
  "add-appointment-location.sql",
  "fix-billing-wording.sql",
  "add-repeating-tasks.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8").split("-- @schedule")[0]);
}
await db.exec(`GRANT ALL ON public.app_switches TO authenticated`);

const H1 = "10000000-0000-0000-0000-000000000001"; // Main House: what the stale screen shows
const H2 = "10000000-0000-0000-0000-000000000002"; // Beach House: where the phone moved the account
const H3 = "10000000-0000-0000-0000-000000000003"; // another family
const BEN = "00000000-0000-0000-0000-00000000000a"; // main manager of H1 and H2
const CARL = "00000000-0000-0000-0000-00000000000b"; // co-manager of H1 and H2
const DINA = "00000000-0000-0000-0000-000000000011"; // co-manager of H1 and H2 (leaves)
const ROSA = "00000000-0000-0000-0000-00000000000d"; // member of H1, shared into H2
const JOY = "00000000-0000-0000-0000-00000000000f"; // main manager of H3
const HP_ROSA = "20000000-0000-0000-0000-000000000001";

await owner(
  `INSERT INTO auth.users VALUES ('${BEN}'), ('${CARL}'), ('${DINA}'), ('${ROSA}'), ('${JOY}')`,
);
await owner(
  `INSERT INTO households (id, name) VALUES ('${H1}', 'Main House'), ('${H2}', 'Beach House'), ('${H3}', 'Cruz')`,
);
await owner(`INSERT INTO user_profiles VALUES
  ('${BEN}', '${H1}', 'Ben', 'primary_manager', now()), ('${CARL}', '${H1}', 'Carl', 'co_manager', now()),
  ('${DINA}', '${H1}', 'Dina', 'co_manager', now()),
  ('${ROSA}', '${H1}', 'Rosa', 'helper', now()), ('${JOY}', '${H3}', 'Joy', 'primary_manager', now())`);
await owner(`INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, addons, status, current_period_start, current_period_end)
  VALUES ('${BEN}', billing_current_version('premium'), 'monthly', '[]', 'active', now() - interval '1 day', now() + interval '20 days')`);
await owner(`INSERT INTO household_managers (household_id, user_id, role, added_at) VALUES
  ('${H1}', '${BEN}', 'primary_manager', '2026-01-01'), ('${H2}', '${BEN}', 'primary_manager', '2026-02-01'),
  ('${H1}', '${CARL}', 'co_manager', '2026-03-01'), ('${H2}', '${CARL}', 'co_manager', '2026-03-02'),
  ('${H1}', '${DINA}', 'co_manager', '2026-03-01'), ('${H2}', '${DINA}', 'co_manager', '2026-03-02'),
  ('${H3}', '${JOY}', 'primary_manager', '2026-01-01')
  ON CONFLICT DO NOTHING`);
await owner(`INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status)
  VALUES ('${HP_ROSA}', '${ROSA}', '${H1}', 'Rosa', 'Driver', 9000, 'monthly', 'ACTIVE')`);
await owner(
  `INSERT INTO helper_households (helper_id, household_id) VALUES ('${HP_ROSA}', '${H2}')`,
);
// A daily routine in each house, last made yesterday.
await owner(`INSERT INTO tickets (household_id, title, scheduled_start, recurrence, routine_id, created_by) VALUES
  ('${H1}', 'Sweep the porch', now() - interval '1 day', '{daily}', 'r-main', '${BEN}'),
  ('${H2}', 'Water the plants', now() - interval '1 day', '{daily}', 'r-beach', '${BEN}')`);

const currentOf = async (uid) =>
  (await owner(`SELECT household_id FROM user_profiles WHERE id = $1`, [uid]))[0].household_id;
const rolesOf = async (uid) =>
  (
    await owner(
      `SELECT household_id, role FROM household_managers WHERE user_id = $1 ORDER BY household_id`,
      [uid],
    )
  ).map((r) => `${r.household_id.slice(-1)}:${r.role}`);
/** Ben (or anyone) puts the account in a household, as the phone does. */
const switchTo = async (uid, hh) => {
  await as(uid);
  await q(`SELECT * FROM switch_household($1)`, [hh]);
};

// PostgREST resolves an RPC by name and the set of argument names sent: a
// candidate takes every name sent, and every parameter without a default is
// among them. More than one candidate is PGRST203, none is PGRST202.
const candidates = async (name, keys) => {
  const rows = await owner(
    `SELECT p.oid::regprocedure::text AS sig, array_to_json(p.proargnames) AS names,
            array_to_json(p.proargmodes) AS modes, p.pronargs AS nargs, p.pronargdefaults AS ndefaults
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = $1`,
    [name],
  );
  return rows
    .filter((r) => {
      const names = r.names ?? [];
      const modes = r.modes ?? names.map(() => "i");
      const inNames = names.filter((_, i) => ["i", "b", "v"].includes(modes[i]));
      const required = inNames.slice(0, r.nargs - r.ndefaults);
      return keys.every((k) => inNames.includes(k)) && required.every((k) => keys.includes(k));
    })
    .map((r) => r.sig);
};
/** The call PostgREST makes once it has picked the function: named notation. */
const rpc = async (name, args) => {
  const keys = Object.keys(args);
  const sql = `SELECT * FROM public.${name}(${keys.map((k, i) => `${k} := $${i + 1}`).join(", ")})`;
  try {
    return { rows: await q(sql, Object.values(args)) };
  } catch (e) {
    return { error: e.message, code: e.code, detail: e.detail, hint: e.hint };
  }
};
const changed = (r, hh) =>
  r.error === "HOUSEHOLD_CHANGED" &&
  r.code === "P0001" &&
  r.detail === (hh ?? "") &&
  r.hint === "household_changed";

const OLD_SIGS = [
  "create_appointment_with_preps(text,timestamp with time zone,text,jsonb)",
  "create_manager_invite(text)",
  "remove_manager(uuid)",
  "set_manager_role(uuid,text)",
  "leave_household()",
  "spawn_routine_tasks()",
];
const fnMeta = async (sig) =>
  (
    await owner(
      `SELECT md5(p.prosrc) AS src, p.proacl::text AS acl, p.prosecdef AS secdef,
              p.proconfig::text AS config, p.provolatile AS vol, pg_get_function_result(p.oid) AS result
         FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
      [`public.${sig}`],
    )
  )[0];
const oldBefore = {};
for (const s of OLD_SIGS) oldBefore[s] = await fnMeta(s);

// --- Before the file: the race lands in the other household (the finding) ---------------
await switchTo(BEN, H2); // the stale screen still shows H1
await as(BEN);
let r = await rpc("remove_manager", { p_user_id: CARL });
check(
  "before: the stale Main House screen's 'remove Carl' removes him from Beach House",
  !r.error && JSON.stringify(await rolesOf(CARL)) === JSON.stringify(["1:co_manager"]),
  { r, roles: await rolesOf(CARL) },
);
await restoreMembership(`('${H2}', '${CARL}', 'co_manager', '2026-03-02')`);
await owner(`DELETE FROM manager_invites`);
await as(BEN);
r = await rpc("create_manager_invite", { p_role: "co_manager" });
const stray = r.rows?.[0]?.id;
check(
  "before: its 'new co-manager code' is made for Beach House",
  (await owner(`SELECT household_id FROM manager_invites WHERE id = $1`, [stray]))[0]
    ?.household_id === H2,
  r,
);
await owner(`DELETE FROM manager_invites`);
check(
  "before: nothing in the database can tell (no function takes the shown household)",
  (await candidates("remove_manager", ["p_user_id", "p_household_id"])).length === 0,
);

// --- The file --------------------------------------------------------------------------
await db.exec("RESET ROLE");
await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log("migration applied twice");

for (const s of OLD_SIGS) {
  check(
    `${s}: untouched (body, grants, security, volatility, result)`,
    JSON.stringify(await fnMeta(s)) === JSON.stringify(oldBefore[s]),
  );
}
const NEW_SIGS = [
  ["create_appointment_with_preps(text,timestamp with time zone,text,jsonb,uuid)", OLD_SIGS[0]],
  ["create_manager_invite(text,uuid)", OLD_SIGS[1]],
  ["remove_manager(uuid,uuid)", OLD_SIGS[2]],
  ["set_manager_role(uuid,text,uuid)", OLD_SIGS[3]],
  ["leave_household(uuid)", OLD_SIGS[4]],
  ["spawn_routine_tasks(uuid)", OLD_SIGS[5]],
];
for (const [sig, old] of NEW_SIGS) {
  const m = await fnMeta(sig);
  const priv = await owner(
    `SELECT has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') AS anon,
            has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS auth`,
    [`public.${sig}`],
  );
  check(
    `${sig}: SECURITY DEFINER, search_path public, volatile, same result as the original, authenticated only`,
    m?.secdef &&
      m.config === "{search_path=public}" &&
      m.vol === "v" &&
      m.result === oldBefore[old].result &&
      priv[0].anon === false &&
      priv[0].auth === true,
    { m, priv },
  );
}
check(
  "assert_household_unchanged is internal: not callable by app users",
  (
    await owner(
      `SELECT has_function_privilege('authenticated', 'public.assert_household_unchanged(uuid)', 'EXECUTE') OR
              has_function_privilege('anon', 'public.assert_household_unchanged(uuid)', 'EXECUTE') AS x`,
    )
  )[0].x === false,
);

// --- PostgREST resolution: both shapes, never ambiguous ----------------------------------
for (const [i, [name, oldKeys]] of [
  ["create_appointment_with_preps", ["p_title", "p_scheduled_time", "p_recipe_type", "p_preps"]],
  ["create_manager_invite", ["p_role"]],
  ["remove_manager", ["p_user_id"]],
  ["set_manager_role", ["p_user_id", "p_role"]],
  ["leave_household", []],
  ["spawn_routine_tasks", []],
].entries()) {
  const oldShape = await candidates(name, oldKeys);
  const newShape = await candidates(name, [...oldKeys, "p_household_id"]);
  check(
    `PostgREST: ${name} with the old argument names resolves to the original only`,
    JSON.stringify(oldShape) === JSON.stringify([OLD_SIGS[i]]),
    oldShape,
  );
  check(
    `PostgREST: ${name} with p_household_id added resolves to the new overload only`,
    JSON.stringify(newShape) === JSON.stringify([NEW_SIGS[i][0]]),
    newShape,
  );
}

// --- The race, with the shown household: refused, nothing changed ----------------------
await switchTo(BEN, H1);
await switchTo(BEN, H2); // stale H1 screen again
check("setup: Ben's account is in Beach House", (await currentOf(BEN)) === H2);

await as(BEN);
r = await rpc("remove_manager", { p_user_id: CARL, p_household_id: H1 });
check("remove_manager(Carl, shown H1) while in H2: HOUSEHOLD_CHANGED", changed(r, H2), r);
check(
  "Carl still manages both",
  JSON.stringify(await rolesOf(CARL)) === JSON.stringify(["1:co_manager", "2:co_manager"]),
  await rolesOf(CARL),
);
await as(BEN);
r = await rpc("set_manager_role", {
  p_user_id: CARL,
  p_role: "primary_manager",
  p_household_id: H1,
});
check("set_manager_role(Carl, primary, shown H1): HOUSEHOLD_CHANGED", changed(r, H2), r);
check(
  "nobody handed Beach House over",
  JSON.stringify(await rolesOf(BEN)) ===
    JSON.stringify(["1:primary_manager", "2:primary_manager"]) &&
    JSON.stringify(await rolesOf(CARL)) === JSON.stringify(["1:co_manager", "2:co_manager"]),
);
await owner(`DELETE FROM manager_invites`);
await as(BEN);
r = await rpc("create_manager_invite", { p_role: "remote_admin", p_household_id: H1 });
check("create_manager_invite(shown H1): HOUSEHOLD_CHANGED", changed(r, H2), r);
check("no code was made", (await owner(`SELECT 1 FROM manager_invites`)).length === 0);
await as(BEN);
const preps = JSON.stringify([
  {
    title: "Prepare the car",
    helper_id: HP_ROSA,
    scheduled_start: new Date().toISOString(),
    lead_minutes: 60,
  },
]);
r = await rpc("create_appointment_with_preps", {
  p_title: "Dentist",
  p_scheduled_time: new Date(Date.now() + 86400000).toISOString(),
  p_recipe_type: null,
  p_preps: preps,
  p_household_id: H1,
});
check("create_appointment_with_preps(shown H1): HOUSEHOLD_CHANGED", changed(r, H2), r);
check(
  "no appointment and no prep task anywhere",
  (await owner(`SELECT 1 FROM appointments`)).length === 0 &&
    (await owner(`SELECT 1 FROM tickets WHERE title = 'Prepare the car'`)).length === 0,
);
await as(BEN);
r = await rpc("spawn_routine_tasks", { p_household_id: H1 });
check("spawn_routine_tasks(shown H1): HOUSEHOLD_CHANGED", changed(r, H2), r);
check(
  "Beach House's routine wasn't topped up by Main House's screen",
  (await owner(`SELECT 1 FROM tickets WHERE routine_id = 'r-beach'`)).length === 1,
);
await switchTo(DINA, H2); // Dina's stale screen shows H1
await as(DINA);
r = await rpc("leave_household", { p_household_id: H1 });
check("leave_household(shown H1) while in H2: HOUSEHOLD_CHANGED", changed(r, H2), r);
check(
  "Dina still manages both, and is still in Beach House",
  JSON.stringify(await rolesOf(DINA)) === JSON.stringify(["1:co_manager", "2:co_manager"]) &&
    (await currentOf(DINA)) === H2,
);

// --- The lock: held until the transaction ends -------------------------------------------
await as(BEN);
await db.exec("BEGIN");
r = await rpc("create_manager_invite", { p_role: "co_manager", p_household_id: H2 });
const lock = await one(
  `SELECT (SELECT xmax::text FROM user_profiles WHERE id = $1) AS xmax, txid_current()::text AS me`,
  [BEN],
);
await db.exec("ROLLBACK");
check(
  "a matching call holds Ben's profile row locked for its transaction (a switch would wait)",
  !r.error && lock.xmax === lock.me,
  { r: r.error, lock },
);
await as(BEN);
await db.exec("BEGIN");
r = await rpc("create_manager_invite", { p_role: "co_manager", p_household_id: null });
const noLock = await one(
  `SELECT (SELECT xmax::text FROM user_profiles WHERE id = $1) AS xmax, txid_current()::text AS me`,
  [BEN],
);
await db.exec("ROLLBACK");
check(
  "p_household_id = null: the check locks nothing (xmax is only the invite insert's foreign-key share lock, taken in its subtransaction)",
  !r.error && noLock.xmax !== noLock.me,
  noLock,
);

// --- Matching household: each works as before -------------------------------------------
await switchTo(BEN, H1); // the screen and the account agree again
await owner(`DELETE FROM manager_invites`);
await as(BEN);
r = await rpc("create_manager_invite", { p_role: "remote_admin", p_household_id: H1 });
check(
  "create_manager_invite(H1) in H1: a code for Main House, same row shape",
  r.rows?.length === 1 &&
    JSON.stringify(Object.keys(r.rows[0])) ===
      JSON.stringify(["id", "code", "role", "expires_at"]) &&
    (await owner(`SELECT household_id FROM manager_invites WHERE id = $1`, [r.rows[0].id]))[0]
      .household_id === H1,
  r,
);
await as(BEN);
r = await rpc("create_appointment_with_preps", {
  p_title: "Dentist",
  p_scheduled_time: new Date(Date.now() + 86400000).toISOString(),
  p_recipe_type: null,
  p_preps: preps,
  p_household_id: H1,
});
const apptId = r.rows?.[0]?.create_appointment_with_preps;
check(
  "create_appointment_with_preps(H1) in H1: the event and its prep task, in Main House",
  !!apptId &&
    (await owner(`SELECT household_id FROM appointments WHERE id = $1`, [apptId]))[0]
      .household_id === H1 &&
    (await owner(`SELECT household_id FROM tickets WHERE appointment_id = $1`, [apptId]))[0]
      ?.household_id === H1,
  r,
);
await as(BEN);
r = await rpc("spawn_routine_tasks", { p_household_id: H1 });
check(
  "spawn_routine_tasks(H1) in H1: makes Main House's task",
  r.rows?.[0]?.spawn_routine_tasks === 1,
  r,
);
await as(BEN);
r = await rpc("spawn_routine_tasks", { p_household_id: H1 });
check("and only once", r.rows?.[0]?.spawn_routine_tasks === 0, r);
await as(BEN);
r = await rpc("set_manager_role", { p_user_id: CARL, p_role: "remote_admin", p_household_id: H1 });
check(
  "set_manager_role(Carl, remote, H1) in H1: changes Main House only",
  !r.error &&
    JSON.stringify(await rolesOf(CARL)) === JSON.stringify(["1:remote_admin", "2:co_manager"]),
  { r, roles: await rolesOf(CARL) },
);
await as(CARL);
r = await rpc("create_appointment_with_preps", {
  p_title: "x",
  p_scheduled_time: new Date().toISOString(),
  p_recipe_type: null,
  p_preps: "[]",
  p_household_id: H1,
});
check(
  "Carl, now Main House's remote manager, household matching: still Forbidden",
  /Forbidden/.test(r.error ?? ""),
  r,
);
await as(BEN);
r = await rpc("remove_manager", { p_user_id: CARL, p_household_id: H1 });
check(
  "remove_manager(Carl, H1) in H1: off Main House only",
  !r.error && JSON.stringify(await rolesOf(CARL)) === JSON.stringify(["2:co_manager"]),
  { r, roles: await rolesOf(CARL) },
);
await switchTo(DINA, H1);
await as(DINA);
r = await rpc("leave_household", { p_household_id: H1 });
check(
  "leave_household(H1) in H1: leaves Main House, lands in Beach House, same row shape",
  r.rows?.length === 1 &&
    JSON.stringify(Object.keys(r.rows[0])) === JSON.stringify(["household_id", "user_type"]) &&
    r.rows[0].household_id === H2 &&
    JSON.stringify(await rolesOf(DINA)) === JSON.stringify(["2:co_manager"]),
  r,
);

// --- The old call shapes (live web today), unchanged -------------------------------------
await restoreMembership(
  `('${H1}', '${CARL}', 'co_manager', '2026-03-01'), ('${H1}', '${DINA}', 'co_manager', '2026-03-01')`,
);
await owner(`DELETE FROM manager_invites`);
await as(BEN);
r = await rpc("create_manager_invite", { p_role: "co_manager" });
check("old shape: create_manager_invite(p_role)", r.rows?.length === 1, r);
await as(BEN);
r = await rpc("create_appointment_with_preps", {
  p_title: "Haircut",
  p_scheduled_time: new Date(Date.now() + 2 * 86400000).toISOString(),
  p_recipe_type: null,
  p_preps: "[]",
});
check(
  "old shape: create_appointment_with_preps (four names)",
  !!r.rows?.[0]?.create_appointment_with_preps,
  r,
);
await as(BEN);
r = await rpc("spawn_routine_tasks", {});
check("old shape: spawn_routine_tasks()", r.rows?.[0]?.spawn_routine_tasks === 0, r);
await as(BEN);
r = await rpc("set_manager_role", { p_user_id: CARL, p_role: "co_manager" });
check("old shape: set_manager_role(p_user_id, p_role)", !r.error, r);
await as(BEN);
r = await rpc("remove_manager", { p_user_id: CARL });
check("old shape: remove_manager(p_user_id)", !r.error && (await rolesOf(CARL)).length === 1, r);
await switchTo(DINA, H1);
await as(DINA);
r = await rpc("leave_household", {});
check("old shape: leave_household()", r.rows?.[0]?.household_id === H2, r);
await owner(`DELETE FROM manager_invites`);
await as(BEN);
r = await rpc("create_manager_invite", { p_role: "co_manager", p_household_id: null });
check("p_household_id = null: same as the old call", r.rows?.length === 1, r);

// --- Everyone else: the original's own refusals still come through -----------------------
await as(CARL);
await q(`SELECT * FROM switch_household($1)`, [H2]);
r = await rpc("remove_manager", { p_user_id: BEN, p_household_id: H2 });
check(
  "a co-manager, household matching: the original's 'Only the primary manager can do that'",
  r.error === "Only the primary manager can do that",
  r,
);
await as(ROSA);
r = await rpc("create_appointment_with_preps", {
  p_title: "x",
  p_scheduled_time: new Date().toISOString(),
  p_recipe_type: null,
  p_preps: "[]",
  p_household_id: H1,
});
check("a member: still Forbidden", /Forbidden/.test(r.error ?? ""), r);
await as(ROSA);
r = await rpc("leave_household", { p_household_id: H1 });
check("a member leaving: the original's refusal", /don't manage/.test(r.error ?? ""), r);
await as(JOY);
r = await rpc("remove_manager", { p_user_id: BEN, p_household_id: H1 });
check(
  "another family's manager naming Main House: HOUSEHOLD_CHANGED, told only her own household",
  changed(r, H3),
  r,
);
r = await rpc("set_manager_role", { p_user_id: BEN, p_role: "co_manager", p_household_id: H3 });
check(
  "and naming her own: the original's refusal",
  /don't manage this household/.test(r.error ?? ""),
  r,
);
await as(null);
r = await rpc("leave_household", { p_household_id: H1 });
check("anon: permission denied", /permission denied/.test(r.error ?? ""), r);
await as(BEN);
r = await (async () => {
  try {
    await q(`SELECT public.assert_household_unchanged($1)`, [H1]);
    return null;
  } catch (e) {
    return e.message;
  }
})();
check("an app user can't call the check directly", /permission denied/.test(r ?? ""), r);
check(
  "Beach House kept every manager it had all along (Ben, Carl, Dina)",
  JSON.stringify(
    (
      await owner(
        `SELECT user_id FROM household_managers WHERE household_id = $1 ORDER BY user_id`,
        [H2],
      )
    ).map((x) => x.user_id),
  ) === JSON.stringify([BEN, CARL, DINA].sort()),
);

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
