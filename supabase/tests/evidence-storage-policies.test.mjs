// Runs fix-evidence-storage-policies.sql against a real Postgres (PGlite), on
// the chain the live bucket sits on: the household-evidence policies exactly
// as live (storage-policies.sql's FOR ALL, add-shared-staff-and-places.sql's
// FOR ALL for shared staff, add-direct-gcash-pay.sql's payout QR set), task
// photos, receipts and the purge. As an attacker with a normal token, each
// statement the way Supabase Storage runs it as the caller (upload = INSERT,
// upload with upsert = INSERT ... ON CONFLICT DO UPDATE ... RETURNING, signed
// URL / download / list = SELECT, remove = DELETE ... RETURNING, move =
// UPDATE): read, upload, overwrite, rename and delete every kind of object as
// every role (main, co and remote manager, the assigned member, another
// member, a member shared in, another household's manager, a manager whose
// current household is another, a former member, anon), bad names, payout QR
// of another user, the apps' real flows end to end, the purge as service
// role, re-running the older policy files, and re-applying.
//
// Every probe runs in a transaction that is rolled back, so one check never
// changes what the next one sees.
//
//   node supabase/tests/evidence-storage-policies.test.mjs
//   MIGRATION=/path/to/empty.sql node supabase/tests/evidence-storage-policies.test.mjs   (the live policies)
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-evidence-storage-policies.sql`;
const BUCKET = "household-evidence";
const db = new PGlite();
let failures = 0;
let checks = 0;

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const check = (label, ok, detail) => {
  checks++;
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
  );
};
const owner = async (sql, params = []) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', '', false)");
  return q(sql, params);
};
const ownerExec = async (sql) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', '', false)");
  await db.exec(sql);
};

// One statement as uid ("anon", or a user id) in a transaction that is rolled
// back: { err, rows }.
const probe = async (uid, sql, params = []) => {
  await db.exec("RESET ROLE");
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('test.uid', $1, true)", [uid && uid !== "anon" ? uid : ""]);
    await db.exec(uid === "anon" ? "SET LOCAL ROLE anon" : "SET LOCAL ROLE authenticated");
    return { err: null, rows: await q(sql, params) };
  } catch (e) {
    return { err: e.message, rows: [] };
  } finally {
    await db.exec("ROLLBACK");
    await db.exec("RESET ROLE");
  }
};
// The same, committed (for the end-to-end flows).
const run = async (uid, sql, params = []) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid && uid !== "anon" ? uid : ""]);
  await db.exec(uid === "anon" ? "SET ROLE anon" : "SET ROLE authenticated");
  try {
    return { err: null, rows: await q(sql, params) };
  } catch (e) {
    return { err: e.message, rows: [] };
  } finally {
    await db.exec("RESET ROLE");
  }
};

// What Supabase Storage runs as the caller (storage-api's createObject,
// upsertObject, findObject(s), deleteObjects, move). It stamps owner and
// owner_id from the token.
const ownerOf = (uid) => (uid && uid !== "anon" ? uid : null);
const SQL = {
  upload: `INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ($1, $2, $3, $4)`,
  upsert: `INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ($1, $2, $3, $4)
           ON CONFLICT (bucket_id, name) DO UPDATE
             SET owner = EXCLUDED.owner, owner_id = EXCLUDED.owner_id, updated_at = now()
           RETURNING name`,
  read: `SELECT name FROM storage.objects WHERE bucket_id = $1 AND name = $2`,
  remove: `DELETE FROM storage.objects WHERE bucket_id = $1 AND name = ANY ($2) RETURNING name`,
  move: `UPDATE storage.objects SET name = $3, updated_at = now() WHERE bucket_id = $1 AND name = $2 RETURNING name`,
  list: `SELECT name FROM storage.objects WHERE bucket_id = $1 AND name LIKE $2 ORDER BY name`,
};
const ops = {
  // allowed: no error (and, where Storage reads the row back, the row).
  read: async (uid, name) => {
    const r = await probe(uid, SQL.read, [BUCKET, name]);
    return { ok: r.rows.length === 1, err: r.err };
  },
  upload: async (uid, name) => {
    const r = await probe(uid, SQL.upload, [BUCKET, name, ownerOf(uid), ownerOf(uid)]);
    return { ok: r.err === null, err: r.err };
  },
  upsert: async (uid, name) => {
    const r = await probe(uid, SQL.upsert, [BUCKET, name, ownerOf(uid), ownerOf(uid)]);
    return { ok: r.err === null && r.rows.length === 1, err: r.err };
  },
  remove: async (uid, name) => {
    const r = await probe(uid, SQL.remove, [BUCKET, [name]]);
    return { ok: r.rows.length === 1, err: r.err };
  },
  move: async (uid, name, to) => {
    const r = await probe(uid, SQL.move, [BUCKET, name, to]);
    return { ok: r.err === null && r.rows.length === 1, err: r.err };
  },
};
const expect = async (label, uid, op, name, allowed, to) => {
  const r = await ops[op](uid, name, to);
  check(`${label}: ${allowed ? "allowed" : "refused"}`, r.ok === allowed, r.ok ? "allowed" : r.err);
};

// --- The chain ------------------------------------------------------------------------
await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
await db.exec(`
  CREATE ROLE service_role;
  -- Supabase's storage schema, the part these policies and the purge use.
  CREATE SCHEMA storage;
  CREATE TABLE storage.buckets (id TEXT PRIMARY KEY, name TEXT, public BOOLEAN,
    file_size_limit BIGINT, allowed_mime_types TEXT[]);
  CREATE TABLE storage.objects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket_id TEXT NOT NULL,
    name TEXT NOT NULL,
    owner UUID,
    owner_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (bucket_id, name)
  );
  CREATE FUNCTION storage.foldername(name TEXT) RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS
  $$ SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT USAGE ON SCHEMA storage TO authenticated, anon, service_role;
  GRANT EXECUTE ON FUNCTION storage.foldername(TEXT) TO authenticated, anon, service_role;
  GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated, anon, service_role;
  -- LINARA_MOBILE/supabase/storage-policies.sql, as live.
  CREATE POLICY household_evidence_isolation ON storage.objects FOR ALL
    USING (bucket_id = 'household-evidence' AND (storage.foldername(name))[1] = public.current_household_id()::text)
    WITH CHECK (bucket_id = 'household-evidence' AND (storage.foldername(name))[1] = public.current_household_id()::text);

  ALTER TABLE payslips DROP COLUMN payout_reference_id;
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
  "add-employment-end.sql",
  "add-pay-periods.sql",
  "add-leave.sql",
  "add-account-deletion.sql",
  "add-household-managers.sql",
  "add-direct-gcash-pay.sql",
  "add-helper-task-edit.sql",
  "add-teams-and-labels.sql",
  // Before shared staff, as live: its receipt policies need the table.
  "add-grocery-receipts.sql",
  "add-shared-staff-and-places.sql",
  "fix-label-policy-recursion.sql",
  "add-shared-staff-availability.sql",
  "add-ticket-comments.sql",
  "add-task-length-and-leave-unassign.sql",
  "fix-trip-places-guard.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}
