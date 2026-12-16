// Runs fix-invite-code-guessing.sql against a real Postgres (PGlite), on the
// claim, employment and expiry chain as live, as an attacker guessing member
// invite codes: one address, many addresses, spoofed and missing headers,
// signed-in accounts, flag spam and claim spam. A refused call must look
// exactly like an unknown code; the installed app's calls must keep working.
//
//   node supabase/tests/invite-code-guessing.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/invite-code-guessing.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-invite-code-guessing.sql`;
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
    return { message: e.message, code: e.code };
  }
};

// A caller: role, user id, and the HTTP headers PostgREST would pass.
// headers: an object (sent as JSON), a raw string, or null (no setting at all).
const caller = async ({ uid = null, anon = false, headers = null } = {}) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  const raw =
    headers === null ? "" : typeof headers === "string" ? headers : JSON.stringify(headers);
  await db.query("SELECT set_config('request.headers', $1, false)", [raw]);
  await db.exec(anon ? "SET ROLE anon" : uid ? "SET ROLE authenticated" : "RESET ROLE");
};
const fromIp = (ip, extra = {}) => ({ "x-forwarded-for": ip, ...extra });
const asOwner = async (fn) => {
  await db.exec("RESET ROLE");
  return fn();
};

// The installed app's exact calls (PostgREST sends named arguments).
const LOOKUP = `SELECT * FROM lookup_pending_invite(p_invite_code := $1)`;
const FLAG = `SELECT flag_invite(p_invite_code := $1, p_field := $2, p_note := $3) AS id`;
const CLAIM = `SELECT * FROM claim_helper_invite(p_invite_code := $1)`;
const JOIN = `SELECT * FROM join_household_with_invite(p_invite_code := $1)`;

const lookupAs = async (who, code) => {
  await caller(who);
  return q(LOOKUP, [code]);
};
const flagAs = async (who, code, field = "wage", note = "too low") => {
  await caller(who);
  return errorOf(() => q(FLAG, [code, field, note]));
};
const claimAs = async (who, code) => {
  await caller(who);
  return errorOf(() => q(CLAIM, [code]));
};
const joinAs = async (who, code) => {
  await caller(who);
  return errorOf(() => q(JOIN, [code]));
};

// The guard's state, read and moved as the owner. "Time passing" is simulated
// by moving a sequence's stored failures into the previous window, which is
// exactly what the sequence holds once the window has turned over.
const SEQS = [...Array(128).keys()].map((i) => `invite_guard.k${String(i).padStart(3, "0")}`);
const resetGuard = async () =>
  asOwner(async () => {
    for (const s of [...SEQS, "invite_guard.global_minute", "invite_guard.global_hour"]) {
      await q(`SELECT setval($1::regclass, 0, false)`, [s]);
    }
  });
const slotOf = async (key) =>
  (await asOwner(() => one(`SELECT invite_guard.slot($1)::text AS s`, [key]))).s;
const countIn = async (seq, seconds) =>
  Number(
    (
      await asOwner(() =>
        one(`SELECT invite_guard.window_count($1::regclass, $2) AS n`, [seq, seconds]),
      )
    ).n,
  );
const ageWindow = async (seq) =>
  asOwner(async () => {
    const v = (await one(`SELECT COALESCE(pg_sequence_last_value($1::regclass), 0) AS v`, [seq])).v;
    const n = BigInt(v) % 1000000n;
    const w = BigInt(v) / 1000000n;
    await q(`SELECT setval($1::regclass, $2::bigint)`, [seq, String((w - 1n) * 1000000n + n)]);
  });
// Keep each burst inside one minute: wait out the last seconds of a minute.
const awayFromMinuteEdge = async () => {
  const s = new Date().getSeconds();
  if (s >= 52) await new Promise((r) => setTimeout(r, (61 - s) * 1000));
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
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}

