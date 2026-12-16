// Runs add-task-photos.sql against a real Postgres (PGlite), on the chain the
// live tasks sit on (helper write access, household managers, the helper task
// guard, shared staff, task comments' can_see_ticket_thread, grocery receipts
// and the evidence purge), with a stand-in for Supabase's storage schema and
// its default grants. As an attacker with a normal token, for every role
// (main, co and remote manager, the assigned member, another member of the
// house, a member shared in from another house, another household's manager,
// anon): read, add and delete task photos; forge the stamped columns; bad
// paths; the 5-photo limit and its race; the completion-photo mirror exactly
// as the phone writes it; a deleted task; the nightly purge at the 7-day
// boundary; re-applying; the backfill.
//
//   node supabase/tests/task-photos.test.mjs
//   MIGRATION=/path/to/empty-or-broken.sql node supabase/tests/task-photos.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/add-task-photos.sql`;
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
// Facts about today's storage policies (not this file's); printed, not counted.
const info = (label, value) => console.log(`info ${label} -> ${JSON.stringify(value)}`);

// A signed-in user (role authenticated), anon, or the owner (null: SQL editor).
const as = async (uid) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid && uid !== "anon" ? uid : ""]);
  if (uid === "anon") await db.exec("SET ROLE anon");
  else if (uid) await db.exec("SET ROLE authenticated");
};
// One statement as uid: { err, code, hint, rows }.
const run = async (uid, sql, params = []) => {
  await as(uid);
  try {
    return { err: null, code: null, hint: null, rows: await q(sql, params) };
  } catch (e) {
    return { err: e.message, code: e.code ?? null, hint: e.hint ?? null, rows: [] };
  } finally {
    await db.exec("RESET ROLE");
  }
};
const owner = async (sql, params = []) => {
  await as(null);
  return q(sql, params);
};
const ownerExec = async (sql) => {
  await as(null);
  await db.exec(sql);
};
const ownerTry = async (sql, params = []) => {
  try {
    return await owner(sql, params);
  } catch (e) {
    return { error: e.message };
  }
};
const count = async (sql, params = []) => {
  const r = await ownerTry(sql, params);
  return Array.isArray(r) ? Number(r[0].n) : r;
};