await db.exec(
  readFileSync(`${REPO}/add-evidence-photo-retention.sql`, "utf8").split("-- @schedule")[0],
);
await db.exec(readFileSync(`${REPO}/add-task-photos.sql`, "utf8"));
await db.exec(`
  GRANT USAGE ON SCHEMA public TO anon, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO service_role, anon;
  GRANT USAGE ON SCHEMA auth TO service_role, anon;
  ALTER ROLE service_role BYPASSRLS;
`);
const livePolicies = await owner(
  `SELECT string_agg(policyname, ',' ORDER BY policyname) AS p FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'`,
);
console.log(`chain applied; storage policies as live: ${livePolicies[0].p}`);

// --- People, tasks, objects --------------------------------------------------------------
const H1 = "10000000-0000-0000-0000-000000000001"; // the Reyes house
const H2 = "10000000-0000-0000-0000-000000000002"; // the Cruz house
const MAIN = "00000000-0000-0000-0000-00000000000a";
const CO = "00000000-0000-0000-0000-00000000000b";
const RA = "00000000-0000-0000-0000-00000000000c"; // remote manager, H1
const MEM = "00000000-0000-0000-0000-00000000000d"; // Marites, T is hers
const MEM2 = "00000000-0000-0000-0000-00000000000e"; // Josie, same house
const SHR = "00000000-0000-0000-0000-00000000000f"; // Rosa, employed by H2, shared into H1
const M2 = "00000000-0000-0000-0000-000000000010"; // Carlo, primary manager of H2
const CO2 = "00000000-0000-0000-0000-000000000011"; // Lorna, H1's co-manager, now switched to H2
const EX = "00000000-0000-0000-0000-000000000012"; // Nena, left H1 (employment ended)
const HP_MEM = "20000000-0000-0000-0000-000000000001";
const HP_MEM2 = "20000000-0000-0000-0000-000000000002";
const HP_SHR = "20000000-0000-0000-0000-000000000003";
const HP_EX = "20000000-0000-0000-0000-000000000004";
const tk = (n) => `30000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const T = tk(1); // H1, Marites
const T_MEM2 = tk(2); // H1, Josie
const T_SHR = tk(3); // H1, Rosa (shared in)
const T_H2 = tk(4); // H2, Rosa at home
const T_EX = tk(5); // H1, Nena's, from before she left
const T_LOST = tk(6); // H1, moved from Marites to Josie
const T_GONE = tk(7); // H1, deleted
const T_FLOW = tk(8); // H1, Marites: the end-to-end flows
const NO_TICKET = tk(99);
const T_HEX = "3000000a-bcde-4f00-8a00-00000000abcd"; // H1, Marites; hex letters, for the upper-case case

await ownerExec(`
  INSERT INTO auth.users VALUES ('${MAIN}'), ('${CO}'), ('${RA}'), ('${MEM}'), ('${MEM2}'),
    ('${SHR}'), ('${M2}'), ('${CO2}'), ('${EX}');
  INSERT INTO households (id, name) VALUES ('${H1}', 'Reyes'), ('${H2}', 'Cruz');
  INSERT INTO user_profiles VALUES
    ('${MAIN}', '${H1}', 'Ben Reyes', 'primary_manager', now()),
    ('${CO}', '${H1}', 'Ana Reyes', 'co_manager', now()),
    ('${RA}', '${H1}', 'Lito Reyes', 'remote_admin', now()),
    ('${MEM}', '${H1}', 'Marites Santos', 'helper', now()),
    ('${MEM2}', '${H1}', 'Josie Cruz', 'helper', now()),
    ('${SHR}', '${H2}', 'Rosa Lim', 'helper', now()),
    ('${M2}', '${H2}', 'Carlo Cruz', 'primary_manager', now()),
    ('${CO2}', '${H2}', 'Lorna Reyes', 'co_manager', now()),
    ('${EX}', NULL, 'Nena Diaz', 'helper', now());
  INSERT INTO household_managers (household_id, user_id, role) VALUES
    ('${H1}', '${MAIN}', 'primary_manager'), ('${H1}', '${CO}', 'co_manager'),
    ('${H1}', '${RA}', 'remote_admin'), ('${H2}', '${M2}', 'primary_manager'),
    ('${H1}', '${CO2}', 'co_manager'), ('${H2}', '${CO2}', 'co_manager')
    ON CONFLICT DO NOTHING;
  INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status)
    VALUES ('${HP_MEM}', '${MEM}', '${H1}', 'Marites', 'Yaya', 8000, 'semi_monthly', 'ACTIVE'),
           ('${HP_MEM2}', '${MEM2}', '${H1}', 'Josie', 'Kusina', 8000, 'semi_monthly', 'ACTIVE'),
           ('${HP_SHR}', '${SHR}', '${H2}', 'Rosa', 'Driver', 9000, 'semi_monthly', 'ACTIVE'),
           ('${HP_EX}', '${EX}', '${H1}', 'Nena', 'Laba', 7000, 'semi_monthly', 'INACTIVE');
  INSERT INTO helper_households (helper_id, household_id) VALUES ('${HP_SHR}', '${H1}');
  INSERT INTO tickets (id, household_id, title, helper_id) VALUES
    ('${T}', '${H1}', 'Laba', '${HP_MEM}'),
    ('${T_MEM2}', '${H1}', 'Luto', '${HP_MEM2}'),
    ('${T_SHR}', '${H1}', 'Hatid', '${HP_SHR}'),
    ('${T_H2}', '${H2}', 'Hatid sa bahay', '${HP_SHR}'),
    ('${T_EX}', '${H1}', 'Plantsa', '${HP_EX}'),
    ('${T_LOST}', '${H1}', 'Walis', '${HP_MEM}'),
    ('${T_GONE}', '${H1}', 'Dilig', '${HP_MEM}'),
    ('${T_FLOW}', '${H1}', 'Linis ng CR', '${HP_MEM}'),
    ('${T_HEX}', '${H1}', 'Tupi', '${HP_MEM}');