const M = "00000000-0000-0000-0000-00000000000a"; // main manager of H
const U = "00000000-0000-0000-0000-00000000000d"; // member in H, employed
const OLD = "00000000-0000-0000-0000-00000000000e"; // ended member, not employed now
const NEW1 = "00000000-0000-0000-0000-000000000010"; // brand-new accounts
const NEW2 = "00000000-0000-0000-0000-000000000011";
const NEW3 = "00000000-0000-0000-0000-000000000012";
const NEW4 = "00000000-0000-0000-0000-000000000013";
const H = "10000000-0000-0000-0000-000000000001";
const HP_U = "20000000-0000-0000-0000-000000000001";
const HP_OLD = "20000000-0000-0000-0000-000000000002";

await asOwner(async () => {
  await q(
    `INSERT INTO auth.users VALUES ('${M}'), ('${U}'), ('${OLD}'), ('${NEW1}'), ('${NEW2}'), ('${NEW3}'), ('${NEW4}')`,
  );
  await q(`INSERT INTO households (id, name) VALUES ('${H}', 'Reyes')`);
  await q(`INSERT INTO user_profiles VALUES
    ('${M}', '${H}', 'Ben', 'primary_manager', now()), ('${U}', '${H}', 'Marites', 'helper', now()),
    ('${OLD}', NULL, 'Lina', 'helper', now())`);
  await q(
    `INSERT INTO household_managers (household_id, user_id, role) VALUES ('${H}', '${M}', 'primary_manager') ON CONFLICT DO NOTHING`,
  );
  await q(
    `INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, addons, status, current_period_start, current_period_end)
    VALUES ($1, billing_current_version('premium'), 'monthly', '[]', 'active', now() - interval '1 day', now() + interval '20 days')`,
    [M],
  );
  await q(`INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status, invite_code, shift_start, shift_end, weekly_rest_day) VALUES
    ('${HP_U}', '${U}', '${H}', 'Marites', 'Yaya', 8000, 'monthly', 'ACTIVE', 'USED11', '07:00', '19:00', 0),
    ('${HP_OLD}', '${OLD}', '${H}', 'Lina', 'Cook', 8000, 'monthly', 'INACTIVE', NULL, '07:00', '19:00', 0)`);
});
// Open invites, one per scenario so a claim in one doesn't spend another's.
const invites = {};
const addInvite = async (code, name, extra = {}) => {
  const r = await asOwner(() =>
    one(
      `INSERT INTO helper_profiles (household_id, name, station, monthly_rate, payday_interval, status, invite_code, shift_start, shift_end, weekly_rest_day, invite_expires_at)
       VALUES ($1, $2, 'Laundry', 9500, 'monthly', 'PENDING_CLAIM', $3, '06:30', '18:30', 3, $4) RETURNING id`,
      [H, name, code, extra.expires ?? null],
    ),
  );
  invites[code] = r.id;
  return r.id;
};
for (const [code, name] of [
  ["GOOD22", "Nena"],
  ["SHAPE3", "Ising"],
  ["FLAG44", "Rosa"],
  ["CLAIM5", "Joy"],
  ["JOIN66", "Tess"],
  ["GLOB77", "Mila"],
  ["USER88", "Dina"],
  ["FLOW99", "Cora"],
]) {
  await addInvite(code, name, { expires: "2099-01-01T00:00:00Z" });
}
await addInvite("EXPD22", "Liza", { expires: "2000-01-01T00:00:00Z" });

