// Runs add-helper-invite-expiry.sql against a real Postgres (PGlite), on the
// claim, employment, manager and billing chain as live, as an attacker: an
// expired code must act exactly like a code that never existed (for anon
// too), a renewed code kills the old one, only the household's main manager
// or a co-manager renews, never a claimed invite, and open invites survive
// the file being run.
//
//   node supabase/tests/helper-invite-expiry.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/helper-invite-expiry.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/add-helper-invite-expiry.sql`;
const db = new PGlite();
let failures = 0;

const as = async (uid) => {
  await db.exec(uid ? "SET ROLE authenticated" : "RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
};
const asAnon = async () => {
  await db.exec("SET ROLE anon");
  await db.query("SELECT set_config('test.uid', '', false)");
};
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const svc = async (sql, params) => {
  await as(null);
  return q(sql, params);
};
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
const expectMessage = async (label, fn, message) => {
  const e = await errorOf(fn);
  check(label, e?.message === message, e ?? "no error");
};

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
await db.exec("CREATE ROLE service_role");
await db.exec(`
  CREATE TABLE public.pantry_items (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), household_id UUID NOT NULL, name TEXT NOT NULL);
  CREATE TABLE public.invite_flags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invite_id UUID NOT NULL REFERENCES public.helper_profiles(id) ON DELETE CASCADE,
    field TEXT NOT NULL,
    note TEXT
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
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}

const M = "00000000-0000-0000-0000-00000000000a"; // main manager of H
const CM = "00000000-0000-0000-0000-00000000000b"; // co-manager of H
const RA = "00000000-0000-0000-0000-00000000000c"; // remote manager of H
const U = "00000000-0000-0000-0000-00000000000d"; // member in H
const OLD = "00000000-0000-0000-0000-00000000000e"; // ended in H, not employed now
const X = "00000000-0000-0000-0000-00000000000f"; // main manager of H2
const NEW1 = "00000000-0000-0000-0000-000000000010"; // brand-new account, claims
const NEW2 = "00000000-0000-0000-0000-000000000011";
const H = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const HP_U = "20000000-0000-0000-0000-000000000001"; // U's, claimed
const HP_OLD = "20000000-0000-0000-0000-000000000002"; // OLD's, ended
const HP_OPEN = "20000000-0000-0000-0000-000000000003"; // open since before the file
const HP_H2 = "20000000-0000-0000-0000-000000000004"; // open, in H2

await svc(
  `INSERT INTO auth.users VALUES ('${M}'), ('${CM}'), ('${RA}'), ('${U}'), ('${OLD}'), ('${X}'), ('${NEW1}'), ('${NEW2}')`,
);
await svc(`INSERT INTO households (id, name) VALUES ('${H}', 'Reyes'), ('${H2}', 'Cruz')`);
await svc(`INSERT INTO user_profiles VALUES
  ('${M}', '${H}', 'Ben', 'primary_manager', now()), ('${CM}', '${H}', 'Ana', 'co_manager', now()),
  ('${RA}', '${H}', 'Tito', 'remote_admin', now()), ('${U}', '${H}', 'Marites', 'helper', now()),
  ('${OLD}', NULL, 'Lina', 'helper', now()), ('${X}', '${H2}', 'Joy', 'primary_manager', now())`);
for (const who of [M, X]) {
  await svc(
    `INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, addons, status, current_period_start, current_period_end)
    VALUES ($1, billing_current_version('premium'), 'monthly', '[]', 'active', now() - interval '1 day', now() + interval '20 days')`,
    [who],
  );
}
await svc(`INSERT INTO household_managers (household_id, user_id, role) VALUES
  ('${H}', '${M}', 'primary_manager'), ('${H}', '${CM}', 'co_manager'), ('${H}', '${RA}', 'remote_admin'),
  ('${H2}', '${X}', 'primary_manager') ON CONFLICT DO NOTHING`);
await svc(`INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status, invite_code) VALUES
  ('${HP_U}', '${U}', '${H}', 'Marites', 'Yaya', 8000, 'monthly', 'ACTIVE', 'USED11'),
  ('${HP_OLD}', '${OLD}', '${H}', 'Lina', 'Cook', 8000, 'monthly', 'INACTIVE', NULL),
  ('${HP_OPEN}', NULL, '${H}', 'Nena', 'Laundry', 8000, 'monthly', 'PENDING_CLAIM', 'OPEN22'),
  ('${HP_H2}', NULL, '${H2}', 'Rosa', 'Garden', 8000, 'monthly', 'PENDING_CLAIM', 'CRUZ33')`);

// The readers' latest definitions, before.
const READERS = [
  [
    "lookup_pending_invite(text)",
    "fix-claim-flow-rls-gaps.sql",
    "  where invite_code = p_invite_code\n    and status = 'PENDING_CLAIM';",
    "  where invite_code = p_invite_code\n    and status = 'PENDING_CLAIM'\n    and (invite_expires_at is null or invite_expires_at > now());",
  ],
  [
    "flag_invite(text,text,text)",
    "fix-claim-flow-rls-gaps.sql",
    "  where invite_code = p_invite_code\n    and status = 'PENDING_CLAIM';",
    "  where invite_code = p_invite_code\n    and status = 'PENDING_CLAIM'\n    and (invite_expires_at is null or invite_expires_at > now());",
  ],
  [
    "claim_helper_invite(text)",
    "fix-claim-flow-rls-gaps.sql",
    "  where invite_code = p_invite_code\n    and status = 'PENDING_CLAIM';",
    "  where invite_code = p_invite_code\n    and status = 'PENDING_CLAIM'\n    and (invite_expires_at is null or invite_expires_at > now());",
  ],
  [
    "join_household_with_invite(text)",
    "add-employment-end.sql",
    "    WHERE hp.invite_code = p_invite_code AND hp.status = 'PENDING_CLAIM'\n    FOR UPDATE;",
    "    WHERE hp.invite_code = p_invite_code AND hp.status = 'PENDING_CLAIM'\n      AND (hp.invite_expires_at IS NULL OR hp.invite_expires_at > now())\n    FOR UPDATE;",
  ],
];
const meta = async (sig) =>
  one(
    `SELECT p.prosrc AS src, p.prosecdef AS secdef, p.proconfig::text AS config, p.provolatile AS vol,
            p.proowner::regrole::text AS owner, p.proacl::text AS acl,
            pg_get_function_result(p.oid) AS result, pg_get_function_arguments(p.oid) AS args
       FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
    [`public.${sig}`],
  );