`);

const P = (hh, tid, name) => `${hh}/tickets/${tid}-${name}.jpg`;
const thumb = (p) => p.replace(/\.jpg$/, ".thumb.jpg");
const seed = (name, by, age = "1 hour") =>
  owner(
    `INSERT INTO storage.objects (bucket_id, name, owner, owner_id, created_at)
     VALUES ($1, $2, $3, $4, now() - $5::interval)`,
    [BUCKET, name, by, by, age],
  );
const O_MEM = P(H1, T, "1764750000000"); // her completion photo
const O_MEM_ADDED = P(H1, T, "sync-1764750000001-k3j9x2a"); // offline queue name
const O_MAIN = P(H1, T, "1764750000002-a1b2c3d4e5f6");
const O_RA = P(H1, T, "1764750000003-ra");
const O_SHR = P(H1, T_SHR, "1764750000004");
const O_JOSIE = P(H1, T_MEM2, "1764750000005");
const O_H2 = P(H2, T_H2, "1764750000006");
const O_EX = P(H1, T_EX, "1764750000007");
const O_LOST = P(H1, T_LOST, "1764750000008");
const O_GONE = P(H1, T_GONE, "1764750000009");
const O_LEGACY = `${H1}/tickets/1759000000000.jpg`; // a palengke photo from before 2026-10-02
const R_MEM = `${H1}/receipts/1764000000001.jpg`;
const R_MAIN = `${H1}/receipts/1764000000002.jpg`;
const R_SHR = `${H1}/receipts/1764000000003.jpg`;
const R_H2 = `${H2}/receipts/1764000000004.jpg`;
const Q_MEM = `payout/${MEM}/qr.jpg`;
const Q_SHR = `payout/${SHR}/qr.jpg`;
const Q_BAD = "payout/not-a-user-id/qr.jpg"; // only the service role could put this here
const X_VOICE = `${H1}/voice/1764000000000.webm`;
const X_LOOSE = `${H1}/loose.jpg`;
for (const [name, by] of [
  [O_MEM, MEM],
  [thumb(O_MEM), MEM],
  [O_MEM_ADDED, MEM],
  [O_MAIN, MAIN],
  [O_RA, RA],
  [O_SHR, SHR],
  [O_JOSIE, MEM2],
  [O_H2, SHR],
  [O_EX, EX],
  [O_LOST, MEM],
  [O_GONE, MEM],
  [O_LEGACY, MEM],
  [R_MEM, MEM],
  [R_MAIN, MAIN],
  [R_SHR, SHR],
  [R_H2, M2],
  [Q_MEM, MEM],
  [Q_SHR, SHR],
  [Q_BAD, null],
  [X_VOICE, MAIN],
  [X_LOOSE, MAIN],
]) {
  await seed(name, by);
}
await owner(`UPDATE tickets SET helper_id = $2 WHERE id = $1`, [T_LOST, HP_MEM2]);
await owner(`DELETE FROM tickets WHERE id = $1`, [T_GONE]);

await db.exec("RESET ROLE");
await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log(`migration applied twice (${MIGRATION})\n`);

// --- Reading (signed URL, download, list) ---------------------------------------------------
console.log("# read");
for (const [who, uid, allowed] of [
  ["main manager", MAIN, true],
  ["co-manager", CO, true],
  ["remote manager", RA, true],
  ["the assigned member", MEM, true],
  ["another member of the house", MEM2, false],
  ["a member shared in, not on this task", SHR, false],
  ["another household's manager", M2, false],
  ["a manager whose current household is now another", CO2, false],
  ["a former member", EX, false],
  ["anon", "anon", false],
]) {
  await expect(`read a task's completion photo, ${who}`, uid, "read", O_MEM, allowed);
}
await expect("read its thumbnail, the assigned member", MEM, "read", thumb(O_MEM), true);
await expect("read its thumbnail, another member", MEM2, "read", thumb(O_MEM), false);
await expect("read its thumbnail, a member shared in", SHR, "read", thumb(O_MEM), false);
await expect("read a photo a manager added, the assigned member", MEM, "read", O_MAIN, true);
await expect("read a shared-in member's task photo, she herself", SHR, "read", O_SHR, true);
await expect(
  "read a shared-in member's task photo, the house's main manager",
  MAIN,
  "read",
  O_SHR,
  true,
);
await expect(
  "read a shared-in member's task photo, the house's own member",
  MEM,
  "read",
  O_SHR,
  false,
);
await expect("read her home task's photo, the shared-in member", SHR, "read", O_H2, true);
await expect("read it, her home's manager", M2, "read", O_H2, true);
await expect("read it, the other house's manager", MAIN, "read", O_H2, false);
await expect("read a former member's old task photo, she herself", EX, "read", O_EX, false);
await expect("read a task moved to Josie, Marites (no longer hers)", MEM, "read", O_LOST, false);
await expect("read a task moved to Josie, Josie (hers now)", MEM2, "read", O_LOST, true);
await expect("read a photo whose task was deleted, the main manager", MAIN, "read", O_GONE, false);
await expect(
  "read an old no-ticket-id task-folder file, main manager",
  MAIN,
  "read",
  O_LEGACY,
  true,
);
await expect(
  "read an old no-ticket-id task-folder file, remote manager",
  RA,
  "read",
  O_LEGACY,
  true,
);
await expect("read an old no-ticket-id task-folder file, a member", MEM2, "read", O_LEGACY, false);
await expect(
  "read an old no-ticket-id task-folder file, a member shared in",
  SHR,
  "read",
  O_LEGACY,
  false,
);
for (const [who, uid, allowed] of [
  ["the member who took it", MEM, true],
  ["another member", MEM2, true],
  ["main manager", MAIN, true],
  ["remote manager", RA, true],
  ["a member shared in", SHR, true],
  ["another household's manager", M2, false],
  ["a manager whose current household is now another", CO2, false],
  ["a former member", EX, false],
  ["anon", "anon", false],
]) {
  await expect(`read a receipt, ${who}`, uid, "read", R_MEM, allowed);
}
await expect("read a receipt of her home, the shared-in member", SHR, "read", R_H2, true);
await expect("read a receipt of another household, a manager", MAIN, "read", R_H2, false);
for (const [who, uid, allowed] of [
  ["she herself", MEM, true],
  ["main manager (pays her)", MAIN, true],
  ["co-manager (pays her)", CO, true],
  ["remote manager (pays her)", RA, true],
  ["another member", MEM2, false],
  ["a member shared in", SHR, false],
  ["another household's manager", M2, false],
  ["anon", "anon", false],
]) {
  await expect(`read a member's payout QR, ${who}`, uid, "read", Q_MEM, allowed);
}
await expect(
  "read a shared-in member's payout QR, her own household's manager",
  M2,
  "read",
  Q_SHR,
  true,
);
await expect(
  "read a shared-in member's payout QR, the other house's manager",
  MAIN,
  "read",
  Q_SHR,
  false,
);
await expect(
  "read an object of another shape in the household folder, main manager",
  MAIN,
  "read",
  X_VOICE,
  false,
);
await expect(
  "read a file straight in the household folder, main manager",
  MAIN,
  "read",
  X_LOOSE,
  false,
);
{
  const shr = await probe(SHR, SQL.list, [BUCKET, `${H1}/%`]);
  const want = [O_SHR, R_MEM, R_MAIN, R_SHR].sort();
  const got = shr.rows.map((r) => r.name);
  check(
    "list the shared house's folder, the shared-in member: her own task's photo and the receipts only",
    shr.err === null && JSON.stringify(got) === JSON.stringify(want),
    shr.err ?? got,
  );
  const josie = await probe(MEM2, SQL.list, [BUCKET, `${H1}/tickets/%`]);
  const jgot = josie.rows.map((r) => r.name);
  check(
    "list the task folder, a member: her own tasks' photos only",
    josie.err === null && JSON.stringify(jgot) === JSON.stringify([O_JOSIE, O_LOST].sort()),
    josie.err ?? jgot,
  );
  const pay = await probe(MAIN, SQL.list, [BUCKET, "payout/%"]);
  check(
    "list payout/, a manager: no error from a folder that isn't a user id, and only what she may pay",
    pay.err === null && JSON.stringify(pay.rows.map((r) => r.name)) === JSON.stringify([Q_MEM]),
    pay.err ?? pay.rows,
  );
}