// --- The four functions before the file ------------------------------------------
const SIGS = [
  "lookup_pending_invite(text)",
  "flag_invite(text,text,text)",
  "claim_helper_invite(text)",
  "join_household_with_invite(text)",
];
const meta = async (sig) =>
  asOwner(() =>
    one(
      `SELECT p.prosecdef AS secdef, p.proconfig::text AS config, p.provolatile AS vol,
              p.proowner::regrole::text AS owner, p.proacl::text AS acl,
              pg_get_function_result(p.oid) AS result, pg_get_function_arguments(p.oid) AS args
         FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
      [`public.${sig}`],
    ),
  );
const before = {};
for (const sig of SIGS) before[sig] = await meta(sig);
const relsBefore = Number(
  (await asOwner(() => one(`SELECT count(*) AS n FROM pg_class WHERE relkind IN ('r', 'p')`))).n,
);

// Applied twice.
await asOwner(() => db.exec(readFileSync(MIGRATION, "utf8")));
await asOwner(() => db.exec(readFileSync(MIGRATION, "utf8")));
console.log("migration applied twice");

for (const sig of SIGS) {
  const a = await meta(sig);
  const b = before[sig];
  const keys = ["secdef", "config", "owner", "acl", "result", "args"];
  check(
    `${sig}: same owner, grants, SECURITY DEFINER, search_path, arguments and result`,
    keys.every((k) => a[k] === b[k]),
    keys.filter((k) => a[k] !== b[k]).map((k) => [k, b[k], a[k]]),
  );
}
const vols = [];
for (const sig of SIGS) vols.push((await meta(sig)).vol);
check(
  "lookup_pending_invite is VOLATILE now (it writes the counters); the other three keep theirs",
  before[SIGS[0]].vol === "s" &&
    vols[0] === "v" &&
    SIGS.slice(1).every((sig, i) => vols[i + 1] === before[sig].vol),
  { before: SIGS.map((s) => before[s].vol), after: vols },
);
const guardRels = await asOwner(() =>
  q(`SELECT c.relkind, count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'invite_guard' GROUP BY c.relkind ORDER BY 1`),
);
check(
  "the guard is 130 sequences and nothing else (no table that can grow)",
  guardRels.length === 1 && guardRels[0].relkind === "S" && guardRels[0].n === 130,
  guardRels,
);

// --- Nobody but the owner reaches the guard ------------------------------------------
for (const [label, who] of [
  ["anon", { anon: true }],
  ["a signed-in user", { uid: NEW1 }],
]) {
  await caller(who);
  for (const sql of [
    `SELECT invite_guard.refused()`,
    `SELECT invite_guard.record_failure()`,
    `SELECT nextval('invite_guard.global_minute')`,
    `SELECT setval('invite_guard.k000', 0, false)`,
  ]) {
    const e = await errorOf(() => q(sql));
    check(`${label} can't run ${sql}`, /permission denied/.test(e?.message ?? ""), e);
  }
}

// --- A correct code from a clean address: exactly what the app reads -----------------
await resetGuard();
await awayFromMinuteEdge();
const good = await lookupAs({ anon: true, headers: fromIp("203.0.113.7") }, "GOOD22");
check("anon, clean address, correct code: one row", good.length === 1, good);
const row = good[0] ?? {};
check(
  "same eight columns as before, in order",
  JSON.stringify(Object.keys(row)) ===
    JSON.stringify([
      "id",
      "household_id",
      "name",
      "station",
      "monthly_rate",
      "shift_start",
      "shift_end",
      "weekly_rest_day",
    ]),
  Object.keys(row),
);
check(
  "the six fields the app reads are the invite's",
  row.name === "Nena" &&
    row.station === "Laundry" &&
    Number(row.monthly_rate) === 9500 &&
    row.shift_start === "06:30:00" &&
    row.shift_end === "18:30:00" &&
    row.weekly_rest_day === 3,
  row,
);
check(
  "id and household_id are no longer revealed (no installed build reads them)",
  row.id === null && row.household_id === null,
  { id: row.id, household_id: row.household_id },
);
const goodSigned = await lookupAs({ uid: OLD, headers: fromIp("203.0.113.8") }, "GOOD22");
check(
  "a signed-in caller gets the same row, also without the ids",
  goodSigned.length === 1 && goodSigned[0].id === null && goodSigned[0].name === "Nena",
  goodSigned,
);
check("a found code counts nothing", (await countIn("invite_guard.global_minute", 60)) === 0);

