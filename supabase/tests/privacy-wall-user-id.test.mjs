// Runs fix-privacy-wall-user-id.sql against a real Postgres (PGlite), on the
// claim, employment, managers, payout-account and push-token chain as live,
// as a manager trying to get past the Privacy Wall (audit 2026-12-03, S1):
// re-pointing a member's helper_profiles.user_id at themselves to read her
// notes, attaching someone's account to their household with an INSERT, and
// using either to read her payout account and push tokens or act as her.
// The claim, join, account-deletion, member-app and web paths must keep
// working, and her notes must follow her across employments.
//
//   node supabase/tests/privacy-wall-user-id.test.mjs
//   MIGRATION=/path/to/empty-or-broken.sql node supabase/tests/privacy-wall-user-id.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-privacy-wall-user-id.sql`;
const db = new PGlite();
let failures = 0;

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
// Rows a statement touched, without RETURNING (the apps' writes are
// return=minimal, so no SELECT policy is involved).
const affected = async (sql, params = []) => (await db.query(sql, params)).affectedRows ?? 0;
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
    return { message: e.message, code: e.code };
  }
};
// A write that must be refused: an error, or (RLS) zero rows touched.
const refused = async (label, fn) => {
  let n;
  try {
    n = await fn();
  } catch (e) {
    check(label, true, e.message);
    return;
  }
  check(label, n === 0, n === undefined ? "no error" : `${n} row(s) changed`);
};
// Each scenario runs even when an earlier one threw (a missing column on the
// red run, say); a throw counts as one failure.
const scenario = async (name, fn) => {
  console.log(`\n--- ${name}`);
  try {
    await fn();
  } catch (e) {
    check(`${name}: ran to the end`, false, e.message);
  }
  await db.exec("RESET ROLE");
};

const caller = async (uid) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.query("SELECT set_config('request.headers', $1, false)", [
    JSON.stringify({ "x-forwarded-for": "203.0.113.7" }),
  ]);
  if (uid) await db.exec("SET ROLE authenticated");
};
const asOwner = async (fn) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', '', false)");
  return fn();
};

// The member app's exact statements (LINARA_MOBILE services/api/notes.ts).
const app = {
  myNotes: () => q(`SELECT id, text, done, created_at FROM helper_notes ORDER BY created_at DESC`),
  addNote: (helperId, text) =>
    affected(`INSERT INTO helper_notes (helper_id, text, done) VALUES ($1, $2, false)`, [
      helperId,
      text,
    ]),
  editNote: (id, text) => affected(`UPDATE helper_notes SET text = $1 WHERE id = $2`, [text, id]),
  promote: (id) => affected(`UPDATE helper_notes SET done = true WHERE id = $1`, [id]),
  deleteNote: (id) => affected(`DELETE FROM helper_notes WHERE id = $1`, [id]),
};
const texts = (rows) => rows.map((r) => r.text).sort();
const LOCK = /linked only by claiming or joining/;

// --- Schema: the chain fix-invite-code-guessing.test.mjs uses, plus push tokens ---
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
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.invite_flags TO authenticated;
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
  -- The columns the web's invite insert sends (staging-migration/01-schema.sql).
  ALTER TABLE helper_profiles ADD COLUMN daily_break_duration INTEGER NOT NULL DEFAULT 60,
                              ADD COLUMN created_by UUID,
                              ADD COLUMN employment TEXT CHECK (employment IN ('live-in', 'live-out')),
                              ADD COLUMN phone TEXT,
                              ADD COLUMN started_on DATE;
  -- helper_notes as live (staging-migration/01-schema.sql).
  ALTER TABLE helper_notes ADD COLUMN done BOOLEAN NOT NULL DEFAULT false,
                           ADD COLUMN voice TEXT,
                           ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now());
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
  "add-push-tokens.sql",
  "add-push-token-pruning.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}

