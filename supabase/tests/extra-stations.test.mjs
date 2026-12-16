// Runs add-extra-stations.sql against a real Postgres (PGlite): a staff member
// can carry extra station tags besides her main station. Each tag has to be one
// of the household's stations (spelled its way), never the main one, never
// twice, at most 4; a rename follows into the tags; removing a station only
// carried as a tag just drops the tag, while one somebody has as MAIN is still
// refused; and a helper can't change her own (the same rule as her station).
//
//   node supabase/tests/extra-stations.test.mjs
//
// EXTRA_SQL=<file> swaps the file under test (used to prove the test goes red
// against a version without the guard).
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const SQL_UNDER_TEST = process.env.EXTRA_SQL ?? `${REPO}/add-extra-stations.sql`;
const db = new PGlite();
let failures = 0;

const as = async (uid) => db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
  );
};
const fails = async (sql, params = []) => {
  try {
    await q(sql, params);
    return null;
  } catch (err) {
    return err.message;
  }
};
// Reads and set-up as the database owner, then back to the signed-in role.
const su = async (fn) => {
  await db.exec(`RESET ROLE`);
  try {
    return await fn();
  } finally {
    await db.exec(`SET ROLE authenticated`);
  }
};
const extrasOf = async (id) =>
  su(
    async () =>
      (await q(`SELECT extra_stations FROM helper_profiles WHERE id = $1`, [id]))[0]
        ?.extra_stations,
  );
const stationOf = async (id) =>
  su(async () => (await q(`SELECT station FROM helper_profiles WHERE id = $1`, [id]))[0]?.station);