// --- Expired is still unknown, and costs a guess like one -----------------------------
await resetGuard();
const ex = await lookupAs({ anon: true, headers: fromIp("203.0.113.9") }, "EXPD22");
const unk = await lookupAs({ anon: true, headers: fromIp("203.0.113.9") }, "ZZZZZZ");
check(
  "expired code: nothing, the same as an unknown code",
  ex.length === 0 && JSON.stringify(ex) === JSON.stringify(unk),
);
const exFlag = await flagAs({ anon: true, headers: fromIp("203.0.113.10") }, "EXPD22");
const unkFlag = await flagAs({ anon: true, headers: fromIp("203.0.113.10") }, "ZZZZZZ");
check(
  "flagging an expired code: same error text and code as an unknown one",
  exFlag?.message === "Invitation code not found" &&
    exFlag?.code === "P0001" &&
    JSON.stringify(exFlag) === JSON.stringify(unkFlag),
  { exFlag, unkFlag },
);
check(
  "each of those four counted as a failure (expired takes the unknown path)",
  (await countIn("invite_guard.global_minute", 60)) === 4,
  await countIn("invite_guard.global_minute", 60),
);

// --- One address: 10 wrong guesses, then the right code ------------------------------
await resetGuard();
await awayFromMinuteEdge();
const ATT = { anon: true, headers: fromIp("198.51.100.23") };
const answers = [];
for (let i = 0; i < 10; i++) answers.push(await lookupAs(ATT, `AAAA${String(i).padStart(2, "0")}`));
check(
  "the 10 wrong guesses each read as unknown",
  answers.every((a) => a.length === 0),
);
const refusedRight = await lookupAs(ATT, "SHAPE3");
const unknownShape = await lookupAs({ anon: true, headers: fromIp("192.0.2.200") }, "QQQQQQ");
check(
  "11th call with the CORRECT code from that address: refused, same shape as unknown",
  refusedRight.length === 0 && JSON.stringify(refusedRight) === JSON.stringify(unknownShape),
  refusedRight,
);
const refFlag = await flagAs(ATT, "SHAPE3");
const unkFlag2 = await flagAs({ anon: true, headers: fromIp("192.0.2.201") }, "QQQQQQ");
check(
  "flag with the correct code from that address: the unknown-code error, same text and code",
  JSON.stringify(refFlag) === JSON.stringify(unkFlag2) &&
    refFlag?.message === "Invitation code not found",
  { refFlag, unkFlag2 },
);
check(
  "and no flag was written for it",
  Number(
    (
      await asOwner(() =>
        one(`SELECT count(*) AS n FROM invite_flags WHERE invite_id = $1`, [invites.SHAPE3]),
      )
    ).n,
  ) === 0,
);
const refClaim = await claimAs({ uid: NEW1, headers: fromIp("198.51.100.23") }, "SHAPE3");
const unkClaim = await claimAs({ uid: NEW2, headers: fromIp("192.0.2.202") }, "QQQQQQ");
check(
  "claim with the correct code from that address (new account): the unknown-code error",
  JSON.stringify(refClaim) === JSON.stringify(unkClaim) &&
    refClaim?.message === "Invitation code not found or already claimed",
  { refClaim, unkClaim },
);
const minuteNow = await countIn("invite_guard.global_minute", 60);
await lookupAs(ATT, "BBBBBB");
await lookupAs(ATT, "SHAPE3");
check(
  "refused calls count nothing (they never look at a code)",
  (await countIn("invite_guard.global_minute", 60)) === minuteNow,
  { before: minuteNow, after: await countIn("invite_guard.global_minute", 60) },
);
const other = await lookupAs({ anon: true, headers: fromIp("198.51.100.24") }, "SHAPE3");
check(
  "the right code from a different address still works",
  other.length === 1 && other[0].name === "Ising",
);
check(
  "the invite is untouched by the refused claim",
  (await asOwner(() => one(`SELECT status FROM helper_profiles WHERE id = $1`, [invites.SHAPE3])))
    .status === "PENDING_CLAIM",
);