const M = "00000000-0000-0000-0000-00000000000a"; // main manager of H
const C = "00000000-0000-0000-0000-00000000000b"; // co-manager of H
const R = "00000000-0000-0000-0000-00000000000c"; // remote manager of H
const U = "00000000-0000-0000-0000-00000000000d"; // member, employed in H
const U3 = "00000000-0000-0000-0000-00000000000e"; // her coworker in H
const F = "00000000-0000-0000-0000-00000000000f"; // former member of H, between jobs
const D = "00000000-0000-0000-0000-000000000010"; // former member of H, asks to be deleted
const X = "00000000-0000-0000-0000-000000000011"; // member account never employed by H
const M2 = "00000000-0000-0000-0000-000000000012"; // main manager of H2
const N1 = "00000000-0000-0000-0000-000000000013"; // brand-new account, claims an invite
const H = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const HP_U = "20000000-0000-0000-0000-000000000001";
const HP_U3 = "20000000-0000-0000-0000-000000000002";
const HP_F = "20000000-0000-0000-0000-000000000003"; // F's ended employment in H
const HP_D = "20000000-0000-0000-0000-000000000004";
const HP_SWAP = "20000000-0000-0000-0000-000000000005"; // in H2, already swapped to M2
const ROW = `household_id, name, station, monthly_rate, payday_interval, status, shift_start, shift_end, weekly_rest_day`;

await asOwner(async () => {
  await q(
    `INSERT INTO auth.users VALUES ${[M, C, R, U, U3, F, D, X, M2, N1].map((u) => `('${u}')`).join(", ")}`,
  );
  await q(`INSERT INTO households (id, name) VALUES ('${H}', 'Reyes'), ('${H2}', 'Cruz')`);
  await q(`INSERT INTO user_profiles (id, household_id, full_name, user_type) VALUES
    ('${M}', '${H}', 'Ben', 'primary_manager'), ('${C}', '${H}', 'Carla', 'co_manager'),
    ('${R}', '${H}', 'Remy', 'remote_admin'), ('${U}', '${H}', 'Marites', 'helper'),
    ('${U3}', '${H}', 'Joy', 'helper'), ('${F}', NULL, 'Fe', 'helper'), ('${D}', NULL, 'Dina', 'helper'),
    ('${X}', NULL, 'Xenia', 'helper'), ('${M2}', '${H2}', 'Ana', 'primary_manager')`);
  await q(`INSERT INTO household_managers (household_id, user_id, role) VALUES
    ('${H}', '${M}', 'primary_manager'), ('${H2}', '${M2}', 'primary_manager') ON CONFLICT DO NOTHING`);
  for (const mgr of [M, M2]) {
    await q(
      `INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, addons, status, current_period_start, current_period_end)
       VALUES ($1, billing_current_version('premium'), 'monthly', '[]', 'active', now() - interval '1 day', now() + interval '20 days')`,
      [mgr],
    );
  }
  await q(`INSERT INTO household_managers (household_id, user_id, role) VALUES
    ('${H}', '${C}', 'co_manager'), ('${H}', '${R}', 'remote_admin') ON CONFLICT DO NOTHING`);
  await q(`UPDATE app_switches SET enabled = true WHERE key = 'staff_pay_hr'`);
  await q(`INSERT INTO helper_profiles (id, user_id, ${ROW}) VALUES
    ('${HP_U}', '${U}', '${H}', 'Marites', 'Yaya', 8000, 'monthly', 'ACTIVE', '07:00', '19:00', 0),
    ('${HP_U3}', '${U3}', '${H}', 'Joy', 'Cook', 8000, 'monthly', 'ACTIVE', '07:00', '19:00', 0),
    ('${HP_F}', '${F}', '${H}', 'Fe', 'Laundry', 8000, 'monthly', 'INACTIVE', '07:00', '19:00', 0),
    ('${HP_D}', '${D}', '${H}', 'Dina', 'House', 8000, 'monthly', 'INACTIVE', '07:00', '19:00', 0)`);
  // Where they want to be paid, and their phones.
  await q(`INSERT INTO helper_payout_accounts (user_id, method, account_name, account_number) VALUES
    ('${U}', 'PH_GCASH', 'Marites S', '09170000001'), ('${X}', 'PH_GCASH', 'Xenia L', '09170000002')`);
  await q(`INSERT INTO push_tokens (token, user_id, platform) VALUES
    ('ExponentPushToken[U]', '${U}', 'android'), ('ExponentPushToken[X]', '${X}', 'android')`);
});
// Open invites for the legitimate flows.
const invite = async (household, code, name) =>
  (
    await asOwner(() =>
      one(
        `INSERT INTO helper_profiles (${ROW}, invite_code, invite_expires_at)
         VALUES ($1, $2, 'House', 8000, 'monthly', 'PENDING_CLAIM', '07:00', '19:00', 0, $3, now() + interval '7 days') RETURNING id`,
        [household, name, code],
      ),
    )
  ).id;
