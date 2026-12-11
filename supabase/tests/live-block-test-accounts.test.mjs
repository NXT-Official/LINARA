// Runs live-block-test-accounts.sql against a real Postgres (PGlite): test
// accounts already there are banned and signed out, new ones are refused,
// real accounts are untouched, and the file won't run on development.
//
//   node supabase/tests/live-block-test-accounts.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/live-block-test-accounts.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = readFileSync(
  process.env.MIGRATION ?? `${REPO}/live-block-test-accounts.sql`,
  "utf8",
);
const DEV_FILE = readFileSync(`${REPO}/dev-auto-confirm-test-emails.sql`, "utf8");
let failures = 0;
const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` -> ${JSON.stringify(detail)}`}`);
};
const BAN = "2999-12-31T00:00:00.000Z";

// Just enough of Supabase Auth.
const fresh = async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email TEXT,
      phone TEXT,
      email_confirmed_at TIMESTAMPTZ,
      invited_at TIMESTAMPTZ,
      banned_until TIMESTAMPTZ,
      last_sign_in_at TIMESTAMPTZ
    );
    CREATE TABLE auth.sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
    );
    CREATE TABLE auth.refresh_tokens (
      id BIGSERIAL PRIMARY KEY,
      session_id UUID REFERENCES auth.sessions(id) ON DELETE CASCADE,
      token TEXT
    );
    CREATE TABLE public.app_switches (
      key TEXT PRIMARY KEY, enabled BOOLEAN NOT NULL, note TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE public.app_switches ENABLE ROW LEVEL SECURITY;
    CREATE ROLE supabase_auth_admin;
    GRANT USAGE ON SCHEMA auth TO supabase_auth_admin;
    GRANT ALL ON ALL TABLES IN SCHEMA auth TO supabase_auth_admin;
    REVOKE ALL ON SCHEMA public FROM PUBLIC;
  `);
  return db;
};
const asAuth = async (db, sql, params = []) => {
  await db.exec("SET ROLE supabase_auth_admin");
  try {
    return { rows: (await db.query(sql, params)).rows };
  } catch (e) {
    return { error: e.message };
  } finally {
    await db.exec("RESET ROLE");
  }
};
const iso = (v) => (v ? new Date(v).toISOString() : null);

// ---- Live: accounts already there, then the file.
let db = await fresh();
const seed = async (email) => {
  const [u] = (await db.query("INSERT INTO auth.users (email) VALUES ($1) RETURNING id", [email]))
    .rows;
  const [s] = (
    await db.query("INSERT INTO auth.sessions (user_id) VALUES ($1) RETURNING id", [u.id])
  ).rows;
  await db.query("INSERT INTO auth.refresh_tokens (session_id, token) VALUES ($1, 'r')", [s.id]);
  return u.id;
};
const qaOwner = await seed("qa.owner@linara.test");
const qaHelper = await seed("helper.test2@gmail.com");
const tester = await seed("TESTER@gmail.com");
const real = await seed("maria.santos@gmail.com");
const latest = await seed("latest.news@gmail.com");
const contest = await seed("contest@yahoo.com");

await db.exec(MIGRATION);

const user = async (id) =>
  (await db.query("SELECT email, banned_until FROM auth.users WHERE id = $1", [id])).rows[0];
const sessions = async (id) =>
  (await db.query("SELECT count(*)::int AS n FROM auth.sessions WHERE user_id = $1", [id])).rows[0]
    .n;

for (const [id, label] of [
  [qaOwner, "qa.owner@linara.test"],
  [qaHelper, "helper.test2@gmail.com"],
  [tester, "TESTER@gmail.com"],
]) {
  const u = await user(id);
  check(`existing ${label} is banned`, iso(u.banned_until) === BAN, u);
  check(`existing ${label} is signed out`, (await sessions(id)) === 0, await sessions(id));
}
const tokens = (await db.query("SELECT count(*)::int AS n FROM auth.refresh_tokens")).rows[0].n;
check("their refresh tokens are gone, real ones stay", tokens === 3, tokens);
for (const [id, label] of [
  [real, "maria.santos@gmail.com"],
  [latest, "latest.news@gmail.com"],
  [contest, "contest@yahoo.com"],
]) {
  const u = await user(id);
  check(`real ${label} is not banned`, u.banned_until === null, u);
  check(`real ${label} keeps its session`, (await sessions(id)) === 1, await sessions(id));
}