const setExtras = (id, list) =>
  q(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [id, list]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
await db.exec(`
  CREATE FUNCTION public.is_household_manager() RETURNS BOOLEAN LANGUAGE sql STABLE
    SECURITY DEFINER SET search_path = public AS
    $$ SELECT EXISTS (SELECT 1 FROM public.user_profiles WHERE id = auth.uid()
         AND user_type IN ('primary_manager', 'co_manager')) $$;
  CREATE FUNCTION public.my_household_ids() RETURNS SETOF UUID LANGUAGE sql STABLE
    SECURITY DEFINER SET search_path = public AS
    $$ SELECT household_id FROM public.user_profiles WHERE id = auth.uid() $$;
  GRANT EXECUTE ON FUNCTION public.is_household_manager(), public.my_household_ids(),
    public.current_household_id() TO authenticated;
  CREATE TABLE public.house_sops (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL,
    title TEXT NOT NULL,
    station TEXT
  );
  GRANT SELECT ON public.house_sops TO authenticated;
`);

const H = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const BEN = "00000000-0000-0000-0000-00000000000a"; // primary manager of H
const ROSA = "00000000-0000-0000-0000-00000000000b"; // helper in H, main station Cook
const CRUZ = "00000000-0000-0000-0000-00000000000d"; // manager of H2
const P_ROSA = "20000000-0000-0000-0000-000000000001";
const P_ANA = "20000000-0000-0000-0000-000000000002"; // pending, Yaya
const P_LEFT = "20000000-0000-0000-0000-000000000003"; // inactive, Driver
const P_ZED = "20000000-0000-0000-0000-000000000004"; // in H2, Yaya

await db.exec(`
  INSERT INTO auth.users VALUES ('${BEN}'), ('${ROSA}'), ('${CRUZ}');
  INSERT INTO households (id, name) VALUES ('${H}', 'Reyes'), ('${H2}', 'Cruz');
  INSERT INTO user_profiles VALUES
    ('${BEN}', '${H}', 'Ben', 'primary_manager', now()),
    ('${ROSA}', '${H}', 'Rosa', 'helper', now()),
    ('${CRUZ}', '${H2}', 'Cruz', 'primary_manager', now());
  INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status)
  VALUES ('${P_ROSA}', '${ROSA}', '${H}', 'Rosa', 'Cook', 8000, 'monthly', 'ACTIVE'),
         ('${P_ANA}', NULL, '${H}', 'Ana', 'Yaya', 8000, 'monthly', 'PENDING_CLAIM'),
         ('${P_LEFT}', NULL, '${H}', 'Lito', 'Driver', 8000, 'monthly', 'INACTIVE'),
         ('${P_ZED}', NULL, '${H2}', 'Zed', 'Yaya', 8000, 'monthly', 'ACTIVE');
  INSERT INTO house_sops (household_id, title, station) VALUES ('${H}', 'Clean the stove', 'Cook');
`);

await db.exec(readFileSync(`${REPO}/add-household-stations.sql`, "utf8"));
// Who may change her own row: the live trigger, taken from its file.
const writeAccess = readFileSync(`${REPO}/fix-helper-write-access.sql`, "utf8");
const ownGuard = writeAccess.slice(
  writeAccess.indexOf("CREATE OR REPLACE FUNCTION public.helper_profiles_guard_own_update"),
  writeAccess.indexOf("EXECUTE FUNCTION public.helper_profiles_guard_own_update();") +
    "EXECUTE FUNCTION public.helper_profiles_guard_own_update();".length,
);
check("found the helper-write guard to test against", ownGuard.includes("CREATE TRIGGER"));
await db.exec(ownGuard);

await db.exec(readFileSync(SQL_UNDER_TEST, "utf8"));
await db.exec(readFileSync(SQL_UNDER_TEST, "utf8"));
console.log("migration applied twice");

check(
  "the column exists and defaults to none",
  same(
    (await q(`SELECT extra_stations FROM helper_profiles WHERE id = $1`, [P_ANA]))[0]
      ?.extra_stations,
    [],
  ),
);

await db.exec(`SET ROLE authenticated`);
await as(BEN);

// --- the normal case ------------------------------------------------------
await setExtras(P_ANA, ["driver", " LAUNDRY "]);
check(
  "extras are spelled as the household's list spells them",
  same(await extrasOf(P_ANA), ["Driver", "Laundry"]),
  await extrasOf(P_ANA),
);
check("the main station is untouched", (await stationOf(P_ANA)) === "Yaya");

// --- refusals -------------------------------------------------------------
const unknown = await fails(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [
  P_ANA,
  ["Cook", "Pilot"],
]);
check(
  "an unknown extra is refused, by name",
  (unknown ?? "").includes('no station called "Pilot"'),
  unknown,
);
check(
  "and nothing of that save stuck",
  same(await extrasOf(P_ANA), ["Driver", "Laundry"]),
  await extrasOf(P_ANA),
);
for (const bad of ["", "   "]) {
  const err = await fails(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [
    P_ANA,
    [bad],
  ]);
  check(
    `a blank extra (${JSON.stringify(bad)}) is refused`,
    (err ?? "").includes("no station called"),
    err,
  );
}
const injection = await fails(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [
  P_ANA,
  [`Cook'; DROP TABLE helper_profiles; --`],
]);
check(
  "an injection string is just an unknown name",
  (injection ?? "").includes("no station called"),
  injection,
);
check(
  "a name past 30 characters is refused",
  (
    (await fails(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [
      P_ANA,
      ["x".repeat(500)],
    ])) ?? ""
  ).includes("no station called"),
);

// --- tidying --------------------------------------------------------------
await setExtras(P_ANA, ["Cook", "cook", " COOK ", "Driver", "DRIVER"]);
check(
  "duplicates drop, whatever the case",
  same(await extrasOf(P_ANA), ["Cook", "Driver"]),
  await extrasOf(P_ANA),
);
await setExtras(P_ANA, ["yaya", "Cook", "YAYA"]);
check(
  "the main station is dropped from the extras",
  same(await extrasOf(P_ANA), ["Cook"]),
  await extrasOf(P_ANA),
);
await setExtras(P_ANA, ["Laundry", "Cook"]);
check("the order given is kept", same(await extrasOf(P_ANA), ["Laundry", "Cook"]));
await setExtras(P_ANA, []);
check("an empty list is fine", same(await extrasOf(P_ANA), []));
await setExtras(P_ANA, ["Cook", null, "Driver"]);
check(
  "a blank (NULL) entry in the list is skipped",
  same(await extrasOf(P_ANA), ["Cook", "Driver"]),
  await extrasOf(P_ANA),
);

// A NULL list is read as none (decided: coerced, so a client sending null can't wedge a save).
await q(`UPDATE helper_profiles SET extra_stations = NULL WHERE id = $1`, [P_ANA]);
check("a NULL list becomes none", same(await extrasOf(P_ANA), []), await extrasOf(P_ANA));
await q(
  `INSERT INTO helper_profiles (id, household_id, name, station, extra_stations, monthly_rate, payday_interval)
   VALUES ('20000000-0000-0000-0000-0000000000f1', $1, 'Nul', 'Cook', NULL, 1, 'monthly')`,
  [H],
);
check(
  "so does a NULL list on a new person",
  same(await extrasOf("20000000-0000-0000-0000-0000000000f1"), []),
);
await q(
  `INSERT INTO helper_profiles (id, household_id, name, station, extra_stations, monthly_rate, payday_interval)
   VALUES ('20000000-0000-0000-0000-0000000000f2', $1, 'New', 'Yaya', ARRAY['driver', 'YAYA'], 1, 'monthly')`,
  [H],
);
check(
  "a new person's extras are tidied the same way",
  same(await extrasOf("20000000-0000-0000-0000-0000000000f2"), ["Driver"]),
);
check(
  "a new person with an unknown extra is refused",
  (
    (await fails(
      `INSERT INTO helper_profiles (household_id, name, station, extra_stations, monthly_rate, payday_interval)
     VALUES ($1, 'Bad', 'Yaya', ARRAY['Pilot'], 1, 'monthly')`,
      [H],
    )) ?? ""
  ).includes('no station called "Pilot"'),
);

// --- the limit ------------------------------------------------------------
await q(`INSERT INTO household_stations (name) VALUES ('Gardener'), ('Guard')`);
const five = await fails(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [
  P_ANA,
  ["Cook", "Laundry", "Driver", "House", "Gardener"],
]);
check("five extras are refused, with a clear sentence", (five ?? "").includes("at most 4"), five);
await setExtras(P_ANA, ["Cook", "Laundry", "Driver", "House"]);
check("four are fine", (await extrasOf(P_ANA)).length === 4);
check(
  "five entries that collapse to fewer are fine (repeats and the main one don't count)",
  (await fails(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [
    P_ANA,
    ["Cook", "cook", "Yaya", "Driver", "House"],
  ])) === null && same(await extrasOf(P_ANA), ["Cook", "Driver", "House"]),
  await extrasOf(P_ANA),
);
const six = await fails(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [
  P_ANA,
  ["Cook", "Laundry", "Driver", "House", "Gardener", "Guard"],
]);
check("six are refused too", (six ?? "").includes("at most 4"), six);

// --- another household's names -------------------------------------------
await su(() => q(`INSERT INTO household_stations (household_id, name) VALUES ($1, 'Pilot')`, [H2]));
check(
  "another household's station name is refused",
  (
    (await fails(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [
      P_ANA,
      ["Pilot"],
    ])) ?? ""
  ).includes('no station called "Pilot"'),
);
// Moving someone to another household that lacks one of her tags.
await setExtras(P_ANA, ["Guard"]);
const moved = await su(() =>
  fails(`UPDATE helper_profiles SET household_id = $2, station = 'Cook' WHERE id = $1`, [
    P_ANA,
    H2,
  ]),
);
check(
  "moving household with a tag that household lacks is refused",
  (moved ?? "").includes('no station called "Guard"'),
  moved,
);
check("and she stays put", same(await extrasOf(P_ANA), ["Guard"]));
await setExtras(P_ANA, ["Cook", "Driver"]);
const moved2 = await su(() =>
  fails(`UPDATE helper_profiles SET household_id = $2, station = 'Cook' WHERE id = $1`, [
    P_ANA,
    H2,
  ]),
);
check(
  "moving where every name exists works, and the new main is dropped from tags",
  moved2 === null && same(await extrasOf(P_ANA), ["Driver"]),
  { moved2, extras: await extrasOf(P_ANA) },
);
await su(() =>
  q(`UPDATE helper_profiles SET household_id = $2, station = 'Yaya' WHERE id = $1`, [P_ANA, H]),
);
await setExtras(P_ANA, []);

// --- changing the main station -------------------------------------------
await setExtras(P_ANA, ["Cook", "Driver"]);
await q(`UPDATE helper_profiles SET station = 'cook' WHERE id = $1`, [P_ANA]);
check(
  "a new main station leaves the extras",
  same(await extrasOf(P_ANA), ["Driver"]),
  await extrasOf(P_ANA),
);
check("and is spelled the household's way", (await stationOf(P_ANA)) === "Cook");
await q(`UPDATE helper_profiles SET station = 'Yaya' WHERE id = $1`, [P_ANA]);
check(
  "old main station isn't added as an extra by itself",
  same(await extrasOf(P_ANA), ["Driver"]),
);
check(
  "a main station change to an unknown one is still refused",
  (
    (await fails(`UPDATE helper_profiles SET station = 'Pilot' WHERE id = $1`, [P_ANA])) ?? ""
  ).includes('no station called "Pilot"'),
);

// Someone who left: her main station may no longer exist, tags still work.
await su(() => q(`UPDATE helper_profiles SET station = 'Gardener' WHERE id = $1`, [P_LEFT]));
await q(`DELETE FROM household_stations WHERE name = 'Gardener'`);
await setExtras(P_LEFT, ["House"]);
check(
  "someone who left keeps her old main station and can still carry tags",
  same(await extrasOf(P_LEFT), ["House"]) && (await stationOf(P_LEFT)) === "Gardener",
);

// --- rename follows -------------------------------------------------------
await setExtras(P_ANA, ["Cook", "Driver"]);
await setExtras(P_LEFT, ["Cook", "House"]);
await su(() =>
  q(`UPDATE helper_profiles SET extra_stations = ARRAY['Cook'] WHERE id = $1`, [P_ZED]),
);
await q(
  `UPDATE household_stations SET name = 'Kitchen' WHERE household_id = $1 AND name = 'Cook'`,
  [H],
);
check(
  "a rename follows into extras, in place",
  same(await extrasOf(P_ANA), ["Kitchen", "Driver"]),
  await extrasOf(P_ANA),
);
check(
  "including for someone who left",
  same(await extrasOf(P_LEFT), ["Kitchen", "House"]),
  await extrasOf(P_LEFT),
);
check(
  "another household's tag with the same name stays",
  same(await extrasOf(P_ZED), ["Cook"]),
  await extrasOf(P_ZED),
);
check("main stations follow as before", (await stationOf(P_ROSA)) === "Kitchen");
check(
  "and the house's SOPs",
  (await su(
    async () => (await q(`SELECT station FROM house_sops WHERE household_id = $1`, [H]))[0].station,
  )) === "Kitchen",
);
await q(
  `UPDATE household_stations SET name = 'kitchen' WHERE household_id = $1 AND name = 'Kitchen'`,
  [H],
);
check(
  "a case-only rename follows too",
  same(await extrasOf(P_ANA), ["kitchen", "Driver"]),
  await extrasOf(P_ANA),
);
await q(
  `UPDATE household_stations SET name = 'Cook' WHERE household_id = $1 AND lower(name) = 'kitchen'`,
  [H],
);
check(
  "and back",
  same(await extrasOf(P_ANA), ["Cook", "Driver"]) && (await stationOf(P_ROSA)) === "Cook",
);

// --- removing -------------------------------------------------------------
// Rosa has Cook as MAIN, Ana has it as a tag: refused, and the tag survives.
await su(() => q(`DELETE FROM helper_profiles WHERE id = '20000000-0000-0000-0000-0000000000f1'`));
const refused = await fails(
  `DELETE FROM household_stations WHERE household_id = $1 AND name = 'Cook'`,
  [H],
);
check(
  "a station someone current has as MAIN is still refused",
  (refused ?? "").includes("1 person is on"),
  refused,
);
check(
  "and nobody's tag was touched by the refusal",
  same(await extrasOf(P_ANA), ["Cook", "Driver"]),
);
// Only a tag (Guard): the tag goes, no error.
await setExtras(P_ANA, ["Guard", "Driver"]);
await setExtras(P_LEFT, ["Guard"]);
await su(() =>
  q(`UPDATE helper_profiles SET extra_stations = ARRAY['House'] WHERE id = $1`, [P_ZED]),
);
const dropped = await fails(
  `DELETE FROM household_stations WHERE household_id = $1 AND name = 'Guard'`,
  [H],
);
check("a station only carried as a tag can be removed", dropped === null, dropped);
check("and the tag goes from them", same(await extrasOf(P_ANA), ["Driver"]), await extrasOf(P_ANA));
check("including someone who left", same(await extrasOf(P_LEFT), []), await extrasOf(P_LEFT));
check("their other tags stay", same(await extrasOf(P_ZED), ["House"]));
check("the main station isn't changed", (await stationOf(P_ANA)) === "Yaya");
// Same name in another household isn't touched by this household's delete.
await su(() =>
  q(`UPDATE helper_profiles SET extra_stations = ARRAY['Driver'] WHERE id = $1`, [P_ZED]),
);
await setExtras(P_ANA, ["Laundry"]);
await q(`DELETE FROM household_stations WHERE household_id = $1 AND name = 'Laundry'`, [H]);
check(
  "removing a station leaves another household's same-named tag alone",
  same(await extrasOf(P_ZED), ["Driver"]),
);
check("and drops it here", same(await extrasOf(P_ANA), []));
await q(`INSERT INTO household_stations (name) VALUES ('Laundry')`);

// --- who may change her own ----------------------------------------------
await setExtras(P_ROSA, ["Driver"]);
await as(ROSA);
const ownExtras = await fails(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [
  P_ROSA,
  ["House"],
]);
check(
  "a helper can't change her own extras",
  (ownExtras ?? "").includes("Only your availability"),
  ownExtras,
);
const ownStation = await fails(`UPDATE helper_profiles SET station = 'House' WHERE id = $1`, [
  P_ROSA,
]);
check(
  "(the same rule as her station)",
  (ownStation ?? "").includes("Only your availability"),
  ownStation,
);
check(
  "her extras are as the manager left them",
  same(await extrasOf(P_ROSA), ["Driver"]),
  await extrasOf(P_ROSA),
);
const ownEmpty = await fails(`UPDATE helper_profiles SET extra_stations = '{}' WHERE id = $1`, [
  P_ROSA,
]);
check("nor can she clear them", (ownEmpty ?? "").includes("Only your availability"), ownEmpty);
const ownNull = await fails(`UPDATE helper_profiles SET extra_stations = NULL WHERE id = $1`, [
  P_ROSA,
]);
check("nor null them", (ownNull ?? "").includes("Only your availability"), ownNull);
const other = await fails(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [
  P_ANA,
  ["House"],
]);
await as(BEN);
check("nor a colleague's", same(await extrasOf(P_ANA), []), {
  other,
  extras: await extrasOf(P_ANA),
});
await as(ROSA);
check(
  "she can still set her availability",
  (await fails(`UPDATE helper_profiles SET manual_status = 'available' WHERE id = $1`, [
    P_ROSA,
  ])) === null,
);
// A manager of another household can't touch H's tags.
await as(CRUZ);
await q(`UPDATE helper_profiles SET extra_stations = ARRAY['Driver'] WHERE id = $1`, [P_ANA]);
check(
  "another household's manager can't change them",
  same(await extrasOf(P_ANA), []),
  await extrasOf(P_ANA),
);
await as(BEN);

// --- twice is safe, and still guarded ------------------------------------
await su(() => db.exec(readFileSync(SQL_UNDER_TEST, "utf8")));
check(
  "running the file again keeps the data",
  same(await extrasOf(P_ROSA), ["Driver"]),
  await extrasOf(P_ROSA),
);
check(
  "and the guard is still there",
  (
    (await fails(`UPDATE helper_profiles SET extra_stations = $2 WHERE id = $1`, [
      P_ANA,
      ["Pilot"],
    ])) ?? ""
  ).includes("no station called"),
);
check(
  "exactly one guard trigger and one drop-tag trigger",
  (await su(
    async () =>
      (
        await q(
          `SELECT count(*)::int AS n FROM pg_trigger
         WHERE tgname IN ('helper_profiles_station_guard', 'household_stations_drop_tag') AND NOT tgisinternal`,
        )
      )[0].n,
  )) === 2,
);

// Deleting a whole household (account deletion) removes its stations one by
// one. Removing one must not re-check her other tags against stations the same
// delete already took, or the household can never be deleted.
const delErr = await su(async () => {
  await q(
    `UPDATE helper_profiles SET extra_stations = '{Cook,Laundry,Driver}', status = 'INACTIVE' WHERE id = $1`,
    [P_ZED],
  );
  try {
    await q(`DELETE FROM households WHERE id = $1`, [H2]);
    return null;
  } catch (err) {
    return err.message;
  }
});
check("a household with tagged staff can still be deleted", delErr === null, delErr);
check(
  "and its stations went with it",
  (await su(
    async () =>
      (
        await q(`SELECT count(*)::int AS n FROM household_stations WHERE household_id = $1`, [H2])
      )[0].n,
  )) === 0,
);

await db.exec(`RESET ROLE`);
console.log(failures === 0 ? "\nall passed" : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