// The window turns over: the same address may try again.
await ageWindow(await slotOf("addr:ip4:198.51.100.23"));
const again = await lookupAs(ATT, "SHAPE3");
check(
  "after the 15-minute window, that address gets the right code again",
  again.length === 1,
  again,
);

// A found code doesn't wipe the count: 9 wrong, 1 right, 1 wrong = refused.
await resetGuard();
await awayFromMinuteEdge();
const MIX = { anon: true, headers: fromIp("198.51.100.77") };
for (let i = 0; i < 9; i++) await lookupAs(MIX, `MIXX${String(i).padStart(2, "0")}`);
check("9 wrong then the right code: still allowed", (await lookupAs(MIX, "SHAPE3")).length === 1);
await lookupAs(MIX, "MIXX99");
check(
  "a found code in between did not reset the count: the 10th failure locks it",
  (await lookupAs(MIX, "SHAPE3")).length === 0,
);

// --- Many addresses: the circuit breaker --------------------------------------------
await resetGuard();
await awayFromMinuteEdge();
for (let i = 0; i < 20; i++) {
  await lookupAs(
    { anon: true, headers: fromIp(`100.64.${i}.1`) },
    `GL${String(i).padStart(4, "0")}`,
  );
}
const clean = await lookupAs({ anon: true, headers: fromIp("100.65.0.1") }, "GLOB77");
check(
  "20 failures from 20 addresses in a minute: a clean address with the right code is refused too",
  clean.length === 0,
);
const cleanClaim = await claimAs({ uid: NEW3, headers: fromIp("100.65.0.2") }, "GLOB77");
check(
  "and a signed-in claim of it is refused the same way",
  cleanClaim?.message === "Invitation code not found or already claimed",
  cleanClaim,
);
await ageWindow("invite_guard.global_minute");
const recovered = await lookupAs({ anon: true, headers: fromIp("100.65.0.1") }, "GLOB77");
check("the next minute it recovers on its own", recovered.length === 1, recovered);
check(
  "the hourly count kept all 20",
  (await countIn("invite_guard.global_hour", 3600)) === 20,
  await countIn("invite_guard.global_hour", 3600),
);
// The hour cap: 200 in the hour, spread so no minute trips.
await asOwner(() =>
  q(
    `SELECT setval('invite_guard.global_hour', (floor(extract(epoch FROM now()) / 3600)::bigint) * 1000000 + 200)`,
  ),
);
check(
  "200 failures in the hour: refused even with the minute quiet",
  (await lookupAs({ anon: true, headers: fromIp("100.66.0.1") }, "GLOB77")).length === 0,
);
await ageWindow("invite_guard.global_hour");
check(
  "the next hour it recovers",
  (await lookupAs({ anon: true, headers: fromIp("100.66.0.1") }, "GLOB77")).length === 1,
);