// --- Uploading -------------------------------------------------------------------------
console.log("\n# upload");
for (const [who, uid, allowed] of [
  ["main manager", MAIN, true],
  ["co-manager", CO, true],
  ["remote manager", RA, true],
  ["the assigned member", MEM, true],
  ["another member of the house", MEM2, false],
  ["a member shared in, not on this task", SHR, false],
  ["another household's manager", M2, false],
  ["a manager whose current household is now another", CO2, false],
  ["anon", "anon", false],
]) {
  await expect(`upload a photo to a task, ${who}`, uid, "upload", P(H1, T, `new-${uid}`), allowed);
}
await expect(
  "upload with upsert (the phone), the assigned member",
  MEM,
  "upsert",
  P(H1, T, "1764800000000"),
  true,
);
await expect(
  "upload its thumbnail with upsert, the assigned member",
  MEM,
  "upsert",
  P(H1, T, "1764800000000.thumb"),
  true,
);
await expect(
  "upload with upsert, another member",
  MEM2,
  "upsert",
  P(H1, T, "1764800000001"),
  false,
);
await expect(
  "upload to her own task in the task's house folder, a member shared in",
  SHR,
  "upsert",
  P(H1, T_SHR, "1764800000002"),
  true,
);
await expect(
  "upload to her task in her own home's folder instead (wrong household), a member shared in",
  SHR,
  "upsert",
  P(H2, T_SHR, "1764800000003"),
  false,
);
await expect(
  "upload to her home task in her home folder, the shared-in member",
  SHR,
  "upsert",
  P(H2, T_H2, "1764800000004"),
  true,
);
await expect(
  "upload into her own folder naming another household's task",
  M2,
  "upload",
  P(H2, T, "squat"),
  false,
);
await expect(
  "upload to her old task, a former member",
  EX,
  "upsert",
  P(H1, T_EX, "1764800000005"),
  false,
);
await expect(
  "upload to a task moved away from her",
  MEM,
  "upsert",
  P(H1, T_LOST, "1764800000006"),
  false,
);
await expect(
  "upload naming a task that doesn't exist, main manager",
  MAIN,
  "upload",
  P(H1, NO_TICKET, "x"),
  false,
);
await expect(
  "upload to a task whose id has letters, the assigned member",
  MEM,
  "upsert",
  P(H1, T_HEX, "a"),
  true,
);
await expect(
  "upload a no-ticket-id name in the task folder, main manager",
  MAIN,
  "upload",
  `${H1}/tickets/1764800000007.jpg`,
  false,
);
await expect(
  "upload a no-ticket-id name in the task folder, the member",
  MEM,
  "upsert",
  `${H1}/tickets/1764800000008.jpg`,
  false,
);
{
  const bad = {
    "traversal out of the task folder": `${H1}/tickets/${T}-a/../../${H2}/tickets/x.jpg`,
    "traversal inside the name": `${H1}/tickets/../tickets/${T}-a.jpg`,
    "two parts (no tickets folder)": `${H1}/${T}-a.jpg`,
    "four parts": `${H1}/tickets/sub/${T}-a.jpg`,
    "a double slash": `${H1}//tickets/${T}-a.jpg`,
    "a leading slash": `/${H1}/tickets/${T}-a.jpg`,
    "a trailing slash": `${H1}/tickets/${T}-a.jpg/`,
    "an empty name": "",
    "a lone slash": "/",
    "a dot file": `${H1}/tickets/.${T}-a.jpg`,
    "a double dot in the name": `${H1}/tickets/${T}-a..jpg`,
    ".png": `${H1}/tickets/${T}-a.png`,
    "no extension": `${H1}/tickets/${T}-a`,
    "a space": `${H1}/tickets/${T}-a b.jpg`,
    "percent-encoding": `${H1}/tickets/${T}-a%2F..%2Fb.jpg`,
    "a backslash": `${H1}/tickets/${T}-a\\..\\b.jpg`,
    "a newline": `${H1}/tickets/${T}-a\nb.jpg`,
    "unicode (ñ)": `${H1}/tickets/${T}-larawan-ñ.jpg`,
    "unicode (fullwidth slash)": `${H1}/tickets/${T}-a／b.jpg`,
    "301 characters": `${H1}/tickets/${T}-${"a".repeat(301 - H1.length - 9 - T.length - 5)}.jpg`,
    "upper-case folder": `${H1}/TICKETS/${T}-a.jpg`,
    ".JPG": `${H1}/tickets/${T}-a.JPG`,
    "upper-case ticket id": `${H1}/tickets/${T_HEX.toUpperCase()}-a.jpg`,
    "another folder (voice)": `${H1}/voice/${T}-a.webm`,
    "tickets as the first folder": `tickets/${H1}/${T}-a.jpg`,
  };
  check("(the 301-character name is 301 characters)", bad["301 characters"].length === 301);
  for (const [label, name] of Object.entries(bad)) {
    await expect(`upload a bad name, the assigned member: ${label}`, MEM, "upsert", name, false);
  }
  const nul = await probe(
    MEM,
    `SELECT public.household_evidence_access('insert', NULL, $1) AS ok`,
    [MEM],
  );
  check(
    "a NULL name is refused by the rule itself",
    nul.err === null && nul.rows[0]?.ok === false,
    nul.err ?? nul.rows[0],
  );
  const nulOp = await probe(MEM, `SELECT public.household_evidence_access(NULL, $1, $2) AS ok`, [
    P(H1, T, "a"),
    MEM,
  ]);
  check(
    "so is a NULL operation",
    nulOp.err === null && nulOp.rows[0]?.ok === false,
    nulOp.err ?? nulOp.rows[0],
  );
}
for (const [who, uid, name, allowed] of [
  ["the member (the phone)", MEM, `${H1}/receipts/1764900000001.jpg`, true],
  ["main manager (the web)", MAIN, `${H1}/receipts/1764900000002.jpg`, true],
  ["remote manager (the web)", RA, `${H1}/receipts/1764900000003.jpg`, true],
  ["a member shared in, into the shared house", SHR, `${H1}/receipts/1764900000004.jpg`, true],
  ["a member shared in, into her home", SHR, `${H2}/receipts/1764900000005.jpg`, true],
  ["another household's manager", M2, `${H1}/receipts/1764900000006.jpg`, false],
  [
    "a manager whose current household is now another",
    CO2,
    `${H1}/receipts/1764900000007.jpg`,
    false,
  ],
  ["a former member", EX, `${H1}/receipts/1764900000008.jpg`, false],
  ["the member, a .png", MEM, `${H1}/receipts/1764900000009.png`, false],
  ["the member, a sub-folder", MEM, `${H1}/receipts/sub/1764900000010.jpg`, false],
]) {
  await expect(`upload a receipt, ${who}`, uid, "upsert", name, allowed);
}
await expect("upload her own payout QR (new)", MEM2, "upsert", `payout/${MEM2}/qr.jpg`, true);
await expect(
  "upload a payout QR into another member's folder",
  MEM,
  "upsert",
  `payout/${MEM2}/qr.jpg`,
  false,
);
await expect(
  "upload a payout QR into a member's folder, main manager",
  MAIN,
  "upload",
  `payout/${MEM2}/qr.jpg`,
  false,
);
await expect(
  "upload into a sub-folder of her own payout folder",
  MEM2,
  "upload",
  `payout/${MEM2}/sub/qr.jpg`,
  false,
);

