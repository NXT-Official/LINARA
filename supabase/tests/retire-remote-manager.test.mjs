// Runs retire-remote-manager.sql against a real Postgres (PGlite): no new remote
// manager by invite, role change, an old open code or a direct write; one from
// before keeps the role, still works, and can become a co-manager.
//
//   node supabase/tests/retire-remote-manager.test.mjs
//   MIGRATION=/path/to/empty.sql node supabase/tests/retire-remote-manager.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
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
/** As the database owner (the SQL editor), for setup and checks. */
const asOwner = async (fn) => {
  await db.exec("RESET ROLE");
  try {
    return await fn();
  } finally {
    await db.exec("SET ROLE authenticated");
  }
};

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
// What the live schema has that base-schema.sql doesn't, for these tables.
await db.exec(`
  ALTER TABLE user_profiles ALTER COLUMN household_id DROP NOT NULL;
  ALTER TABLE vales ADD COLUMN approved_by UUID, ADD COLUMN reason TEXT;
  ALTER TABLE households ADD COLUMN board_closed BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN petty_cash_budget NUMERIC(10,2) NOT NULL DEFAULT 1500;
  ALTER TABLE tickets ADD COLUMN suggested BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false;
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

  -- add-ticket-ledger.sql's shift rule, stood in for: a helper whose name
  -- says "on shift" is on shift right now, anyone else is off.
  CREATE FUNCTION public.ticket_ledger_source(p_helper_id UUID, p_at TIMESTAMPTZ, p_after_hours BOOLEAN, p_emergency BOOLEAN)
  RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT CASE WHEN name LIKE '%on shift%' THEN NULL ELSE 'overtime' END FROM public.helper_profiles WHERE id = p_helper_id $$;
  REVOKE ALL ON FUNCTION public.ticket_ledger_source(UUID, TIMESTAMPTZ, BOOLEAN, BOOLEAN) FROM PUBLIC;

  CREATE TABLE account_deletion_requests_placeholder ();
`);
await db.exec(readFileSync(`${REPO}/fix-helper-write-access.sql`, "utf8"));
await db.exec(readFileSync(`${REPO}/add-account-deletion.sql`, "utf8"));
await db.exec(readFileSync(`${REPO}/add-household-managers.sql`, "utf8"));
await db.exec(readFileSync(`${REPO}/add-household-managers.sql`, "utf8"));
console.log("migration applied twice");

const P = "00000000-0000-0000-0000-00000000000a"; // primary, Reyes household
const A = "00000000-0000-0000-0000-00000000000c"; // primary, Cruz household
const U = "00000000-0000-0000-0000-00000000000b"; // helper, Reyes
const N = "00000000-0000-0000-0000-00000000000d"; // new account, no profile yet
const X = "00000000-0000-0000-0000-00000000000e"; // primary, Lim household (deletion)
const Y = "00000000-0000-0000-0000-00000000000f"; // co-manager, Lim household
const H = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const H3 = "10000000-0000-0000-0000-000000000003";
const HP_ON = "20000000-0000-0000-0000-000000000001";
const HP_OFF = "20000000-0000-0000-0000-000000000002";

await db.exec(`
  INSERT INTO auth.users VALUES ('${P}'), ('${A}'), ('${U}'), ('${N}'), ('${X}'), ('${Y}');
  INSERT INTO households (id, name) VALUES ('${H}', 'Reyes Household'), ('${H2}', 'Cruz Household'), ('${H3}', 'Lim Household');
  INSERT INTO user_profiles VALUES ('${P}', '${H}', 'Ben Reyes', 'primary_manager', now() - interval '3 days');
  INSERT INTO user_profiles VALUES ('${A}', '${H2}', 'Ana Cruz', 'primary_manager', now() - interval '2 days');
  INSERT INTO user_profiles VALUES ('${U}', '${H}', 'Marites Santos', 'helper', now());
  INSERT INTO user_profiles VALUES ('${X}', '${H3}', 'Xavier Lim', 'primary_manager', now() - interval '2 days');
  INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status)
    VALUES ('${HP_ON}', '${U}', '${H}', 'Marites (on shift)', 'Yaya', 8000, 'semi_monthly', 'ACTIVE'),
           ('${HP_OFF}', NULL, '${H}', 'Rosa', 'Cook', 7000, 'semi_monthly', 'ACTIVE');
  INSERT INTO tickets (household_id, title, helper_id) VALUES ('${H}', 'Fold laundry', '${HP_ON}');
  INSERT INTO quick_utos (recipient_id, content) VALUES ('${HP_ON}', 'Paki-bili ng tinapay');
  INSERT INTO vales (helper_id, amount, status) VALUES ('${HP_ON}', 500, 'pending');
  INSERT INTO payslips (helper_id, cutoff_start, cutoff_end, base_pay, statutory_employee_share, net_pay, payout_channel_code)
    VALUES ('${HP_ON}', '2026-09-01', '2026-09-15', 4000, 200, 3800, 'PH_GCASH');
`);
// The backfill ran before these rows existed; run the migration again, as
// applying it to a live database with managers in it would.
await db.exec(readFileSync(`${REPO}/add-household-managers.sql`, "utf8"));
await db.exec(readFileSync(`${REPO}/restrict-create-household.sql`, "utf8"));
await db.exec(readFileSync(`${REPO}/restrict-create-household.sql`, "utf8"));
await db.exec(`SET ROLE authenticated`);