const HP_N1 = await invite(H, "CLAIM1", "Nena");
const HP_F2 = await invite(H2, "JOIN22", "Fe");

// --- Notes written in the app BEFORE this file, as each member herself -------------
for (const [who, hp, text] of [
  [U, HP_U, "Marites: pay for the doctor"],
  [U, HP_U, "Marites: ask about day off"],
  [U3, HP_U3, "Joy: private"],
  [F, HP_F, "Fe: from my time at Reyes"],
  [D, HP_D, "Dina: before I leave"],
]) {
  await caller(who);
  check(
    `before: ${text.split(":")[0]} writes a note in the app`,
    (await app.addNote(hp, text)) === 1,
  );
}
// A swap already in place when the file runs: M2 re-pointed a member's row at
// himself and she had written a note there.
await asOwner(async () => {
  await q(`INSERT INTO helper_profiles (id, user_id, ${ROW}) VALUES
    ('${HP_SWAP}', '${M2}', '${H2}', 'Rosa', 'Yaya', 8000, 'monthly', 'ACTIVE', '07:00', '19:00', 0)`);
  await q(
    `INSERT INTO helper_notes (helper_id, text) VALUES ('${HP_SWAP}', 'Rosa: under a swapped link')`,
  );
});

// --- The file, twice ------------------------------------------------------------------
await asOwner(() => db.exec(readFileSync(MIGRATION, "utf8")));
await asOwner(() => db.exec(readFileSync(MIGRATION, "utf8")));
console.log(`migration applied twice: ${MIGRATION}`);

const userIdOf = async (hp) =>
  (await asOwner(() => one(`SELECT user_id FROM helper_profiles WHERE id = $1`, [hp])))?.user_id;
const noteIds = async (hp) =>
  (
    await asOwner(() => q(`SELECT id FROM helper_notes WHERE helper_id = $1 ORDER BY text`, [hp]))
  ).map((r) => r.id);
const noteCount = async () =>
  Number((await asOwner(() => one(`SELECT count(*) AS n FROM helper_notes`))).n);

// Re-point a row as a manager would over REST: PATCH helper_profiles?id=eq.<row>.
const repoint = (hp, uid) =>
  affected(`UPDATE helper_profiles SET user_id = $1 WHERE id = $2`, [uid, hp]);

// A manager's full attack on one employment: re-point, read, rewrite, delete,
// re-point back. Every step must fail and leave her notes intact.
const attackNotes = async (who, label, hp, owner) => {
  const before = await noteCount();
  const ids = await noteIds(hp);
  await caller(who);
  await refused(`${label}: can't set the member's user_id to their own`, () => repoint(hp, who));
  check(`${label}: the row still points at her`, (await userIdOf(hp)) === owner);
  await caller(who);
  check(`${label}: reads none of her notes`, (await app.myNotes()).length === 0);
  await refused(`${label}: can't rewrite her note`, () => app.editNote(ids[0], "hacked"));
  await refused(`${label}: can't mark her note promoted`, () => app.promote(ids[0]));
  await refused(`${label}: can't delete her note`, () => app.deleteNote(ids[0]));
  // The attacker's clean-up (re-point back). Setting user_id to the value it
  // already has is no change, so it is allowed; on the red run it hides the swap.
  await caller(who);
  await errorOf(() => repoint(hp, owner));
  check(`${label}: still linked to her afterwards`, (await userIdOf(hp)) === owner);
  check(`${label}: no note changed or lost`, (await noteCount()) === before, await noteCount());
  const kept = await asOwner(() => q(`SELECT text FROM helper_notes WHERE helper_id = $1`, [hp]));
  check(`${label}: her text untouched`, !kept.some((r) => r.text === "hacked"), texts(kept));
};

