// Runs fix-payout-result-trust.sql against a real Postgres (PGlite), on the
// pay chain as live (initiate_payslip, the unpaid-leave release, the pay & HR
// switch, coworker reads, fix-payout-result-auth.sql). As an attacker with a
// manager's own token: a remote manager resolving someone else's payout,
// illegal and repeated results, another household, a helper, anon, the
// switch off, and direct writes to payout_attempts. The callers that must
// keep working: the web's initiate and reconcile paths and the webhook.
//
//   node supabase/tests/payout-result-trust.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/payout-result-trust.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-payout-result-trust.sql`;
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
    return { message: e.message, hint: e.hint ?? null };
  }
};
// A signed-in user, the service role (no user, service_role JWT), or anon.
const as = async (uid) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [
    uid ? JSON.stringify({ role: "authenticated", sub: uid }) : "",
  ]);
  if (uid) await db.exec("SET ROLE authenticated");
};
const asService = async () => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', '', false)");
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ role: "service_role" }),
  ]);
  await db.exec("SET ROLE service_role");
};
const asAnon = async () => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', '', false)");
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ role: "anon" }),
  ]);
  await db.exec("SET ROLE anon");
};
const owner = async (sql, params) => {
  await db.exec("RESET ROLE");
  return q(sql, params);
};
const ownerExec = async (sql) => {
  await db.exec("RESET ROLE");
  await db.exec(sql);
};
const RECORD = `SELECT * FROM record_payout_attempt_result(p_attempt_id := $1, p_status := $2, p_psp_payout_id := $3, p_failure_reason := $4)`;
const record = async (attempt, status, reason = null, psp = null) =>
  q(RECORD, [attempt, status, psp, reason]);
const tryRecord = async (attempt, status, reason = null) =>
  errorOf(() => record(attempt, status, reason));
const state = async (attemptId) =>
  (
    await owner(
      `SELECT pa.status AS attempt, p.payout_status AS payslip,
              (SELECT count(*)::int FROM vales v WHERE v.settled_in_payslip_id = p.id) AS vales
         FROM payout_attempts pa JOIN payslips p ON p.id = pa.payslip_id WHERE pa.id = $1`,
      [attemptId],
    )
  )[0];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
