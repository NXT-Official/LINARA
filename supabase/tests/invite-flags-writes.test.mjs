// Runs fix-invite-flags-writes.sql against a real Postgres (PGlite), on the
// claim, manager, billing and invite-guard chain as live, acting as the API's
// roles. A member's own login tries to rewrite or delete flags on her invite,
// flag a coworker's, send fields the apps never send, an "other" notice with
// only spaces or invisible characters, and a huge note. Every call shape the
// installed apps (both flag paths, old and new builds) and the web (the
// minimum-wage flag, Needs You's list and "Mark resolved") make must keep
// working; the remote manager stays read-only; other households and anon get
// nothing.
//
//   node supabase/tests/invite-flags-writes.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/invite-flags-writes.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-invite-flags-writes.sql`;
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
const as = async (uid, { anon = false } = {}) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.query("SELECT set_config('request.headers', $1, false)", [
    JSON.stringify({ "x-forwarded-for": "203.0.113.7" }),
  ]);
  await db.exec(anon ? "SET ROLE anon" : "SET ROLE authenticated");
};
const owner = async (sql, params) => {
  await db.exec("RESET ROLE");
  return q(sql, params);
};
/** Rows a statement touched (RETURNING id), or the error. */
const write = async (sql, params) => {
  try {
    return { n: (await q(`${sql} RETURNING id`, params)).length };
  } catch (e) {
    return { error: e.message, code: e.code };
  }
};
const refusedRls = (r) => /row-level security/.test(r.error ?? "");
const refused = (r) => r.n === 0 || /row-level security|permission denied/.test(r.error ?? "");

