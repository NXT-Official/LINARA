// Runs dev-auto-confirm-test-emails.sql against a real Postgres (PGlite):
// with the switch on, a sign-up whose email contains "test" is stored
// confirmed; real addresses, invites and switch-off sign-ups are not.
//
//   node supabase/tests/dev-auto-confirm-test-emails.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/dev-auto-confirm-test-emails.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = readFileSync(
  process.env.MIGRATION ?? `${REPO}/dev-auto-confirm-test-emails.sql`,
  "utf8",
);
const db = new PGlite();
let failures = 0;
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` -> ${JSON.stringify(detail)}`}`);
};

// Just enough of Supabase: auth.users as Auth writes it (confirmed_at is
// generated), the switch table, and Auth's own role, which can't read public.
await db.exec(`
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT,
    phone TEXT,
    email_confirmed_at TIMESTAMPTZ,
    phone_confirmed_at TIMESTAMPTZ,
    invited_at TIMESTAMPTZ,
    confirmed_at TIMESTAMPTZ GENERATED ALWAYS AS (LEAST(email_confirmed_at, phone_confirmed_at)) STORED
  );
  CREATE TABLE public.app_switches (
    key TEXT PRIMARY KEY, enabled BOOLEAN NOT NULL, note TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE public.app_switches ENABLE ROW LEVEL SECURITY;
  INSERT INTO public.app_switches (key, enabled) VALUES ('billing_checkout', false);
  CREATE ROLE supabase_auth_admin;
  GRANT USAGE ON SCHEMA auth TO supabase_auth_admin;
  GRANT ALL ON auth.users TO supabase_auth_admin;
  REVOKE ALL ON SCHEMA public FROM PUBLIC;
`);

await db.exec(MIGRATION);

// Sign up as Supabase Auth does: its own role, an INSERT, then a reload.
const signUp = async (email, extra = "") => {
  await db.exec("SET ROLE supabase_auth_admin");
  try {
    const [row] = await q(
      `INSERT INTO auth.users (email${extra ? ", invited_at" : ""})
       VALUES ($1${extra ? ", now()" : ""})
       RETURNING email_confirmed_at IS NOT NULL AS email_ok, confirmed_at IS NOT NULL AS confirmed`,
      [email],
    );
    return row;
  } finally {
    await db.exec("RESET ROLE");
  }
};
const setSwitch = (on) =>
  q("UPDATE public.app_switches SET enabled = $1 WHERE key = 'auto_confirm_test_emails'", [on]);

// 1. The file adds the switch, off.
const sw = await q(
  "SELECT enabled FROM public.app_switches WHERE key = 'auto_confirm_test_emails'",
);
check("switch row exists and starts off", sw.length === 1 && sw[0].enabled === false, sw);

// 2. Switch off: nothing is confirmed, test or not.
let r = await signUp("qa.test1@gmail.com");
check("switch off: test email stays unconfirmed", r.email_ok === false && r.confirmed === false, r);

// 3. Switch on.
await setSwitch(true);
for (const email of [
  "qa.test2@gmail.com",
  "aira+test@gmail.com",
  "owner@linara.test",
  "TESTER@Example.com",
  "manager.TeSt@yahoo.com",
]) {
  r = await signUp(email);
  check(`switch on: ${email} is confirmed at sign-up`, r.email_ok && r.confirmed, r);
}
for (const email of [
  "maria.santos@gmail.com",
  "aira+linara-audit1@gmail.com",
  "t.e.s.t@gmail.com",
  "latest.news@gmail.com",
  "qatest@gmail.com",
  "contest@yahoo.com",
]) {
  r = await signUp(email);
  check(`switch on: real address ${email} still needs the link`, r.email_ok === false, r);
}

// 4. Invites keep their own email.
r = await signUp("invited.test@gmail.com", "invite");
check("switch on: an invited test address is not confirmed", r.email_ok === false, r);

// 5. Phone-only and empty emails don't break the insert.
await db.exec("SET ROLE supabase_auth_admin");
let phoneOk = true;
try {
  await q("INSERT INTO auth.users (phone) VALUES ('+639170000000')");
} catch (e) {
  phoneOk = e.message;
}
await db.exec("RESET ROLE");
check("phone-only sign-up still inserts", phoneOk === true, phoneOk);

// 6. An already confirmed row keeps its own time.
await db.exec("SET ROLE supabase_auth_admin");
const [keep] = await q(
  "INSERT INTO auth.users (email, email_confirmed_at) VALUES ('x.test@gmail.com', '2026-01-01T00:00:00Z') RETURNING email_confirmed_at",
);
await db.exec("RESET ROLE");
check(
  "already confirmed keeps its time",
  new Date(keep.email_confirmed_at).toISOString() === "2026-01-01T00:00:00.000Z",
  keep,
);

// 7. Updates are not touched (email change on a real account).
const [real] = await q("SELECT id FROM auth.users WHERE email = 'maria.santos@gmail.com'");
await q("UPDATE auth.users SET email = 'maria.test@gmail.com' WHERE id = $1", [real.id]);
const [after] = await q("SELECT email_confirmed_at FROM auth.users WHERE id = $1", [real.id]);
check(
  "changing an email to a test one does not confirm it",
  after.email_confirmed_at === null,
  after,
);

// 8. Switch off again: back to normal.
await setSwitch(false);
r = await signUp("qa.test3@gmail.com");
check("switch off again: test email needs the link", r.email_ok === false, r);

// 9. Running the file twice keeps the switch as it was and one trigger.
await setSwitch(true);
await db.exec(MIGRATION);
const sw2 = await q(
  "SELECT enabled FROM public.app_switches WHERE key = 'auto_confirm_test_emails'",
);
check("second run leaves the switch on", sw2[0]?.enabled === true, sw2);
const trg = await q(
  "SELECT count(*)::int AS n FROM pg_trigger WHERE tgrelid = 'auth.users'::regclass AND NOT tgisinternal",
);
check("second run: still one trigger", trg[0].n === 1, trg);
r = await signUp("qa.test4@gmail.com");
check("after second run: test email confirmed", r.email_ok === true, r);

// 10. Callers can't run the trigger function directly.
const grant = await q(
  "SELECT has_function_privilege('supabase_auth_admin', 'public.auto_confirm_test_email()', 'EXECUTE') AS can",
);
check("trigger function is not callable by other roles", grant[0].can === false, grant);

// 11. On a database that blocks test accounts (live), it never confirms, and
// the file refuses to run.
await q("INSERT INTO public.app_switches (key, enabled) VALUES ('block_test_accounts', true)");
r = await signUp("qa.test5@gmail.com");
check("block switch present: test email is not confirmed", r.email_ok === false, r);
let refused = null;
try {
  await db.exec(MIGRATION);
} catch (e) {
  refused = e.message;
}
check(
  "file refuses to run where test accounts are blocked",
  /development database only/.test(refused ?? ""),
  refused,
);

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