// --- Overwriting (upload with upsert onto an object that's there) and renaming ---------------
console.log("\n# overwrite / rename");
await expect(
  "overwrite her own completion photo (the offline queue's retry)",
  MEM,
  "upsert",
  O_MEM,
  true,
);
await expect("overwrite her own thumbnail", MEM, "upsert", thumb(O_MEM), true);
await expect("overwrite her own queued photo", MEM, "upsert", O_MEM_ADDED, true);
for (const [who, uid] of [
  ["main manager", MAIN],
  ["co-manager", CO],
  ["remote manager", RA],
  ["another member", MEM2],
  ["a member shared in", SHR],
  ["another household's manager", M2],
]) {
  await expect(`overwrite the member's completion photo, ${who}`, uid, "upsert", O_MEM, false);
}
await expect(
  "overwrite a photo the main manager added, the assigned member",
  MEM,
  "upsert",
  O_MAIN,
  false,
);
await expect("overwrite her own receipt", MEM, "upsert", R_MEM, true);
await expect("overwrite the main manager's receipt, a member", MEM, "upsert", R_MAIN, false);
await expect("overwrite a member's receipt, main manager", MAIN, "upsert", R_MEM, false);
await expect("overwrite a member's receipt, a member shared in", SHR, "upsert", R_MEM, false);
await expect("overwrite her own payout QR (re-save)", MEM, "upsert", Q_MEM, true);
await expect("overwrite another member's payout QR", SHR, "upsert", Q_MEM, false);
await expect("overwrite a member's payout QR, main manager", MAIN, "upsert", Q_MEM, false);
await expect(
  "overwrite an old no-ticket-id task-folder file, main manager",
  MAIN,
  "upsert",
  O_LEGACY,
  false,
);
await expect("rename her photo out of the task folder", MEM, "move", O_MEM, false, `${H1}/x.jpg`);
await expect(
  "rename her photo into another household's folder",
  MEM,
  "move",
  O_MEM,
  false,
  P(H2, T_H2, "x"),
);
await expect(
  "rename her photo onto a coworker's task",
  MEM,
  "move",
  O_MEM,
  false,
  P(H1, T_MEM2, "x"),
);
await expect(
  "rename someone else's photo, another member",
  MEM2,
  "move",
  O_MEM,
  false,
  P(H1, T_MEM2, "stolen"),
);
await expect(
  "rename someone else's photo, main manager",
  MAIN,
  "move",
  O_MEM,
  false,
  P(H1, T, "renamed"),
);
await expect(
  "rename her own photo within the same task",
  MEM,
  "move",
  O_MEM,
  true,
  P(H1, T, "renamed"),
);
await expect(
  "rename her own payout QR into another member's folder",
  MEM,
  "move",
  Q_MEM,
  false,
  `payout/${MEM2}/qr.jpg`,
);