await as(null);
const before = {};
for (const [sig, file] of READERS) {
  before[sig] = await meta(sig);
  check(
    `setup: ${sig} is the definition from ${file}`,
    readFileSync(`${REPO}/${file}`, "utf8").includes(before[sig].src),
  );
}

// Applied twice, the second run a day "later": it must not extend anything.
await db.exec(readFileSync(MIGRATION, "utf8"));
const firstExpiry = (
  await svc(`SELECT invite_expires_at AS e FROM helper_profiles WHERE id = $1`, [HP_OPEN])
)[0].e;
await svc(
  `UPDATE helper_profiles SET invite_expires_at = invite_expires_at - interval '1 day' WHERE id = $1`,
  [HP_OPEN],
);
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log("migration applied twice");

// --- The column, the default, the backfill ---------------------------------------
await as(null);
const rows = Object.fromEntries(
  (
    await q(
      `SELECT id, invite_expires_at AS e, extract(epoch FROM invite_expires_at - now()) / 86400 AS days FROM helper_profiles`,
    )
  ).map((r) => [r.id, r]),
);
check(
  "an invite open when the file ran got about 7 days",
  firstExpiry !== null && Math.abs(new Date(firstExpiry) - Date.now() - 7 * 864e5) < 60e3,
  firstExpiry,
);
check(
  "running it again didn't extend it (still the day-shorter value)",
  Math.abs(rows[HP_OPEN].days - 6) < 0.01,
  rows[HP_OPEN].days,
);
check("a claimed invite stays NULL", rows[HP_U].e === null);
check("an ended employment stays NULL", rows[HP_OLD].e === null);
const col = await one(
  `SELECT column_default AS d, is_nullable AS n FROM information_schema.columns
    WHERE table_name = 'helper_profiles' AND column_name = 'invite_expires_at'`,
);
check(
  "nullable, default now() + 7 days",
  col.n === "YES" && /now\(\) \+ '7 days'::interval/.test(col.d),
  col,
);

// --- Only the expiry line changed in the four readers -----------------------------
for (const [sig, , from, to] of READERS) {
  const a = await meta(sig);
  const b = before[sig];
  check(
    `${sig}: body is the source plus the expiry line only`,
    a.src === b.src.split(from).join(to) && a.src !== b.src,
  );
  check(
    `${sig}: same owner, grants, security, search_path, volatility, arguments and result`,
    ["secdef", "config", "vol", "owner", "acl", "result", "args"].every((k) => a[k] === b[k]),
    { acl: a.acl, result: a.result },
  );
}