// The installed member app's two writes, exactly as sent.
// services/api/record.ts flagMyTerms: .insert({ invite_id, field, note: cleaned || null })
const FLAG_MY_TERMS = `INSERT INTO invite_flags (invite_id, field, note) VALUES ($1, $2, $3)`;
// services/api/handshake.ts flagDiscrepancy: .rpc("flag_invite", { p_invite_code, p_field, p_note })
const FLAG_INVITE = `SELECT flag_invite(p_invite_code := $1, p_field := $2, p_note := $3) AS id`;
// The web: inviteHelperFn's minimum-wage flag, listInviteFlagsFn, resolveInviteFlagFn.
const WEB_MIN_WAGE = `INSERT INTO invite_flags (invite_id, field, note) VALUES ($1, 'wage_below_minimum', $2)`;
const WEB_LIST = `SELECT id, invite_id, field, note, created_at FROM invite_flags ORDER BY created_at`;
const WEB_RESOLVE = `DELETE FROM invite_flags WHERE id = $1`;
const flagInvite = async (code, field, note) => {
  try {
    return { id: (await one(FLAG_INVITE, [code, field, note])).id };
  } catch (e) {
    return { error: e.message, code: e.code };
  }
};

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
await db.exec("CREATE ROLE service_role");
await db.exec(`
  CREATE TABLE public.pantry_items (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), household_id UUID NOT NULL, name TEXT NOT NULL);
  CREATE TABLE public.invite_flags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invite_id UUID NOT NULL,
    field TEXT NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
  );
  ALTER TABLE public.invite_flags ENABLE ROW LEVEL SECURITY;
  ALTER TABLE payslips DROP COLUMN payout_reference_id;
  ALTER TABLE user_profiles ALTER COLUMN household_id DROP NOT NULL;
  ALTER TABLE vales ADD COLUMN approved_by UUID, ADD COLUMN reason TEXT;
  ALTER TABLE households ADD COLUMN board_closed BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN petty_cash_budget NUMERIC(10,2) NOT NULL DEFAULT 1500;
  ALTER TABLE tickets ADD COLUMN suggested BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN routine_id TEXT;
  ALTER TABLE tickets ALTER COLUMN helper_id DROP NOT NULL;
  ALTER TABLE quick_utos ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE appointments ADD COLUMN scheduled_time TIMESTAMPTZ NOT NULL DEFAULT now();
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
  GRANT EXECUTE ON FUNCTION auth.uid() TO anon;
  GRANT USAGE ON SCHEMA auth TO anon;
  -- Supabase grants the table to both API roles (06-permissions.sql); RLS decides.
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.invite_flags TO authenticated, anon;
`);
for (const file of [
  "fix-claim-flow-rls-gaps.sql",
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
  "add-helper-invite-expiry.sql",
  "fix-invite-code-guessing.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}

const M = "00000000-0000-0000-0000-00000000000a"; // main manager of H
const CM = "00000000-0000-0000-0000-00000000000b"; // co-manager of H
const RA = "00000000-0000-0000-0000-00000000000c"; // remote manager of H
const U = "00000000-0000-0000-0000-00000000000d"; // member of H
const U2 = "00000000-0000-0000-0000-00000000000e"; // her coworker
const X = "00000000-0000-0000-0000-00000000000f"; // main manager of H2
const H = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const HP_U = "20000000-0000-0000-0000-000000000001";
const HP_U2 = "20000000-0000-0000-0000-000000000002";
const HP_X = "20000000-0000-0000-0000-000000000003"; // H2's member
const INV = "20000000-0000-0000-0000-000000000004"; // H's open invite, code OPEN11
const INV_OLD = "20000000-0000-0000-0000-000000000005"; // H's open invite, code OLDB22

await owner(
  `INSERT INTO auth.users VALUES ('${M}'), ('${CM}'), ('${RA}'), ('${U}'), ('${U2}'), ('${X}')`,
);
await owner(`INSERT INTO households (id, name) VALUES ('${H}', 'Reyes'), ('${H2}', 'Cruz')`);
await owner(`INSERT INTO user_profiles VALUES
  ('${M}', '${H}', 'Ben', 'primary_manager', now()), ('${CM}', '${H}', 'Ana', 'co_manager', now()),
  ('${RA}', '${H}', 'Tito', 'remote_admin', now()), ('${U}', '${H}', 'Marites', 'helper', now()),
  ('${U2}', '${H}', 'Nena', 'helper', now()), ('${X}', '${H2}', 'Joy', 'primary_manager', now())`);
await owner(`INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, addons, status, current_period_start, current_period_end)
  VALUES ('${M}', billing_current_version('premium'), 'monthly', '[]', 'active', now() - interval '1 day', now() + interval '20 days')`);
await owner(`INSERT INTO household_managers (household_id, user_id, role) VALUES
  ('${H}', '${M}', 'primary_manager'), ('${H}', '${CM}', 'co_manager'), ('${H}', '${RA}', 'remote_admin'),
  ('${H2}', '${X}', 'primary_manager') ON CONFLICT DO NOTHING`);
await owner(`INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status, invite_code, invite_expires_at) VALUES
  ('${HP_U}', '${U}', '${H}', 'Marites', 'Yaya', 8000, 'monthly', 'ACTIVE', NULL, NULL),
  ('${HP_U2}', '${U2}', '${H}', 'Nena', 'Cook', 8000, 'monthly', 'ACTIVE', NULL, NULL),
  ('${HP_X}', NULL, '${H2}', 'Liza', 'Cook', 8000, 'monthly', 'ACTIVE', NULL, NULL),
  ('${INV}', NULL, '${H}', 'Joy', 'Laundry', 5000, 'monthly', 'PENDING_CLAIM', 'OPEN11', '2099-01-01'),
  ('${INV_OLD}', NULL, '${H}', 'Tess', 'Laundry', 7000, 'monthly', 'PENDING_CLAIM', 'OLDB22', '2099-01-01')`);
// Flags already there: the web's minimum-wage check on Marites' invite, her own
// wage flag, one on Nena's, one on H2's member, and an old row with a field no
// app sends any more (kept as it is).
const F_MIN = "60000000-0000-0000-0000-000000000001";
const F_MINE = "60000000-0000-0000-0000-000000000002";
const F_NENA = "60000000-0000-0000-0000-000000000003";
const F_H2 = "60000000-0000-0000-0000-000000000004";
const F_LEGACY = "60000000-0000-0000-0000-000000000005";
await owner(`INSERT INTO invite_flags (id, invite_id, field, note, created_at) VALUES
  ('${F_MIN}', '${HP_U}', 'wage_below_minimum', 'Monthly rate 5000 is below 6000', now() - interval '5 min'),
  ('${F_MINE}', '${HP_U}', 'wage', 'Kulang ng 500', now() - interval '4 min'),
  ('${F_NENA}', '${HP_U2}', 'shift', 'Hanggang 9pm', now() - interval '3 min'),
  ('${F_H2}', '${HP_X}', 'wage', 'x', now() - interval '2 min'),
  ('${F_LEGACY}', '${HP_U}', 'monthly_rate', 'from a test build', now() - interval '1 min')`);

const readAs = async (uid) => {
  await as(uid);
  return (await q(`SELECT id FROM invite_flags ORDER BY id`)).map((r) => r.id);
};
const readsBefore = {};
for (const [who, uid] of [
  ["M", M],
  ["CM", CM],
  ["RA", RA],
  ["U", U],
  ["X", X],
]) {
  readsBefore[who] = await readAs(uid);
}

// --- Before the file: the finding ------------------------------------------------------
await as(U);
let r = await write(`UPDATE invite_flags SET note = 'never mind' WHERE id = $1`, [F_MINE]);
check("before: a member rewrites the flag she raised (the finding)", r.n === 1, r);
r = await write(`DELETE FROM invite_flags WHERE id = $1`, [F_MIN]);
check("before: a member deletes the web's minimum-wage flag on her invite", r.n === 1, r);
r = await write(FLAG_MY_TERMS, [HP_U, "bogus", "x"]);
check("before: any field goes in", r.n === 1, r);
r = await write(FLAG_MY_TERMS, [HP_U, "other", " \u200B\u00A0"]);
check("before: an 'other' notice with no words goes in", r.n === 1, r);
r = await write(FLAG_MY_TERMS, [HP_U2, "wage", "on Nena's"]);
check("before (coworker reads not narrowed): she flags a coworker's terms", r.n === 1, r);
await as(null, { anon: true });
r = await flagInvite("OPEN11", "other", "   ");
check("before: flag_invite takes an empty 'other'", !!r.id, r);
await owner(
  `INSERT INTO invite_flags (id, invite_id, field, note) VALUES ('${F_MIN}', '${HP_U}', 'wage_below_minimum', 'Monthly rate 5000 is below 6000') ON CONFLICT DO NOTHING`,
);
await owner(`UPDATE invite_flags SET note = 'Kulang ng 500' WHERE id = $1`, [F_MINE]);
await owner(`DELETE FROM invite_flags WHERE id NOT IN ($1, $2, $3, $4, $5)`, [
  F_MIN,
  F_MINE,
  F_NENA,
  F_H2,
  F_LEGACY,
]);

// --- The file ----------------------------------------------------------------------------
const restrictive = async () =>
  owner(`SELECT policyname, cmd, qual, with_check FROM pg_policies
          WHERE tablename = 'invite_flags' AND permissive = 'RESTRICTIVE' ORDER BY 1`);
const restrictiveBefore = await restrictive();
await db.exec("RESET ROLE");
await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log("migration applied twice");
check(
  "the remote manager's three RESTRICTIVE policies are untouched",
  JSON.stringify(await restrictive()) === JSON.stringify(restrictiveBefore) &&
    restrictiveBefore.length === 3,
  restrictiveBefore.map((p) => p.policyname),
);
check(
  "no permissive FOR ALL policy is left on invite_flags",
  (
    await owner(
      `SELECT 1 FROM pg_policies WHERE tablename = 'invite_flags' AND cmd = 'ALL' AND permissive = 'PERMISSIVE'`,
    )
  ).length === 0,
);
for (const [who, uid] of [
  ["main manager", M],
  ["co-manager", CM],
  ["remote manager", RA],
  ["member", U],
  ["another household's manager", X],
]) {
  const now = await readAs(uid);
  const key = { "main manager": "M", "co-manager": "CM", "remote manager": "RA", member: "U" }[who];
  check(
    `${who} reads exactly what she read before`,
    JSON.stringify(now) === JSON.stringify(readsBefore[key ?? "X"]),
    now,
  );
}

// --- A member's login: the attacks ------------------------------------------------------
await as(U);
r = await write(`UPDATE invite_flags SET note = 'never mind' WHERE id = $1`, [F_MINE]);
check("member can't rewrite the flag she raised", refused(r), r);
r = await write(`UPDATE invite_flags SET field = 'other' WHERE id = $1`, [F_MIN]);
check("nor the web's minimum-wage flag", refused(r), r);
r = await write(`DELETE FROM invite_flags WHERE id = $1`, [F_MIN]);
check("nor delete it", refused(r), r);
r = await write(`DELETE FROM invite_flags WHERE invite_id = $1`, [HP_U]);
check("nor delete all of hers in one go", refused(r), r);
r = await write(FLAG_MY_TERMS, [HP_U2, "wage", "on Nena's"]);
check("nor flag a coworker's terms", refusedRls(r), r);
r = await write(FLAG_MY_TERMS, [HP_X, "wage", "another house"]);
check("nor another household's member", refusedRls(r), r);
r = await write(FLAG_MY_TERMS, [INV, "wage", "an open invite of her house"]);
check("nor an open invite of her household", refusedRls(r), r);
for (const field of ["bogus", "", "WAGE", "rest_day", "wage ", "wage_below_minimum2"]) {
  r = await write(FLAG_MY_TERMS, [HP_U, field, "x"]);
  check(
    `field ${JSON.stringify(field)} is refused`,
    /Unknown flag field/.test(r.error ?? "") && r.code === "23514",
    r,
  );
}
for (const [label, note] of [
  ["null", null],
  ["empty", ""],
  ["spaces and tabs", " \t \n "],
  ["zero-width space", "\u200B"],
  ["NBSP, ideographic space, BOM", "\u00A0\u3000\uFEFF"],
  ["soft hyphen, word joiner, bidi marks", "\u00AD\u2060\u200E\u202A"],
  ["Hangul fillers", "\u3164\uFFA0\u115F\u1160"],
]) {
  r = await write(FLAG_MY_TERMS, [HP_U, "other", note]);
  check(
    `'other' with a ${label} note is refused`,
    r.error === "A notice needs a reason" && r.code === "23514",
    r,
  );
}
const huge = "a".repeat(5000);
await as(U);
const hugeId = (await one(`${FLAG_MY_TERMS} RETURNING id`, [HP_U, "wage", huge])).id;
const stored = (
  await owner(`SELECT char_length(note) AS n FROM invite_flags WHERE id = $1`, [hugeId])
)[0].n;
check("a 5000-character note is stored cut to 2000 (as flag_invite does)", stored === 2000, stored);
await owner(`DELETE FROM invite_flags WHERE id = $1`, [hugeId]);

// --- A member's login: what the app sends ----------------------------------------------
await as(U);
for (const field of ["wage", "shift", "restDay", "station", "employment", "other"]) {
  r = await write(FLAG_MY_TERMS, [HP_U, field, "Hindi tama ito"]);
  check(`My Record: ${field} with a note`, r.n === 1, r);
}
r = await write(FLAG_MY_TERMS, [HP_U, "wage", null]);
check("an older My Record build: default 'wage' with a null note", r.n === 1, r);
r = await write(FLAG_MY_TERMS, [HP_U, "shift", null]);
check("any chosen option with no note", r.n === 1, r);
r = await write(FLAG_MY_TERMS, [HP_U, "other", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}"]);
check("'other' with just an emoji family (visible) goes in", r.n === 1, r);
r = await write(FLAG_MY_TERMS, [HP_U, "other", "  Walang day off  "]);
check("'other' with words goes in", r.n === 1, r);
await as(U);
check(
  "she reads her own flags back",
  (await q(`SELECT 1 FROM invite_flags WHERE invite_id = $1`, [HP_U])).length >= 10,
);

// --- Before sign-in: flag_invite, every build --------------------------------------------
await as(null, { anon: true });
for (const field of ["wage", "shift", "restDay", "station"]) {
  r = await flagInvite("OPEN11", field, "Mali po");
  check(`flag_invite: ${field}`, !!r.id, r);
}
r = await flagInvite("OLDB22", "wage", "");
check("flag_invite from an older build: default 'wage' with ''", !!r.id, r);
r = await flagInvite("OLDB22", "other", "Iba po ang usapan");
check("flag_invite from the newest build: 'other' with words", !!r.id, r);
r = await flagInvite("OLDB22", "other", "\u200B ");
check("flag_invite: an empty 'other' is refused", r.error === "A notice needs a reason", r);
r = await flagInvite("OLDB22", "bogus", "x");
check("flag_invite: an unknown field is refused", /Unknown flag field/.test(r.error ?? ""), r);
r = await flagInvite("OLDB22", "wage", "b".repeat(3000));
check(
  "flag_invite still cuts the note to 2000",
  r.id &&
    (await owner(`SELECT char_length(note) AS n FROM invite_flags WHERE id = $1`, [r.id]))[0].n ===
      2000,
  r,
);
for (let i = 0; i < 12; i++) await flagInvite("OPEN11", "wage", `again ${i}`);
check(
  "flag_invite still stores at most 10 per invite",
  Number(
    (await owner(`SELECT count(*) AS n FROM invite_flags WHERE invite_id = $1`, [INV]))[0].n,
  ) === 10,
);
await as(null, { anon: true });
r = await write(FLAG_MY_TERMS, [HP_U, "wage", "anon direct"]);
check("anon can't insert directly", refused(r) || /permission denied/.test(r.error ?? ""), r);

// --- Managers: the web ----------------------------------------------------------------
await as(M);
r = await write(WEB_MIN_WAGE, [INV, "Monthly rate 5000 is below 6000"]);
check("main manager: inviteHelperFn's minimum-wage flag", r.n === 1, r);
r = await write(`INSERT INTO invite_flags (invite_id, field, note) VALUES ($1, 'wage', $2)`, [
  INV,
  "older web build",
]);
check("an older web build's 'wage' minimum-wage flag", r.n === 1, r);
const listed = await q(WEB_LIST);
check(
  "Needs You lists the household's flags, Marites', Nena's and the invites'",
  listed.some((f) => f.id === F_NENA) &&
    listed.some((f) => f.id === F_MIN) &&
    !listed.some((f) => f.id === F_H2),
  listed.length,
);
r = await write(`UPDATE invite_flags SET note = note || ' (checked)' WHERE id = $1`, [F_NENA]);
check("a manager may still change a flag (no app does)", r.n === 1, r);
r = await write(WEB_RESOLVE, [F_MINE]);
check("main manager: Mark resolved", r.n === 1, r);
r = await write(WEB_RESOLVE, [F_LEGACY]);
check("and an old row with a field no app sends", r.n === 1, r);
await as(CM);
r = await write(WEB_RESOLVE, [F_MIN]);
check("co-manager: Mark resolved", r.n === 1, r);
r = await write(WEB_MIN_WAGE, [INV_OLD, "below minimum"]);
check("co-manager: the minimum-wage flag", r.n === 1, r);

await as(RA);
check("remote manager reads them", (await q(WEB_LIST)).length > 0);
r = await write(WEB_RESOLVE, [F_NENA]);
check("but can't resolve one (restrictive, unchanged)", refused(r), r);
r = await write(WEB_MIN_WAGE, [INV, "x"]);
check("nor add one", refusedRls(r), r);

await as(X);
r = await write(WEB_RESOLVE, [F_NENA]);
check("another household's manager can't resolve H's flag", refused(r), r);
r = await write(WEB_MIN_WAGE, [HP_U, "x"]);
check("nor flag H's member", refusedRls(r), r);
r = await write(WEB_RESOLVE, [F_H2]);
check("but resolves her own household's", r.n === 1, r);

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