// Defence in depth: the same attack after a hypothetical future policy slip
// that lets the manager's user_id land on her row anyway (done as the owner,
// which the trigger allows). Her notes must still be unreadable to him.
const afterSlip = async (who, label, hp, owner) => {
  const ids = await noteIds(hp);
  await asOwner(() => q(`UPDATE helper_profiles SET user_id = $1 WHERE id = $2`, [who, hp]));
  await caller(who);
  check(
    `${label} (link slipped to them): reads none of her notes`,
    (await app.myNotes()).length === 0,
  );
  await refused(`${label} (link slipped): can't rewrite her note`, () =>
    app.editNote(ids[0], "hacked"),
  );
  await refused(`${label} (link slipped): can't delete her note`, () => app.deleteNote(ids[0]));
  const add = await errorOf(() => app.addNote(hp, "planted by manager"));
  await caller(owner);
  check(
    `${label} (link slipped): a note they add is not shown to her as hers, nor hers to them`,
    !texts(await app.myNotes()).includes("planted by manager"),
    add?.message ?? "inserted, owned by the manager",
  );
  await asOwner(() => q(`UPDATE helper_profiles SET user_id = $1 WHERE id = $2`, [owner, hp]));
  await asOwner(() => q(`DELETE FROM helper_notes WHERE text = 'planted by manager'`));
};

await scenario("backfill: each earlier note belongs to its writer", async () => {
  const rows = await asOwner(() =>
    q(`SELECT n.text, n.owner_user_id FROM helper_notes n ORDER BY n.text`),
  );
  const ownerOf = Object.fromEntries(rows.map((r) => [r.text, r.owner_user_id]));
  check(
    "Marites' notes are hers",
    ownerOf["Marites: pay for the doctor"] === U && ownerOf["Marites: ask about day off"] === U,
  );
  check("Joy's is hers", ownerOf["Joy: private"] === U3);
  check("Fe's (ended employment) is hers", ownerOf["Fe: from my time at Reyes"] === F);
  check(
    "the note under a link already swapped to a manager is NOT given to the manager",
    ownerOf["Rosa: under a swapped link"] === null,
    ownerOf["Rosa: under a swapped link"],
  );
  await caller(M2);
  check("and that manager can't read it", (await app.myNotes()).length === 0);
  const def = await asOwner(() =>
    one(
      `SELECT column_default FROM information_schema.columns WHERE table_name = 'helper_notes' AND column_name = 'owner_user_id'`,
    ),
  );
  check(
    "owner defaults to the signed-in account",
    /auth\.uid\(\)/.test(def?.column_default ?? ""),
    def,
  );
});

await scenario("main manager re-points a member's row", async () => {
  await attackNotes(M, "main manager", HP_U, U);
  await afterSlip(M, "main manager", HP_U, U);
});
await scenario("co-manager re-points a member's row", async () => {
  await attackNotes(C, "co-manager", HP_U3, U3);
  await afterSlip(C, "co-manager", HP_U3, U3);
});
await scenario("remote manager re-points a member's row", async () => {
  await attackNotes(R, "remote manager", HP_U, U);
});
await scenario("former employer on the ended (INACTIVE) employment", async () => {
  await attackNotes(M, "former employer", HP_F, F);
  await afterSlip(M, "former employer", HP_F, F);
});