// --- An installed web build makes an invite: it gets 7 days -----------------------
await as(M);
await q(
  `INSERT INTO helper_profiles (id, household_id, name, station, monthly_rate, payday_interval, invite_code, status)
         VALUES ('20000000-0000-0000-0000-000000000005', $1, 'Ising', 'Yaya', 8000, 'monthly', 'WEB444', 'PENDING_CLAIM')`,
  [H],
);
const web = (
  await svc(
    `SELECT extract(epoch FROM invite_expires_at - now()) / 86400 AS d FROM helper_profiles WHERE invite_code = 'WEB444'`,
  )
)[0];
check(
  "an invite from the old web (no expiry sent) expires in 7 days",
  Math.abs(web.d - 7) < 0.01,
  web,
);

// --- Anon: unexpired, expired by a second, legacy, unknown -------------------------
const lookup = async (code) => {
  await asAnon();
  return q(`SELECT * FROM lookup_pending_invite($1)`, [code]);
};
const flag = async (code) => {
  await asAnon();
  return q(`SELECT flag_invite($1, 'wage', 'too low')`, [code]);
};
check("an unexpired code: the terms come back", (await lookup("WEB444")).length === 1);
await svc(
  `UPDATE helper_profiles SET invite_expires_at = now() + interval '1 second' WHERE invite_code = 'WEB444'`,
);
check("one second left: still valid", (await lookup("WEB444")).length === 1);
await svc(
  `UPDATE helper_profiles SET invite_expires_at = now() - interval '1 second' WHERE invite_code = 'WEB444'`,
);
const expired = await lookup("WEB444");
const unknown = await lookup("ZZZZZZ");
check(
  "expired by one second: nothing, the same as an unknown code",
  expired.length === 0 && JSON.stringify(expired) === JSON.stringify(unknown),
);
const eFlag = await errorOf(() => flag("WEB444"));
const uFlag = await errorOf(() => flag("ZZZZZZ"));
check(
  "flagging an expired code: same error text and code as an unknown one",
  eFlag?.message === "Invitation code not found" && JSON.stringify(eFlag) === JSON.stringify(uFlag),
  { eFlag, uFlag },
);
check(
  "and no flag was written for it",
  (await svc(`SELECT count(*) AS n FROM invite_flags`))[0].n == 0,
);
await svc(`UPDATE helper_profiles SET invite_expires_at = NULL WHERE invite_code = 'OPEN22'`);
check("a legacy invite with no expiry still works", (await lookup("OPEN22")).length === 1);
check("flagging a valid one still works", Boolean((await flag("OPEN22"))[0]?.flag_invite));
for (const [label, code] of [
  ["NULL", null],
  ["empty", ""],
  ["spaces", "      "],
  ["lower case of a real code", "open22"],
  ["with a space", " OPEN22"],
  ["SQL-looking", "' OR '1'='1"],
  ["unicode", "ÓPEN22"],
  ["too long", "OPEN22OPEN22OPEN22"],
]) {
  check(`lookup with ${label}: nothing (as before)`, (await lookup(code)).length === 0);
}
check("a claimed invite's old code: nothing", (await lookup("USED11")).length === 0);
await asAnon();
const anonClaim = await errorOf(() => q(`SELECT * FROM claim_helper_invite('OPEN22')`));
check(
  "anon can't claim",
  /permission denied|Not authenticated/.test(anonClaim?.message ?? ""),
  anonClaim,
);

// --- Claiming and joining with an expired code -------------------------------------
await as(NEW1);
const eClaim = await errorOf(() => q(`SELECT * FROM claim_helper_invite('WEB444')`));
const uClaim = await errorOf(() => q(`SELECT * FROM claim_helper_invite('ZZZZZZ')`));
check(
  "claiming an expired code: same as an unknown one",
  eClaim?.message === "Invitation code not found or already claimed" &&
    JSON.stringify(eClaim) === JSON.stringify(uClaim),
  { eClaim, uClaim },
);
await as(OLD);
const eJoin = await errorOf(() => q(`SELECT * FROM join_household_with_invite('WEB444')`));
const uJoin = await errorOf(() => q(`SELECT * FROM join_household_with_invite('ZZZZZZ')`));
check(
  "joining with an expired code: same as an unknown one",
  eJoin?.message === "Invitation code not found or already claimed" &&
    JSON.stringify(eJoin) === JSON.stringify(uJoin),
  { eJoin, uJoin },
);
check(
  "the expired invite is untouched",
  (await svc(`SELECT status, user_id FROM helper_profiles WHERE invite_code = 'WEB444'`))[0]
    .status === "PENDING_CLAIM",
);