// --- Deleting --------------------------------------------------------------------------
console.log("\n# delete");
for (const [who, uid, allowed] of [
  ["another member", MEM2, false],
  ["a member shared in", SHR, false],
  ["another household's manager", M2, false],
  ["a manager whose current household is now another", CO2, false],
  ["remote manager (not hers)", RA, false],
  ["anon", "anon", false],
  ["co-manager", CO, true],
  ["main manager", MAIN, true],
  ["the member who uploaded it", MEM, true],
]) {
  await expect(`delete the member's completion photo, ${who}`, uid, "remove", O_MEM, allowed);
}
await expect(
  "delete a photo the main manager added, the assigned member (not hers)",
  MEM,
  "remove",
  O_MAIN,
  false,
);
await expect(
  "delete a photo the main manager added, remote manager (not hers)",
  RA,
  "remove",
  O_MAIN,
  false,
);
await expect("delete a photo the main manager added, co-manager", CO, "remove", O_MAIN, true);
await expect("delete her own photo, remote manager", RA, "remove", O_RA, true);
await expect("delete her own task's photo, the shared-in member", SHR, "remove", O_SHR, true);
await expect(
  "delete a shared-in member's task photo, the house's own member",
  MEM,
  "remove",
  O_SHR,
  false,
);
await expect("delete her photo on a task moved away from her", MEM, "remove", O_LOST, false);
await expect(
  "delete Marites's photo on a task now Josie's, Josie (not hers)",
  MEM2,
  "remove",
  O_LOST,
  false,
);
await expect(
  "delete an old no-ticket-id task-folder file, the member who took it",
  MEM,
  "remove",
  O_LEGACY,
  false,
);
await expect(
  "delete an old no-ticket-id task-folder file, remote manager",
  RA,
  "remove",
  O_LEGACY,
  false,
);
await expect(
  "delete an old no-ticket-id task-folder file, main manager",
  MAIN,
  "remove",
  O_LEGACY,
  true,
);
await expect("delete the main manager's receipt, a member", MEM, "remove", R_MAIN, false);
await expect("delete the main manager's receipt, remote manager", RA, "remove", R_MAIN, false);
await expect("delete the main manager's receipt, a member shared in", SHR, "remove", R_MAIN, false);
await expect("delete the main manager's receipt, co-manager", CO, "remove", R_MAIN, true);
await expect("delete her own receipt, the member", MEM, "remove", R_MEM, true);
await expect(
  "delete her own receipt in the shared house, the shared-in member",
  SHR,
  "remove",
  R_SHR,
  true,
);
await expect("delete the shared-in member's receipt, main manager", MAIN, "remove", R_SHR, true);
await expect("delete a receipt of another household, a manager", MAIN, "remove", R_H2, false);
await expect("delete her own payout QR", MEM, "remove", Q_MEM, true);
await expect("delete a member's payout QR, main manager", MAIN, "remove", Q_MEM, false);
await expect("delete another member's payout QR", SHR, "remove", Q_MEM, false);
await expect(
  "delete an object of another shape in the household folder, main manager",
  MAIN,
  "remove",
  X_VOICE,
  false,
);