await scenario("manager sets user_id to NULL, then to themselves", async () => {
  await caller(M);
  await refused("to NULL is refused", () => repoint(HP_U, null));
  check("still linked to her", (await userIdOf(HP_U)) === U);
  await caller(M);
  await refused("then to self is refused", () => repoint(HP_U, M));
  check("still linked to her", (await userIdOf(HP_U)) === U);
});

await scenario("manager INSERTs a row carrying someone's account id", async () => {
  await caller(M);
  const ins = await errorOf(() =>
    q(
      `INSERT INTO helper_profiles (user_id, ${ROW}) VALUES ($1, $2, 'Xenia', 'Yaya', 8000, 'monthly', 'ACTIVE', '07:00', '19:00', 0) RETURNING id`,
      [X, H],
    ),
  );
  check("an ACTIVE row with another person's account is refused", ins !== null, ins ?? "inserted");
  check(
    "nothing attached to the household",
    (await asOwner(() => q(`SELECT 1 FROM helper_profiles WHERE user_id = $1`, [X]))).length === 0,
  );
  await caller(M);
  check(
    "can_pay_person(her) stays false",
    (await one(`SELECT can_pay_person($1) AS ok`, [X])).ok === false,
  );
  check(
    "her GCash number stays hidden",
    (await q(`SELECT account_number FROM helper_payout_accounts WHERE user_id = $1`, [X]))
      .length === 0,
  );
  check(
    "her profile stays hidden",
    (await q(`SELECT 1 FROM user_profiles WHERE id = $1`, [X])).length === 0,
  );
  const tok = await asOwner(() =>
    q(`SELECT hp.id FROM helper_profiles hp WHERE hp.user_id = $1 AND hp.household_id = $2`, [
      X,
      H,
    ]),
  );
  if (tok.length) {
    await caller(M);
    const leaked = await q(`SELECT token FROM helper_push_tokens($1)`, [tok[0].id]);
    check("her push tokens stay hidden", leaked.length === 0, leaked);
  } else {
    check("her push tokens stay hidden (no row to ask about)", true);
  }
  await caller(M);
  const inv = await errorOf(() =>
    q(
      `INSERT INTO helper_profiles (user_id, ${ROW}) VALUES ($1, $2, 'Marites again', 'Yaya', 8000, 'monthly', 'INACTIVE', '07:00', '19:00', 0)`,
      [U, H],
    ),
  );
  check("an INACTIVE row with a member's account is refused too", inv !== null, inv ?? "inserted");
  await caller(M);
  const up = await errorOf(() =>
    q(
      `INSERT INTO helper_profiles (id, user_id, ${ROW}) VALUES ($1, $2, $3, 'Marites', 'Yaya', 8000, 'monthly', 'ACTIVE', '07:00', '19:00', 0)
       ON CONFLICT (id) DO UPDATE SET user_id = EXCLUDED.user_id`,
      [HP_U, M, H],
    ),
  );
  check(
    "an upsert that re-points her row is refused",
    up !== null && (await userIdOf(HP_U)) === U,
    up ?? "upserted",
  );
  await caller(M2);
  const join = await errorOf(() =>
    q(
      `INSERT INTO helper_profiles (user_id, ${ROW}) VALUES ($1, $2, 'Fe', 'Yaya', 8000, 'monthly', 'ACTIVE', '07:00', '19:00', 0)`,
      [F, H2],
    ),
  );
  check(
    "another household can't pre-attach Fe (would block her joining)",
    join !== null,
    join ?? "inserted",
  );
  for (const e of [ins, inv, up, join]) {
    if (e)
      check("refused by the user_id lock, not something else", LOCK.test(e.message), e.message);
  }
  // Undo whatever got through, so later scenarios start clean on the red run.
  await asOwner(async () => {
    await q(
      `DELETE FROM helper_profiles WHERE (user_id = $1) OR (name IN ('Marites again') ) OR (user_id = $2 AND household_id = $3)`,
      [X, F, H2],
    );
    await q(`UPDATE helper_profiles SET user_id = $1 WHERE id = $2`, [U, HP_U]);
  });
});