await db.exec(`CREATE ROLE service_role`);
await db.exec(`ALTER TABLE payslips DROP COLUMN payout_reference_id`);
await db.exec(readFileSync(`${REPO}/add-employment-end.sql`, "utf8"));
await db.exec(readFileSync(`${REPO}/add-pay-periods.sql`, "utf8"));
// As payout-result-auth.test.mjs, plus RLS on payout_attempts with its
// restrictive manager policies as add-household-managers.sql makes them, the
// table add-pay-hr-switch.sql guards, and Supabase's grants to anon.
await db.exec(`
  ALTER TABLE helper_profiles ADD COLUMN break_start TIME, ADD COLUMN break_end TIME;
  ALTER TABLE rest_off_requests ADD COLUMN start_time TIME, ADD COLUMN end_time TIME;
  ALTER TABLE payout_attempts ADD COLUMN psp_payout_id TEXT, ADD COLUMN failure_reason TEXT,
    ADD COLUMN resolved_at TIMESTAMPTZ;
  CREATE FUNCTION public.household_today() RETURNS DATE LANGUAGE sql STABLE AS
  $$ SELECT '2026-10-02'::date $$;
  GRANT EXECUTE ON FUNCTION public.household_today() TO authenticated;
  CREATE TABLE public.household_managers (
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('primary_manager', 'co_manager', 'remote_admin')),
    PRIMARY KEY (household_id, user_id)
  );
  CREATE TABLE public.helper_payout_accounts (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID);
  CREATE FUNCTION public.is_household_manager() RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM public.user_profiles WHERE id = auth.uid() AND user_type IN ('primary_manager', 'co_manager'));
  $$;
  GRANT EXECUTE ON FUNCTION public.is_household_manager() TO authenticated;
  ALTER TABLE payout_attempts ENABLE ROW LEVEL SECURITY;
  CREATE POLICY payout_attempts_manager_insert ON payout_attempts AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.is_household_manager());
  CREATE POLICY payout_attempts_manager_update ON payout_attempts AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.is_household_manager());
  CREATE POLICY payout_attempts_manager_delete ON payout_attempts AS RESTRICTIVE FOR DELETE TO authenticated USING (public.is_household_manager());
`);
for (const file of [
  "add-leave.sql",
  "add-unpaid-leave-pay.sql",
  "add-remote-admin-pay.sql",
  "add-pay-hr-switch.sql",
  "fix-helper-coworker-reads.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}
await db.exec(
  `GRANT EXECUTE ON FUNCTION public.record_payout_attempt_result(UUID, TEXT, TEXT, TEXT) TO PUBLIC, anon`,
);
await db.exec(readFileSync(`${REPO}/fix-payout-result-auth.sql`, "utf8"));
await db.exec(`GRANT USAGE ON SCHEMA public TO anon, service_role;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO service_role, anon;
  GRANT USAGE ON SCHEMA auth TO service_role, anon;
  ALTER ROLE service_role BYPASSRLS;`);

const M = "00000000-0000-0000-0000-00000000000a"; // primary manager, H
const U = "00000000-0000-0000-0000-00000000000b"; // the helper
const M2 = "00000000-0000-0000-0000-00000000000c"; // primary manager, H2
const RA = "00000000-0000-0000-0000-00000000000d"; // remote manager of H
const CO = "00000000-0000-0000-0000-00000000000e"; // co-manager of H
const OLDCO = "00000000-0000-0000-0000-00000000000f"; // removed co-manager (profile still says so)
const H = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const HP = "20000000-0000-0000-0000-000000000001";

await ownerExec(`
  INSERT INTO auth.users VALUES ('${M}'), ('${U}'), ('${M2}'), ('${RA}'), ('${CO}'), ('${OLDCO}');
  INSERT INTO households (id, name) VALUES ('${H}', 'Reyes'), ('${H2}', 'Cruz');
  INSERT INTO user_profiles VALUES ('${M}', '${H}', 'Ben', 'primary_manager', now()),
    ('${M2}', '${H2}', 'Ana Cruz', 'primary_manager', now()), ('${U}', '${H}', 'Marites', 'helper', now()),
    ('${RA}', '${H}', 'Lito', 'remote_admin', now()), ('${CO}', '${H}', 'Ana Reyes', 'co_manager', now()),
    ('${OLDCO}', '${H}', 'Old Co', 'co_manager', now());
  INSERT INTO household_managers VALUES ('${H}', '${M}', 'primary_manager'), ('${H2}', '${M2}', 'primary_manager'),
    ('${H}', '${RA}', 'remote_admin'), ('${H}', '${CO}', 'co_manager');
  INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status, created_at, started_on, weekly_rest_day)
    VALUES ('${HP}', '${U}', '${H}', 'Marites', 'Yaya', 8000, 'semi_monthly', 'ACTIVE', '2025-01-01 02:00+00', '2025-01-01', 0);
`);
await owner(`UPDATE app_switches SET enabled = true WHERE key = 'staff_pay_hr'`);

// A payout in a given state: a payslip holding a vale and one attempt, made
// as the owner (n picks a distinct past cutoff).
let n = 0;
const mkAttempt = async (status, requestedBy = M) => {
  n++;
  const start = new Date(Date.UTC(2025, 0, 1 + n * 3)).toISOString().slice(0, 10);
  const slip = (
    await owner(
      `INSERT INTO payslips (helper_id, cutoff_start, cutoff_end, base_pay, statutory_employee_share, net_pay, payout_channel_code, payout_status, requested_by)
       VALUES ($1, $2::date, $2::date + 1, 4000, 200, 3300, 'PH_GCASH',
               CASE $3 WHEN 'sending' THEN 'pending_send' WHEN 'accepted' THEN 'processing' WHEN 'ambiguous' THEN 'needs_review'
                       WHEN 'succeeded' THEN 'succeeded' ELSE 'failed' END, $4) RETURNING id`,
      [HP, start, status, requestedBy],
    )
  )[0].id;
  await owner(
    `INSERT INTO vales (helper_id, amount, status, settled_in_payslip_id) VALUES ($1, 500, 'approved', $2)`,
    [HP, slip],
  );
  return (
    await owner(
      `INSERT INTO payout_attempts (payslip_id, attempt_number, reference_id, status, amount_sent, channel_code, requested_by)
       VALUES ($1, 1, gen_random_uuid()::text, $2, 3300, 'PH_GCASH', $3) RETURNING id`,
      [slip, status, requestedBy],
    )
  )[0].id;
};

// --- The function before the file, for the shape check ---------------------------
const FN = "public.record_payout_attempt_result(uuid, text, text, text)";
const meta = async () =>
  (
    await owner(
      `SELECT p.prosecdef AS secdef, p.proconfig::text AS config, p.provolatile AS vol,
              p.proowner::regrole::text AS owner, p.proacl::text AS acl,
              pg_get_function_result(p.oid) AS result, pg_get_function_arguments(p.oid) AS args
         FROM pg_proc p WHERE p.oid = $1::regprocedure`,
      [FN],
    )
  )[0];
const metaBefore = await meta();

// Before the file: the finding.
const pre = await mkAttempt("sending", M);
await as(RA);
check(
  "before the file: a remote manager marks the main manager's payout succeeded (the finding)",
  (await tryRecord(pre, "succeeded")) === null && (await state(pre)).payslip === "succeeded",
);
await as(M);
check(
  "before the file: and a manager flips it to failed afterwards, releasing the vale",
  (await tryRecord(pre, "failed")) === null && (await state(pre)).vales === 0,
);

await ownerExec(readFileSync(MIGRATION, "utf8"));
await ownerExec(readFileSync(MIGRATION, "utf8"));
console.log("migration applied twice");

const metaAfter = await meta();
check(
  "same signature, result, SECURITY DEFINER, search_path, volatility, owner and grants",
  same(metaBefore, metaAfter),
  { metaBefore, metaAfter },
);
const priv = (
  await owner(
    `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
            has_function_privilege('authenticated', $1, 'EXECUTE') AS authed,
            has_function_privilege('service_role', $1, 'EXECUTE') AS svc`,
    [FN],
  )
)[0];
check(
  "anon can't execute it; signed-in users and the service role can",
  !priv.anon && priv.authed && priv.svc,
  priv,
);

// --- Remote manager --------------------------------------------------------------------
const mainSent = await mkAttempt("sending", M);
let before = await state(mainSent);
await as(RA);
let e = await tryRecord(mainSent, "succeeded");
check(
  "remote manager can't record a result on the main manager's payout",
  e?.message ===
    "Forbidden: a remote manager can only record the result of a payout they just sent",
  e,
);
e = await tryRecord(mainSent, "failed", "x");
check("nor mark it failed", /remote manager can only record/.test(e?.message ?? ""), e);
check("and nothing changed", same(await state(mainSent), before), await state(mainSent));

// The remote manager pays (initiatePayoutFn): initiate_payslip, then the send's result.
await as(RA);
const raPay = await one(
  `SELECT * FROM initiate_payslip($1, 4000, 187.5, 'PH_GCASH', '2026-09-16')`,
  [HP],
);
check(
  "setup: the remote manager's own payout is 'sending'",
  (await state(raPay.attempt_id)).attempt === "sending",
);
const raRec = await record(raPay.attempt_id, "accepted", null, "disb-ra-1");
check(
  "remote manager records the result of the payout they just sent (initiatePayoutFn)",
  raRec[0]?.payslip_status === "processing",
  raRec,
);
before = await state(raPay.attempt_id);
e = await tryRecord(raPay.attempt_id, "succeeded");
check(
  "but can't resolve it later (no reconcile for a remote manager)",
  /remote manager can only record/.test(e?.message ?? "") &&
    same(await state(raPay.attempt_id), before),
  e,
);
const raAccepted = await mkAttempt("accepted", RA);
e = await tryRecord(raAccepted, "failed", "x");
check(
  "nor fail their own once Xendit has it",
  /remote manager can only record/.test(e?.message ?? ""),
  e,
);

// --- Illegal moves and a second result (as the main manager) -------------------------
await as(M);
for (const [from, to, msg] of [
  ["succeeded", "failed", "This payout already has its result"],
  ["succeeded", "succeeded", "This payout already has its result"],
  ["succeeded", "accepted", "This payout already has its result"],
  ["succeeded", "ambiguous", "This payout already has its result"],
  ["failed", "succeeded", "This payout already has its result"],
  ["failed", "accepted", "This payout already has its result"],
  ["cancelled", "succeeded", "This payout already has its result"],
  ["accepted", "ambiguous", "A payout that is accepted can't be recorded as ambiguous"],
]) {
  const a = await mkAttempt(from, M);
  const b = await state(a);
  await as(M);
  const err = await tryRecord(a, to, "x");
  check(`${from} -> ${to} is refused`, err?.message === msg && same(await state(a), b), {
    err,
    state: await state(a),
  });
}
const twice = await mkAttempt("sending", M);
await as(M);
await record(twice, "succeeded");
const afterFirst = await state(twice);
e = await tryRecord(twice, "succeeded");
check(
  "recording the same final result twice is refused",
  e?.message === "This payout already has its result",
  e,
);
e = await tryRecord(twice, "failed", "changed my mind");
check(
  "and so is failing it afterwards: its vale stays settled",
  e?.message === "This payout already has its result" &&
    same(await state(twice), afterFirst) &&
    afterFirst.vales === 1,
  { e, s: await state(twice) },
);
await as(CO);
e = await tryRecord(twice, "failed", "x");
check("a co-manager can't either", e?.message === "This payout already has its result", e);

// --- Who else is refused ---------------------------------------------------------------
const target = await mkAttempt("accepted", M);
before = await state(target);
for (const [label, uid, pattern] of [
  ["a manager of another household", M2, /only a manager of this household/],
  ["the helper herself", U, /only a manager of this household/],
  [
    "a removed co-manager whose profile still says co_manager",
    OLDCO,
    /only a manager of this household/,
  ],
]) {
  await as(uid);
  e = await tryRecord(target, "succeeded");
  check(`${label} is refused`, pattern.test(e?.message ?? ""), e);
}
await as(M2);
e = await tryRecord("99999999-0000-0000-0000-000000000000", "failed", "x");
check(
  "an unknown id reads as forbidden (no id oracle)",
  /only a manager of this household/.test(e?.message ?? ""),
  e,
);
await asAnon();
e = await tryRecord(target, "succeeded");
check("anon can't call it", /permission denied/.test(e?.message ?? ""), e);
check(
  "after all of those, nothing changed",
  same(await state(target), before),
  await state(target),
);

// --- The legitimate paths ----------------------------------------------------------------
// reconcilePayoutFn as the main manager and the co-manager.
for (const [label, uid] of [
  ["main manager", M],
  ["co-manager", CO],
]) {
  const acc = await mkAttempt("accepted", M);
  await as(uid);
  let res = await record(acc, "accepted");
  check(
    `${label} reconciles: Xendit still processing (accepted -> accepted)`,
    res[0]?.payslip_status === "processing",
    res,
  );
  res = await record(acc, "succeeded", null, "disb-1");
  check(
    `${label} reconciles: accepted -> succeeded`,
    res[0]?.payslip_status === "succeeded" && (await state(acc)).vales === 1,
    res,
  );
  const amb = await mkAttempt("ambiguous", M);
  await as(uid);
  res = await record(amb, "failed", "Reconciled with Xendit: no payout exists for this reference");
  check(
    `${label} reconciles: ambiguous -> failed releases the vale`,
    res[0]?.payslip_status === "failed" && (await state(amb)).vales === 0,
    res,
  );
  const stuck = await mkAttempt("sending", M);
  await as(uid);
  res = await record(stuck, "failed", "never reached them");
  check(
    `${label} reconciles a stuck send: sending -> failed`,
    res[0]?.payslip_status === "failed",
    res,
  );
  const amb2 = await mkAttempt("ambiguous", M);
  await as(uid);
  res = await record(amb2, "accepted");
  check(`${label} reconciles: ambiguous -> accepted`, res[0]?.payslip_status === "processing", res);
  res = await record(amb2, "cancelled", "Xendit reports CANCELLED");
  check(`${label} reconciles: accepted -> cancelled`, res[0]?.payslip_status === "failed", res);
}

// initiatePayoutFn as the main manager: send ambiguous, reconcile, webhook.
await as(M);
const mPay = await one(
  `SELECT * FROM initiate_payslip($1, 4000, 187.5, 'PH_GCASH', '2026-09-01')`,
  [HP],
);
let r = await record(mPay.attempt_id, "ambiguous", "lookup failed too");
check(
  "initiatePayoutFn: sending -> ambiguous (needs review)",
  r[0]?.payslip_status === "needs_review",
  r,
);
r = await record(mPay.attempt_id, "accepted", null, "disb-m-1");
check("reconcile: ambiguous -> accepted", r[0]?.payslip_status === "processing", r);
await asService();
r = await record(mPay.attempt_id, "succeeded", null, "disb-m-1");
check("the webhook (service role) records succeeded", r[0]?.payslip_status === "succeeded", r);
const mPay2 = await (async () => {
  await as(M);
  return one(`SELECT * FROM initiate_payslip($1, 4000, 187.5, 'PH_GCASH', '2026-08-16')`, [HP]);
})();
r = await record(mPay2.attempt_id, "succeeded", null, "disb-m-2");
check(
  "initiatePayoutFn: a 2xx replay that is already SUCCEEDED (sending -> succeeded)",
  r[0]?.payslip_status === "succeeded",
  r,
);

// The service role is trusted as before (the webhook, and the SQL editor for a fix by hand).
await asService();
const svcA = await mkAttempt("accepted", M);
await asService();
r = await record(svcA, "failed", "payout.failed");
check(
  "service role: accepted -> failed, vale released",
  r[0]?.payslip_status === "failed" && (await state(svcA)).vales === 0,
  r,
);
await asService();
e = await tryRecord("99999999-0000-0000-0000-000000000000", "failed", "x");
check(
  "the webhook still hears 'not found' for an unknown attempt",
  /not found/i.test(e?.message ?? ""),
  e,
);
await owner(`SELECT set_config('request.jwt.claims', '', false)`);
const editor = await mkAttempt("succeeded", M);
e = await errorOf(async () => {
  r = await owner(RECORD, [editor, "failed", null, "corrected by hand"]);
});
check(
  "the SQL editor (no JWT) can still correct a final result by hand",
  e === null && r[0]?.payslip_status === "failed",
  e ?? r,
);

// --- The pay & HR switch -------------------------------------------------------------------
const offA = await mkAttempt("sending", M);
await owner(`UPDATE app_switches SET enabled = false WHERE key = 'staff_pay_hr'`);
before = await state(offA);
await as(M);
e = await tryRecord(offA, "succeeded");
check(
  "switch off: a manager's own token is refused with the switch's message and hint",
  /temporarily disabled/.test(e?.message ?? "") &&
    e?.hint === "pay_hr_disabled" &&
    same(await state(offA), before),
  e,
);
await as(M2);
e = await tryRecord(offA, "succeeded");
check(
  "switch off: another household still reads as forbidden first (no oracle)",
  /only a manager of this household/.test(e?.message ?? ""),
  e,
);
await asService();
r = await record(offA, "succeeded");
check(
  "switch off: the webhook still settles a payout already sent",
  r[0]?.payslip_status === "succeeded",
  r,
);
await owner(`UPDATE app_switches SET enabled = true WHERE key = 'staff_pay_hr'`);

// --- Who set it ------------------------------------------------------------------------------
const log = await owner(
  `SELECT from_status, to_status, recorded_by, recorded_via, manager_role FROM payout_result_log WHERE attempt_id = $1 ORDER BY id`,
  [mPay.attempt_id],
);
check(
  "every result on a payout is logged with who and how",
  same(log, [
    {
      from_status: "sending",
      to_status: "ambiguous",
      recorded_by: M,
      recorded_via: "session",
      manager_role: "primary_manager",
    },
    {
      from_status: "ambiguous",
      to_status: "accepted",
      recorded_by: M,
      recorded_via: "session",
      manager_role: "primary_manager",
    },
    {
      from_status: "accepted",
      to_status: "succeeded",
      recorded_by: null,
      recorded_via: "service",
      manager_role: null,
    },
  ]),
  log,
);
const raLog = await owner(
  `SELECT recorded_by, manager_role FROM payout_result_log WHERE attempt_id = $1`,
  [raPay.attempt_id],
);
check(
  "the remote manager's own send is logged as theirs",
  same(raLog, [{ recorded_by: RA, manager_role: "remote_admin" }]),
  raLog,
);
check(
  "a refused call logs nothing",
  Number(
    (await owner(`SELECT count(*) AS n FROM payout_result_log WHERE attempt_id = $1`, [target]))[0]
      .n,
  ) === 0,
);
for (const [label, fn] of [
  ["a manager", () => as(M)],
  ["anon", asAnon],
]) {
  await fn();
  e = await errorOf(() => q(`SELECT * FROM payout_result_log`));
  check(
    `${label} can't read the log through the API`,
    /permission denied/.test(e?.message ?? ""),
    e,
  );
  e = await errorOf(() =>
    q(
      `INSERT INTO payout_result_log (attempt_id, to_status, recorded_via) VALUES ($1, 'succeeded', 'service')`,
      [target],
    ),
  );
  check(`${label} can't write it either`, /permission denied/.test(e?.message ?? ""), e);
}

// --- Direct writes to payout_attempts ---------------------------------------------------------
const direct = await mkAttempt("accepted", M);
before = await state(direct);
for (const [label, uid] of [
  ["main manager", M],
  ["co-manager", CO],
]) {
  await as(uid);
  check(
    `${label} still reads the household's attempts`,
    (await q(`SELECT id FROM payout_attempts WHERE id = $1`, [direct])).length === 1,
  );
  const u = await q(`UPDATE payout_attempts SET status = 'succeeded' WHERE id = $1 RETURNING 1`, [
    direct,
  ]);
  check(`${label} can't set an attempt's status directly`, u.length === 0, u);
  const d = await q(`DELETE FROM payout_attempts WHERE id = $1 RETURNING 1`, [direct]);
  check(`${label} can't delete one`, d.length === 0, d);
  e = await errorOf(() =>
    q(
      `INSERT INTO payout_attempts (payslip_id, attempt_number, reference_id, status, amount_sent, channel_code)
       SELECT payslip_id, 9, 'forged', 'succeeded', 1, 'PH_GCASH' FROM payout_attempts WHERE id = $1`,
      [direct],
    ),
  );
  check(`${label} can't add one`, /row-level security/.test(e?.message ?? ""), e);
}
await as(RA);
check(
  "a remote manager still reads them",
  (await q(`SELECT id FROM payout_attempts WHERE id = $1`, [direct])).length === 1,
);
await as(U);
check(
  "the helper reads none (as before)",
  (await q(`SELECT id FROM payout_attempts`)).length === 0,
);
check(
  "after the direct attempts, nothing changed",
  same(await state(direct), before),
  await state(direct),
);

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
