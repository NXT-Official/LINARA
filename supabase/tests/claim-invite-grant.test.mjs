// Runs fix-claim-invite-grant.sql against a real Postgres (PGlite), on the
// claim and invite-guard chain, twice: with the live database's grants
// (staging-migration/06-permissions.sql: PUBLIC, anon, authenticated,
// service_role) and with the repo's (fix-claim-flow-rls-gaps.sql, PUBLIC left
// as Postgres' default). A signed-out caller must lose EXECUTE; the member
// app's claim (sign up, then claim with the session), its fallback for an
// existing account (duplicate key, then join), the service role and the two
// functions anon is meant to call must keep working.
//
//   node supabase/tests/claim-invite-grant.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/claim-invite-grant.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-claim-invite-grant.sql`;
let failures = 0;

const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
  );
};

const H = "10000000-0000-0000-0000-000000000001";
const M = "00000000-0000-0000-0000-00000000000a";
const NEW1 = "00000000-0000-0000-0000-000000000010"; // brand-new account
const OLD = "00000000-0000-0000-0000-00000000000e"; // ended member with an account

async function run(grants) {
  const db = new PGlite();
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const errorOf = async (fn) => {
    try {
      await fn();
      return null;
    } catch (e) {
      return { message: e.message, code: e.code };
    }
  };
  const caller = async (role, uid = "") => {
    await db.exec("RESET ROLE");
    await db.query("SELECT set_config('test.uid', $1, false)", [uid]);
    await db.query("SELECT set_config('request.headers', $1, false)", [
      JSON.stringify({ "x-forwarded-for": "198.51.100.4" }),
    ]);
    if (role) await db.exec(`SET ROLE ${role}`);
  };
  await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
  await db.exec("CREATE ROLE service_role");
  await db.exec(`
    CREATE TABLE public.pantry_items (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), household_id UUID NOT NULL, name TEXT NOT NULL);
    CREATE TABLE public.invite_flags (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), invite_id UUID NOT NULL,
      field TEXT NOT NULL, note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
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
    GRANT USAGE ON SCHEMA public TO anon, service_role;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon;
    GRANT USAGE ON SCHEMA auth TO anon, service_role;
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
  if (grants === "live") {
    await db.exec(`
      REVOKE ALL ON FUNCTION public.claim_helper_invite(text) FROM PUBLIC, anon, authenticated, service_role;
      GRANT EXECUTE ON FUNCTION public.claim_helper_invite(text) TO PUBLIC;
      GRANT EXECUTE ON FUNCTION public.claim_helper_invite(text) TO anon;
      GRANT EXECUTE ON FUNCTION public.claim_helper_invite(text) TO authenticated;
      GRANT EXECUTE ON FUNCTION public.claim_helper_invite(text) TO service_role;
    `);
  }
  await db.exec(`
    INSERT INTO auth.users VALUES ('${M}'), ('${NEW1}'), ('${OLD}');
    INSERT INTO households (id, name) VALUES ('${H}', 'Reyes');
    INSERT INTO user_profiles VALUES ('${M}', '${H}', 'Ben', 'primary_manager', now()),
                                     ('${OLD}', NULL, 'Lina', 'helper', now());
    INSERT INTO household_managers (household_id, user_id, role) VALUES ('${H}', '${M}', 'primary_manager') ON CONFLICT DO NOTHING;
    INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, addons, status, current_period_start, current_period_end)
      VALUES ('${M}', billing_current_version('premium'), 'monthly', '[]', 'active', now() - interval '1 day', now() + interval '20 days');
    INSERT INTO helper_profiles (household_id, name, station, monthly_rate, payday_interval, status, invite_code, invite_expires_at) VALUES
      ('${H}', 'Joy', 'Laundry', 9000, 'monthly', 'PENDING_CLAIM', 'CLAIM1', '2099-01-01'),
      ('${H}', 'Tess', 'Cook', 9000, 'monthly', 'PENDING_CLAIM', 'JOIN22', '2099-01-01'),
      ('${H}', 'Mila', 'Yaya', 9000, 'monthly', 'PENDING_CLAIM', 'ANON33', '2099-01-01');
  `);
  const priv = async (role) =>
    (
      await q(
        `SELECT has_function_privilege($1, 'public.claim_helper_invite(text)', 'EXECUTE') AS x`,
        [role],
      )
    )[0].x;
  const CLAIM = `SELECT * FROM claim_helper_invite(p_invite_code := $1)`;

  // Before.
  await caller(null);
  const anonBefore = await priv("anon");
  await caller("anon");
  const anonCallBefore = await errorOf(() => q(CLAIM, ["ANON33"]));
  if (grants === "live") {
    check(`${grants} grants: before, anon may execute it (the drift)`, anonBefore === true);
    check(
      `${grants} grants: before, a signed-out call reaches the body ('Not authenticated')`,
      anonCallBefore?.message === "Not authenticated",
      anonCallBefore,
    );
  }

  await caller(null);
  await db.exec(readFileSync(MIGRATION, "utf8"));
  await db.exec(readFileSync(MIGRATION, "utf8"));

  await caller(null);
  const acl = (
    await q(
      `SELECT proacl::text AS a FROM pg_proc WHERE oid = 'public.claim_helper_invite(text)'::regprocedure`,
    )
  )[0].a;
  check(
    `${grants} grants: after, anon and PUBLIC can't execute it; authenticated and service_role can`,
    (await priv("anon")) === false &&
      !/(^\{|,)=X\//.test(acl) &&
      (await priv("authenticated")) === true &&
      (await priv("service_role")) === true,
    acl,
  );
  await caller("anon");
  const anonCall = await errorOf(() => q(CLAIM, ["ANON33"]));
  check(
    `${grants} grants: a signed-out claim is refused before the body`,
    /permission denied for function claim_helper_invite/.test(anonCall?.message ?? "") &&
      anonCall.code === "42501",
    anonCall,
  );
  await caller(null);
  check(
    `${grants} grants: and claimed nothing`,
    (await q(`SELECT status FROM helper_profiles WHERE invite_code = 'ANON33'`))[0].status ===
      "PENDING_CLAIM",
  );
  check(
    `${grants} grants: the signed-out functions stay signed-out (lookup, flag)`,
    (
      await q(
        `SELECT has_function_privilege('anon', 'public.lookup_pending_invite(text)', 'EXECUTE') AND
                has_function_privilege('anon', 'public.flag_invite(text, text, text)', 'EXECUTE') AS x`,
      )
    )[0].x === true,
  );

  // The member app: lookup (signed out), sign up, then claim with the session.
  await caller("anon");
  const terms = await q(`SELECT * FROM lookup_pending_invite(p_invite_code := $1)`, ["CLAIM1"]);
  check(
    `${grants} grants: the terms screen still loads signed out`,
    terms[0]?.name === "Joy",
    terms,
  );
  await caller("authenticated", NEW1);
  const claimed = await errorOf(() => q(CLAIM, ["CLAIM1"]));
  await caller(null);
  check(
    `${grants} grants: a new account claims with its session`,
    claimed === null &&
      (await q(`SELECT user_type FROM user_profiles WHERE id = $1`, [NEW1]))[0]?.user_type ===
        "helper",
    claimed,
  );
  // An existing account (her profile already there): the claim fails on the
  // duplicate key, the app sees /duplicate key|user_profiles_pkey/ and joins.
  await caller("authenticated", OLD);
  const dup = await errorOf(() => q(CLAIM, ["JOIN22"]));
  check(
    `${grants} grants: an existing account's claim still fails the way the app expects`,
    /duplicate key|user_profiles_pkey/.test(dup?.message ?? ""),
    dup,
  );
  const joined = await errorOf(() =>
    q(`SELECT * FROM join_household_with_invite(p_invite_code := $1)`, ["JOIN22"]),
  );
  check(`${grants} grants: and then joins`, joined === null, joined);
  await caller("service_role");
  const svc = await errorOf(() => q(CLAIM, ["ANON33"]));
  check(
    `${grants} grants: service_role still may call it (and gets the body's own answer)`,
    svc?.message === "Not authenticated",
    svc,
  );
  await db.close();
}

await run("live");
await run("repo");

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