await scenario("the other doors keyed on helper_profiles.user_id, by re-pointing", async () => {
  // Re-point, then act as her in her own functions and read her phone.
  await caller(M);
  await errorOf(() => repoint(HP_U, M));
  await caller(M);
  const notice = await errorOf(() =>
    q(`SELECT give_notice($1, current_date + 30, 'aalis na ako')`, [HP_U]),
  );
  check("can't give notice in her name", notice !== null, notice ?? "notice recorded");
  const n = await asOwner(() =>
    one(`SELECT notice_last_day FROM helper_profiles WHERE id = $1`, [HP_U]),
  );
  check("no notice on her employment", n.notice_last_day === null, n);
  await caller(M);
  const tokens = await q(`SELECT token FROM helper_push_tokens($1)`, [HP_U]);
  check(
    "her push tokens still go to her phone (the link is still hers)",
    tokens.length === 1 && tokens[0].token === "ExponentPushToken[U]",
    tokens,
  );
  check("her row still points at her", (await userIdOf(HP_U)) === U);
  // Undo whatever got through, so later scenarios start clean on the red run.
  await asOwner(() =>
    q(
      `UPDATE helper_profiles SET user_id = $2, notice_last_day = NULL, notice_note = NULL, notice_given_at = NULL WHERE id = $1`,
      [HP_U, U],
    ),
  );
});

await scenario("a member changing her own user_id", async () => {
  await caller(U);
  await refused("to a manager's id is refused", () => repoint(HP_U, M));
  await caller(U);
  await refused("to NULL is refused", () => repoint(HP_U, null));
  await caller(U);
  await refused("to a coworker's id is refused", () => repoint(HP_U, U3));
  check("still hers", (await userIdOf(HP_U)) === U);
  await caller(U);
  check(
    "her availability still saves (services/api/availability.ts)",
    (await affected(
      `UPDATE helper_profiles SET manual_status = 'available', manual_available_until = now() + interval '2 hours' WHERE id = $1`,
      [HP_U],
    )) === 1,
  );
});

await scenario("another member", async () => {
  await caller(U3);
  await refused("can't re-point Marites' row to herself", () => repoint(HP_U, U3));
  check("still Marites'", (await userIdOf(HP_U)) === U);
  await caller(U3);
  check(
    "sees only her own notes",
    texts(await app.myNotes()).join() === "Joy: private",
    texts(await app.myNotes()),
  );
  const [mid] = await noteIds(HP_U);
  await caller(U3);
  await refused("can't rewrite Marites' note", () => app.editNote(mid, "x"));
  await caller(U3);
  await refused("can't delete Marites' note", () => app.deleteNote(mid));
  await caller(U3);
  const plant = await errorOf(() => app.addNote(HP_U, "planted on Marites"));
  check("can't file a note under Marites' employment", plant !== null, plant ?? "inserted");
});

await scenario("owner can't be changed or forged", async () => {
  const [mid] = await noteIds(HP_U);
  await caller(U);
  const e1 = await errorOf(() =>
    affected(`UPDATE helper_notes SET owner_user_id = $1 WHERE id = $2`, [M, mid]),
  );
  const OWNED = /belongs to the member who wrote it/;
  const RLS = /row-level security/;
  check("she can't hand her note to a manager", OWNED.test(e1?.message ?? ""), e1 ?? "changed");
  await caller(U);
  const e2 = await errorOf(() =>
    affected(
      `INSERT INTO helper_notes (helper_id, text, owner_user_id) VALUES ($1, 'forged', $2)`,
      [HP_U, M],
    ),
  );
  check(
    "a note can't be inserted in someone else's name",
    RLS.test(e2?.message ?? ""),
    e2 ?? "inserted",
  );
  await caller(M);
  const e3 = await errorOf(() =>
    affected(
      `INSERT INTO helper_notes (helper_id, text, owner_user_id) VALUES ($1, 'forged', $2)`,
      [HP_U, U],
    ),
  );
  check("a manager can't plant a note as hers", RLS.test(e3?.message ?? ""), e3 ?? "inserted");
  await caller(U);
  const e5 = await errorOf(() =>
    affected(
      `INSERT INTO helper_notes (helper_id, text, owner_user_id) VALUES ($1, 'no owner', NULL)`,
      [HP_U],
    ),
  );
  check("nor with no owner at all", RLS.test(e5?.message ?? ""), e5 ?? "inserted");
  const e4 = await asOwner(() =>
    errorOf(() => q(`UPDATE helper_notes SET owner_user_id = $1 WHERE id = $2`, [M, mid])),
  );
  check(
    "not even the operator re-assigns a note once owned",
    OWNED.test(e4?.message ?? ""),
    e4 ?? "changed",
  );
});