// --- Headers: missing, malformed, lists, IPv6, Cloudflare -----------------------------
const addrOf = async (headers) => {
  await caller({ headers });
  return (await one(`SELECT invite_guard.client_address() AS a`)).a;
};
const cases = [
  ["no request.headers at all", null, "none"],
  ["headers without any address", { "user-agent": "okhttp" }, "none"],
  ["an empty x-forwarded-for", fromIp(""), "none"],
  ["x-forwarded-for of spaces and a comma", fromIp("  , 1.2.3.4"), "none"],
  ["a list: the first entry", fromIp("1.2.3.4, 10.0.0.1, 172.16.0.9"), "ip4:1.2.3.4"],
  ["junk", fromIp("not-an-ip"), "malformed"],
  ["an impossible IPv4", fromIp("999.1.1.1"), "malformed"],
  ["SQL in the header", fromIp("1.2.3.4'; DROP TABLE helper_profiles;--"), "malformed"],
  ["a port glued on", fromIp("1.2.3.4:5555"), "malformed"],
  ["request.headers not JSON", "{{{not json", "malformed"],
  ["request.headers a JSON array", "[1,2]", "none"],
  ["x-forwarded-for as a JSON array", { "x-forwarded-for": ["1.2.3.4"] }, "malformed"],
  [
    "cf-connecting-ip wins over x-forwarded-for",
    { "cf-connecting-ip": "5.6.7.8", "x-forwarded-for": "6.6.6.6" },
    "ip4:5.6.7.8",
  ],
  ["x-real-ip when nothing else", { "x-real-ip": "9.9.9.9" }, "ip4:9.9.9.9"],
  ["IPv6 is keyed by its /64", fromIp("2001:db8:aaaa:bbbb:1:2:3:4"), "ip6:2001:db8:aaaa:bbbb::/64"],
  [
    "another address in the same /64",
    fromIp("2001:db8:aaaa:bbbb:ffff::9"),
    "ip6:2001:db8:aaaa:bbbb::/64",
  ],
];
for (const [label, headers, want] of cases) {
  const got = await addrOf(headers);
  check(`address key: ${label} -> ${want}`, got === want, got);
}

await resetGuard();
await awayFromMinuteEdge();
const NOHDR = { anon: true, headers: null };
check("no header, clean: the right code works", (await lookupAs(NOHDR, "SHAPE3")).length === 1);
for (let i = 0; i < 10; i++) {
  // A spoofer making up a new junk value every time still lands in one key.
  await lookupAs(
    { anon: true, headers: fromIp(`junk-${i}-${Math.random()}`) },
    `JNK${String(i).padStart(3, "0")}`,
  );
}
check(
  "10 failures with 10 different junk addresses: the junk key is locked",
  (await lookupAs({ anon: true, headers: fromIp("still-junk") }, "SHAPE3")).length === 0,
);
check(
  "while a real address is unaffected",
  (await lookupAs({ anon: true, headers: fromIp("192.0.2.50") }, "SHAPE3")).length === 1,
);
await resetGuard();
for (let i = 0; i < 10; i++) {
  await lookupAs(
    { anon: true, headers: fromIp(`2001:db8:1:2:${i.toString(16)}::1`) },
    `V6X${String(i).padStart(3, "0")}`,
  );
}
check(
  "IPv6: 10 failures rotating inside one /64 lock the whole /64",
  (await lookupAs({ anon: true, headers: fromIp("2001:db8:1:2:abcd::77") }, "SHAPE3")).length === 0,
);
check(
  "a different /64 is unaffected",
  (await lookupAs({ anon: true, headers: fromIp("2001:db8:1:3::1") }, "SHAPE3")).length === 1,
);

// --- A signed-in caller rotating addresses: the account limit -------------------------
await resetGuard();
await awayFromMinuteEdge();
for (let i = 0; i < 10; i++) {
  const e = await claimAs(
    { uid: NEW1, headers: fromIp(`203.0.113.${100 + i}`) },
    `CLX${String(i).padStart(3, "0")}`,
  );
  if (e?.message !== "Invitation code not found or already claimed")
    check(`claim guess ${i} answered as unknown`, false, e);
}
const lockedUser = await claimAs({ uid: NEW1, headers: fromIp("203.0.113.200") }, "USER88");
check(
  "10 failed claims from one account on 10 addresses: the right code is refused from an 11th",
  lockedUser?.message === "Invitation code not found or already claimed",
  lockedUser,
);
check(
  "the account's lookups are refused too (same account key)",
  (await lookupAs({ uid: NEW1, headers: fromIp("203.0.113.201") }, "USER88")).length === 0,
);
check(
  "no profile was made for the locked account",
  Number(
    (await asOwner(() => one(`SELECT count(*) AS n FROM user_profiles WHERE id = $1`, [NEW1]))).n,
  ) === 0,
);
const otherUser = await claimAs({ uid: NEW4, headers: fromIp("203.0.113.202") }, "USER88");
check("another new account on a clean address claims it", otherUser === null, otherUser);
check(
  "and it is hers",
  (
    await asOwner(() =>
      one(`SELECT user_id, status FROM helper_profiles WHERE id = $1`, [invites.USER88]),
    )
  ).user_id === NEW4,
);