// --- Renewing ------------------------------------------------------------------------
const WEB = "20000000-0000-0000-0000-000000000005";
const renew = async (uid, id) => {
  await as(uid);
  return one(`SELECT * FROM renew_helper_invite($1)`, [id]);
};
const r1 = await renew(M, WEB);
check(
  "the main manager renews the expired invite: a 6-character code from the same alphabet, 7 days",
  /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(r1.code) &&
    r1.helper_id === WEB &&
    Math.abs(new Date(r1.expires_at) - Date.now() - 7 * 864e5) < 60e3,
  r1,
);
check("the old code is dead", (await lookup("WEB444")).length === 0);
check("the new code works", (await lookup(r1.code)).length === 1);
const r2 = await renew(CM, WEB);
check(
  "a co-manager renews it again: another new code",
  r2.code !== r1.code && /^[A-Z2-9]{6}$/.test(r2.code),
  r2,
);
check("and the first renewed code is dead too", (await lookup(r1.code)).length === 0);
await as(NEW1);
const claimed = await one(`SELECT * FROM claim_helper_invite($1)`, [r2.code]);
check("the renewed code can be claimed", claimed?.helper_id === WEB, claimed);
await expectMessage(
  "renewing a claimed invite is refused",
  () => renew(M, WEB),
  "Only an invite nobody has claimed yet can be renewed",
);
await expectMessage(
  "so is renewing an ended employment",
  () => renew(M, HP_OLD),
  "Only an invite nobody has claimed yet can be renewed",
);
await expectMessage(
  "and a working member's row",
  () => renew(M, HP_U),
  "Only an invite nobody has claimed yet can be renewed",
);
const codeBefore = (
  await svc(`SELECT invite_code FROM helper_profiles WHERE id = $1`, [HP_OPEN])
)[0].invite_code;
await expectMessage(
  "the remote manager can't renew (as RLS won't let them create or cancel one)",
  () => renew(RA, HP_OPEN),
  "Forbidden: only the main manager or a co-manager can renew an invite",
);
await expectMessage(
  "nor a member",
  () => renew(U, HP_OPEN),
  "Forbidden: only the main manager or a co-manager can renew an invite",
);
await expectMessage(
  "nor a member whose employment ended",
  () => renew(OLD, HP_OPEN),
  "Not authenticated",
);
await expectMessage("nor another household's manager", () => renew(X, HP_OPEN), "Invite not found");
await expectMessage(
  "nor anyone for a made-up id",
  () => renew(M, "99999999-9999-9999-9999-999999999999"),
  "Invite not found",
);
await expectMessage("signed in as nobody", () => renew("", HP_OPEN), "Not authenticated");
await asAnon();
const anonRenew = await errorOf(() => q(`SELECT * FROM renew_helper_invite($1)`, [HP_OPEN]));
check(
  "anon can't call it",
  /permission denied for function renew_helper_invite/.test(anonRenew?.message ?? ""),
  anonRenew,
);
check(
  "after all those refusals the code is unchanged",
  (await svc(`SELECT invite_code FROM helper_profiles WHERE id = $1`, [HP_OPEN]))[0].invite_code ===
    codeBefore,
);
await as(M);
const r3 = await one(`SELECT * FROM renew_helper_invite($1)`, [HP_OPEN]);
check(
  "a legacy no-expiry invite can be renewed, and gets an expiry",
  r3.code !== codeBefore && r3.expires_at !== null,
  r3,
);
await expectMessage(
  "Ben can't renew H2's invite from his own household",
  () => renew(M, HP_H2),
  "Invite not found",
);
const r4 = await renew(X, HP_H2);
check("H2's main manager can", /^[A-Z2-9]{6}$/.test(r4.code), r4);

// --- Billing: an expired invite still holds its place (unchanged) -------------------
await svc(`UPDATE helper_profiles SET invite_expires_at = now() - interval '1 day' WHERE id = $1`, [
  HP_OPEN,
]);
const usage = (await svc(`SELECT billing_usage($1) ->> 'kasambahay' AS n`, [M]))[0].n;
check(
  "an expired, unclaimed invite still counts toward the member limit (plan decision 4 open)",
  Number(usage) === 3,
  usage,
);

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
