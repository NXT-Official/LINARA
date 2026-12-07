// Runs add-grocery-item-author.sql against a real Postgres (PGlite), on the
// grocery chain as live (same setup as grocery-runs.test.mjs), as an attacker:
// nobody may claim someone else wrote a line, change who did afterwards, or
// read it where they can't read the line. Lines made by start_grocery_run get
// the person who started the run; old rows stay unknown (NULL); deleting an
// account still works and forgets the name.
//
//   node supabase/tests/grocery-item-author.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/grocery-item-author.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/add-grocery-item-author.sql`;
const db = new PGlite();
let failures = 0;

const as = async (uid) => db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
  );
};
const expectError = async (label, fn, pattern) => {
  try {
    await fn();
    check(label, false, "no error");
  } catch (e) {
    check(label, pattern.test(e.message), e.message);
  }
};
const expectOk = async (label, fn) => {
  try {
    await fn();
    check(label, true);
  } catch (e) {
    check(label, false, e.message);
  }
};
const asOwner = async (fn) => {
  await db.exec("RESET ROLE");
  try {
    return await fn();
  } finally {
    await db.exec("SET ROLE authenticated");
  }
};
const IMMUTABLE = /^Who added this item can't be changed$/;

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
await db.exec(`
  ALTER TABLE user_profiles ALTER COLUMN household_id DROP NOT NULL;
  ALTER TABLE vales ADD COLUMN approved_by UUID, ADD COLUMN reason TEXT;
  ALTER TABLE households ADD COLUMN board_closed BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE helper_profiles ADD COLUMN employment TEXT, ADD COLUMN break_start TIME,
                              ADD COLUMN break_end TIME;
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
  ALTER TABLE quick_utos ENABLE ROW LEVEL SECURITY;
  CREATE POLICY quick_utos_isolation ON quick_utos FOR ALL USING (
    EXISTS (SELECT 1 FROM helper_profiles hp WHERE hp.id = quick_utos.recipient_id AND hp.household_id = public.current_household_id()));
  CREATE POLICY user_profiles_self_read ON user_profiles FOR SELECT USING (id = auth.uid());
  CREATE POLICY tickets_own_read ON tickets FOR SELECT USING (
    EXISTS (SELECT 1 FROM helper_profiles hp WHERE hp.id = tickets.helper_id AND hp.user_id = auth.uid()));
  CREATE FUNCTION public.ticket_ledger_source(p_helper_id UUID, p_at TIMESTAMPTZ, p_after_hours BOOLEAN, p_emergency BOOLEAN)
  RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT NULL::text $$;
  CREATE TABLE public.pantry_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL,
    name TEXT NOT NULL,
    qty NUMERIC(6,2) NOT NULL,
    unit TEXT NOT NULL,
    par NUMERIC(6,2) NOT NULL,
    category TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE public.grocery_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL,
    name TEXT NOT NULL,
    qty NUMERIC(6,2) NOT NULL,
    unit TEXT NOT NULL,
    pantry_item_id UUID REFERENCES public.pantry_items(id) ON DELETE SET NULL,
    bought BOOLEAN NOT NULL DEFAULT FALSE,
    actual_cost NUMERIC(10,2),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE public.pantry_items ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.grocery_items ENABLE ROW LEVEL SECURITY;
  CREATE POLICY pantry_items_isolation ON public.pantry_items
    FOR ALL USING (household_id = public.current_household_id());
  CREATE POLICY grocery_items_isolation ON public.grocery_items
    FOR ALL USING (household_id = public.current_household_id());
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.pantry_items, public.grocery_items TO authenticated;
`);
for (const file of [
  "fix-helper-write-access.sql",
  "add-account-deletion.sql",
  "add-grocery-restock.sql",
  "add-pantry-roles.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}
await db.exec(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated`);
for (const file of [
  "add-grocery-receipts.sql",
  "add-household-managers.sql",
  "add-helper-task-edit.sql",
  "add-teams-and-labels.sql",
  "add-shared-staff-and-places.sql",
  "add-grocery-runs.sql",
  "add-grocery-pantry-link.sql",
  "add-run-change-limit.sql",
  "add-run-closes-task.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}

const H1 = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const H3 = "10000000-0000-0000-0000-000000000003";
const BEN = "00000000-0000-0000-0000-00000000000a"; // primary of H1 and H2
const JOY = "00000000-0000-0000-0000-00000000000b"; // primary of H3
const ROSA = "00000000-0000-0000-0000-00000000000c"; // H1, pantry lead
const MAY = "00000000-0000-0000-0000-00000000000d"; // H1, runner
const LINA = "00000000-0000-0000-0000-00000000000e"; // H1 before; employment ended
const NENA = "00000000-0000-0000-0000-000000000010"; // H2, runner
const TITO = "00000000-0000-0000-0000-000000000011"; // remote manager of H1
const ANA = "00000000-0000-0000-0000-000000000012"; // co-manager of H1, deletes her account
const HP_ROSA = "20000000-0000-0000-0000-000000000001";
const HP_MAY = "20000000-0000-0000-0000-000000000002";
const HP_LINA = "20000000-0000-0000-0000-000000000003";
const HP_NENA = "20000000-0000-0000-0000-000000000005";
const P_RICE = "50000000-0000-0000-0000-000000000001";
const P_EGGS = "50000000-0000-0000-0000-000000000002";
const G_OLD = "60000000-0000-0000-0000-000000000001";

await db.exec(`
  INSERT INTO auth.users VALUES ('${BEN}'), ('${JOY}'), ('${ROSA}'), ('${MAY}'), ('${LINA}'),
                                ('${NENA}'), ('${TITO}'), ('${ANA}');
  INSERT INTO households (id, name) VALUES ('${H1}', 'Main House'), ('${H2}', 'Beach House'),
                                           ('${H3}', 'Cruz Household');
  INSERT INTO user_profiles VALUES ('${BEN}', '${H1}', 'Ben', 'primary_manager', now()),
                                   ('${JOY}', '${H3}', 'Joy', 'primary_manager', now()),
                                   ('${ROSA}', '${H1}', 'Rosa', 'helper', now()),
                                   ('${MAY}', '${H1}', 'May', 'helper', now()),
                                   ('${LINA}', NULL, 'Lina', 'helper', now()),
                                   ('${NENA}', '${H2}', 'Nena', 'helper', now()),
                                   ('${TITO}', '${H1}', 'Tito', 'remote_admin', now()),
                                   ('${ANA}', '${H1}', 'Ana', 'co_manager', now());
  INSERT INTO household_managers (household_id, user_id, role) VALUES
    ('${H1}', '${BEN}', 'primary_manager'), ('${H2}', '${BEN}', 'primary_manager'),
    ('${H3}', '${JOY}', 'primary_manager'), ('${H1}', '${TITO}', 'remote_admin'),
    ('${H1}', '${ANA}', 'co_manager')
    ON CONFLICT DO NOTHING;
  INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status)
    VALUES ('${HP_ROSA}', '${ROSA}', '${H1}', 'Rosa', 'Cook', 9000, 'semi_monthly', 'ACTIVE'),
           ('${HP_MAY}', '${MAY}', '${H1}', 'May', 'Cook', 8000, 'semi_monthly', 'ACTIVE'),
           ('${HP_LINA}', '${LINA}', '${H1}', 'Lina', 'Yaya', 8000, 'semi_monthly', 'INACTIVE'),
           ('${HP_NENA}', '${NENA}', '${H2}', 'Nena', 'Cook', 8000, 'semi_monthly', 'ACTIVE');
  UPDATE helper_profiles SET pantry_role = 'lead' WHERE id = '${HP_ROSA}';
  INSERT INTO pantry_items (id, household_id, name, qty, unit, par, category)
    VALUES ('${P_RICE}', '${H1}', 'Bigas', 1, 'kg', 5, 'Rice & grains'),
           ('${P_EGGS}', '${H1}', 'Itlog', 0, 'pcs', 12, 'Fresh');
  -- A line from before the file.
  INSERT INTO grocery_items (id, household_id, name, qty, unit) VALUES ('${G_OLD}', '${H1}', 'Asin', 1, 'pack');
`);

// --- Applied (twice), as the owner in the SQL editor --------------------------
// A JWT left set in the editor session must not stamp the old rows.
await as(BEN);
await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(MIGRATION, "utf8"));
await as(null);
console.log("migration applied twice");
const col = await one(
  `SELECT is_nullable, column_default FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'grocery_items' AND column_name = 'added_by'`,
);
check(
  "added_by: nullable, defaults to the caller",
  col?.is_nullable === "YES" && /auth\.uid\(\)/.test(col?.column_default ?? ""),
  col,
);
const fk = await one(
  `SELECT confrelid::regclass::text AS ref, confdeltype AS del FROM pg_constraint
    WHERE conrelid = 'public.grocery_items'::regclass AND contype = 'f'
      AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'public.grocery_items'::regclass AND attname = 'added_by')]`,
);
check(
  "references user_profiles, ON DELETE SET NULL",
  fk?.ref === "user_profiles" && fk?.del === "n",
  fk,
);
check(
  "a line from before the file stays unknown (NULL), even with a JWT set while applying",
  (await one(`SELECT added_by FROM grocery_items WHERE id = $1`, [G_OLD])).added_by === null,
);
check(
  "exactly one guard trigger, however often it's run",
  Number(
    (await one(`SELECT count(*) AS n FROM pg_trigger WHERE tgname = 'grocery_items_zz_added_by'`))
      .n,
  ) === 1,
);

await db.exec(`SET ROLE authenticated`);
const add = (household, name, extra = {}) => {
  const cols = ["household_id", "name", "qty", "unit", ...Object.keys(extra)];
  const vals = [household, name, 1, "pcs", ...Object.values(extra)];
  return one(
    `INSERT INTO grocery_items (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})
     RETURNING id, added_by`,
    vals,
  );
};
const authorOf = async (id) =>
  asOwner(
    async () => (await one(`SELECT added_by FROM grocery_items WHERE id = $1`, [id])).added_by,
  );

// --- Inserts: the author is whoever is signed in -------------------------------
await as(BEN);
const soap = await add(H1, "Sabon");
check("a manager's line (old client, no added_by sent) is his", soap.added_by === BEN, soap);
await as(MAY);
const eggs = await add(H1, "Itlog", { pantry_item_id: P_EGGS });
check("a runner's 'ran out' line is hers", eggs.added_by === MAY, eggs);
const forged = await add(H1, "Bigas", { pantry_item_id: P_RICE, added_by: BEN });
check(
  "a runner naming the manager as author is corrected to herself",
  forged.added_by === MAY,
  forged,
);
const forgedNull = await add(H1, "Kape", { pantry_item_id: P_RICE, added_by: null });
check(
  "sending NULL to hide who added it is corrected too",
  forgedNull.added_by === MAY,
  forgedNull,
);
await as(ROSA);
const ghost = await add(H1, "Suka", { added_by: "99999999-9999-9999-9999-999999999999" });
check(
  "naming an account that doesn't exist doesn't break the insert",
  ghost.added_by === ROSA,
  ghost,
);
const sqlish = await add(H1, "'); DELETE FROM grocery_items; --", { added_by: JOY });
check(
  "a SQL-looking name is just a name, and the author is still the caller",
  sqlish.added_by === ROSA && Number((await one(`SELECT count(*) AS n FROM grocery_items`)).n) >= 6,
  sqlish,
);
await as(TITO);
const tito = await add(H1, "Gatas");
check("a remote manager's line is his (he may add lines today)", tito.added_by === TITO, tito);
await expectError(
  "a forged added_by can't be smuggled in as a non-uuid",
  () => add(H1, "Asukal", { added_by: "Ben" }),
  /invalid input syntax for type uuid/,
);

// --- Who may not insert at all, as before ---------------------------------------
await as(LINA);
await expectError(
  "a member whose employment ended can't add a line (refused by RLS or the runner guard, as before)",
  () => add(H1, "Toyo"),
  /row-level security|namamahala/,
);
await as(JOY);
await expectError(
  "another household's manager can't add to this list",
  () => add(H1, "Toyo"),
  /row-level security/,
);
await as(null);
await expectError(
  "signed out: nothing",
  () => add(H1, "Toyo"),
  /row-level security|permission denied/,
);
await db.exec("SET ROLE anon");
await expectError(
  "the anon role: nothing",
  () => add(H1, "Toyo"),
  /permission denied|row-level security/,
);
await db.exec("SET ROLE authenticated");

// --- Updates: never to someone else -------------------------------------------
await as(BEN);
await expectError(
  "the manager can't re-attribute his own line to a member",
  () => q(`UPDATE grocery_items SET added_by = $1 WHERE id = $2`, [MAY, soap.id]),
  IMMUTABLE,
);
await expectError(
  "nor take credit for a member's line",
  () => q(`UPDATE grocery_items SET added_by = $1 WHERE id = $2`, [BEN, eggs.id]),
  IMMUTABLE,
);
await expectError(
  "nor blank it",
  () => q(`UPDATE grocery_items SET added_by = NULL WHERE id = $1`, [eggs.id]),
  IMMUTABLE,
);
await expectError(
  "nor stamp an old, unknown line",
  () => q(`UPDATE grocery_items SET added_by = $1 WHERE id = $2`, [BEN, G_OLD]),
  IMMUTABLE,
);
await as(ROSA);
await expectError(
  "the pantry lead can't change it",
  () => q(`UPDATE grocery_items SET added_by = $1 WHERE id = $2`, [ROSA, eggs.id]),
  IMMUTABLE,
);
await as(MAY);
await expectError(
  "nor the runner (the runner guard or this one refuses it)",
  () => q(`UPDATE grocery_items SET added_by = $1 WHERE id = $2`, [ROSA, eggs.id]),
  /Who added this item can't be changed|namamahala/,
);
await as(BEN);
await expectOk("editing a line still works and keeps its author", () =>
  q(`UPDATE grocery_items SET name = 'Sabon panlaba', qty = 3 WHERE id = $1`, [soap.id]),
);
await expectOk("re-sending the same author (a whole-row save) is fine", () =>
  q(`UPDATE grocery_items SET added_by = $1, qty = 4 WHERE id = $2`, [BEN, soap.id]),
);
await as(MAY);
await expectOk("a runner ticks a line bought", () =>
  q(`UPDATE grocery_items SET bought = true, actual_cost = 120 WHERE id = $1`, [eggs.id]),
);
check(
  "authors after all that: unchanged",
  (await authorOf(soap.id)) === BEN &&
    (await authorOf(eggs.id)) === MAY &&
    (await authorOf(G_OLD)) === null,
);

// The database itself: may clear (account deletion), never re-attribute.
await expectError(
  "even the owner can't move a line to another author",
  () => asOwner(() => q(`UPDATE grocery_items SET added_by = $1 WHERE id = $2`, [JOY, soap.id])),
  IMMUTABLE,
);
const svcLine = await asOwner(() =>
  one(
    `INSERT INTO grocery_items (household_id, name, qty, unit, added_by) VALUES ($1, 'Server line', 1, 'pcs', $2)
     RETURNING added_by`,
    [H1, ROSA],
  ),
);
check(
  "the server key may name an author when it inserts (no app path does)",
  svcLine.added_by === ROSA,
  svcLine,
);

// --- Reads: as the line, no further --------------------------------------------
await as(MAY);
const seen = await q(`SELECT name, added_by FROM grocery_items WHERE id = $1`, [soap.id]);
check("a member of the house reads who added a pool line", seen[0]?.added_by === BEN, seen);
await as(NENA);
check(
  "a member of another house reads none of these lines, author included",
  (await q(`SELECT added_by FROM grocery_items WHERE household_id = $1`, [H1])).length === 0,
);
await as(JOY);
check(
  "another household's manager reads none",
  (await q(`SELECT added_by FROM grocery_items WHERE household_id = $1`, [H1])).length === 0,
);
await as(LINA);
check(
  "a member whose employment ended reads none",
  (await q(`SELECT added_by FROM grocery_items`)).length === 0,
);

// --- start_grocery_run: lines it makes are the starter's ------------------------
await as(BEN);
const [tpl] = await q(
  `INSERT INTO grocery_templates (household_id, title) VALUES ($1, 'Lingguhang palengke') RETURNING id`,
  [H1],
);
await q(
  `INSERT INTO grocery_template_items (template_id, name, qty, unit) VALUES
     ($1, 'Sabon panlaba', 1, 'pcs'), ($1, 'Sibuyas', 1, 'kg'), ($1, 'Bawang', 1, 'kg')`,
  [tpl.id],
);
await as(ROSA);
const run = (await one(`SELECT start_grocery_run($1) AS id`, [tpl.id])).id;
const onRun = await asOwner(() =>
  q(`SELECT name, added_by FROM grocery_items WHERE run_id = $1 ORDER BY name`, [run]),
);
check(
  "a lead starts a run: new lines are hers, the pool line it took keeps Ben",
  JSON.stringify(onRun) ===
    JSON.stringify([
      { name: "Bawang", added_by: ROSA },
      { name: "Sabon panlaba", added_by: BEN },
      { name: "Sibuyas", added_by: ROSA },
    ]),
  onRun,
);
await as(MAY);
await expectError(
  "a runner still can't start one",
  () => q(`SELECT start_grocery_run($1)`, [tpl.id]),
  /namamahala ng pantry lang/,
);

// --- Deleting an account still works, and forgets her name ----------------------
await as(ANA);
const anas = await add(H1, "Mantika");
check("the co-manager's line is hers", anas.added_by === ANA, anas);
await asOwner(() => q(`SELECT process_account_deletion($1)`, [ANA]));
check(
  "her account deleted: the line stays, author NULL (ON DELETE SET NULL got past the guard)",
  (await authorOf(anas.id)) === null,
);

// --- The guard function isn't callable --------------------------------------------
await as(BEN);
await expectError(
  "nobody calls the guard directly",
  () => q(`SELECT grocery_items_added_by_guard()`),
  /permission denied|trigger functions can only be called as triggers/,
);

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