// --- Join spam (an ended member's account) --------------------------------------------
await resetGuard();
await awayFromMinuteEdge();
const JOINER = { uid: OLD, headers: fromIp("198.18.0.5") };
for (let i = 0; i < 10; i++) await joinAs(JOINER, `JNX${String(i).padStart(3, "0")}`);
const lockedJoin = await joinAs(JOINER, "JOIN66");
check(
  "10 failed joins, then the right code: refused as unknown",
  lockedJoin?.message === "Invitation code not found or already claimed",
  lockedJoin,
);
const minuteJ = await countIn("invite_guard.global_minute", 60);
for (let i = 0; i < 5; i++) {
  const e = await joinAs({ uid: U, headers: fromIp("198.18.0.6") }, "JOIN66");
  if (e?.message !== "This account is still employed in a household")
    check("employed join error", false, e);
}
const anonClaim = await claimAs({ anon: true, headers: fromIp("198.18.0.7") }, "ZZZZZZ");
check(
  "errors that aren't about the code count nothing (still employed x5, anon claim)",
  (await countIn("invite_guard.global_minute", 60)) === minuteJ &&
    /permission denied|Not authenticated/.test(anonClaim?.message ?? ""),
  { minuteJ, now: await countIn("invite_guard.global_minute", 60), anonClaim },
);
await ageWindow(await slotOf(`user:${OLD}`));
await ageWindow(await slotOf("addr:ip4:198.18.0.5"));
const joined = await joinAs(JOINER, "JOIN66");
check("after the window the ended member joins with it", joined === null, joined);

// --- Flag spam ------------------------------------------------------------------------
await resetGuard();
await awayFromMinuteEdge();
const FLAGGER = { anon: true, headers: fromIp("203.0.113.55") };
const flagIds = [];
for (let i = 0; i < 15; i++) {
  await caller(FLAGGER);
  const r = await one(FLAG, ["FLAG44", "wage", `note ${i}`]);
  flagIds.push(r.id);
}
const stored = Number(
  (
    await asOwner(() =>
      one(`SELECT count(*) AS n FROM invite_flags WHERE invite_id = $1`, [invites.FLAG44]),
    )
  ).n,
);
check("15 flags with a valid code: 10 stored", stored === 10, stored);
check(
  "calls 11 to 15 still answer with an id (the app treats that as success)",
  flagIds.slice(10).every((id) => typeof id === "string" && id.length === 36),
  flagIds.slice(10),
);
check(
  "and that id is an existing flag of this invite",
  Number(
    (
      await asOwner(() =>
        one(`SELECT count(*) AS n FROM invite_flags WHERE id = $1 AND invite_id = $2`, [
          flagIds[14],
          invites.FLAG44,
        ]),
      )
    ).n,
  ) === 1,
);
check("valid flags count no failures", (await countIn("invite_guard.global_minute", 60)) === 0);
await asOwner(() => q(`DELETE FROM invite_flags WHERE invite_id = $1`, [invites.FLAG44]));
await caller(FLAGGER);
await q(FLAG, ["FLAG44", "x".repeat(500), "y".repeat(10000)]);
const long = await asOwner(() =>
  one(`SELECT length(field) AS f, length(note) AS n FROM invite_flags WHERE invite_id = $1`, [
    invites.FLAG44,
  ]),
);
check(
  "an oversized field and note are cut to 40 and 2000 characters",
  long.f === 40 && long.n === 2000,
  long,
);
await caller(FLAGGER);
await q(FLAG, ["FLAG44", "other", null]);
check(
  "a flag with no note still works (NULL stays NULL)",
  (
    await asOwner(() =>
      one(`SELECT note FROM invite_flags WHERE invite_id = $1 AND field = 'other'`, [
        invites.FLAG44,
      ]),
    )
  ).note === null,
);
const WRONGFLAG = { anon: true, headers: fromIp("203.0.113.56") };
for (let i = 0; i < 10; i++) await flagAs(WRONGFLAG, `FLX${String(i).padStart(3, "0")}`);
const lockedFlag = await flagAs(WRONGFLAG, "FLAG44");
check(
  "10 wrong-code flags from an address, then the right code: refused as unknown",
  lockedFlag?.message === "Invitation code not found",
  lockedFlag,
);

