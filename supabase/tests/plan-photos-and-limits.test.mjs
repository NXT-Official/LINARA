// Runs add-plan-photos-and-limits.sql against a real Postgres (PGlite), on the
// task photo chain plus billing. Attacks the photo rules as each role, on Free,
// Pro, Premium, an overdue plan, after moving down and in a paused household:
// adding past the plan's number, forging the delete date, finishing a task as
// the installed app does, the nightly purge at each plan's boundary, the
// catalog, Premium's member limit, who keeps the old one, and add-on prices.
//
//   node supabase/tests/plan-photos-and-limits.test.mjs
//   MIGRATION=/path/to/empty-or-broken.sql node supabase/tests/plan-photos-and-limits.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/add-plan-photos-and-limits.sql`;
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
  ALTER TABLE payslips DROP COLUMN payout_reference_id;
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
                      ADD COLUMN routine_id TEXT,
                      ADD COLUMN cancelled_at TIMESTAMPTZ,
                      ADD COLUMN cancelled_by UUID,
                      ADD COLUMN cancelled_by_name TEXT,
                      ALTER COLUMN helper_id DROP NOT NULL;
  ALTER TABLE quick_utos ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN ack_state TEXT NOT NULL DEFAULT 'sent';
  ALTER TABLE appointments ADD COLUMN scheduled_time TIMESTAMPTZ NOT NULL DEFAULT now();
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
for (const file of [
  "add-direct-gcash-pay.sql",
  "restrict-create-household.sql",
  "add-pay-hr-switch.sql",
  "add-billing.sql",
  "add-billing-idempotency.sql",
  "add-teams-plan-guard.sql",
  "add-billing-plan-changes.sql",
  "add-billing-pause.sql",
  "add-billing-renewal-and-trials.sql",
  "set-marketing-prices.sql",
  "add-task-photos.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}
console.log("chain applied");

// --- People and tasks ------------------------------------------------------------
const H1 = "10000000-0000-0000-0000-000000000001"; // the Reyes house
const H2 = "10000000-0000-0000-0000-000000000002"; // the Cruz house
const MAIN = "00000000-0000-0000-0000-00000000000a";
const CO = "00000000-0000-0000-0000-00000000000b";
const RA = "00000000-0000-0000-0000-00000000000c"; // remote manager, H1
const MEM = "00000000-0000-0000-0000-00000000000d"; // Marites, the tasks are hers
const M2 = "00000000-0000-0000-0000-000000000010"; // Carlo, primary manager of H2
const HP_MEM = "20000000-0000-0000-0000-000000000001";
const tk = (n) => `30000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const T = tk(1);
const T2 = tk(2);
const T_OLD = tk(3);
const T_OTHER = tk(4);
const P = (hh, tid, name) => `${hh}/tickets/${tid}-${name}.jpg`;
const signed = (path) =>
  `https://proj.supabase.co/storage/v1/object/sign/household-evidence/${path}?token=a.b.c`;

await ownerExec(`
  INSERT INTO auth.users VALUES ('${MAIN}'), ('${CO}'), ('${RA}'), ('${MEM}'), ('${M2}');
  INSERT INTO households (id, name) VALUES ('${H1}', 'Reyes'), ('${H2}', 'Cruz');
  INSERT INTO user_profiles VALUES
    ('${MAIN}', '${H1}', 'Ben Reyes', 'primary_manager', now()),
    ('${CO}', '${H1}', 'Ana Reyes', 'co_manager', now()),
    ('${RA}', '${H1}', 'Lito Reyes', 'remote_admin', now()),
    ('${MEM}', '${H1}', 'Marites Santos', 'helper', now()),
    ('${M2}', '${H2}', 'Carlo Cruz', 'primary_manager', now());
  ALTER TABLE household_managers DISABLE TRIGGER USER;
  INSERT INTO household_managers (household_id, user_id, role) VALUES
    ('${H1}', '${MAIN}', 'primary_manager'), ('${H1}', '${CO}', 'co_manager'),
    ('${H1}', '${RA}', 'remote_admin'), ('${H2}', '${M2}', 'primary_manager')
    ON CONFLICT DO NOTHING;
  ALTER TABLE household_managers ENABLE TRIGGER USER;
  INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status)
    VALUES ('${HP_MEM}', '${MEM}', '${H1}', 'Marites', 'Yaya', 8000, 'semi_monthly', 'ACTIVE');
  INSERT INTO tickets (id, household_id, title, helper_id, status) VALUES
    ('${T}', '${H1}', 'Laba', '${HP_MEM}', 'in_progress'),
    ('${T2}', '${H1}', 'Luto', '${HP_MEM}', 'in_progress'),
    ('${T_OLD}', '${H1}', 'Dati', '${HP_MEM}', 'in_progress');
  INSERT INTO tickets (id, household_id, title) VALUES ('${T_OTHER}', '${H2}', 'Cruz task');
`);

// A photo from before this file, and someone already on Premium.
const OLD_PREMIUM = (await owner("SELECT billing_current_version('premium') AS v"))[0].v;
const PRO = (await owner("SELECT billing_current_version('normal') AS v"))[0].v;
await owner(
  "INSERT INTO ticket_photos (ticket_id, storage_path, uploader_name, created_at) VALUES ($1, $2, 'x', now() - interval '3 days')",
  [T_OLD, P(H1, T_OLD, "before")],
);
const setPlan = async (uid, version, ends = "now() + interval '20 days'") => {
  await owner("DELETE FROM billing_subscriptions WHERE manager_id = $1", [uid]);
  if (version)
    await owner(
      `INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, status, current_period_start, current_period_end)
       VALUES ($1, $2, 'monthly', 'active', now() - interval '400 days', ${ends})`,
      [uid, version],
    );
};
await setPlan(M2, OLD_PREMIUM);

await as(null);
await db.exec(readFileSync(MIGRATION, "utf8"));
const versionsAfterOne = Number(
  (await owner("SELECT count(*) AS n FROM billing_plan_versions"))[0].n,
);
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log("migration applied twice (" + MIGRATION + ")");

let seq = 0;
const add = (uid, ticket = T, extra = {}) => {
  const cols = { ticket_id: ticket, storage_path: P(H1, ticket, "n" + ++seq), ...extra };
  const keys = Object.keys(cols);
  return run(
    uid,
    `INSERT INTO ticket_photos (${keys}) VALUES (${keys.map((_, i) => "$" + (i + 1))}) RETURNING id`,
    Object.values(cols),
  );
};
const rule = async (uid, ticket = T) =>
  (await run(uid, "SELECT ticket_photo_rule($1) AS r", [ticket])).rows[0]?.r ?? null;
const clear = () => owner("DELETE FROM ticket_photos WHERE ticket_id IN ($1, $2)", [T, T2]);
const fill = async (uid, n, ticket = T) => {
  let ok = 0;
  let last = null;
  for (let i = 0; i < n; i++) {
    last = await add(uid, ticket);
    if (!last.err) ok++;
  }
  return { ok, last };
};
const daysKept = async (ticket) =>
  (
    await ownerTry(
      "SELECT round(extract(epoch FROM expires_at - created_at) / 86400)::int AS d FROM ticket_photos WHERE ticket_id = $1 ORDER BY created_at DESC LIMIT 1",
      [ticket],
    )
  )[0]?.d;
const PREMIUM = (await owner("SELECT billing_current_version('premium') AS v"))[0].v;

// --- Free ------------------------------------------------------------------------
await setPlan(MAIN, null);
for (const [who, uid] of [
  ["main", MAIN],
  ["co", CO],
  ["remote", RA],
  ["member", MEM],
]) {
  const r = await add(uid);
  check(`free: a ${who} can't add a photo`, r.hint === "ticket_photos_plan", r);
}
check(
  "free: the rule says none, to manager and member",
  (await rule(MAIN))?.perTask === 0 && (await rule(MEM))?.perTask === 0,
);
check(
  "free: a photo from before is still readable",
  (await run(MEM, "SELECT id FROM ticket_photos WHERE ticket_id = $1", [T_OLD])).rows.length === 1,
);

const finish = (uid, ticket, url) =>
  run(
    uid,
    "UPDATE tickets SET status = 'done', actual_end = now(), photo_evidence_url = $2 WHERE id = $1 RETURNING status, photo_evidence_url",
    [ticket, url],
  );
{
  const r = await finish(MEM, T, signed(P(H1, T, "1764")));
  const rows = await owner("SELECT count(*)::int AS n FROM ticket_photos WHERE ticket_id = $1", [
    T,
  ]);
  check(
    "free: the installed app still finishes a task, without the photo",
    !r.err &&
      r.rows[0]?.status === "done" &&
      r.rows[0].photo_evidence_url === null &&
      rows[0].n === 0,
    { r, rows },
  );
  const receipt = signed(H1 + "/receipts/r-1.jpg");
  const g = await finish(MEM, T2, receipt);
  check(
    "free: a receipt reference is left alone",
    !g.err && g.rows[0]?.photo_evidence_url === receipt,
    g,
  );
  await owner(
    "UPDATE tickets SET status = 'in_progress', photo_evidence_url = NULL WHERE id IN ($1, $2)",
    [T, T2],
  );
}

// --- Pro -------------------------------------------------------------------------
await setPlan(MAIN, PRO);
{
  const { ok, last } = await fill(MEM, 6);
  check(
    "pro: 5 photos, the 6th is refused with the number",
    ok === 5 && last.hint === "ticket_photos_limit" && /at most 5/.test(last.err),
    { ok, last },
  );
  check("pro: kept 7 days", (await daysKept(T)) === 7, await daysKept(T));
  const forged = await add(MAIN, T2, { expires_at: "2099-01-01", created_at: "2099-01-01" });
  check("pro: a forged delete date is replaced", !forged.err && (await daysKept(T2)) === 7, {
    forged,
    d: await daysKept(T2),
  });
  const upd = await run(
    MAIN,
    "UPDATE ticket_photos SET expires_at = '2099-01-01' WHERE ticket_id = $1 RETURNING id",
    [T2],
  );
  check("pro: nobody can move a delete date", upd.code === "42501", upd);
  const f = await finish(MEM, T2, signed(P(H1, T2, "done")));
  const c = await owner(
    "SELECT count(*)::int AS n FROM ticket_photos WHERE ticket_id = $1 AND source = 'completion'",
    [T2],
  );
  check(
    "pro: finishing with a photo attaches it",
    !f.err && f.rows[0].photo_evidence_url !== null && c[0].n === 1,
    { f, c },
  );
}

// --- Moving down keeps what's there ----------------------------------------------
await clear();
await owner(
  "UPDATE tickets SET status = 'in_progress', photo_evidence_url = NULL WHERE id IN ($1, $2)",
  [T, T2],
);
await setPlan(MAIN, PREMIUM);
{
  const { ok, last } = await fill(MAIN, 16);
  check(
    "premium: 15 photos, the 16th is refused with the number",
    ok === 15 && last.hint === "ticket_photos_limit" && /at most 15/.test(last.err),
    { ok, last },
  );
  check("premium: kept 30 days", (await daysKept(T)) === 30, await daysKept(T));
  const f = await finish(MEM, T2, signed(P(H1, T2, "done1")));
  check(
    "premium: the finished-work photo is kept 30 days too",
    !f.err && (await daysKept(T2)) === 30,
    { f, d: await daysKept(T2) },
  );

  await setPlan(MAIN, null);
  const mine = (
    await run(
      MAIN,
      "SELECT id, expires_at - created_at > interval '29 days' AS long FROM ticket_photos WHERE ticket_id = $1",
      [T],
    )
  ).rows;
  check(
    "moved down to Free: all 15 still there, still 30 days",
    mine.length === 15 && mine.every((r) => r.long),
    mine.length,
  );
  check(
    "moved down to Free: no more can be added",
    (await add(MAIN)).hint === "ticket_photos_plan",
  );
  const again = await run(
    MEM,
    "UPDATE tickets SET status = 'done' WHERE id = $1 RETURNING photo_evidence_url",
    [T2],
  );
  check(
    "moved down to Free: a photo already on a task survives other edits",
    !again.err && again.rows[0]?.photo_evidence_url !== null,
    again,
  );
  const del = await run(MAIN, "DELETE FROM ticket_photos WHERE id = $1 RETURNING id", [
    mine[0]?.id,
  ]);
  check("moved down to Free: she can still delete one", del.rows.length === 1, del);
}

// --- Overdue, and grace -----------------------------------------------------------
await setPlan(MAIN, PREMIUM, "now() - interval '2 days'");
check("2 days late: still Premium's photos", (await rule(MAIN))?.perTask === 15, await rule(MAIN));
await setPlan(MAIN, PREMIUM, "now() - interval '8 days'");
check(
  "past the grace days: none, like Free",
  (await rule(MAIN))?.perTask === 0 && (await add(MAIN)).hint === "ticket_photos_plan",
);

// --- It's the owner's plan, and only people on the task may ask ---------------------
await setPlan(MAIN, PRO);
await owner(
  "INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, current_period_end) VALUES ($1, $2, 'monthly', now() + interval '9 days')",
  [CO, PREMIUM],
);
check(
  "a co-manager's own Premium doesn't raise this household's number",
  (await rule(CO))?.perTask === 5,
  await rule(CO),
);
check("another household's manager can't ask about a task", (await rule(M2, T)) === null);
check(
  "signed out, nobody can ask",
  (await run("anon", "SELECT ticket_photo_rule($1)", [T])).code === "42501",
);
for (const sql of [
  "SELECT * FROM billing_photo_rules",
  "UPDATE billing_photo_rules SET per_task = 50",
  `SELECT billing_household_photos('${H2}')`,
  `SELECT billing_plan_photos('${PRO}')`,
])
  check("closed to a signed-in user: " + sql.slice(0, 45), (await run(MAIN, sql)).code === "42501");

// --- A paused household -------------------------------------------------------------
{
  const H3 = "10000000-0000-0000-0000-000000000003";
  const T3 = tk(9);
  await setPlan(MAIN, PRO);
  await ownerExec(`ALTER TABLE household_managers DISABLE TRIGGER USER;
    INSERT INTO households (id, name) VALUES ('${H3}', 'Beach');
    INSERT INTO household_managers (household_id, user_id, role, added_at) VALUES ('${H3}', '${MAIN}', 'primary_manager', now() + interval '1 day');
    ALTER TABLE household_managers ENABLE TRIGGER USER;
    ALTER TABLE tickets DISABLE TRIGGER USER;
    INSERT INTO tickets (id, household_id, title) VALUES ('${T3}', '${H3}', 'Beach task');
    ALTER TABLE tickets ENABLE TRIGGER USER;
    UPDATE user_profiles SET household_id = '${H3}' WHERE id = '${MAIN}';`);
  const r = await run(MAIN, "INSERT INTO ticket_photos (ticket_id, storage_path) VALUES ($1, $2)", [
    T3,
    P(H3, T3, "a"),
  ]);
  check("a paused household adds none, even on Pro", /paused/.test(r.err ?? ""), r);
  await ownerExec(`UPDATE user_profiles SET household_id = '${H1}' WHERE id = '${MAIN}'`);
}

// --- The nightly purge -------------------------------------------------------------
{
  await clear();
  const put = async (name, age, keep) => {
    const path = P(H1, T, name);
    for (const f of [path, path.replace(".jpg", ".thumb.jpg")])
      await owner(
        "INSERT INTO storage.objects (bucket_id, name, created_at) VALUES ('household-evidence', $1, now() - $2::interval)",
        [f, age],
      );
    if (keep) {
      await setPlan(MAIN, keep);
      await owner(
        "INSERT INTO ticket_photos (ticket_id, storage_path, created_at) VALUES ($1, $2, now() - $3::interval)",
        [T, path, age],
      );
    }
    return path;
  };
  const gone = [
    await put("pro-over", "7 days 1 minute", PRO),
    await put("prem-over", "30 days 1 minute", PREMIUM),
    await put("norow-over", "7 days 1 minute"),
  ];
  const kept = [
    await put("pro-under", "6 days 23 hours", PRO),
    await put("prem-8", "8 days", PREMIUM),
    await put("prem-under", "29 days 23 hours", PREMIUM),
    await put("norow-under", "6 days 23 hours"),
  ];
  await owner(
    "INSERT INTO storage.objects (bucket_id, name, created_at) VALUES ('household-evidence', $1, now() - interval '59 days'), ('household-evidence', $2, now() - interval '61 days'), ('household-evidence', $3, now() - interval '900 days')",
    [H1 + "/receipts/keep.jpg", H1 + "/receipts/go.jpg", "payout/" + MEM + "/qr.jpg"],
  );
  // The purge runs after she moved down: Premium's photos keep their own date.
  await setPlan(MAIN, null);
  const out = (await owner("SELECT release_expired_evidence() AS p"))[0].p;
  const want = [
    ...gone.flatMap((p) => [p, p.replace(".jpg", ".thumb.jpg")]),
    H1 + "/receipts/go.jpg",
  ];
  check(
    "purge: exactly what's due on each plan, with thumbnails",
    JSON.stringify([...out].sort()) === JSON.stringify(want.sort()),
    out,
  );
  const left = (
    await owner("SELECT storage_path FROM ticket_photos WHERE ticket_id = $1 ORDER BY 1", [T])
  ).map((r) => r.storage_path);
  check(
    "purge: the kept photos are still listed, the others not",
    kept.slice(0, 3).every((p) => left.includes(p)) && left.length === 3,
    left,
  );
  const old = await owner(
    "SELECT round(extract(epoch FROM expires_at - created_at) / 86400)::int AS d FROM ticket_photos WHERE ticket_id = $1",
    [T_OLD],
  );
  check("a photo from before this file keeps its 7 days", old[0]?.d === 7, old);
}

// --- Catalog, members, add-ons -------------------------------------------------------
{
  const cat = (await run("anon", "SELECT billing_catalog() AS c")).rows[0]?.c;
  const by = Object.fromEntries((cat?.plans ?? []).map((p) => [p.id, p]));
  check(
    "catalog: each plan's photos",
    JSON.stringify(
      ["free", "normal", "premium"].map((k) => [by[k]?.photos?.perTask, by[k]?.photos?.keepDays]),
    ) === "[[0,7],[5,7],[15,30]]",
    by,
  );
  check(
    "catalog: members 1, 3 and 12",
    JSON.stringify(["free", "normal", "premium"].map((k) => by[k]?.limits.kasambahay)) ===
      "[1,3,12]",
  );
  check(
    "catalog: Premium's price and other limits didn't move",
    by.premium?.prices.monthly === 34900 &&
      by.premium.prices.annual === 249900 &&
      by.premium.limits.households === 3 &&
      by.premium.limits.co_managers === 3,
    by.premium,
  );
  check(
    "catalog: add-ons at 49 and 149",
    JSON.stringify(cat.addons.map((a) => [a.id, a.monthlyPrice])) ===
      JSON.stringify([
        ["extra_household", 14900],
        ["extra_kasambahay", 4900],
      ]),
    cat.addons,
  );
  check(
    "running it twice makes one new version",
    Number((await owner("SELECT count(*) AS n FROM billing_plan_versions"))[0].n) ===
      versionsAfterOne,
  );
  const m2 = (
    await owner("SELECT billing_limits(billing_subscription_json($1)) -> 'kasambahay' AS k", [M2])
  )[0].k;
  check("someone already on Premium keeps unlimited members", m2 === null, m2);

  await setPlan(MAIN, PREMIUM);
  let added = 0;
  let refused = null;
  for (let i = 0; i < 12; i++) {
    const r = await ownerTry(
      "INSERT INTO helper_profiles (household_id, name, station, monthly_rate, payday_interval, status) VALUES ($1, $2, 'Yaya', 8000, 'semi_monthly', 'ACTIVE') RETURNING id",
      [H1, "M" + i],
    );
    if (Array.isArray(r)) added++;
    else refused = r.error;
  }
  check(
    "premium: the 13th member is refused (1 was there, 11 more fit)",
    added === 11 && /12/.test(refused ?? ""),
    { added, refused },
  );
  await owner(
    'UPDATE billing_subscriptions SET addons = \'[{"addonId":"extra_kasambahay","quantity":1}]\' WHERE manager_id = $1',
    [MAIN],
  );
  const more = await ownerTry(
    "INSERT INTO helper_profiles (household_id, name, station, monthly_rate, payday_interval, status) VALUES ($1, 'M13', 'Yaya', 8000, 'semi_monthly', 'ACTIVE') RETURNING id",
    [H1],
  );
  check("premium: an extra member add-on makes room for the 13th", Array.isArray(more), more);
  const price = (
    await owner(
      'SELECT billing_price($1, \'annual\', \'[{"addonId":"extra_household","quantity":1}]\') AS p',
      [PREMIUM],
    )
  )[0].p;
  check(
    "a yearly Premium with an extra household is 2,499 + 12 x 149",
    Number(price) === 249900 + 12 * 14900,
    price,
  );
  await owner("UPDATE billing_addons SET monthly_price = 12000 WHERE id = 'extra_household'");
  await as(null);
  await db.exec(readFileSync(MIGRATION, "utf8"));
  check(
    "a price marketing set in the console survives a re-run",
    Number(
      (await owner("SELECT monthly_price AS p FROM billing_addons WHERE id = 'extra_household'"))[0]
        .p,
    ) === 12000,
  );
}

console.log(`\n${checks - failures}/${checks} passed`);
process.exit(failures ? 1 : 0);