await scenario("the member app keeps working", async () => {
  await caller(U);
  const mine = await app.myNotes();
  check(
    "she reads her notes",
    texts(mine).join("|") === "Marites: ask about day off|Marites: pay for the doctor",
    texts(mine),
  );
  check(
    "newest first, with done and created_at",
    mine.every((r) => "done" in r && r.created_at),
  );
  check("adds one", (await app.addNote(HP_U, "Marites: new")) === 1);
  const id = (await app.myNotes()).find((r) => r.text === "Marites: new").id;
  check("edits it", (await app.editNote(id, "Marites: edited")) === 1);
  check("promotes it", (await app.promote(id)) === 1);
  check("deletes it", (await app.deleteNote(id)) === 1);
  check("back to two", (await app.myNotes()).length === 2);
});

await scenario("legitimate claim links the account", async () => {
  await caller(N1);
  const res = await one(`SELECT * FROM claim_helper_invite(p_invite_code := $1)`, ["CLAIM1"]);
  check("claim returns her employment", res?.helper_id === HP_N1, res);
  check("her account is linked", (await userIdOf(HP_N1)) === N1);
  await caller(N1);
  check("she writes a note", (await app.addNote(HP_N1, "Nena: first day")) === 1);
  check("and reads it", texts(await app.myNotes()).join() === "Nena: first day");
  await caller(M);
  check("her manager doesn't", (await app.myNotes()).length === 0);
});

await scenario("legitimate join: notes survive a second employment", async () => {
  await caller(F);
  const res = await one(`SELECT * FROM join_household_with_invite(p_invite_code := $1)`, [
    "JOIN22",
  ]);
  check("join returns the new employment", res?.helper_id === HP_F2, res);
  check("new employment linked", (await userIdOf(HP_F2)) === F);
  check("old employment still hers", (await userIdOf(HP_F)) === F);
  await caller(F);
  check(
    "she still reads the note from Reyes",
    texts(await app.myNotes()).includes("Fe: from my time at Reyes"),
  );
  check("writes one at Cruz", (await app.addNote(HP_F2, "Fe: at Cruz")) === 1);
  check(
    "an offline-queued note replayed against the old employment still saves",
    (await app.addNote(HP_F, "Fe: queued before I left")) === 1,
  );
  check("sees all three", (await app.myNotes()).length === 3, texts(await app.myNotes()));
  const old = (await app.myNotes()).find((r) => r.text === "Fe: from my time at Reyes");
  check(
    "can still edit the old one",
    (await app.editNote(old.id, "Fe: from Reyes (edited)")) === 1,
  );
  await caller(M2);
  check("her new manager reads none", (await app.myNotes()).length === 0);
  await caller(M);
  check("her old manager reads none", (await app.myNotes()).length === 0);
});

