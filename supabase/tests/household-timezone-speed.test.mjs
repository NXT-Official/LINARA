// Runs fix-household-timezone-speed.sql against a real Postgres (PGlite).
// A Manila household, a missing one and NULL never read the server's time
// zone list (a spy counts the reads); every other zone is still checked; and
// the answer matches the original function's for every value tried, hostile
// ones included. Grants survive, and running it twice is safe.
//
//   node supabase/tests/household-timezone-speed.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/household-timezone-speed.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-household-timezone-speed.sql`;
const db = new PGlite();
let failures = 0;
const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
  );
};
const value = async (sql, params = []) =>
  Object.values((await db.query(sql, params)).rows[0] ?? {})[0];

// The original, as add-household-timezone-and-cutoffs.sql created it.
const original = /CREATE OR REPLACE FUNCTION public\.household_timezone[\s\S]*?\n\$\$;/.exec(
  readFileSync(`${REPO}/add-household-timezone-and-cutoffs.sql`, "utf8").replace(/\r\n/g, "\n"),
)[0];

await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated;
  CREATE TABLE public.households (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), timezone TEXT DEFAULT 'Asia/Manila');
  ${original}
  REVOKE EXECUTE ON FUNCTION public.household_timezone(UUID) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.household_timezone(UUID) TO authenticated;
`);
const ZONES = [
  "Asia/Manila",
  "America/New_York",
  "Asia/Dubai",
  "UTC",
  "asia/manila",
  " Asia/Manila",
  "Asia/Manila ",
  "Manila",
  "+08:00",
  "UTC+8",
  "Mars/Olympus",
  "",
  "'; DROP TABLE households; --",
  "亚洲/马尼拉",
  "x".repeat(10_000),
  null,
];
const ids = [];
for (const z of ZONES)
  ids.push(await value("INSERT INTO households (timezone) VALUES ($1) RETURNING id", [z]));
const MISSING = "00000000-0000-4000-8000-000000000000";
const answers = () =>
  Promise.all([...ids, MISSING, null].map((id) => value("SELECT household_timezone($1)", [id])));

const before = await answers();
check("the original keeps a real foreign zone", before[1] === "America/New_York", before[1]);

const sql = readFileSync(MIGRATION, "utf8");
await db.exec(sql);
await db.exec(sql);
const after = await answers();
for (const [i, z] of [...ZONES, "(no such household)", "(null id)"].entries())
  check(`same answer for ${JSON.stringify(z)?.slice(0, 40)}`, after[i] === before[i], [
    before[i],
    after[i],
  ]);
check(
  "every answer is a zone Postgres accepts",
  (
    await Promise.all(after.map((z) => value("SELECT now() AT TIME ZONE $1 IS NOT NULL", [z])))
  ).every(Boolean),
);

const can = (role) =>
  value("SELECT has_function_privilege($1, 'public.household_timezone(uuid)', 'EXECUTE')", [role]);
check("signed-in users may still call it", (await can("authenticated")) === true);
check("a revoked role stays revoked", (await can("anon")) === false);
check(
  "still SECURITY DEFINER, STABLE, on a fixed search_path",
  (await value(
    "SELECT prosecdef AND provolatile = 's' AND proconfig = ARRAY['search_path=public'] FROM pg_proc WHERE proname = 'household_timezone'",
  )) === true,
);

// The spy: a view of the same name that counts reads, found first because
// this test (only) puts public ahead of pg_catalog for the function.
await db.exec(`
  CREATE SEQUENCE public.list_reads;
  CREATE VIEW public.pg_timezone_names AS
    SELECT n.name FROM (SELECT nextval('public.list_reads') AS r OFFSET 0) s, pg_catalog.pg_timezone_names n WHERE s.r > 0;
  ALTER FUNCTION public.household_timezone(UUID) SET search_path = public, pg_catalog;
`);
const reads = async (id) => {
  const n = () =>
    value("SELECT CASE WHEN is_called THEN last_value ELSE 0 END::int FROM list_reads");
  const start = await n();
  const answer = await value("SELECT household_timezone($1)", [id]);
  return { reads: (await n()) - start, answer };
};
const ny = await reads(ids[1]);
check("the spy works: a foreign zone is still checked", ny.reads > 0, ny);
const junk = await reads(ids[10]);
check("an unknown zone is still checked", junk.reads > 0 && junk.answer === "Asia/Manila", junk);
for (const [label, id] of [
  ["Manila", ids[0]],
  ["a NULL zone", ids[15]],
  ["a missing household", MISSING],
  ["a NULL id", null],
]) {
  const r = await reads(id);
  check(`${label} never reads the list`, r.reads === 0 && r.answer === "Asia/Manila", r);
}

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