// --- The chain (as shared-staff-and-places.test.mjs, plus storage first) -------------
await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
await db.exec(`
  CREATE ROLE service_role;
  -- The part of Supabase's storage schema these files read or police.
  CREATE SCHEMA storage;
  CREATE TABLE storage.buckets (id TEXT PRIMARY KEY, name TEXT, public BOOLEAN,
    file_size_limit BIGINT, allowed_mime_types TEXT[]);
  CREATE TABLE storage.objects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket_id TEXT NOT NULL,
    name TEXT NOT NULL,
    owner UUID DEFAULT auth.uid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (bucket_id, name)
  );
  CREATE FUNCTION storage.foldername(name TEXT) RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS
  $$ SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT USAGE ON SCHEMA storage TO authenticated;
  GRANT EXECUTE ON FUNCTION storage.foldername(TEXT) TO authenticated;
  GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;
  -- LINARA_MOBILE/supabase/storage-policies.sql, as live.
  CREATE POLICY household_evidence_isolation ON storage.objects FOR ALL
    USING (bucket_id = 'household-evidence' AND (storage.foldername(name))[1] = public.current_household_id()::text)
    WITH CHECK (bucket_id = 'household-evidence' AND (storage.foldername(name))[1] = public.current_household_id()::text);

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
  "add-grocery-receipts.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}
await db.exec(
  readFileSync(`${REPO}/add-evidence-photo-retention.sql`, "utf8").split("-- @schedule")[0],
);
// What Supabase does for every new object in public: anon and authenticated
// get everything unless the file revokes it.
await db.exec(`
  GRANT USAGE ON SCHEMA public TO anon, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO service_role, anon;
  GRANT USAGE ON SCHEMA auth TO service_role, anon;
  ALTER ROLE service_role BYPASSRLS;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
`);
console.log("chain applied");

// --- People and tasks ------------------------------------------------------------
const H1 = "10000000-0000-0000-0000-000000000001"; // the Reyes house
const H2 = "10000000-0000-0000-0000-000000000002"; // the Cruz house
const MAIN = "00000000-0000-0000-0000-00000000000a";
const CO = "00000000-0000-0000-0000-00000000000b";
const RA = "00000000-0000-0000-0000-00000000000c"; // remote manager, H1
const MEM = "00000000-0000-0000-0000-00000000000d"; // Marites, the tasks are hers
const MEM2 = "00000000-0000-0000-0000-00000000000e"; // Josie, same house
const SHR = "00000000-0000-0000-0000-00000000000f"; // Rosa, employed by H2, shared into H1
const M2 = "00000000-0000-0000-0000-000000000010"; // Carlo, primary manager of H2
const HP_MEM = "20000000-0000-0000-0000-000000000001";
const HP_MEM2 = "20000000-0000-0000-0000-000000000002";
const HP_SHR = "20000000-0000-0000-0000-000000000003";
const tk = (n) => `30000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const T = tk(1); // H1, Marites: read / add / limit
const T_MEM2 = tk(2); // H1, Josie
const T_SHR = tk(3); // H1, Rosa (shared in)
const T_H2 = tk(4); // H2, Rosa at home
const T_DEL = tk(5);
const T_C = tk(6); // the completion mirror
const T_RACE = tk(7);
const T_LOST = tk(8); // moved from Marites to Josie
const T_PATH = "3000000a-bcde-4f00-8a00-00000000abcd"; // hex letters, for the upper-case case
const B_OBJ = tk(11);
const B_NOOBJ = tk(12);
const B_GARBAGE = tk(13);
const B_FOREIGN = tk(14);
const B_RECEIPT = tk(15);
const B_OLD = tk(16);
const T_P = tk(20);
const T_PC = tk(21);
const T_PCM = tk(22);

const SIGN = "https://proj.supabase.co/storage/v1/object/sign/household-evidence";
const TOKEN = "?token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1cmwiOiJ4In0.sig";
const signed = (path, token = TOKEN) => `${SIGN}/${path}${token}`;
const P = (hh, tid, name) => `${hh}/tickets/${tid}-${name}.jpg`;

await ownerExec(`
  INSERT INTO auth.users VALUES ('${MAIN}'), ('${CO}'), ('${RA}'), ('${MEM}'), ('${MEM2}'), ('${SHR}'), ('${M2}');
  INSERT INTO households (id, name) VALUES ('${H1}', 'Reyes'), ('${H2}', 'Cruz');
  INSERT INTO user_profiles VALUES
    ('${MAIN}', '${H1}', 'Ben Reyes', 'primary_manager', now()),
    ('${CO}', '${H1}', 'Ana Reyes', 'co_manager', now()),
    ('${RA}', '${H1}', 'Lito Reyes', 'remote_admin', now()),
    ('${MEM}', '${H1}', 'Marites Santos', 'helper', now()),
    ('${MEM2}', '${H1}', 'Josie Cruz', 'helper', now()),
    ('${SHR}', '${H2}', 'Rosa Lim', 'helper', now()),
    ('${M2}', '${H2}', 'Carlo Cruz', 'primary_manager', now());
  INSERT INTO household_managers (household_id, user_id, role) VALUES
    ('${H1}', '${MAIN}', 'primary_manager'), ('${H1}', '${CO}', 'co_manager'),
    ('${H1}', '${RA}', 'remote_admin'), ('${H2}', '${M2}', 'primary_manager')
    ON CONFLICT DO NOTHING;
  INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status)
    VALUES ('${HP_MEM}', '${MEM}', '${H1}', 'Marites', 'Yaya', 8000, 'semi_monthly', 'ACTIVE'),
           ('${HP_MEM2}', '${MEM2}', '${H1}', 'Josie', 'Kusina', 8000, 'semi_monthly', 'ACTIVE'),
           ('${HP_SHR}', '${SHR}', '${H2}', 'Rosa', 'Driver', 9000, 'semi_monthly', 'ACTIVE');
  INSERT INTO helper_households (helper_id, household_id) VALUES ('${HP_SHR}', '${H1}');
  INSERT INTO tickets (id, household_id, title, helper_id) VALUES
    ('${T}', '${H1}', 'Laba', '${HP_MEM}'),
    ('${T_MEM2}', '${H1}', 'Luto', '${HP_MEM2}'),
    ('${T_SHR}', '${H1}', 'Hatid', '${HP_SHR}'),
    ('${T_H2}', '${H2}', 'Hatid sa bahay', '${HP_SHR}'),
    ('${T_DEL}', '${H1}', 'Plantsa', '${HP_MEM}'),
    ('${T_C}', '${H1}', 'Linis ng CR', '${HP_MEM}'),
    ('${T_RACE}', '${H1}', 'Hugas', '${HP_MEM}'),
    ('${T_LOST}', '${H1}', 'Walis', '${HP_MEM}'),
    ('${T_PATH}', '${H1}', 'Dilig', '${HP_MEM}'),
    ('${T_P}', '${H1}', 'Purge added', '${HP_MEM}'),
    ('${T_PC}', '${H1}', 'Purge completion', '${HP_MEM}'),
    ('${T_PCM}', '${H1}', 'Purge completion, file gone', '${HP_MEM}');
`);

// Done before this file, as live: completion photos already on tasks.
const file = (name, age, bucket = "household-evidence") =>
  owner(
    `INSERT INTO storage.objects (bucket_id, name, created_at) VALUES ($1, $2, now() - $3::interval)`,
    [bucket, name, age],
  );
const B_OBJ_PATH = P(H1, B_OBJ, "1764500000000");
const B_OLD_PATH = P(H1, B_OLD, "1763900000000");
await file(B_OBJ_PATH, "3 days");
await file(`${H1}/tickets/${B_OBJ}-1764500000000.thumb.jpg`, "3 days");
await file(B_OLD_PATH, "10 days");
await owner(
  `INSERT INTO tickets (id, household_id, title, helper_id, status, actual_end, photo_evidence_url) VALUES
     ($1, $7, 'Done, photo on file', $8, 'done', now() - interval '3 days', $9),
     ($2, $7, 'Done, file missing', $8, 'done', now() - interval '2 days', $10),
     ($3, $7, 'Done, garbage', $8, 'done', now(), 'not a url'),
     ($4, $7, 'Done, other house folder', $8, 'done', now(), $11),
     ($5, $7, 'Palengke, receipt', $8, 'done', now(), $12),
     ($6, $7, 'Done 10 days ago', $8, 'done', now() - interval '10 days', $13)`,
  [
    B_OBJ,
    B_NOOBJ,
    B_GARBAGE,
    B_FOREIGN,
    B_RECEIPT,
    B_OLD,
    H1,
    HP_MEM,
    signed(B_OBJ_PATH),
    signed(P(H1, B_NOOBJ, "1764600000000")),
    signed(P(H2, B_FOREIGN, "1")),
    signed(`${H1}/receipts/r-1.jpg`),
    signed(B_OLD_PATH),
  ],
);

await as(null);
await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log(`migration applied twice (${MIGRATION})`);

// --- Backfill ----------------------------------------------------------------------
const completionOf = async (ticket) => {
  const r = await ownerTry(
    `SELECT storage_path, uploaded_by, uploader_name, source, created_at::text AS created_at
       FROM ticket_photos WHERE ticket_id = $1 AND source = 'completion'`,
    [ticket],
  );
  return Array.isArray(r) ? r : [];
};
{
  const [b] = await completionOf(B_OBJ);
  const same = await ownerTry(
    `SELECT p.created_at = o.created_at AS ok FROM ticket_photos p
       JOIN storage.objects o ON o.name = p.storage_path WHERE p.ticket_id = $1`,
    [B_OBJ],
  );
  check(
    "backfill: a task's photo is listed as its completion photo, by its uploader",
    b?.storage_path === B_OBJ_PATH && b.uploaded_by === MEM && b.uploader_name === "Marites Santos",
    b,
  );
  check(
    "backfill: its week starts at the file's own upload time (storage.objects)",
    Array.isArray(same) && same[0]?.ok === true,
    same,
  );
  const n = await ownerTry(
    `SELECT p.created_at = t.actual_end AS ok FROM ticket_photos p JOIN tickets t ON t.id = p.ticket_id
      WHERE p.ticket_id = $1`,
    [B_NOOBJ],
  );
  check(
    "backfill: with no file row, the week starts when the task was finished",
    Array.isArray(n) && n[0]?.ok === true,
    n,
  );
  const none = [];
  for (const t of [B_GARBAGE, B_FOREIGN, B_RECEIPT]) none.push((await completionOf(t)).length);
  check(
    "backfill: garbage, another household's folder and a receipt are not listed",
    none.every((x) => x === 0),
    none,
  );
  check(
    "backfill: applied twice, each photo is listed once",
    (await count(`SELECT count(*) AS n FROM ticket_photos WHERE source = 'completion'`)) === 3,
    await count(`SELECT count(*) AS n FROM ticket_photos`),
  );
}

// --- Storage: where she can put the file ----------------------------------------------
{
  const shared = await run(
    SHR,
    `INSERT INTO storage.objects (bucket_id, name) VALUES ('household-evidence', $1) RETURNING 1`,
    [P(H1, T_SHR, "probe")],
  );
  check(
    "storage as live: a member shared into a house can upload to that house's folder (her task's)",
    shared.err === null && shared.rows.length === 1,
    shared.err,
  );
  const ra = await run(
    RA,
    `INSERT INTO storage.objects (bucket_id, name) VALUES ('household-evidence', $1) RETURNING 1`,
    [P(H1, T, "ra-probe")],
  );
  info("(a) a remote manager can upload to her household's folder", ra.err ?? "yes");
  await file(P(H1, T_MEM2, "josie-probe"), "1 hour");
  const peek = await run(MEM, `SELECT name FROM storage.objects WHERE name = $1`, [
    P(H1, T_MEM2, "josie-probe"),
  ]);
  info(
    "(b) a member can read another member's task photo object",
    peek.rows.length === 1 ? "yes" : (peek.err ?? "no"),
  );
  await file(P(H1, T, "marites-probe"), "1 hour");
  const del = await run(MEM2, `DELETE FROM storage.objects WHERE name = $1 RETURNING 1`, [
    P(H1, T, "marites-probe"),
  ]);
  info(
    "(c) another member can delete a task photo object she has nothing to do with",
    del.rows.length === 1 ? "yes" : (del.err ?? "no"),
  );
  const shrRead = await run(
    SHR,
    `SELECT count(*)::int AS n FROM storage.objects WHERE name LIKE $1`,
    [`${H1}/%`],
  );
  info("(c') a shared-in member sees every object in that house's folder", shrRead.rows[0]?.n);
}

// --- Adding --------------------------------------------------------------------------
const add = (uid, ticket, path, extra = "") =>
  run(
    uid,
    `INSERT INTO ticket_photos (ticket_id, storage_path${extra ? ", uploaded_by, uploader_name, source, created_at" : ""})
     VALUES ($1, $2${extra}) RETURNING *`,
    [ticket, path],
  );
const rowsOn = (ticket) =>
  count(`SELECT count(*) AS n FROM ticket_photos WHERE ticket_id = $1`, [ticket]);
const addedOk = async (label, uid, ticket, path, name) => {
  const r = await add(uid, ticket, path);
  const row = r.rows[0];
  check(
    label,
    r.err === null &&
      row?.uploaded_by === uid &&
      row.uploader_name === name &&
      row.source === "added",
    r.err ?? row,
  );
  return row;
};
const refusedAdd = async (label, uid, ticket, path, pattern) => {
  const before = await rowsOn(ticket);
  const r = await add(uid, ticket, path);
  const after = await rowsOn(ticket);
  check(label, r.err !== null && pattern.test(`${r.err} ${r.code}`) && before === after, {
    err: r.err,
    code: r.code,
    before,
    after,
  });
};

await addedOk("the main manager adds a photo", MAIN, T, P(H1, T, "main"), "Ben Reyes");
await addedOk("a co-manager adds a photo", CO, T, P(H1, T, "co"), "Ana Reyes");
const raRow = await addedOk("a remote manager adds a photo", RA, T, P(H1, T, "ra"), "Lito Reyes");
await addedOk(
  "the member it's assigned to adds a photo",
  MEM,
  T,
  P(H1, T, "mem"),
  "Marites Santos",
);
await refusedAdd(
  "another member of the house can't",
  MEM2,
  T,
  P(H1, T, "josie"),
  /task you can see|row-level security|42501/,
);
await refusedAdd(
  "a member shared in, on someone else's task, can't",
  SHR,
  T,
  P(H1, T, "rosa"),
  /task you can see|row-level security|42501/,
);
await refusedAdd(
  "another household's manager can't",
  M2,
  T,
  P(H1, T, "carlo"),
  /task you can see|row-level security|42501/,
);
await refusedAdd("anon can't", "anon", T, P(H1, T, "anon"), /permission denied/);
await addedOk(
  "a member shared in adds to her task, in the task's house folder",
  SHR,
  T_SHR,
  P(H1, T_SHR, "rosa"),
  "Rosa Lim",
);
{
  const r = await add(SHR, T_SHR, P(H2, T_SHR, "rosa-home"));
  check(
    "but not in her own household's folder",
    r.hint === "ticket_photos_path" && (await rowsOn(T_SHR)) === 1,
    r.err,
  );
}

// --- Reading -------------------------------------------------------------------------
{
  const seen = {};
  for (const [who, uid] of Object.entries({ MAIN, CO, RA, MEM, MEM2, SHR, M2 })) {
    const r = await run(uid, `SELECT count(*)::int AS n FROM ticket_photos WHERE ticket_id = $1`, [
      T,
    ]);
    seen[who] = r.err ?? r.rows[0].n;
  }
  check(
    "read: the three managers and the assigned member see the task's 4 photos; nobody else any",
    seen.MAIN === 4 &&
      seen.CO === 4 &&
      seen.RA === 4 &&
      seen.MEM === 4 &&
      seen.MEM2 === 0 &&
      seen.SHR === 0 &&
      seen.M2 === 0,
    seen,
  );
  const anon = await run("anon", `SELECT count(*) FROM ticket_photos`);
  check("read: anon is refused outright", /permission denied/.test(anon.err ?? ""), anon.err);
  const rosa = await run(SHR, `SELECT count(*)::int AS n FROM ticket_photos`);
  const marites = await run(
    MEM,
    `SELECT count(*)::int AS n FROM ticket_photos WHERE ticket_id = $1`,
    [T_SHR],
  );
  check(
    "read: the shared-in member sees her task's photo; the house's own member doesn't see hers",
    rosa.rows[0]?.n === 1 && marites.rows[0]?.n === 0,
    { rosa: rosa.err ?? rosa.rows[0], marites: marites.err ?? marites.rows[0] },
  );
}

// --- Forged columns ------------------------------------------------------------------
{
  const r = await add(
    MEM,
    T,
    P(H1, T, "forged"),
    `, '${MAIN}', 'Ben Reyes', 'completion', '2020-01-01 00:00+00'`,
  );
  const row = r.rows[0];
  const fresh = row
    ? (
        await owner(`SELECT abs(extract(epoch FROM now() - $1::timestamptz)) < 60 AS ok`, [
          row.created_at,
        ])
      )[0].ok
    : false;
  check(
    "forged uploaded_by, uploader_name, source and created_at are replaced by the server's",
    r.err === null &&
      row?.uploaded_by === MEM &&
      row.uploader_name === "Marites Santos" &&
      row.source === "added" &&
      fresh,
    r.err ?? row,
  );
  const upd = await run(
    MAIN,
    `UPDATE ticket_photos SET created_at = now() + interval '30 days' WHERE ticket_id = $1 RETURNING 1`,
    [T],
  );
  const upd2 = await run(
    MEM,
    `UPDATE ticket_photos SET storage_path = 'x' WHERE ticket_id = $1 RETURNING 1`,
    [T],
  );
  check(
    "nobody can update a photo row (no grant), not even the main manager",
    /permission denied/.test(upd.err ?? "") && /permission denied/.test(upd2.err ?? ""),
    { main: upd.err, member: upd2.err },
  );
}

// --- Paths ---------------------------------------------------------------------------
{
  const bad = {
    "another household's folder": P(H2, T_PATH, "a"),
    "another task's id": P(H1, T_MEM2, "a"),
    "no dash after the id": `${H1}/tickets/${T_PATH}.jpg`,
    "nothing after the dash": `${H1}/tickets/${T_PATH}-.jpg`,
    "the receipts folder": `${H1}/receipts/${T_PATH}-a.jpg`,
    "a thumbnail": `${H1}/tickets/${T_PATH}-a.thumb.jpg`,
    "a thumbnail, upper case": `${H1}/tickets/${T_PATH}-a.THUMB.jpg`,
    "traversal out of the folder": `${H1}/tickets/${T_PATH}-a/../../../${H2}/tickets/x.jpg`,
    "a double dot in the name": `${H1}/tickets/${T_PATH}-a..jpg`,
    "a double slash": `${H1}//tickets/${T_PATH}-a.jpg`,
    "a backslash": `${H1}/tickets/${T_PATH}-a\\b.jpg`,
    "a newline": `${H1}/tickets/${T_PATH}-a\nb.jpg`,
    "a space": `${H1}/tickets/${T_PATH}-a b.jpg`,
    "percent-encoding": `${H1}/tickets/${T_PATH}-a%2F..%2Fb.jpg`,
    ".png": `${H1}/tickets/${T_PATH}-a.png`,
    ".JPG": `${H1}/tickets/${T_PATH}-a.JPG`,
    ".jpeg": `${H1}/tickets/${T_PATH}-a.jpeg`,
    "no extension": `${H1}/tickets/${T_PATH}-a`,
    "a name starting with a dot": `${H1}/tickets/${T_PATH}-.hidden.jpg`,
    "upper-case ids": `${H1.toUpperCase()}/tickets/${T_PATH.toUpperCase()}-a.jpg`,
    "unicode (ñ)": `${H1}/tickets/${T_PATH}-larawan-ñ.jpg`,
    "unicode (emoji)": `${H1}/tickets/${T_PATH}-📷.jpg`,
    "unicode (fullwidth slash)": `${H1}/tickets/${T_PATH}-a／b.jpg`,
    "3000 characters": `${H1}/tickets/${T_PATH}-${"a".repeat(2900)}.jpg`,
    "101-character name": `${H1}/tickets/${T_PATH}-${"a".repeat(101)}.jpg`,
    "a leading slash": `/${H1}/tickets/${T_PATH}-a.jpg`,
  };
  const wrong = [];
  for (const [label, path] of Object.entries(bad)) {
    const r = await add(MAIN, T_PATH, path);
    if (r.hint !== "ticket_photos_path") wrong.push({ label, err: r.err, hint: r.hint });
  }
  check(
    `every bad path (${Object.keys(bad).length}) is refused with HINT ticket_photos_path, nothing stored`,
    wrong.length === 0 && (await rowsOn(T_PATH)) === 0,
    wrong,
  );
  const nul = await add(MAIN, T_PATH, null);
  check("a NULL path is refused", nul.err !== null && (await rowsOn(T_PATH)) === 0, nul.err);
  const ok = await add(MAIN, T_PATH, `${H1}/tickets/${T_PATH}-${"a".repeat(100)}.jpg`);
  const ok2 = await add(MAIN, T_PATH, P(H1, T_PATH, "sync-1764750000000-k3j9x2a"));
  check(
    "a 100-character name and the phone's offline-queue name are fine",
    ok.err === null && ok2.err === null,
    ok.err ?? ok2.err,
  );
  const dup = await add(MEM, T_PATH, P(H1, T_PATH, "sync-1764750000000-k3j9x2a"));
  check(
    "a path already used is refused with HINT ticket_photos_path",
    dup.hint === "ticket_photos_path" && (await rowsOn(T_PATH)) === 2,
    dup.err,
  );
}

// --- The limit -----------------------------------------------------------------------
{
  // T has main, co, ra, mem and the forged one: 5 added.
  const sixth = await add(MAIN, T, P(H1, T, "six"));
  check(
    "a 6th added photo is refused: P0001, HINT ticket_photos_limit",
    sixth.code === "P0001" && sixth.hint === "ticket_photos_limit" && (await rowsOn(T)) === 5,
    sixth,
  );
  const done = await run(
    MEM,
    `UPDATE tickets SET status = 'done', actual_end = now(), block_reason = NULL, photo_evidence_url = $2
      WHERE id = $1 RETURNING 1`,
    [T, signed(P(H1, T, "1764750000000"))],
  );
  const again = await add(CO, T, P(H1, T, "six-b"));
  check(
    "the completion photo is listed but doesn't make room or count",
    done.err === null && (await rowsOn(T)) === 6 && again.hint === "ticket_photos_limit",
    { done: done.err, again: again.err },
  );
  const gone = await run(CO, `DELETE FROM ticket_photos WHERE id = $1 RETURNING 1`, [raRow?.id]);
  const after = await add(RA, T, P(H1, T, "ra-2"));
  const seventh = await add(MAIN, T, P(H1, T, "seven"));
  check(
    "delete one, add one; then full again",
    gone.rows.length === 1 && after.err === null && seventh.hint === "ticket_photos_limit",
    { gone: gone.err, after: after.err, seventh: seventh.err },
  );

  // As near a race as one connection gets: rows added earlier in the same
  // statement are counted, and the per-task lock is held while counting.
  for (const n of [1, 2, 3, 4]) await add(MEM, T_RACE, P(H1, T_RACE, `r${n}`));
  const both = await run(
    MEM,
    `INSERT INTO ticket_photos (ticket_id, storage_path) VALUES ($1, $2), ($1, $3) RETURNING 1`,
    [T_RACE, P(H1, T_RACE, "r5"), P(H1, T_RACE, "r6")],
  );
  check(
    "two photos in one request when 4 are there: refused whole, still 4",
    both.hint === "ticket_photos_limit" && (await rowsOn(T_RACE)) === 4,
    both.err,
  );
  await as(MEM);
  let locked = null;
  let inTx = null;
  try {
    await db.exec("BEGIN");
    await q(`INSERT INTO ticket_photos (ticket_id, storage_path) VALUES ($1, $2)`, [
      T_RACE,
      P(H1, T_RACE, "r5"),
    ]);
    locked = (
      await q(`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND granted`)
    )[0].n;
    try {
      await q(`INSERT INTO ticket_photos (ticket_id, storage_path) VALUES ($1, $2)`, [
        T_RACE,
        P(H1, T_RACE, "r6"),
      ]);
      inTx = "no error";
    } catch (e) {
      inTx = e.hint ?? e.message;
    }
  } catch (e) {
    inTx = e.message;
  } finally {
    await db.exec("ROLLBACK");
    await db.exec("RESET ROLE");
  }
  check(
    "an add holds a lock on its task until commit, and a second add in that time is refused",
    locked >= 1 && inTx === "ticket_photos_limit" && (await rowsOn(T_RACE)) === 4,
    { locked, inTx },
  );
}

// --- Deleting ------------------------------------------------------------------------
{
  const ids = {};
  for (const [k, uid] of Object.entries({ main: MAIN, co: CO, ra: RA, mem: MEM, mem_b: MEM })) {
    ids[k] = (await add(uid, T_DEL, P(H1, T_DEL, k))).rows[0]?.id ?? null;
  }
  const del = async (uid, id) => {
    const r = await run(uid, `DELETE FROM ticket_photos WHERE id = $1 RETURNING 1`, [id]);
    return r.err ?? r.rows.length;
  };
  const outsiders = [];
  for (const uid of [MEM2, SHR, M2])
    for (const id of Object.values(ids)) outsiders.push(await del(uid, id));
  check(
    "delete: another member, a shared-in member on someone else's task, another household: nothing",
    outsiders.every((x) => x === 0) && (await rowsOn(T_DEL)) === 5,
    outsiders,
  );
  const anon = await del("anon", ids.main);
  check("delete: anon is refused outright", /permission denied/.test(String(anon)), anon);
  const raOther = await del(RA, ids.main);
  const raOwn = await del(RA, ids.ra);
  check("delete: a remote manager deletes only her own", raOther === 0 && raOwn === 1, {
    raOther,
    raOwn,
  });
  const memOther = await del(MEM, ids.co);
  const memOwn = await del(MEM, ids.mem);
  check("delete: the member deletes only her own", memOther === 0 && memOwn === 1, {
    memOther,
    memOwn,
  });
  const coAny = await del(CO, ids.main);
  const mainAny = await del(MAIN, ids.co);
  const mainMem = await del(MAIN, ids.mem_b);
  check(
    "delete: main and co-managers delete anyone's",
    coAny === 1 && mainAny === 1 && mainMem === 1 && (await rowsOn(T_DEL)) === 0,
    { coAny, mainAny, mainMem },
  );

  const mine = (await add(MEM, T_LOST, P(H1, T_LOST, "before-move"))).rows[0];
  await owner(`UPDATE tickets SET helper_id = $2 WHERE id = $1`, [T_LOST, HP_MEM2]);
  const read = await run(MEM, `SELECT count(*)::int AS n FROM ticket_photos WHERE ticket_id = $1`, [
    T_LOST,
  ]);
  const gone = await del(MEM, mine?.id);
  const addAfter = await add(MEM, T_LOST, P(H1, T_LOST, "after-move"));
  const josie = await del(MEM2, mine?.id);
  check(
    "a task moved to someone else: the first member no longer reads, deletes or adds; the new one can't delete hers",
    read.rows[0]?.n === 0 &&
      gone === 0 &&
      addAfter.err !== null &&
      josie === 0 &&
      (await rowsOn(T_LOST)) === 1,
    { read: read.err ?? read.rows[0], gone, addAfter: addAfter.err, josie },
  );
}

// --- The completion photo, as the phone writes it ---------------------------------------
const complete = (uid, ticket, url) =>
  run(
    uid,
    `UPDATE tickets SET status = 'done', actual_end = now(), block_reason = NULL, photo_evidence_url = $2
      WHERE id = $1 RETURNING 1`,
    [ticket, url],
  );
const setPhoto = (uid, ticket, url) =>
  run(uid, `UPDATE tickets SET photo_evidence_url = $2 WHERE id = $1 RETURNING 1`, [ticket, url]);
const photoOf = async (id) => {
  const r = await ownerTry(`SELECT photo_evidence_url FROM tickets WHERE id = $1`, [id]);
  return Array.isArray(r) ? (r[0]?.photo_evidence_url ?? null) : r;
};
const ageOf = async (ticket) => {
  const r = await ownerTry(
    `SELECT round(extract(epoch FROM now() - created_at) / 3600)::int AS h FROM ticket_photos
      WHERE ticket_id = $1 AND source = 'completion'`,
    [ticket],
  );
  return Array.isArray(r) ? (r[0]?.h ?? null) : r;
};
{
  const first = P(H1, T_C, "1764750000000");
  const w = await complete(MEM, T_C, signed(first));
  const [c] = await completionOf(T_C);
  check(
    "she completes with a photo exactly as the phone does: the task saves and the photo is listed",
    w.err === null &&
      w.rows.length === 1 &&
      c?.storage_path === first &&
      c.uploaded_by === MEM &&
      c.uploader_name === "Marites Santos" &&
      (await ageOf(T_C)) === 0,
    w.err ?? c,
  );
  const josie = await run(
    MEM2,
    `SELECT count(*)::int AS n FROM ticket_photos WHERE ticket_id = $1`,
    [T_C],
  );
  const ra = await run(RA, `SELECT count(*)::int AS n FROM ticket_photos WHERE ticket_id = $1`, [
    T_C,
  ]);
  check(
    "the house's managers see it; another member doesn't",
    ra.rows[0]?.n === 1 && josie.rows[0]?.n === 0,
    { ra: ra.rows[0], josie: josie.rows[0] },
  );

  await ownerTry(
    `UPDATE ticket_photos SET created_at = now() - interval '2 days' WHERE ticket_id = $1`,
    [T_C],
  );
  const second = P(H1, T_C, "sync-1764760000000-a1b2c3d");
  await complete(MEM, T_C, signed(second));
  const after = await completionOf(T_C);
  check(
    "a new photo replaces the listed one, and its week starts again",
    after.length === 1 && after[0].storage_path === second && (await ageOf(T_C)) === 0,
    after,
  );
  await ownerTry(
    `UPDATE ticket_photos SET created_at = now() - interval '1 day' WHERE ticket_id = $1`,
    [T_C],
  );
  await setPhoto(MEM, T_C, signed(second, "?token=another"));
  check(
    "the same file signed again changes nothing (its week doesn't restart)",
    (await ageOf(T_C)) === 24 && (await completionOf(T_C)).length === 1,
    await ageOf(T_C),
  );

  const five = [];
  for (const n of [1, 2, 3, 4, 5]) five.push((await add(MEM, T_C, P(H1, T_C, `x${n}`))).err);
  const sixth = await add(MAIN, T_C, P(H1, T_C, "x6"));
  check(
    "with the completion photo there, 5 more can still be added and a 6th can't",
    five.every((e) => e === null) && sixth.hint === "ticket_photos_limit",
    { five, sixth: sixth.err },
  );

  const cid = (
    await ownerTry(`SELECT id FROM ticket_photos WHERE ticket_id = $1 AND source = 'completion'`, [
      T_C,
    ])
  )[0]?.id;
  const raDel = await run(RA, `DELETE FROM ticket_photos WHERE id = $1 RETURNING 1`, [cid]);
  check(
    "a remote manager can't delete the completion photo (not hers); the task keeps it",
    raDel.rows.length === 0 && (await photoOf(T_C)) !== null,
    raDel.err,
  );
  const mainDel = await run(MAIN, `DELETE FROM ticket_photos WHERE id = $1 RETURNING 1`, [cid]);
  check(
    "the main manager deletes the completion photo: the task's photo_evidence_url is cleared",
    mainDel.rows.length === 1 &&
      (await photoOf(T_C)) === null &&
      (await completionOf(T_C)).length === 0,
    { err: mainDel.err, photo: await photoOf(T_C) },
  );
  await complete(MEM, T_C, signed(P(H1, T_C, "1764770000000")));
  const cid2 = (await completionOf(T_C)).length;
  const own = await run(
    MEM,
    `DELETE FROM ticket_photos WHERE ticket_id = $1 AND source = 'completion' RETURNING 1`,
    [T_C],
  );
  check(
    "she deletes her own completion photo: cleared too",
    cid2 === 1 && own.rows.length === 1 && (await photoOf(T_C)) === null,
    own.err,
  );

  const ignored = {
    garbage: "not a url",
    "another site": "https://images.unsplash.com/photo-1.jpg",
    "another household's folder": signed(P(H2, T_C, "1")),
    "the receipts folder": signed(`${H1}/receipts/${T_C}-1.jpg`),
    "a thumbnail": signed(`${H1}/tickets/${T_C}-1.thumb.jpg`),
    traversal: signed(`${H1}/tickets/../../${H2}/tickets/x.jpg`),
    "a file already added": signed(P(H1, T_C, "x1")),
  };
  const bad = [];
  for (const [label, url] of Object.entries(ignored)) {
    await complete(MEM, T_C, signed(P(H1, T_C, "good")));
    const r = await setPhoto(MEM, T_C, url);
    const listed = await completionOf(T_C);
    if (
      r.err !== null ||
      r.rows.length !== 1 ||
      listed.length !== 0 ||
      (await photoOf(T_C)) !== url
    ) {
      bad.push({ label, err: r.err, listed });
    }
  }
  check(
    `values that aren't a photo in this task's folder (${Object.keys(ignored).length}): the task saves them, nothing is listed`,
    bad.length === 0 &&
      (await count(
        `SELECT count(*) AS n FROM ticket_photos WHERE ticket_id = $1 AND storage_path = $2`,
        [T_C, P(H1, T_C, "x1")],
      )) === 1,
    bad,
  );

  await complete(MEM, T_C, signed(P(H1, T_C, "good-2")));
  const clr = await setPhoto(MAIN, T_C, null);
  check(
    "clearing the task's photo removes the completion row",
    clr.err === null && (await completionOf(T_C)).length === 0,
    clr.err,
  );

  // Whatever goes wrong inside the mirror, the phone's write goes through.
  const boom = await ownerTry(
    `ALTER TABLE ticket_photos ADD CONSTRAINT boom CHECK (storage_path NOT LIKE '%boom%') NOT VALID`,
  );
  const w2 = await complete(MEM, T_C, signed(P(H1, T_C, "boom")));
  check(
    "if listing the photo fails, the task is still completed with it (old apps keep working)",
    !boom?.error &&
      w2.err === null &&
      w2.rows.length === 1 &&
      (await photoOf(T_C))?.includes("boom") &&
      (await completionOf(T_C)).length === 0,
    { boom, err: w2.err },
  );
  await ownerTry(`ALTER TABLE ticket_photos DROP CONSTRAINT boom`);

  const guard = await setPhoto(MEM, T_MEM2, signed(P(H1, T_MEM2, "1")));
  const josieOwn = await complete(MEM2, T_MEM2, signed(P(H1, T_MEM2, "2")));
  const [jc] = await completionOf(T_MEM2);
  check(
    "the helper guard holds: she can't set a coworker's task photo; the coworker can, on her own",
    guard.err !== null &&
      josieOwn.err === null &&
      jc?.storage_path === P(H1, T_MEM2, "2") &&
      jc.uploaded_by === MEM2,
    { guard: guard.err, josie: josieOwn.err, jc },
  );

  const rosa = await complete(SHR, T_SHR, signed(P(H1, T_SHR, "1764780000000")));
  const [rc] = await completionOf(T_SHR);
  const rosaHome = await setPhoto(SHR, T_SHR, signed(P(H2, T_SHR, "1")));
  check(
    "a shared-in member completes in the task's house folder: listed; in her home folder: saved, not listed",
    rosa.err === null &&
      rc?.uploaded_by === SHR &&
      rosaHome.err === null &&
      (await completionOf(T_SHR)).length === 0,
    { rosa: rosa.err, rc, home: rosaHome.err },
  );

  const created = await run(
    MAIN,
    `INSERT INTO tickets (household_id, title, helper_id, photo_evidence_url) VALUES ($1, 'Bagong task', $2, $3) RETURNING id`,
    [H1, HP_MEM, signed(`${H1}/tickets/web-upload.jpg`)],
  );
  const [wc] = created.rows[0] ? await completionOf(created.rows[0].id) : [];
  check(
    "a task created with a photo (web) lists it, under the manager who made it",
    created.err === null && wc?.uploaded_by === MAIN && wc.uploader_name === "Ben Reyes",
    created.err ?? wc,
  );

  const before = await rowsOn(T_C);
  const delTask = await run(MAIN, `DELETE FROM tickets WHERE id = $1 RETURNING 1`, [T_C]);
  check(
    "deleting the task deletes its photo rows",
    before > 0 && delTask.rows.length === 1 && (await rowsOn(T_C)) === 0,
    { before, err: delTask.err },
  );
}

// --- Grants on the functions -----------------------------------------------------------
{
  const anonFn = await run("anon", `SELECT public.ticket_photos_check_add($1, $2)`, [
    T,
    P(H1, T, "z"),
  ]);
  const userPurge = await run(MEM, `SELECT public.release_expired_evidence()`);
  check(
    "anon can't call the add check; a signed-in user can't run the purge",
    /permission denied/.test(anonFn.err ?? "") && /permission denied/.test(userPurge.err ?? ""),
    { anon: anonFn.err, user: userPurge.err },
  );
  const direct = await run(MEM2, `SELECT public.ticket_photos_check_add($1, $2)`, [
    T,
    P(H1, T, "z"),
  ]);
  check(
    "calling the add check directly on a task she can't see is refused",
    /task you can see/.test(direct.err ?? ""),
    direct.err,
  );
}

// --- Re-applying ----------------------------------------------------------------------
{
  const snap = `SELECT coalesce(json_agg(json_build_object('id', id, 'p', storage_path, 'u', uploaded_by,
                 's', source, 'c', created_at) ORDER BY id), '[]')::text AS s FROM ticket_photos`;
  const before = await ownerTry(snap);
  await as(null);
  let err = null;
  try {
    await db.exec(readFileSync(MIGRATION, "utf8"));
  } catch (e) {
    err = e.message;
  }
  const after = await ownerTry(snap);
  const shape = await ownerTry(
    `SELECT (SELECT count(*) FROM pg_policies WHERE tablename = 'ticket_photos')::int AS policies,
            (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal
              AND tgname IN ('ticket_photos_stamp_insert', 'ticket_photos_clear_completion',
                             'tickets_zz_mirror_completion_photo'))::int AS triggers`,
  );
  check(
    "applying again with data in place changes no row and leaves 3 policies and 3 triggers",
    err === null &&
      Array.isArray(before) &&
      before[0].s === after[0]?.s &&
      shape[0]?.policies === 3 &&
      shape[0]?.triggers === 3,
    { err, shape },
  );
}

// --- The nightly purge ----------------------------------------------------------------
{
  // Only these files from here on (and the two backfilled ones).
  await owner(`DELETE FROM storage.objects WHERE name <> ALL ($1)`, [[B_OBJ_PATH, B_OLD_PATH]]);
  const thumb = (p) => p.replace(/\.jpg$/, ".thumb.jpg");
  const row = (ticket, path, age, source = "added") =>
    ownerTry(
      `INSERT INTO ticket_photos (ticket_id, storage_path, source, created_at) VALUES ($1, $2, $3, now() - $4::interval)`,
      [ticket, path, source, age],
    );
  const keepBoth = P(H1, T_P, "keep");
  const goThumb = P(H1, T_P, "go-thumb");
  const goPlain = P(H1, T_P, "go-plain");
  const rowOnlyOld = P(H1, T_P, "row-only-old");
  const rowOnlyNew = P(H1, T_P, "row-only-new");
  const repoint = P(H1, T_P, "repointed");
  const rowOldFileNew = P(H1, T_P, "row-old-file-new");
  const orphanOld = P(H1, T_P, "orphan-old");
  const orphanNew = P(H1, T_P, "orphan-new");
  const orphanThumb = thumb(P(H1, T_P, "orphan-thumb"));
  const compOld = P(H1, T_PC, "1764000000000");
  const compGone = P(H1, T_PCM, "1764000000001");
  const r8 = `${H1}/receipts/eight.jpg`;
  const r61 = `${H1}/receipts/sixty-one.jpg`;
  const qr = `payout/${MEM}/qr.png`;

  for (const [p, age] of [
    [keepBoth, "6 days 23 hours"],
    [thumb(keepBoth), "6 days 23 hours"],
    [goThumb, "7 days 1 hour"],
    [thumb(goThumb), "7 days 1 hour"],
    [goPlain, "7 days 1 hour"],
    [repoint, "8 days"],
    [rowOldFileNew, "1 hour"],
    [orphanOld, "7 days 1 hour"],
    [orphanNew, "6 days 23 hours"],
    [orphanThumb, "7 days 1 hour"],
    [compOld, "7 days 1 hour"],
    [thumb(compOld), "7 days 1 hour"],
    [r8, "8 days"],
    [r61, "61 days"],
    [qr, "400 days"],
  ]) {
    await file(p, age);
  }
  await file(`${H1}/tickets/${T_P}-elsewhere.jpg`, "400 days", "somewhere-else");
  await row(T_P, keepBoth, "6 days 23 hours");
  await row(T_P, goThumb, "7 days 1 hour");
  await row(T_P, goPlain, "7 days 1 hour");
  await row(T_P, rowOnlyOld, "7 days 1 hour");
  await row(T_P, rowOnlyNew, "6 days 23 hours");
  await row(T_P, repoint, "0 seconds");
  await row(T_P, rowOldFileNew, "7 days 1 hour");
  await owner(`UPDATE tickets SET photo_evidence_url = $2 WHERE id = $1`, [T_PC, signed(compOld)]);
  await owner(`UPDATE tickets SET photo_evidence_url = $2 WHERE id = $1`, [
    T_PCM,
    signed(compGone),
  ]);
  await ownerTry(
    `UPDATE ticket_photos SET created_at = now() - interval '7 days 1 hour' WHERE ticket_id = ANY ($1)`,
    [[T_PC, T_PCM]],
  );
  const rec = async (path) =>
    (
      await owner(
        `INSERT INTO grocery_receipts (household_id, storage_path, uploaded_by) VALUES ($1, $2, $3) RETURNING id`,
        [H1, path, MAIN],
      )
    )[0].id;
  const rec8 = await rec(r8);
  const rec61 = await rec(r61);

  await db.exec("RESET ROLE");
  await db.exec("SET ROLE service_role");
  let released = [];
  let err = null;
  try {
    released = (await q(`SELECT public.release_expired_evidence() AS r`))[0].r;
  } catch (e) {
    err = e.message;
  }
  await db.exec("RESET ROLE");
  const got = new Set(released);
  const expected = [
    goThumb,
    thumb(goThumb),
    goPlain,
    repoint,
    rowOldFileNew,
    orphanOld,
    orphanThumb,
    compOld,
    thumb(compOld),
    r61,
    B_OLD_PATH,
  ];
  const missing = expected.filter((p) => !got.has(p));
  const extra = released.filter((p) => !expected.includes(p));
  check(
    "purge (defaults): 7 days 1 hour goes, photo and thumbnail; 6 days 23 hours stays; receipts at 61 not 8; QR and other buckets never",
    err === null && missing.length === 0 && extra.length === 0,
    { err, missing, extra },
  );
  const has = async (p) =>
    (await count(`SELECT count(*) AS n FROM ticket_photos WHERE storage_path = $1`, [p])) === 1;
  const rowsState = {
    keep: await has(keepBoth),
    goThumb: await has(goThumb),
    goPlain: await has(goPlain),
    rowOnlyOld: await has(rowOnlyOld),
    rowOnlyNew: await has(rowOnlyNew),
    repoint: await has(repoint),
    rowOldFileNew: await has(rowOldFileNew),
    compOld: await has(compOld),
    compGone: await has(compGone),
    backfilledOld: await has(B_OLD_PATH),
    backfilled3days: await has(B_OBJ_PATH),
  };
  check(
    "purge: rows go with their files, and an old row whose file is already gone goes too; younger rows stay",
    rowsState.keep &&
      !rowsState.goThumb &&
      !rowsState.goPlain &&
      !rowsState.rowOnlyOld &&
      rowsState.rowOnlyNew &&
      !rowsState.repoint &&
      !rowsState.rowOldFileNew &&
      !rowsState.compOld &&
      !rowsState.compGone &&
      !rowsState.backfilledOld &&
      rowsState.backfilled3days,
    rowsState,
  );
  check(
    "purge: a row with no file is deleted but not returned (nothing to remove)",
    !got.has(rowOnlyOld) && !got.has(compGone),
    released.length,
  );
  check(
    "purge: the tasks whose completion photo went (file purged, or file already gone) lose photo_evidence_url",
    (await photoOf(T_PC)) === null &&
      (await photoOf(T_PCM)) === null &&
      (await photoOf(B_OLD)) === null,
    { pc: await photoOf(T_PC), pcm: await photoOf(T_PCM), old: await photoOf(B_OLD) },
  );
  check(
    "purge: a task with a 3-day-old photo keeps it",
    (await photoOf(B_OBJ)) !== null && (await photoOf(B_NOOBJ)) !== null,
  );
  const recs = await owner(`SELECT id FROM grocery_receipts WHERE id = ANY ($1)`, [[rec8, rec61]]);
  check(
    "purge: the 8-day receipt row stays, the 61-day one goes",
    recs.length === 1 && recs[0].id === rec8,
    recs,
  );

  // The Edge Function removes the files next; if that failed, the next run
  // returns them again. A file younger than 7 days whose (older) row already
  // went falls back to its own age and waits.
  const again = (await owner(`SELECT public.release_expired_evidence() AS r`))[0].r;
  const againSet = new Set(again);
  check(
    "purge: run again before the files are removed, the same files come back (except a 1-hour-old one whose row went)",
    expected.filter((p) => p !== rowOldFileNew).every((p) => againSet.has(p)) &&
      !againSet.has(rowOldFileNew) &&
      again.length === expected.length - 1,
    again.length,
  );
  await owner(`DELETE FROM storage.objects WHERE name = ANY ($1)`, [released]);
  const after = (await owner(`SELECT public.release_expired_evidence() AS r`))[0].r;
  check("purge: once removed, nothing is left to do", after.length === 0, after);
  const thirty = await ownerTry(
    `SELECT pg_get_function_arguments('public.release_expired_evidence(integer,integer,integer)'::regprocedure) AS a`,
  );
  check(
    "purge: task photos default to 7 days, receipts stay at 60",
    Array.isArray(thirty) &&
      /p_task_days integer DEFAULT 7\b/.test(thirty[0].a) &&
      /p_receipt_days integer DEFAULT 60\b/.test(thirty[0].a),
    thirty,
  );
}

await db.close();
console.log(failures === 0 ? `\nall ${checks} passed` : `\n${failures} of ${checks} failed`);
process.exitCode = failures === 0 ? 0 : 1;