await scenario("managers still change other columns", async () => {
  for (const [who, label] of [
    [M, "main manager"],
    [C, "co-manager"],
  ]) {
    await caller(who);
    check(
      `${label}: station`,
      (await affected(`UPDATE helper_profiles SET station = 'Cook' WHERE id = $1`, [HP_U])) === 1,
    );
    await caller(who);
    check(
      `${label}: rate`,
      (await affected(
        `UPDATE helper_profiles SET monthly_rate = monthly_rate + 100 WHERE id = $1`,
        [HP_U],
      )) === 1,
    );
    await caller(who);
    check(
      `${label}: shift (web's exact update, user_id untouched)`,
      (await affected(
        `UPDATE helper_profiles SET shift_start = '06:00', shift_end = '18:00', weekly_rest_day = 1 WHERE id = $1`,
        [HP_U],
      )) === 1,
    );
  }
  await caller(M);
  check(
    "status (end it), user_id stays",
    (await affected(`UPDATE helper_profiles SET status = 'INACTIVE' WHERE id = $1`, [HP_U3])) ===
      1 && (await userIdOf(HP_U3)) === U3,
  );
  await caller(M);
  check(
    "sending user_id unchanged in a PATCH is fine",
    (await affected(`UPDATE helper_profiles SET user_id = $1, station = 'House' WHERE id = $2`, [
      U,
      HP_U,
    ])) === 1,
  );
  await caller(M);
  // people.actions.ts inviteHelperFn, field for field.
  const inv = await one(
    `INSERT INTO helper_profiles (household_id, name, station, monthly_rate, payday_interval, shift_start, shift_end,
       daily_break_duration, weekly_rest_day, invite_code, status, employment, phone, started_on, created_by)
     VALUES ($1, 'Lorna', 'Yaya', 8000, 'monthly', '07:00', '19:00', 60, 0, 'WEB333', 'PENDING_CLAIM', 'live-in', NULL, current_date, $2)
     RETURNING id, user_id`,
    [H, M],
  );
  check("the web's invite insert works, unlinked", inv?.id && inv.user_id === null, inv);
  await caller(R);
  await refused("a remote manager still can't change station", () =>
    affected(`UPDATE helper_profiles SET station = 'Driver' WHERE id = $1`, [HP_U]),
  );
});

await scenario("an older file re-run puts the join-based policy back", async () => {
  // add-employment-end.sql's helper_notes_privacy, verbatim, as if that file
  // were re-applied after this one; then a link slip on top.
  await asOwner(() =>
    db.exec(`
      DROP POLICY IF EXISTS helper_notes_privacy ON public.helper_notes;
      CREATE POLICY helper_notes_privacy ON public.helper_notes
          FOR ALL USING (
              helper_id IN (SELECT hp.id FROM public.helper_profiles hp WHERE hp.user_id = auth.uid())
          );
    `),
  );
  await afterSlip(M, "main manager, old policy back", HP_U, U);
  await caller(U);
  check(
    "she still reads her own notes",
    (await app.myNotes()).length === 2,
    texts(await app.myNotes()),
  );
  await asOwner(() => db.exec(readFileSync(MIGRATION, "utf8")));
});

await scenario("operator paths: seeds and account deletion", async () => {
  const seeded = await asOwner(() =>
    errorOf(() =>
      q(
        `INSERT INTO helper_profiles (user_id, ${ROW}) VALUES ($1, $2, 'Seed', 'Yaya', 8000, 'monthly', 'INACTIVE', '07:00', '19:00', 0)`,
        [X, H2],
      ),
    ),
  );
  check("a seed script (as postgres) can still insert a linked row", seeded === null, seeded);
  await asOwner(() => q(`DELETE FROM helper_profiles WHERE name = 'Seed'`));

  await caller(D);
  check("Dina reads her note before deletion", (await app.myNotes()).length === 1);
  const r = await asOwner(() => one(`SELECT process_account_deletion($1) AS r`, [D]));
  check("deletion processed", r?.r?.private_notes_deleted === 1, r?.r);
  check("her employment kept, unlinked", (await userIdOf(HP_D)) === null);
  check(
    "no note of hers left anywhere",
    (await asOwner(() => q(`SELECT 1 FROM helper_notes WHERE helper_id = $1`, [HP_D]))).length ===
      0,
  );
  check(
    "her login is gone",
    (await asOwner(() => q(`SELECT 1 FROM auth.users WHERE id = $1`, [D]))).length === 0,
  );
});

console.log(failures === 0 ? "\nALL PASSED" : `\n${failures} FAILED`);
process.exit(failures ? 1 : 0);