// New sign-ups, as Supabase Auth makes them.
for (const email of ["new.test@gmail.com", "aira+test@gmail.com", "x@linara.test"]) {
  const r = await asAuth(db, "INSERT INTO auth.users (email) VALUES ($1)", [email]);
  check(`sign-up ${email} is refused`, /Test accounts can't be used/.test(r.error ?? ""), r);
}
let r = await asAuth(
  db,
  "INSERT INTO auth.users (email, invited_at) VALUES ('invited.test@gmail.com', now())",
);
check("invite of a test email is refused", /Test accounts/.test(r.error ?? ""), r);
r = await asAuth(
  db,
  "INSERT INTO auth.users (email) VALUES ('juan.cruz@gmail.com') RETURNING banned_until",
);
check("real sign-up goes through, not banned", r.rows?.[0]?.banned_until === null, r);
r = await asAuth(db, "INSERT INTO auth.users (phone) VALUES ('+639170000000')");
check("phone-only sign-up goes through", !r.error, r);

// Changing email.
r = await asAuth(db, "UPDATE auth.users SET email = 'maria.test@gmail.com' WHERE id = $1", [real]);
check("real account can't change to a test email", /Test accounts/.test(r.error ?? ""), r);
r = await asAuth(db, "UPDATE auth.users SET email = 'maria.s@gmail.com' WHERE id = $1", [real]);
check("real account can change to another real email", !r.error, r);

// Lifting the ban doesn't stick.
r = await asAuth(db, "UPDATE auth.users SET banned_until = NULL WHERE id = $1", [qaOwner]);
check(
  "unban of a test account is undone",
  !r.error && iso((await user(qaOwner)).banned_until) === BAN,
  [r, await user(qaOwner)],
);
r = await asAuth(db, "UPDATE auth.users SET last_sign_in_at = now() WHERE id = $1", [real]);
check("normal writes to real accounts still work", !r.error, r);

// Running it twice.
await db.exec(MIGRATION);
const trg = (
  await db.query(
    "SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = 'auth.users'::regclass AND NOT tgisinternal",
  )
).rows[0].n;
check("second run: one trigger", trg === 1, trg);
check(
  "second run: real account still not banned",
  (await user(contest)).banned_until === null,
  await user(contest),
);

// Switch off: new test sign-ups allowed again, nothing else changes.
await db.query("UPDATE public.app_switches SET enabled = false WHERE key = 'block_test_accounts'");
r = await asAuth(db, "INSERT INTO auth.users (email) VALUES ('later.test@gmail.com')");
check("switch off: test sign-up allowed", !r.error, r);

// The trigger function can't be called by others.
const can = (
  await db.query(
    "SELECT has_function_privilege('supabase_auth_admin', 'public.block_test_account()', 'EXECUTE') AS can",
  )
).rows[0].can;
check("trigger function is not callable by other roles", can === false, can);
await db.close();

// ---- Development: the file refuses and changes nothing.
db = await fresh();
await db.exec(DEV_FILE);
await db.query(
  "UPDATE public.app_switches SET enabled = true WHERE key = 'auto_confirm_test_emails'",
);
const devTest = (
  await db.query("INSERT INTO auth.users (email) VALUES ('dev.test@gmail.com') RETURNING id")
).rows[0].id;
let refused = null;
try {
  await db.exec(MIGRATION);
} catch (e) {
  refused = e.message;
}
check("refuses to run on development", /development database/.test(refused ?? ""), refused);
const devUser = (await db.query("SELECT banned_until FROM auth.users WHERE id = $1", [devTest]))
  .rows[0];
check("development test account is not banned", devUser.banned_until === null, devUser);
const blockRow = (
  await db.query("SELECT 1 FROM public.app_switches WHERE key = 'block_test_accounts'")
).rows;
check("development gets no block switch", blockRow.length === 0, blockRow);
await db.close();

// ---- Live where the dev file was run by mistake (switch off): it is removed.
db = await fresh();
await db.exec(DEV_FILE);
await db.exec(MIGRATION);
const left = (
  await db.query(
    "SELECT (SELECT count(*)::int FROM pg_trigger WHERE tgname = 'auth_users_auto_confirm_test_email') AS trg, (SELECT count(*)::int FROM public.app_switches WHERE key = 'auto_confirm_test_emails') AS sw",
  )
).rows[0];
check("mistaken dev file on live is removed", left.trg === 0 && left.sw === 0, left);
r = await asAuth(db, "INSERT INTO auth.users (email) VALUES ('sneaky.test@gmail.com')");
check("and test sign-ups are refused there", /Test accounts/.test(r.error ?? ""), r);
let devAgain = null;
try {
  await db.exec(DEV_FILE);
} catch (e) {
  devAgain = e.message;
}
check(
  "the dev file now refuses to run there",
  /development database only/.test(devAgain ?? ""),
  devAgain,
);
await db.close();

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
