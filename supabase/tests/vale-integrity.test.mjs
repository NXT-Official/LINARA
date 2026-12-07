// Runs fix-vale-integrity.sql against a real Postgres (PGlite), on the vale and
// pay chain as live (fix-helper-write-access.sql's vale policies,
// add-household-managers.sql's vales_manager_update, the unpaid-leave pay
// functions with add-remote-admin-pay.sql and add-direct-gcash-pay.sql on top,
// the pay & HR switch). As an attacker with a normal token: every tamper of
// audit finding M3 by the main manager, a co-manager, a remote manager and the
// member herself; bad amounts; illegal status moves; another household;
// deleting what was approved or deducted. Then M11 as a deterministic
// interleaving (a vale approved between the sum and the settle). And the paths
// that must keep working: she asks, a manager (remote included) approves or
// declines, a payslip deducts it once and the next one does not.
//
//   node supabase/tests/vale-integrity.test.mjs
//   MIGRATION=/path/to/empty-or-broken.sql node supabase/tests/vale-integrity.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-vale-integrity.sql`;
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
// A signed-in user (API caller, role authenticated) or the owner (SQL editor).
const as = async (uid) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [
    uid ? JSON.stringify({ role: "authenticated", sub: uid }) : "",
  ]);
  if (uid) await db.exec("SET ROLE authenticated");
};
const owner = async (sql, params) => {
  await db.exec("RESET ROLE");
  return q(sql, params);
};
const ownerExec = async (sql) => {
  await db.exec("RESET ROLE");
  await db.exec(sql);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const setSwitch = async (on) =>
  owner(`UPDATE app_switches SET enabled = $1 WHERE key = 'staff_pay_hr'`, [on]);

// --- The chain --------------------------------------------------------------------
await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
await db.exec(`CREATE ROLE service_role`);
await db.exec(`
  ALTER TABLE payslips DROP COLUMN payout_reference_id;
  ALTER TABLE user_profiles ALTER COLUMN household_id DROP NOT NULL;
  -- vales as architecture.md section 8 and add-payslips-table.sql make it live.
  ALTER TABLE vales
    ADD COLUMN reason TEXT NOT NULL DEFAULT 'gamot',
    ADD COLUMN approved_by UUID REFERENCES public.user_profiles(id),
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
    ADD CONSTRAINT vales_status_check CHECK (status IN ('pending', 'approved', 'declined')),
    DROP CONSTRAINT vales_settled_in_payslip_id_fkey,
    ADD CONSTRAINT vales_settled_in_payslip_id_fkey FOREIGN KEY (settled_in_payslip_id)
      REFERENCES public.payslips(id) ON DELETE SET NULL;
  ALTER TABLE vales ALTER COLUMN reason DROP DEFAULT;
  ALTER TABLE households ADD COLUMN board_closed BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN petty_cash_budget NUMERIC(10,2) NOT NULL DEFAULT 1500;
  ALTER TABLE tickets ADD COLUMN suggested BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE quick_utos ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false;
  CREATE FUNCTION public.ticket_ledger_source(p UUID, a TIMESTAMPTZ, b BOOLEAN, c BOOLEAN)
  RETURNS TEXT LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
  CREATE SCHEMA storage;
  CREATE TABLE storage.objects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket_id TEXT NOT NULL,
    name TEXT NOT NULL
  );
  CREATE FUNCTION storage.foldername(name TEXT) RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS
  $$ SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT USAGE ON SCHEMA storage TO authenticated;
  GRANT EXECUTE ON FUNCTION storage.foldername(TEXT) TO authenticated;
  GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;
  ALTER TABLE helper_profiles ADD COLUMN break_start TIME, ADD COLUMN break_end TIME;
  ALTER TABLE rest_off_requests ADD COLUMN start_time TIME, ADD COLUMN end_time TIME;
  ALTER TABLE payout_attempts ADD COLUMN psp_payout_id TEXT, ADD COLUMN failure_reason TEXT,
    ADD COLUMN resolved_at TIMESTAMPTZ;
  CREATE FUNCTION public.household_today() RETURNS DATE LANGUAGE sql STABLE AS
  $$ SELECT '2026-10-02'::date $$;
  GRANT EXECUTE ON FUNCTION public.household_today() TO authenticated;
`);
for (const file of [
  "fix-helper-write-access.sql",
  "add-employment-end.sql",
  "add-pay-periods.sql",
  "add-account-deletion.sql",
  "add-household-managers.sql",
  "add-leave.sql",
  "add-unpaid-leave-pay.sql",
  "add-remote-admin-pay.sql",
  "add-direct-gcash-pay.sql",
  "add-pay-hr-switch.sql",
  "separate-gcash-from-pay-hr.sql",
  "fix-helper-coworker-reads.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}
await db.exec(`GRANT USAGE ON SCHEMA public TO anon, service_role;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated, anon, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO service_role, anon;
  GRANT USAGE ON SCHEMA auth TO service_role, anon;
  ALTER ROLE service_role BYPASSRLS;`);
console.log("chain applied");

const M = "00000000-0000-0000-0000-00000000000a"; // primary manager, H
const U = "00000000-0000-0000-0000-00000000000b"; // the member (HP)
const CO = "00000000-0000-0000-0000-00000000000c"; // co-manager, H
const RA = "00000000-0000-0000-0000-00000000000d"; // remote manager, H
const U2 = "00000000-0000-0000-0000-00000000000e"; // her coworker (HP2)
const M2 = "00000000-0000-0000-0000-00000000000f"; // primary manager, H2
const U3 = "00000000-0000-0000-0000-000000000010"; // a member of H2 (HP3)
const U4 = "00000000-0000-0000-0000-000000000011"; // a member of H who leaves (HP4)
const H = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const HP = "20000000-0000-0000-0000-000000000001";
const HP2 = "20000000-0000-0000-0000-000000000002";
const HP3 = "20000000-0000-0000-0000-000000000003";
const HP4 = "20000000-0000-0000-0000-000000000004";
const HP5 = "20000000-0000-0000-0000-000000000005"; // never claimed; a manager deletes it

await ownerExec(`
  INSERT INTO auth.users VALUES ('${M}'), ('${U}'), ('${CO}'), ('${RA}'), ('${U2}'), ('${M2}'), ('${U3}'), ('${U4}');
  INSERT INTO households (id, name) VALUES ('${H}', 'Reyes'), ('${H2}', 'Cruz');
  INSERT INTO user_profiles VALUES
    ('${M}', '${H}', 'Ben Reyes', 'primary_manager', now()),
    ('${CO}', '${H}', 'Ana Reyes', 'co_manager', now()),
    ('${RA}', '${H}', 'Lito Reyes', 'remote_admin', now()),
    ('${U}', '${H}', 'Marites', 'helper', now()),
    ('${U2}', '${H}', 'Josie', 'helper', now()),
    ('${U4}', '${H}', 'Nena', 'helper', now()),
    ('${M2}', '${H2}', 'Carlo Cruz', 'primary_manager', now()),
    ('${U3}', '${H2}', 'Linda', 'helper', now());
  INSERT INTO household_managers (household_id, user_id, role) VALUES
    ('${H}', '${M}', 'primary_manager'), ('${H}', '${CO}', 'co_manager'),
    ('${H}', '${RA}', 'remote_admin'), ('${H2}', '${M2}', 'primary_manager');
  INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status, created_at, started_on, weekly_rest_day)
    VALUES ('${HP}', '${U}', '${H}', 'Marites', 'Yaya', 8000, 'semi_monthly', 'ACTIVE', '2025-01-01 02:00+00', '2025-01-01', 0),
           ('${HP2}', '${U2}', '${H}', 'Josie', 'Kusina', 8000, 'semi_monthly', 'ACTIVE', '2025-01-01 02:00+00', '2025-01-01', 0),
           ('${HP3}', '${U3}', '${H2}', 'Linda', 'Yaya', 8000, 'semi_monthly', 'ACTIVE', '2025-01-01 02:00+00', '2025-01-01', 0),
           ('${HP4}', '${U4}', '${H}', 'Nena', 'Labada', 8000, 'semi_monthly', 'ACTIVE', '2025-01-01 02:00+00', '2025-01-01', 0),
           ('${HP5}', NULL, '${H}', 'Invited', 'Hardin', 8000, 'semi_monthly', 'PENDING_CLAIM', '2025-01-01 02:00+00', '2025-01-01', 0);
`);
await setSwitch(true);

// --- Fixtures, made as the owner ----------------------------------------------------
let slipN = 0;
// A payslip on its own past cutoff, as an earlier pay run left it.
const mkPayslip = async (helper = HP) => {
  slipN++;
  const start = new Date(Date.UTC(2024, 0, 1 + slipN * 3)).toISOString().slice(0, 10);
  return (
    await owner(
      `INSERT INTO payslips (helper_id, cutoff_start, cutoff_end, base_pay, statutory_employee_share, net_pay, payout_channel_code, payout_status)
       VALUES ($1, $2::date, $2::date + 1, 4000, 200, 3300, 'PH_GCASH', 'succeeded') RETURNING id`,
      [helper, start],
    )
  )[0].id;
};
const OLD_SLIP = await mkPayslip();
const mkVale = async (state, helper = HP, amount = 500) => {
  const settled = state === "settled" ? await mkPayslip(helper) : null;
  const status = state === "settled" ? "approved" : state;
  const approvedBy = status === "pending" ? null : M;
  return (
    await owner(
      `INSERT INTO vales (helper_id, amount, reason, status, approved_by, settled_in_payslip_id, created_at)
       VALUES ($1, $2, 'gamot', $3, $4, $5, '2026-09-02 01:00+00') RETURNING id`,
      [helper, amount, status, approvedBy, settled],
    )
  )[0].id;
};
const rowOf = async (id) =>
  (
    await owner(
      `SELECT id, helper_id, amount::text AS amount, reason, status, approved_by, created_at::text AS created_at,
              settled_in_payslip_id FROM vales WHERE id = $1`,
      [id],
    )
  )[0] ?? null;
// One write as uid: { err, n } (n = rows it reported changed).
const attempt = async (uid, sql, params) => {
  await as(uid);
  try {
    return { err: null, n: (await q(`${sql} RETURNING 1`, params)).length };
  } catch (e) {
    return { err: e.message, n: 0 };
  }
};
// Refused = an error or no row changed, and the row is exactly as before.
const refused = async (label, uid, id, sql, params = []) => {
  const before = await rowOf(id);
  const res = await attempt(uid, sql, [id, ...params]);
  const after = await rowOf(id);
  check(label, same(before, after) && (res.err !== null || res.n === 0), { ...res, before, after });
};

// --- Function shape before the file --------------------------------------------------
const FNS = [
  "public.record_offapp_payslip(uuid, numeric, numeric, text, date, text, date, text)",
  "public.initiate_payslip(uuid, numeric, numeric, text, date, text)",
];
const meta = async (fn) =>
  (
    await owner(
      `SELECT p.prosecdef AS secdef, p.proconfig::text AS config, p.provolatile AS vol,
              p.proowner::regrole::text AS owner, p.proacl::text AS acl,
              pg_get_function_result(p.oid) AS result, pg_get_function_arguments(p.oid) AS args
         FROM pg_proc p WHERE p.oid = $1::regprocedure`,
      [fn],
    )
  )[0];
const bodyOf = async (fn) =>
  (await owner(`SELECT pg_get_functiondef($1::regprocedure) AS d`, [fn]))[0].d;
const metaBefore = [];
const bodyBefore = [];
for (const fn of FNS) {
  metaBefore.push(await meta(fn));
  bodyBefore.push(await bodyOf(fn));
}

// --- Old rows the CHECK would refuse (another household's, as the old schema allowed)
const oldBad = [];
for (const [amount, status] of [
  ["-5000", "pending"],
  ["0", "declined"],
  ["NaN", "pending"],
]) {
  oldBad.push(
    (
      await owner(
        `INSERT INTO vales (helper_id, amount, reason, status) VALUES ($1, $2::numeric, 'old', $3) RETURNING id`,
        [HP3, amount, status],
      )
    )[0].id,
  );
}

const migration = readFileSync(MIGRATION, "utf8");
const applyErr = await errorOf(() => ownerExec(migration));
check("applies over old rows outside the range without failing", applyErr === null, applyErr);
const conState = async () =>
  (
    await owner(
      `SELECT convalidated AS valid, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conrelid = 'public.vales'::regclass AND conname = 'vales_amount_range'`,
    )
  )[0] ?? null;
let con = await conState();
check(
  "and leaves vales_amount_range NOT VALID while they exist",
  con !== null && con.valid === false && /amount > \(0\)/.test(con.def) && /100000/.test(con.def),
  con,
);
let r = await attempt(M2, `UPDATE vales SET status = 'approved', approved_by = $2 WHERE id = $1`, [
  oldBad[0],
  M2,
]);
check(
  "NOT VALID still refuses approving an old -5000 vale",
  r.err !== null && (await rowOf(oldBad[0])).status === "pending",
  r,
);
await owner(`DELETE FROM vales WHERE id = ANY($1::uuid[])`, [oldBad]);
const reapplyErr = await errorOf(() => ownerExec(migration));
check("applied again once they're gone", reapplyErr === null, reapplyErr);
con = await conState();
check("and the CHECK is now validated", con?.valid === true, con);
check("a third run is fine too", (await errorOf(() => ownerExec(migration))) === null);
console.log("migration applied three times");

const metaAfter = [];
for (const fn of FNS) metaAfter.push(await meta(fn));
check(
  "payslip functions: same signature, result, SECURITY DEFINER, search_path, volatility, owner, grants",
  same(metaBefore, metaAfter),
  { metaBefore, metaAfter },
);
// The only change in each body: the vale select and settle (record_offapp_payslip
// was already widened to GCash / Maya by add-direct-gcash-pay.sql in the chain).
const OLD_SUM = (v) => `SELECT COALESCE(SUM(v.amount), 0) INTO ${v}
        FROM public.vales v
        WHERE v.helper_id = p_helper_id
          AND v.status = 'approved'
          AND v.settled_in_payslip_id IS NULL;`;
const NEW_SUM = (v) => `-- Selected once and locked: exactly these are deducted and settled
        -- below (M11).
        SELECT COALESCE(array_agg(s.id), '{}'), COALESCE(SUM(s.amount), 0)
        INTO v_vale_ids, ${v}
        FROM (
            SELECT v.id, v.amount
            FROM public.vales v
            WHERE v.helper_id = p_helper_id
              AND v.status = 'approved'
              AND v.settled_in_payslip_id IS NULL
            FOR UPDATE
        ) s;`;
const OLD_SETTLE = `WHERE v.helper_id = p_helper_id
          AND v.status = 'approved'
          AND v.settled_in_payslip_id IS NULL;
        UPDATE public.leave_requests l`;
const NEW_SETTLE = `WHERE v.id = ANY (v_vale_ids);
        UPDATE public.leave_requests l`;
for (const [i, total, decl] of [
  [0, "v_vales", "    v_vales NUMERIC := 0;\n"],
  [1, "v_vale_total", "    v_vale_total NUMERIC := 0;\n"],
]) {
  const after = (await bodyOf(FNS[i])).replace(/\r\n/g, "\n");
  const back = after
    .replace(NEW_SUM(total), OLD_SUM(total))
    .replace(NEW_SETTLE, OLD_SETTLE)
    .replace(`${decl}    v_vale_ids UUID[] := '{}';\n`, decl);
  check(
    `${FNS[i].split("(")[0]}: nothing changed but the vale select and settle`,
    after !== bodyBefore[i].replace(/\r\n/g, "\n") && back === bodyBefore[i].replace(/\r\n/g, "\n"),
  );
}

// --- The amount ----------------------------------------------------------------------
const countVales = async () => Number((await owner(`SELECT count(*) AS n FROM vales`))[0].n);
for (const [label, amount] of [
  ["-5000", "-5000"],
  ["-0.01", "-0.01"],
  ["0", "0"],
  ["100000.01 (over the bound)", "100000.01"],
  ["99999999.99 (the column's ceiling)", "99999999.99"],
  ["NaN", "NaN"],
  ["Infinity", "Infinity"],
  ["1e12", "1e12"],
  ["'abc'", "abc"],
  ["'' (empty)", ""],
]) {
  const before = await countVales();
  r = await attempt(
    U,
    `INSERT INTO vales (helper_id, amount, reason, status) VALUES ($1, $2::numeric, 'pamasahe', 'pending')`,
    [HP, amount],
  );
  check(
    `she can't ask for a vale of ${label}`,
    r.err !== null && (await countVales()) === before,
    r,
  );
}
r = await attempt(
  M,
  `INSERT INTO vales (helper_id, amount, reason, status) VALUES ($1, -300, 'x', 'pending')`,
  [HP],
);
check("nor can a manager file a negative one for her", r.err !== null, r);
for (const amount of ["0.01", "100000", "500"]) {
  r = await attempt(
    U,
    `INSERT INTO vales (helper_id, amount, reason, status) VALUES ($1, $2::numeric, 'gamot', 'pending')`,
    [HP, amount],
  );
  check(`she can ask for ${amount}`, r.err === null && r.n === 1, r);
}
await owner(`DELETE FROM vales WHERE reason IN ('gamot', 'pamasahe') AND status = 'pending'`);

// --- New rows must be plain requests -----------------------------------------------
for (const [who, uid] of [
  ["main manager", M],
  ["co-manager", CO],
]) {
  for (const [label, cols, vals] of [
    ["already approved", "status, approved_by", `'approved', '${uid}'`],
    ["already settled in a payslip", "status, settled_in_payslip_id", `'pending', '${OLD_SLIP}'`],
    [
      "approved and settled",
      "status, approved_by, settled_in_payslip_id",
      `'approved', '${uid}', '${OLD_SLIP}'`,
    ],
    ["pending with a decider", "status, approved_by", `'pending', '${uid}'`],
  ]) {
    r = await attempt(
      uid,
      `INSERT INTO vales (helper_id, amount, reason, ${cols}) VALUES ($1, 700, 'x', ${vals})`,
      [HP],
    );
    check(`${who} can't insert a vale ${label}`, r.err !== null, r);
  }
}
r = await attempt(
  U,
  `INSERT INTO vales (helper_id, amount, reason, status, approved_by) VALUES ($1, 700, 'x', 'approved', $2)`,
  [HP, U],
);
check("she can't insert her own vale approved", r.err !== null, r);
r = await attempt(
  M2,
  `INSERT INTO vales (helper_id, amount, reason, status) VALUES ($1, 700, 'x', 'pending')`,
  [HP],
);
check("another household's manager can't file one for her", r.err !== null, r);
check(
  "none of those got in",
  Number((await owner(`SELECT count(*) AS n FROM vales WHERE reason = 'x'`))[0].n) === 0,
);

// --- M3: every tamper, by every role ---------------------------------------------------
const ACTORS = [
  ["main manager", M],
  ["co-manager", CO],
  ["remote manager", RA],
  ["the member herself", U],
];
const TAMPERS = {
  settled: [
    ["unsettle it so the next payslip deducts it again", `SET settled_in_payslip_id = NULL`],
    ["move it to her coworker", `SET helper_id = '${HP2}'`],
    ["lower the amount", `SET amount = 1`],
    ["raise the amount", `SET amount = 9000`],
    ["change the reason", `SET reason = 'binago'`],
    ["backdate it", `SET created_at = '2020-01-01'`],
    ["put it back to pending", `SET status = 'pending'`],
    ["decline it", `SET status = 'declined'`],
    ["re-sign the approval", `SET approved_by = auth.uid()`],
    ["re-approve it with the same values", `SET status = 'approved'`],
  ],
  approved: [
    [
      "mark it settled in an old payslip (never deducted)",
      `SET settled_in_payslip_id = '${OLD_SLIP}'`,
    ],
    ["move it to her coworker", `SET helper_id = '${HP2}'`],
    ["raise the amount", `SET amount = 9000`],
    ["lower the amount", `SET amount = 1`],
    ["change the reason", `SET reason = 'binago'`],
    ["put it back to pending", `SET status = 'pending', approved_by = NULL`],
    ["decline it after approving", `SET status = 'declined'`],
    ["approve it a second time", `SET status = 'approved', approved_by = auth.uid()`],
  ],
  declined: [
    ["approve it", `SET status = 'approved', approved_by = auth.uid()`],
    ["put it back to pending", `SET status = 'pending'`],
    ["change the amount", `SET amount = 9000`],
    ["decline it again", `SET status = 'declined', approved_by = auth.uid()`],
  ],
  pending: [
    ["make it negative", `SET amount = -5000`],
    ["change the amount", `SET amount = 9000`],
    ["change the reason", `SET reason = 'binago'`],
    ["move it to her coworker", `SET helper_id = '${HP2}'`],
    ["backdate it", `SET created_at = '2020-01-01'`],
    ["mark it settled without a payslip run", `SET settled_in_payslip_id = '${OLD_SLIP}'`],
    [
      "approve it and raise the amount at once",
      `SET status = 'approved', approved_by = auth.uid(), amount = 9000`,
    ],
    ["give it a decider without deciding", `SET approved_by = auth.uid()`],
    ["change its id", `SET id = gen_random_uuid()`],
  ],
};
for (const [state, tampers] of Object.entries(TAMPERS)) {
  for (const [what, set] of tampers) {
    for (const [who, uid] of ACTORS) {
      const id = await mkVale(state);
      await refused(`${who}: ${state} vale, ${what}`, uid, id, `UPDATE vales ${set} WHERE id = $1`);
    }
  }
}
await refused(
  "the member herself: approve her coworker's pending vale",
  U,
  await mkVale("pending", HP2),
  `UPDATE vales SET status = 'approved', approved_by = auth.uid() WHERE id = $1`,
);
await refused(
  "the member herself: unsettle her coworker's deducted vale",
  U,
  await mkVale("settled", HP2),
  `UPDATE vales SET settled_in_payslip_id = NULL WHERE id = $1`,
);

// --- Deleting ---------------------------------------------------------------------------
for (const state of ["settled", "approved"]) {
  for (const [who, uid] of ACTORS) {
    await refused(
      `${who}: delete a ${state} vale`,
      uid,
      await mkVale(state),
      `DELETE FROM vales WHERE id = $1`,
    );
  }
}
for (const [label, uid, state] of [
  ["main manager deletes a pending vale (as today)", M, "pending"],
  ["co-manager deletes a declined vale (as today)", CO, "declined"],
]) {
  const id = await mkVale(state);
  r = await attempt(uid, `DELETE FROM vales WHERE id = $1`, [id]);
  check(label, r.err === null && r.n === 1 && (await rowOf(id)) === null, r);
}
for (const [label, uid] of [
  ["remote manager", RA],
  ["the member herself", U],
]) {
  await refused(
    `${label}: delete a pending vale (not theirs to delete, as today)`,
    uid,
    await mkVale("pending"),
    `DELETE FROM vales WHERE id = $1`,
  );
}

// PostgREST upsert (Prefer: resolution=merge-duplicates) over an existing id.
for (const [who, uid] of [
  ["main manager", M],
  ["co-manager", CO],
  ["remote manager", RA],
]) {
  await refused(
    `${who}: upsert over a deducted vale (unsettle, re-pend, 1 peso)`,
    uid,
    await mkVale("settled"),
    `INSERT INTO vales (id, helper_id, amount, reason, status) VALUES ($1, '${HP}', 1, 'x', 'pending')
     ON CONFLICT (id) DO UPDATE SET amount = EXCLUDED.amount, status = EXCLUDED.status,
       settled_in_payslip_id = NULL, approved_by = NULL`,
  );
}

// --- Another household's manager --------------------------------------------------------
for (const [state, set] of [
  ["pending", `SET status = 'approved', approved_by = auth.uid()`],
  ["pending", `SET status = 'declined', approved_by = auth.uid()`],
  ["settled", `SET settled_in_payslip_id = NULL`],
  ["approved", `SET amount = 1`],
]) {
  await refused(
    `another household's manager: ${state} vale, ${set}`,
    M2,
    await mkVale(state),
    `UPDATE vales ${set} WHERE id = $1`,
  );
}
await refused(
  "another household's manager: delete a pending vale",
  M2,
  await mkVale("pending"),
  `DELETE FROM vales WHERE id = $1`,
);
await refused(
  "another household's manager: move their own member's vale onto this household's member",
  M2,
  await mkVale("pending", HP3),
  `UPDATE vales SET helper_id = '${HP}' WHERE id = $1`,
);

// --- Deciding (decideValeFn: update { status, approved_by: caller } by id) ---------------
const decide = (uid, id, decision, by = uid) =>
  attempt(uid, `UPDATE vales SET status = $2, approved_by = $3 WHERE id = $1`, [id, decision, by]);
for (const [who, uid] of [
  ["main manager", M],
  ["co-manager", CO],
  ["remote manager", RA],
]) {
  let id = await mkVale("pending");
  r = await decide(uid, id, "approved");
  let row = await rowOf(id);
  check(
    `${who} approves a pending vale`,
    r.n === 1 && row.status === "approved" && row.approved_by === uid,
    { r, row },
  );
  for (const [again, againUid] of [
    ["the same manager", uid],
    ["the main manager", M],
    ["the co-manager", CO],
  ]) {
    await refused(
      `then ${again} approving it again is refused`,
      againUid,
      id,
      `UPDATE vales SET status = 'approved', approved_by = $2 WHERE id = $1`,
      [againUid],
    );
  }
  await refused(
    "then putting it back to pending is refused",
    uid,
    id,
    `UPDATE vales SET status = 'pending', approved_by = NULL WHERE id = $1`,
  );
  id = await mkVale("pending");
  r = await decide(uid, id, "declined");
  row = await rowOf(id);
  check(
    `${who} declines a pending vale`,
    r.n === 1 && row.status === "declined" && row.approved_by === uid,
    { r, row },
  );
  await refused(
    "then approving the declined vale is refused",
    M,
    id,
    `UPDATE vales SET status = 'approved', approved_by = $2 WHERE id = $1`,
    [M],
  );
}
let id = await mkVale("pending");
r = await attempt(CO, `UPDATE vales SET status = 'approved' WHERE id = $1`, [id]);
check(
  "approving without naming the decider records the caller",
  r.n === 1 && (await rowOf(id)).approved_by === CO,
  { r, row: await rowOf(id) },
);
id = await mkVale("pending");
await refused(
  "a remote manager can't record the approval under the main manager",
  RA,
  id,
  `UPDATE vales SET status = 'approved', approved_by = $2 WHERE id = $1`,
  [M],
);
await refused(
  "the member can't approve her own vale",
  U,
  id,
  `UPDATE vales SET status = 'approved', approved_by = $2 WHERE id = $1`,
  [U],
);
await refused(
  "nor decline it (neither app has a withdraw)",
  U,
  id,
  `UPDATE vales SET status = 'declined' WHERE id = $1`,
);
await refused(
  "her coworker can't approve it",
  U2,
  id,
  `UPDATE vales SET status = 'approved', approved_by = $2 WHERE id = $1`,
  [U2],
);
r = await attempt(M, `UPDATE vales SET reason = reason, amount = amount WHERE id = $1`, [id]);
check(
  "an update of a pending vale that changes nothing still goes through",
  r.err === null && r.n === 1 && (await rowOf(id)).status === "pending",
  r,
);

// The pay & HR switch keeps the last word on approving.
id = await mkVale("pending");
const offSettled = await mkVale("settled");
await setSwitch(false);
r = await decide(M, id, "approved");
check(
  "switch off: approving is refused with the switch's message",
  /temporarily disabled/.test(r.err ?? "") && (await rowOf(id)).status === "pending",
  r,
);
r = await decide(M, id, "declined");
check(
  "switch off: declining a pending vale still works",
  r.n === 1 && (await rowOf(id)).status === "declined",
  r,
);
await refused(
  "switch off: unsettling a deducted vale is refused too",
  CO,
  offSettled,
  `UPDATE vales SET settled_in_payslip_id = NULL WHERE id = $1`,
);
await setSwitch(true);

// --- The normal flow ----------------------------------------------------------------------
await owner(`DELETE FROM vales WHERE helper_id IN ($1, $2)`, [HP, HP2]);
await as(U);
await q(
  `INSERT INTO vales (helper_id, amount, reason, status) VALUES ($1, 500, 'gamot ni nanay', 'pending')`,
  [HP],
);
const flowVale = (await owner(`SELECT id FROM vales WHERE helper_id = $1`, [HP]))[0].id;
r = await decide(M, flowVale, "approved");
check("flow: she asks, the manager approves", r.n === 1, r);
await as(M);
const pay1 = await one(
  `SELECT * FROM record_offapp_payslip($1, 4000, 187.5, 'CASH', '2026-09-16', NULL, '2026-09-01')`,
  [HP],
);
const slip1 = (
  await owner(`SELECT vale_deductions::text AS v FROM payslips WHERE id = $1`, [pay1.payslip_id])
)[0];
check(
  "flow: the payslip deducts it once",
  slip1.v === "500.00" &&
    Number(pay1.net_pay) === 4000 - 187.5 - 500 &&
    (await rowOf(flowVale)).settled_in_payslip_id === pay1.payslip_id,
  { pay1, slip1 },
);
await as(M);
const pay2 = await one(
  `SELECT * FROM record_offapp_payslip($1, 4000, 187.5, 'PH_GCASH', '2026-09-30', 'ref 123', '2026-09-16')`,
  [HP],
);
check(
  "flow: the next payslip does not deduct it again (GCash method still accepted)",
  Number(pay2.net_pay) === 4000 - 187.5 &&
    (await rowOf(flowVale)).settled_in_payslip_id === pay1.payslip_id,
  pay2,
);
await refused(
  "flow: and nobody can unsettle it afterwards",
  M,
  flowVale,
  `UPDATE vales SET settled_in_payslip_id = NULL WHERE id = $1`,
);

// Definer paths that release or decline vales still work.
await as(M);
await q(`SELECT withdraw_offapp_payslip($1)`, [pay2.payslip_id]);
await as(M);
await q(`SELECT withdraw_offapp_payslip($1)`, [pay1.payslip_id]);
check(
  "withdrawing the off-app record (a definer function) still releases its vale",
  (await rowOf(flowVale)).settled_in_payslip_id === null &&
    (await rowOf(flowVale)).status === "approved",
  await rowOf(flowVale),
);
await as(M);
const pay1b = await one(
  `SELECT * FROM record_offapp_payslip($1, 4000, 187.5, 'CASH', '2026-09-16', NULL, '2026-09-01')`,
  [HP],
);
check(
  "and the re-recorded payslip deducts it",
  Number(pay1b.net_pay) === 4000 - 187.5 - 500,
  pay1b,
);

await as(U2);
await q(
  `INSERT INTO vales (helper_id, amount, reason, status) VALUES ($1, 300, 'pamasahe', 'pending')`,
  [HP2],
);
const v300 = (await owner(`SELECT id FROM vales WHERE helper_id = $1`, [HP2]))[0].id;
r = await decide(RA, v300, "approved");
check("flow: a remote manager approves her coworker's vale", r.n === 1, r);
await as(RA);
const ini = await one(`SELECT * FROM initiate_payslip($1, 4000, 187.5, 'PH_GCASH', '2026-09-01')`, [
  HP2,
]);
check(
  "flow: a GCash payout (by the remote manager) deducts it once",
  Number(ini.vale_deductions) === 300 &&
    (await rowOf(v300)).settled_in_payslip_id === ini.payslip_id,
  ini,
);
await as(M);
await q(`SELECT * FROM record_payout_attempt_result($1, 'failed', NULL, 'rejected')`, [
  ini.attempt_id,
]);
check(
  "a failed payout (definer function) still releases its vale",
  (await rowOf(v300)).settled_in_payslip_id === null,
  await rowOf(v300),
);
await as(M);
const ini2 = await one(
  `SELECT * FROM initiate_payslip($1, 4000, 187.5, 'PH_GCASH', '2026-09-01')`,
  [HP2],
);
check("and the retry deducts it once", Number(ini2.vale_deductions) === 300, ini2);
await as(M);
await q(`SELECT * FROM record_payout_attempt_result($1, 'succeeded', 'disb-1', NULL)`, [
  ini2.attempt_id,
]);
await as(M);
const ini3 = await one(
  `SELECT * FROM initiate_payslip($1, 4000, 187.5, 'PH_GCASH', '2026-09-16')`,
  [HP2],
);
check("and the next payout does not deduct it again", Number(ini3.vale_deductions) === 0, ini3);
await as(M);
await q(`SELECT * FROM record_payout_attempt_result($1, 'succeeded', 'disb-2', NULL)`, [
  ini3.attempt_id,
]);

const leaving = await mkVale("pending", HP4);
await as(M);
const endErr = await errorOf(() => q(`SELECT end_helper_employment($1, '2026-10-01')`, [HP4]));
check(
  "ending an employment (a definer function) still declines her pending vale",
  endErr === null && (await rowOf(leaving)).status === "declined",
  { endErr, row: await rowOf(leaving) },
);
const invitedVale = await mkVale("settled", HP5);
r = await attempt(M, `DELETE FROM helper_profiles WHERE id = $1`, [HP5]);
check(
  "deleting a member's profile still cascades to her vales as before (not this file's to change)",
  r.err === null && r.n === 1 && (await rowOf(invitedVale)) === null,
  r,
);

// --- M11: a vale approved between the sum and the settle ------------------------------------
// PGlite has one connection, so the interleaving is made deterministic with a
// trigger that approves a pending vale right after the payslip row is written:
// after the function summed the vales and before it settles them, exactly
// where a concurrent approval commits in the race.
await ownerExec(`
  CREATE FUNCTION public.test_approve_late_vale() RETURNS TRIGGER LANGUAGE plpgsql AS $fn$
  BEGIN
    UPDATE public.vales SET status = 'approved', approved_by = '${M}'
     WHERE id = NULLIF(current_setting('test.late_vale', true), '')::uuid AND status = 'pending';
    RETURN NEW;
  END $fn$;
  CREATE TRIGGER test_approve_late_vale AFTER INSERT OR UPDATE ON public.payslips
    FOR EACH ROW EXECUTE FUNCTION public.test_approve_late_vale();
`);
const settledSum = async (slip) =>
  (
    await owner(
      `SELECT COALESCE(SUM(amount), 0)::numeric(10,2)::text AS s FROM vales WHERE settled_in_payslip_id = $1`,
      [slip],
    )
  )[0].s;
const dedOf = async (slip) =>
  (await owner(`SELECT vale_deductions::text AS v FROM payslips WHERE id = $1`, [slip]))[0].v;
for (const [label, helper, call, next] of [
  [
    "record_offapp_payslip",
    HP,
    `SELECT payslip_id FROM record_offapp_payslip($1, 4000, 187.5, 'CASH', '2026-10-01', NULL, '2026-09-16')`,
    `SELECT payslip_id FROM record_offapp_payslip($1, 4000, 187.5, 'CASH', '2026-10-16', NULL, '2026-10-01')`,
  ],
  [
    "initiate_payslip",
    HP2,
    `SELECT payslip_id FROM initiate_payslip($1, 4000, 187.5, 'PH_GCASH', '2026-10-01')`,
    null,
  ],
]) {
  const early = await mkVale("approved", helper, 200);
  const late = await mkVale("pending", helper, 700);
  await owner(`SELECT set_config('test.late_vale', $1, false)`, [late]);
  await as(M);
  const slip = (await one(call, [helper])).payslip_id;
  await owner(`SELECT set_config('test.late_vale', '', false)`);
  const ded = await dedOf(slip);
  const lateRow = await rowOf(late);
  check(
    `M11 ${label}: the vale approved mid-run is not settled by it`,
    lateRow.status === "approved" && lateRow.settled_in_payslip_id === null,
    lateRow,
  );
  check(
    `M11 ${label}: the payslip settles exactly what it deducted`,
    ded === "200.00" &&
      (await settledSum(slip)) === ded &&
      (await rowOf(early)).settled_in_payslip_id === slip,
    { ded, settled: await settledSum(slip) },
  );
  if (next) {
    await as(M);
    const slipNext = (await one(next, [helper])).payslip_id;
    const dedNext = await dedOf(slipNext);
    check(
      `M11 ${label}: the late vale comes off the next payslip, once`,
      dedNext === "700.00" && (await rowOf(late)).settled_in_payslip_id === slipNext,
      { dedNext },
    );
  }
}
await ownerExec(
  `DROP TRIGGER test_approve_late_vale ON public.payslips; DROP FUNCTION public.test_approve_late_vale();`,
);

const mismatched = await owner(
  `SELECT p.id, p.vale_deductions::text AS ded, COALESCE(SUM(v.amount), 0)::text AS settled
     FROM payslips p LEFT JOIN vales v ON v.settled_in_payslip_id = p.id
    WHERE p.cutoff_start >= '2026-01-01'
    GROUP BY p.id HAVING p.vale_deductions <> COALESCE(SUM(v.amount), 0)`,
);
check(
  "every pay-run payslip settled exactly the total it deducted",
  mismatched.length === 0,
  mismatched,
);

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