const MIGRATION = readFileSync(
  process.env.MIGRATION ?? `${REPO}/retire-remote-manager.sql`,
  "utf8",
);
const roleOf = async (uid, hh = H) =>
  (
    await asOwner(() =>
      one("SELECT role FROM household_managers WHERE user_id = $1 AND household_id = $2", [
        uid,
        hh,
      ]),
    )
  )?.role;

// Before: Y joined as a remote manager; one more remote code and a co-manager code are open.
await as(P);
const joined = (await one("SELECT code FROM create_manager_invite('remote_admin')")).code;
await as(Y);
await q("SELECT * FROM claim_manager_invite($1, 'Yna')", [joined]);
await as(P);
const openRemote = (await one("SELECT code FROM create_manager_invite('remote_admin')")).code;
const openCo = (await one("SELECT code FROM create_manager_invite('co_manager')")).code;
check("setup: Y is a remote manager", (await roleOf(Y)) === "remote_admin");

await asOwner(async () => {
  await db.exec(MIGRATION);
  await db.exec(MIGRATION);
});

const gone = /no longer available/;
await as(P);
await expectError(
  "no new code for a remote manager",
  () => q("SELECT * FROM create_manager_invite('remote_admin')"),
  gone,
);
await as(N);
check(
  "an open remote code is cancelled",
  (await q("SELECT * FROM lookup_manager_invite($1)", [openRemote])).length === 0,
);
await expectError(
  "and can't be used to join",
  () => q("SELECT * FROM claim_manager_invite($1, 'Nena')", [openRemote]),
  /./,
);
check("nobody joined with it", (await roleOf(N)) === undefined);
await q("SELECT * FROM claim_manager_invite($1, 'Nena')", [openCo]);
check("an open co-manager code still works", (await roleOf(N)) === "co_manager");
await as(P);
await expectError(
  "a co-manager can't be made a remote manager",
  () => q("SELECT set_manager_role($1, 'remote_admin')", [N]),
  gone,
);
check("and stays a co-manager", (await roleOf(N)) === "co_manager");
await expectError(
  "not even by the SQL editor",
  () =>
    asOwner(() =>
      q(
        "INSERT INTO household_managers (household_id, user_id, role) VALUES ($1, $2, 'remote_admin')",
        [H2, N],
      ),
    ),
  gone,
);
check("the one from before keeps the role", (await roleOf(Y)) === "remote_admin");
await as(Y);
check(
  "and still sees the household's tasks",
  (await q("SELECT 1 FROM tickets WHERE household_id = $1", [H])).length === 1,
);
await as(P);
await q("SELECT set_manager_role($1, 'co_manager')", [Y]);
check("the main manager can make them a co-manager", (await roleOf(Y)) === "co_manager");
await expectError(
  "and not back again",
  () => q("SELECT set_manager_role($1, 'remote_admin')", [Y]),
  gone,
);
const fresh = await one("SELECT role FROM create_manager_invite('co_manager')");
check("co-manager codes are made as before", fresh.role === "co_manager", fresh);

console.log(failures ? `\n${failures} FAILED` : "\nAll passed");
process.exit(failures ? 1 : 0);