// --- Still bounded after a big spoofed attack ----------------------------------------
await resetGuard();
await awayFromMinuteEdge();
for (let i = 0; i < 400; i++) {
  await lookupAs(
    { anon: true, headers: fromIp(`10.${i >> 8}.${i & 255}.1`) },
    `BIG${String(i).padStart(3, "0")}`,
  );
}
const relsAfter = Number(
  (await asOwner(() => one(`SELECT count(*) AS n FROM pg_class WHERE relkind IN ('r', 'p')`))).n,
);
check(
  "400 guesses from 400 addresses: no table was created anywhere (relation count unchanged)",
  relsAfter === relsBefore,
  { relsBefore, relsAfter },
);
check(
  "and the guard is still exactly 130 sequences",
  Number(
    (
      await asOwner(() =>
        one(
          `SELECT count(*) AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'invite_guard'`,
        ),
      )
    ).n,
  ) === 130,
);
check(
  "only the first 20 of those were even checked (the breaker), the rest refused",
  (await countIn("invite_guard.global_hour", 3600)) <= 21,
  await countIn("invite_guard.global_hour", 3600),
);

// --- The installed app's whole sign-up, replayed --------------------------------------
await resetGuard();
await awayFromMinuteEdge();
const PHONE = { anon: true, headers: fromIp("112.198.0.10") }; // a PH mobile carrier address
// welcome.tsx: a typo first, then the real code.
check("welcome: a typo reads as unknown", (await lookupAs(PHONE, "FLOW90")).length === 0);
check("welcome: the real code is found", (await lookupAs(PHONE, "FLOW99")).length === 1);
// review-terms.tsx: the same lookup again.
check("review-terms: found again", (await lookupAs(PHONE, "FLOW99")).length === 1);
// flag-terms.tsx: she flags the wage before claiming.
await caller(PHONE);
const fid = await one(FLAG, ["FLOW99", "wage", "Napag-usapan ay 10000"]);
check("flag-terms: the flag is stored and its id returned", typeof fid.id === "string");
// claim-account.tsx: lookup, sign up (a new account), claim.
check("claimProfile: lookup found", (await lookupAs(PHONE, "FLOW99")).length === 1);
await caller({ uid: NEW2, headers: fromIp("112.198.0.10") });
const claimed = await one(CLAIM, ["FLOW99"]);
check(
  "claimProfile: claim_helper_invite returns helper_id, household_id, full_name",
  claimed?.helper_id === invites.FLOW99 &&
    claimed?.household_id === H &&
    claimed?.full_name === "Cora",
  claimed,
);
check("after claiming, the code reads as unknown", (await lookupAs(PHONE, "FLOW99")).length === 0);
check(
  "her one typo and the post-claim check cost 2 of her 10",
  (await countIn(await slotOf("addr:ip4:112.198.0.10"), 900)) === 2,
  await countIn(await slotOf("addr:ip4:112.198.0.10"), 900),
);

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