// --- The apps, end to end (committed) ----------------------------------------------------
console.log("\n# the apps' flows");
{
  // Member app: Done with a photo (services/media-upload.ts + today.tsx), then
  // the web shows it, then a main manager deletes it.
  const path = P(H1, T_FLOW, "1764950000000");
  const up = await run(MEM, SQL.upsert, [BUCKET, path, MEM, MEM]);
  const sign = await run(MEM, SQL.read, [BUCKET, path]);
  const th = await run(MEM, SQL.upsert, [BUCKET, thumb(path), MEM, MEM]);
  const done = await run(
    MEM,
    `UPDATE tickets SET status = 'done', actual_end = now(), photo_evidence_url = $2 WHERE id = $1 RETURNING 1`,
    [T_FLOW, `https://p.supabase.co/storage/v1/object/sign/${BUCKET}/${path}?token=x`],
  );
  const webSign = await run(RA, SQL.read, [BUCKET, path]);
  const row = await run(
    MAIN,
    `DELETE FROM ticket_photos WHERE ticket_id = $1 AND source = 'completion' RETURNING storage_path`,
    [T_FLOW],
  );
  const rm = await run(MAIN, SQL.remove, [BUCKET, [path, thumb(path)]]);
  check(
    "phone: Done with a photo (upsert, sign, thumbnail, task update); web signs it; main manager deletes row and both files",
    up.err === null &&
      sign.rows.length === 1 &&
      th.err === null &&
      done.err === null &&
      webSign.rows.length === 1 &&
      row.rows[0]?.storage_path === path &&
      rm.rows.length === 2,
    {
      up: up.err,
      sign: sign.rows.length,
      th: th.err,
      done: done.err,
      web: webSign.rows.length,
      row: row.err ?? row.rows,
      rm: rm.err ?? rm.rows.length,
    },
  );
}
{
  // Member app: add a photo (services/api/ticket-photos.ts), delete it.
  const path = P(H1, T_FLOW, "1764950000001-abc123");
  const up = await run(MEM, SQL.upsert, [BUCKET, path, MEM, MEM]);
  const ins = await run(
    MEM,
    `INSERT INTO ticket_photos (ticket_id, storage_path) VALUES ($1, $2) RETURNING id`,
    [T_FLOW, path],
  );
  const signs = await run(MEM, SQL.read, [BUCKET, path]);
  const del = await run(MEM, `DELETE FROM ticket_photos WHERE id = $1 RETURNING storage_path`, [
    ins.rows[0]?.id,
  ]);
  const rm = await run(MEM, SQL.remove, [BUCKET, [path, thumb(path)]]);
  check(
    "phone: the member adds a photo (upload, row, sign) and deletes it (row, then her file)",
    up.err === null &&
      ins.err === null &&
      signs.rows.length === 1 &&
      del.rows.length === 1 &&
      rm.rows.length === 1,
    { up: up.err, ins: ins.err, del: del.err, rm: rm.err ?? rm.rows.length },
  );
}
{
  // Web: a remote manager adds a photo (task-photos.actions.ts), the member
  // sees it, a co-manager deletes it.
  const path = P(H1, T_FLOW, "1764950000002-0123456789ab");
  const up = await run(RA, SQL.upload, [BUCKET, path, RA, RA]);
  const th = await run(RA, SQL.upload, [BUCKET, thumb(path), RA, RA]);
  const ins = await run(
    RA,
    `INSERT INTO ticket_photos (ticket_id, storage_path) VALUES ($1, $2) RETURNING id`,
    [T_FLOW, path],
  );
  const mem = await run(MEM, SQL.read, [BUCKET, thumb(path)]);
  const del = await run(CO, `DELETE FROM ticket_photos WHERE id = $1 RETURNING storage_path`, [
    ins.rows[0]?.id,
  ]);
  const rm = await run(CO, SQL.remove, [BUCKET, [path, thumb(path)]]);
  check(
    "web: a remote manager adds a photo and thumbnail; the member sees it; a co-manager deletes row and files",
    up.err === null &&
      th.err === null &&
      ins.err === null &&
      mem.rows.length === 1 &&
      del.rows.length === 1 &&
      rm.rows.length === 2,
    { up: up.err, th: th.err, ins: ins.err, mem: mem.rows.length, rm: rm.err ?? rm.rows.length },
  );
}
{
  // Receipts: the shared-in member snaps one in the shared house (pantry.tsx);
  // the house's manager opens it; the web's failed-insert cleanup.
  const path = `${H1}/receipts/1764950000003.jpg`;
  const up = await run(SHR, SQL.upsert, [BUCKET, path, SHR, SHR]);
  const rec = await run(
    SHR,
    `INSERT INTO grocery_receipts (household_id, storage_path) VALUES ($1, $2) RETURNING id`,
    [H1, path],
  );
  const mgr = await run(MAIN, SQL.read, [BUCKET, path]);
  const web = `${H1}/receipts/1764950000004.jpg`;
  const wup = await run(MAIN, SQL.upload, [BUCKET, web, MAIN, MAIN]);
  const wrm = await run(MAIN, SQL.remove, [BUCKET, [web, thumb(web)]]);
  check(
    "receipts: a shared-in member snaps and records one; the manager opens it; the web cleans up its own",
    up.err === null &&
      rec.err === null &&
      mgr.rows.length === 1 &&
      wup.err === null &&
      wrm.rows.length === 1,
    { up: up.err, rec: rec.err, mgr: mgr.rows.length, wup: wup.err, wrm: wrm.err ?? wrm.rows },
  );
}
{
  // Payout QR (payout-account.ts): save, re-save, remove.
  const path = `payout/${MEM2}/qr.jpg`;
  const a = await run(MEM2, SQL.upsert, [BUCKET, path, MEM2, MEM2]);
  const b = await run(MEM2, SQL.upsert, [BUCKET, path, MEM2, MEM2]);
  const s = await run(MAIN, SQL.read, [BUCKET, path]);
  const r = await run(MEM2, SQL.remove, [BUCKET, [path]]);
  check(
    "payout QR: she saves it, saves again over it, the manager reads it, she removes it",
    a.err === null && b.err === null && s.rows.length === 1 && r.rows.length === 1,
    { a: a.err, b: b.err, s: s.rows.length, r: r.err ?? r.rows.length },
  );
}

// --- The purge (service role) -----------------------------------------------------------
console.log("\n# purge");
{
  const old = P(H1, T, "1760000000000");
  const oldReceipt = `${H1}/receipts/1758000000000.jpg`;
  await seed(old, MEM, "8 days");
  await seed(thumb(old), MEM, "8 days");
  await seed(oldReceipt, MEM, "61 days");
  await db.exec("RESET ROLE");
  await db.exec("SET ROLE service_role");
  let released = [];
  let removed = [];
  let err = null;
  try {
    released = (await q(`SELECT public.release_expired_evidence() AS r`))[0].r;
    // The Edge Function's storage.remove(), as the service role.
    removed = await q(SQL.remove, [BUCKET, released]);
  } catch (e) {
    err = e.message;
  }
  await db.exec("RESET ROLE");
  const want = [old, thumb(old), oldReceipt];
  check(
    "the nightly purge still lists expired files and the service role still removes them",
    err === null &&
      want.every((p) => released.includes(p)) &&
      removed.length === released.length &&
      removed.length >= 3,
    { err, released, removed: removed.length },
  );
}

// --- Shape, grants, and running the older files again -----------------------------------------
console.log("\n# shape");
const policies = async () =>
  (
    await owner(
      `SELECT policyname, permissive, cmd FROM pg_policies
        WHERE schemaname = 'storage' AND tablename = 'objects' ORDER BY 1`,
    )
  ).map((r) => `${r.policyname} ${r.permissive} ${r.cmd}`);
const WANT = [
  "household_evidence_cap_delete RESTRICTIVE DELETE",
  "household_evidence_cap_insert RESTRICTIVE INSERT",
  "household_evidence_cap_read RESTRICTIVE SELECT",
  "household_evidence_cap_update RESTRICTIVE UPDATE",
  "household_evidence_delete PERMISSIVE DELETE",
  "household_evidence_insert PERMISSIVE INSERT",
  "household_evidence_read PERMISSIVE SELECT",
  "household_evidence_update PERMISSIVE UPDATE",
];
{
  const got = await policies();
  check(
    "after applying (twice): exactly the 8 per-operation policies; no FOR ALL, no old payout set",
    JSON.stringify(got) === JSON.stringify(WANT),
    got,
  );
  const g = await owner(
    `SELECT has_function_privilege('anon', 'public.household_evidence_access(text,text,text)', 'EXECUTE') AS anon,
            has_function_privilege('authenticated', 'public.household_evidence_access(text,text,text)', 'EXECUTE') AS signed_in`,
  ).catch((e) => [{ error: e.message }]);
  check(
    "the rule: authenticated may run it, anon may not",
    g[0].anon === false && g[0].signed_in === true,
    g[0],
  );
  const upd = await owner(
    `SELECT qual FROM pg_policies WHERE schemaname = 'storage' AND policyname = 'household_evidence_update'`,
  );
  check(
    "the uploader is read from owner_id, falling back to owner",
    /owner_id/.test(upd[0]?.qual ?? "") && /owner\)?::text/.test(upd[0]?.qual ?? ""),
    upd[0]?.qual,
  );
}
{
  // Someone runs the older files again: their permissive policies come back
  // beside these, and the caps must still hold.
  await db.exec("RESET ROLE");
  await db.exec(`
    DROP POLICY IF EXISTS household_evidence_isolation ON storage.objects;
    CREATE POLICY household_evidence_isolation ON storage.objects FOR ALL
      USING (bucket_id = 'household-evidence' AND (storage.foldername(name))[1] = public.current_household_id()::text)
      WITH CHECK (bucket_id = 'household-evidence' AND (storage.foldername(name))[1] = public.current_household_id()::text);
  `);
  await db.exec(readFileSync(`${REPO}/add-shared-staff-and-places.sql`, "utf8"));
  await db.exec(readFileSync(`${REPO}/add-direct-gcash-pay.sql`, "utf8"));
  const back = (await policies()).length;
  await expect(
    "older files re-run: read a photo on a coworker's task, a member",
    MEM2,
    "read",
    O_MAIN,
    false,
  );
  await expect(
    "older files re-run: read a task photo, a member shared in",
    SHR,
    "read",
    O_MAIN,
    false,
  );
  await expect(
    "older files re-run: overwrite the member's photo, main manager",
    MAIN,
    "upsert",
    O_MEM_ADDED,
    false,
  );
  await expect(
    "older files re-run: delete the main manager's photo, a member",
    MEM,
    "remove",
    O_MAIN,
    false,
  );
  await expect(
    "older files re-run: upload into her folder with another household's task",
    M2,
    "upload",
    P(H2, T, "squat-2"),
    false,
  );
  await expect(
    "older files re-run: upload a traversal name, the member",
    MEM,
    "upsert",
    `${H1}/tickets/../x/${T}-a.jpg`,
    false,
  );
  await expect(
    "older files re-run: the assigned member still reads her photo",
    MEM,
    "read",
    O_MEM_ADDED,
    true,
  );
  check("(older files re-run: their policies are back beside these)", back > WANT.length, back);
  await db.exec(readFileSync(MIGRATION, "utf8"));
  const again = await policies();
  check(
    "applying this file again drops them: back to exactly the 8",
    JSON.stringify(again) === JSON.stringify(WANT),
    again,
  );
}

// --- Other databases ------------------------------------------------------------------------
{
  // Without storage at all (a local database): applies, changes nothing.
  // With an older storage.objects that has only owner (uuid): uses it.
  const stub = `
    CREATE ROLE authenticated; CREATE ROLE anon;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
    CREATE TABLE public.tickets (id UUID PRIMARY KEY, household_id UUID);
    CREATE FUNCTION public.current_household_id() RETURNS UUID LANGUAGE sql AS $$ SELECT NULL::uuid $$;
    CREATE FUNCTION public.current_user_type() RETURNS TEXT LANGUAGE sql AS $$ SELECT NULL::text $$;
    CREATE FUNCTION public.is_household_admin() RETURNS BOOLEAN LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION public.is_household_manager() RETURNS BOOLEAN LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION public.my_household_ids() RETURNS SETOF UUID LANGUAGE sql AS $$ SELECT NULL::uuid WHERE false $$;
    CREATE FUNCTION public.can_see_ticket_thread(UUID) RETURNS BOOLEAN LANGUAGE sql AS $$ SELECT false $$;
    CREATE FUNCTION public.can_pay_person(UUID) RETURNS BOOLEAN LANGUAGE sql AS $$ SELECT false $$;
  `;
  const none = new PGlite();
  let e1 = null;
  try {
    await none.exec(stub);
    await none.exec(readFileSync(MIGRATION, "utf8"));
  } catch (e) {
    e1 = e.message;
  }
  await none.close();
  const old = new PGlite();
  let e2 = null;
  let qual = null;
  try {
    await old.exec(stub);
    await old.exec(`CREATE SCHEMA storage;
      CREATE TABLE storage.objects (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id TEXT, name TEXT, owner UUID);
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;`);
    await old.exec(readFileSync(MIGRATION, "utf8"));
    qual = (
      await old.query(
        `SELECT qual FROM pg_policies WHERE schemaname = 'storage' AND policyname = 'household_evidence_delete'`,
      )
    ).rows[0]?.qual;
  } catch (e) {
    e2 = e.message;
  }
  await old.close();
  check(
    "applies on a database without storage.objects, and on one whose objects have only owner",
    e1 === null && e2 === null && /owner\)?::text/.test(qual ?? "") && !/owner_id/.test(qual ?? ""),
    { e1, e2, qual },
  );
}

await db.close();
console.log(failures === 0 ? `\nall ${checks} passed` : `\n${failures} of ${checks} failed`);
process.exitCode = failures === 0 ? 0 : 1;
