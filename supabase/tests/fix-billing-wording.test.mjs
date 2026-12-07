// Runs fix-billing-wording.sql against a real Postgres (PGlite), on the full
// billing chain as it is live. Wording only: every re-created body must equal
// its source file's latest definition with only the agreed strings replaced,
// with the same owner, grants, security and search_path; each new message
// reads exactly right, singular and plural; and no message in these functions
// (or any other loaded one) still says Normal, kasambahay or remote admin.
//
//   node supabase/tests/fix-billing-wording.test.mjs
//   MIGRATION=/path/to/broken-copy.sql node supabase/tests/fix-billing-wording.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-billing-wording.sql`;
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
// The exact text, not a pattern: wording is the thing under test.
const expectMessage = async (label, fn, message) => {
  try {
    await fn();
    check(label, false, "no error");
  } catch (e) {
    check(label, e.message === message, e.message);
  }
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

// --- The live chain (as billing-renewal-and-trials.test.mjs), plus rest off --
await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
await db.exec("CREATE ROLE service_role");
await db.exec(`
  CREATE TABLE public.pantry_items (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), household_id UUID NOT NULL, name TEXT NOT NULL);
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
  ALTER TABLE rest_off_requests ADD COLUMN start_time TIME, ADD COLUMN end_time TIME,
                                ADD COLUMN reason TEXT, ADD COLUMN created_at TIMESTAMPTZ DEFAULT now();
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
  "add-billing-renewal-and-trials.sql",
  "staff-pay-hr-linara-team.sql",
  "add-rest-off-validation.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}
await db.exec(`GRANT ALL ON public.app_switches TO authenticated`);

// Each re-created function, the file its latest definition is in, and the
// only replacements allowed in its body.
const FUNCTIONS = [
  [
    "billing_create_payment(uuid,text,text,text,jsonb)",
    "add-billing-plan-changes.sql",
    [
      [
        "'Add-ons are for paid monthly or yearly plans: Normal and Premium.'",
        "'Add-ons are for paid monthly or yearly plans.'",
      ],
      [
        "'Only a household''s primary manager pays for its plan.'",
        "'Only a household''s main manager pays for its plan.'",
      ],
    ],
  ],
  [
    "billing_assert_room(uuid,text)",
    "add-billing-idempotency.sql",
    [
      [
        "WHEN 'kasambahay' THEN 'kasambahay' ELSE 'co-manager' END",
        "WHEN 'kasambahay' THEN 'member' ELSE 'co-manager' END",
      ],
      [
        "WHEN 'kasambahay' THEN 'kasambahay' ELSE 'co-managers' END",
        "WHEN 'kasambahay' THEN 'members' ELSE 'co-managers' END",
      ],
      [
        `        SELECT pv.name INTO v_name FROM public.billing_plan_versions pv
         WHERE pv.id = public.billing_sub_version(v_sub);`,
        `        -- The plan's name as it is sold now (its current published version),
        -- not the name the subscriber's own version was published under.
        SELECT pv.name INTO v_name FROM public.billing_plan_versions pv
         WHERE pv.id = COALESCE(public.billing_current_version(v_sub ->> 'planId'),
                                public.billing_sub_version(v_sub));`,
      ],
    ],
  ],
  [
    "billing_assert_active(uuid,uuid)",
    "add-billing-pause.sql",
    [["'This kasambahay is paused on the plan,", "'This member is paused on the plan,"]],
  ],
  [
    "billing_save_selection(uuid[],uuid[])",
    "add-billing-pause.sql",
    [
      [
        "RAISE EXCEPTION 'Pick up to % kasambahay.', v_limits ->> 'kasambahay';",
        "RAISE EXCEPTION 'Pick up to % %.', v_limits ->> 'kasambahay',\n            CASE WHEN (v_limits ->> 'kasambahay')::int = 1 THEN 'member' ELSE 'members' END;",
      ],
      [
        "'Pick kasambahay from the households that stay active.'",
        "'Pick members from the households that stay active.'",
      ],
    ],
  ],
  [
    "billing_guard_managers()",
    "add-billing.sql",
    [["'remote_admin', 'Remote admin');", "'remote_admin', 'Remote manager');"]],
  ],
  [
    "billing_guard_manager_invites()",
    "add-billing.sql",
    [["'remote_admin', 'Remote admin');", "'remote_admin', 'Remote manager');"]],
  ],
  [
    "create_manager_invite(text)",
    "add-household-managers.sql",
    [["'Invite a co-manager or a remote admin'", "'Invite a co-manager or a remote manager'"]],
  ],
  [
    "households_remote_admin_guard()",
    "add-household-managers.sql",
    [
      [
        "'A remote admin can change the grocery budget,",
        "'A remote manager can change the grocery budget,",
      ],
    ],
  ],
  [
    "cancel_rest_off_request(uuid)",
    "add-rest-off-validation.sql",
    [
      [
        "'Forbidden: only the kasambahay who asked, or a manager, can cancel this'",
        "'Forbidden: only the member who asked, or a manager, can cancel this'",
      ],
    ],
  ],
];
const meta = async (sig) =>
  one(
    `SELECT p.prosrc AS src, p.prosecdef AS secdef, p.proconfig::text AS config,
            p.provolatile AS vol, p.proowner::regrole::text AS owner, p.proacl::text AS acl,
            pg_get_function_result(p.oid) AS result, pg_get_function_arguments(p.oid) AS args,
            p.prolang::regclass::text AS lang
       FROM pg_proc p WHERE p.oid = to_regprocedure($1)`,
    [`public.${sig}`],
  );
const lf = (s) => s.replace(/\r\n/g, "\n");

await as(null);
const before = {};
for (const [sig, file] of FUNCTIONS) {
  before[sig] = await meta(sig);
  // The latest definition really is the one loaded last: its body is in that file.
  check(
    `setup: ${sig} is the definition from ${file}`,
    Boolean(before[sig]) &&
      lf(readFileSync(`${REPO}/${file}`, "utf8")).includes(lf(before[sig].src)),
  );
}
const triggersBefore = await q(
  `SELECT tgrelid::regclass::text AS t, tgname, tgfoid::regproc::text AS f, tgtype
     FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1, 2`,
);

await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log("migration applied twice");

// --- Only the wording changed ------------------------------------------------
await as(null);
for (const [sig, , reps] of FUNCTIONS) {
  const b = before[sig];
  const a = await meta(sig);
  let expected = lf(b.src);
  for (const [from, to] of reps) expected = expected.split(from).join(to);
  check(`${sig}: body is the source with only the wording replaced`, lf(a.src) === expected);
  check(
    `${sig}: same owner, grants, security, search_path, volatility, arguments and result`,
    ["secdef", "config", "vol", "owner", "acl", "result", "args", "lang"].every(
      (k) => a[k] === b[k],
    ),
    Object.fromEntries(
      ["secdef", "config", "vol", "owner", "acl", "result", "args"].map((k) => [k, a[k]]),
    ),
  );
}
const triggersAfter = await q(
  `SELECT tgrelid::regclass::text AS t, tgname, tgfoid::regproc::text AS f, tgtype
     FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1, 2`,
);
check(
  "no trigger added, dropped or re-pointed",
  JSON.stringify(triggersAfter) === JSON.stringify(triggersBefore),
);

// The owner's check query in APPLY-2026-12-02.md: every row true.
const applyCheck = readFileSync(`${REPO}/APPLY-2026-12-02.md`, "utf8").match(
  /-- 1\. Wording: expect 9 rows, every one "true"\.\n([\s\S]*?\) AS e\(fn, text\);)/,
)?.[1];
const applyRows = applyCheck ? await q(applyCheck) : [];
check(
  "APPLY-2026-12-02.md's check query: 9 rows, all true",
  applyRows.length === 9 && applyRows.every((r) => r.updated === true),
  applyRows.filter((r) => !r.updated),
);

// --- No customer-visible text says the old words -----------------------------
// String literals in a body, comments left out.
const literals = (src) => {
  const out = [];
  for (let i = 0; i < src.length; i++) {
    if (src.startsWith("--", i)) {
      i = src.indexOf("\n", i);
      if (i < 0) break;
    } else if (src.startsWith("/*", i)) {
      i = src.indexOf("*/", i) + 1;
    } else if (src[i] === "'") {
      let s = "";
      for (i++; i < src.length; i++) {
        if (src[i] === "'" && src[i + 1] === "'") {
          s += "'";
          i++;
        } else if (src[i] === "'") break;
        else s += src[i];
      }
      out.push(s);
    }
  }
  return out;
};
// Identifiers that stay (keys, ids, roles), never shown as words.
const IDENTIFIERS = new Set(["kasambahay", "extra_kasambahay", "normal", "remote_admin"]);
const oldWords = (src) =>
  literals(src).filter(
    (s) => /normal|kasambahay|remote[ _-]?admin/i.test(s) && !IDENTIFIERS.has(s),
  );
for (const [sig] of FUNCTIONS) {
  const found = oldWords((await meta(sig)).src);
  check(`${sig}: no message says Normal, kasambahay or remote admin`, found.length === 0, found);
}
const everywhere = [];
for (const r of await q(
  `SELECT p.oid::regprocedure::text AS sig, p.prosrc AS src FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prolang IN (SELECT oid FROM pg_language WHERE lanname IN ('sql', 'plpgsql'))`,
)) {
  for (const s of oldWords(r.src)) everywhere.push(`${r.sig}: ${s}`);
}
check(
  "no loaded function anywhere still has one in a literal",
  everywhere.length === 0,
  everywhere,
);

// --- The people ---------------------------------------------------------------
const M = "00000000-0000-0000-0000-00000000000a"; // primary of H (older) and H3
const U1 = "00000000-0000-0000-0000-00000000000b"; // member in H, the longest there
const U2 = "00000000-0000-0000-0000-00000000000c"; // member in H
const RA = "00000000-0000-0000-0000-00000000000d"; // remote manager of H
const CM = "00000000-0000-0000-0000-00000000000e"; // co-manager of H
const X = "00000000-0000-0000-0000-00000000000f"; // primary of H2, another family
const H = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const H3 = "10000000-0000-0000-0000-000000000003";
const HP1 = "20000000-0000-0000-0000-000000000001";
const HP2 = "20000000-0000-0000-0000-000000000002";
const HP3 = "20000000-0000-0000-0000-000000000003"; // open invite in H
const HP4 = "20000000-0000-0000-0000-000000000004"; // open invite in H
const HP5 = "20000000-0000-0000-0000-000000000005"; // open invite in H3
const R1 = "40000000-0000-0000-0000-000000000001"; // U1's rest-off request

const setSub = async (planId) => {
  if (planId === "free") {
    await svc(`DELETE FROM billing_subscriptions WHERE manager_id = $1`, [M]);
    return;
  }
  await svc(
    `INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, addons, status,
                                        current_period_start, current_period_end)
     VALUES ($1, billing_current_version($2), 'monthly', '[]', 'active', now() - interval '1 day', now() + interval '20 days')
     ON CONFLICT (manager_id) DO UPDATE SET plan_version_id = EXCLUDED.plan_version_id, status = 'active',
       addons = '[]', current_period_start = EXCLUDED.current_period_start,
       current_period_end = EXCLUDED.current_period_end, cancel_at_period_end = false`,
    [M, planId],
  );
};
const addInvite = (household) =>
  svc(
    `INSERT INTO helper_profiles (household_id, name, station, monthly_rate, payday_interval)
     VALUES ($1, 'New', 'Yaya', 8000, 'monthly')`,
    [household],
  );

await svc(
  `INSERT INTO auth.users VALUES ('${M}'), ('${U1}'), ('${U2}'), ('${RA}'), ('${CM}'), ('${X}')`,
);
await svc(`INSERT INTO households (id, name) VALUES ('${H}', 'Reyes Household'), ('${H2}', 'Cruz Household'),
                                                  ('${H3}', 'Batangas House')`);
await svc(`INSERT INTO user_profiles VALUES
  ('${M}', '${H}', 'Ben Reyes', 'primary_manager', now()),
  ('${U1}', '${H}', 'Marites Santos', 'helper', now()),
  ('${U2}', '${H}', 'Lorna Cruz', 'helper', now()),
  ('${RA}', '${H}', 'Tito Ramon', 'remote_admin', now()),
  ('${CM}', '${H}', 'Ana Lim', 'co_manager', now()),
  ('${X}', '${H2}', 'Joy Cruz', 'primary_manager', now())`);
await setSub("premium");
await svc(`INSERT INTO household_managers (household_id, user_id, role, added_at) VALUES
  ('${H}', '${M}', 'primary_manager', '2026-01-01'), ('${H3}', '${M}', 'primary_manager', '2026-06-01'),
  ('${H2}', '${X}', 'primary_manager', '2026-01-01'),
  ('${H}', '${CM}', 'co_manager', '2026-02-01'), ('${H}', '${RA}', 'remote_admin', '2026-02-02')
  ON CONFLICT DO NOTHING`);
await svc(`INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval, status, created_at) VALUES
  ('${HP1}', '${U1}', '${H}', 'Marites', 'Yaya', 8000, 'semi_monthly', 'ACTIVE', '2026-02-01'),
  ('${HP2}', '${U2}', '${H}', 'Lorna', 'Cook', 8000, 'semi_monthly', 'ACTIVE', '2026-03-01'),
  ('${HP3}', NULL, '${H}', 'Nena', 'Laundry', 8000, 'semi_monthly', 'PENDING_CLAIM', '2026-04-01'),
  ('${HP4}', NULL, '${H}', 'Rosa', 'Garden', 8000, 'semi_monthly', 'PENDING_CLAIM', '2026-05-01'),
  ('${HP5}', NULL, '${H3}', 'Ising', 'Yaya', 8000, 'semi_monthly', 'PENDING_CLAIM', '2026-07-01')`);
await svc(
  `INSERT INTO rest_off_requests (id, helper_id, rest_date, minutes) VALUES ('${R1}', '${HP1}', current_date + 3, 120)`,
);
// The console renames Normal to Pro by publishing a new version (plan step 1),
// and a plan that includes no members, to reach the "doesn't include" text.
await as(null);
await db.exec(`
  INSERT INTO billing_plan_versions (plan_id, version, name, description, price_monthly, price_annual,
                                     trial_days, features, limits, price_placeholder, published_at)
  SELECT plan_id, 2, 'Pro', description, price_monthly, price_annual, trial_days, features, limits,
         price_placeholder, now()
    FROM billing_plan_versions WHERE plan_id = 'normal' AND version = 1;
  INSERT INTO billing_plans (id, status, display_order) VALUES ('solo', 'published', 9);
  INSERT INTO billing_plan_versions (plan_id, version, name, price_monthly, features, limits, published_at)
  SELECT 'solo', 1, 'Solo', 9900, features, '{"households": 1, "kasambahay": 0, "co_managers": 0}', now()
    FROM billing_plan_versions WHERE plan_id = 'free'`);

// --- Members: the limit, singular and plural ----------------------------------
await setSub("free");
await expectMessage(
  "Free, 5 members already: one more is refused, '1 member' singular",
  () => addInvite(H),
  "The Free plan allows 1 member, and you have 5.",
);
await setSub("normal");
await expectMessage(
  "Pro (the console's new name, read from the plan): '3 members' plural",
  () => addInvite(H),
  "The Pro plan allows 3 members, and you have 5.",
);
// A subscriber still on Normal v1 (published before the rename) reads the
// plan's name as sold now.
await svc(
  `UPDATE billing_subscriptions
      SET plan_version_id = (SELECT id FROM billing_plan_versions WHERE plan_id = 'normal' AND version = 1)
    WHERE manager_id = $1`,
  [M],
);
check(
  "setup: this subscriber's own version is still named Normal",
  (
    await svc(
      `SELECT pv.name FROM billing_subscriptions s JOIN billing_plan_versions pv ON pv.id = s.plan_version_id
        WHERE s.manager_id = $1`,
      [M],
    )
  )[0].name === "Normal",
);
await expectMessage(
  "on Normal v1: the message names the plan as sold now, Pro",
  () => addInvite(H),
  "The Pro plan allows 3 members, and you have 5.",
);
await setSub("solo");
await expectMessage(
  "a plan with no members: 'doesn't include members'",
  () => addInvite(H),
  "The Solo plan doesn't include members.",
);
// Co-managers and households read as before.
await expectMessage(
  "co-manager wording unchanged",
  async () => {
    await as(M);
    await q(`SELECT * FROM create_manager_invite('co_manager')`);
  },
  "The Solo plan doesn't include co-managers.",
);

// --- Paused member -------------------------------------------------------------
await setSub("free");
await expectMessage(
  "Free, a newer member gets no new task: 'This member is paused'",
  () =>
    svc(`INSERT INTO tickets (household_id, title, helper_id) VALUES ($1, 'Sweep', $2)`, [H, HP2]),
  "This member is paused on the plan, so new tasks and schedule changes for her wait. Choose who stays active on Your plan, or upgrade.",
);
await expectOk("the member there longest still gets one", () =>
  svc(`INSERT INTO tickets (household_id, title, helper_id) VALUES ($1, 'Sweep', $2)`, [H, HP1]),
);
await expectMessage(
  "the household message is unchanged",
  () =>
    svc(`INSERT INTO tickets (household_id, title, helper_id) VALUES ($1, 'Sweep', NULL)`, [H3]),
  "This household is paused on the plan, so nothing new can be added to it. Choose what stays active on Your plan, or upgrade.",
);

// --- Choosing who stays active -------------------------------------------------
await as(M);
await expectMessage(
  "Free: 'Pick up to 1 member.' singular",
  () => q(`SELECT billing_save_selection($1, $2)`, [[H], [HP1, HP2]]),
  "Pick up to 1 member.",
);
await setSub("normal");
await as(M);
await expectMessage(
  "Pro: 'Pick up to 3 members.' plural",
  () => q(`SELECT billing_save_selection($1, $2)`, [[H], [HP1, HP2, HP3, HP4]]),
  "Pick up to 3 members.",
);
await expectMessage(
  "a member from a household that isn't kept",
  () => q(`SELECT billing_save_selection($1, $2)`, [[H], [HP5]]),
  "Pick members from the households that stay active.",
);
await expectMessage(
  "the household limit message is unchanged",
  () => q(`SELECT billing_save_selection($1, $2)`, [[H, H3], []]),
  "Pick up to 1 households.",
);
await expectOk("a valid pick still saves (old web call shape)", () =>
  q(`SELECT billing_save_selection($1, $2)`, [[H], [HP1, HP2]]),
);
const [saved] = await svc(
  `SELECT households, kasambahay FROM billing_active_selection WHERE manager_id = $1`,
  [M],
);
check("and is stored in the same columns", saved?.kasambahay?.length === 2, saved);
await as(U1);
await expectMessage(
  "a member can't save a pick",
  () => q(`SELECT billing_save_selection($1, $2)`, [[H], [HP1]]),
  "Only a household's primary manager manages its plan.",
);
await as(CM);
await expectMessage(
  "nor a co-manager",
  () => q(`SELECT billing_save_selection($1, $2)`, [[H], [HP1]]),
  "Only a household's primary manager manages its plan.",
);
await asAnon();
await expectError(
  "anon can't call it at all",
  () => q(`SELECT billing_save_selection($1, $2)`, [[H], [HP1]]),
  /permission denied/,
);

// --- Paying: main manager ---
await expectMessage(
  "a co-manager can't be the one who pays: 'main manager'",
  () => svc(`SELECT billing_create_payment($1, 'plan', 'premium', 'monthly', '[]'::jsonb)`, [CM]),
  "Only a household's main manager pays for its plan.",
);

// --- Add-ons -------------------------------------------------------------------
await setSub("free");
await expectMessage(
  "Free: add-ons message names no plan",
  () =>
    svc(`SELECT billing_create_payment($1, 'addons', NULL, NULL, $2::jsonb)`, [
      M,
      '[{"addonId": "extra_kasambahay", "quantity": 1}]',
    ]),
  "Add-ons are for paid monthly or yearly plans.",
);
await setSub("normal");
const addon = (
  await svc(`SELECT billing_create_payment($1, 'addons', NULL, NULL, $2::jsonb) AS p`, [
    M,
    '[{"addonId": "extra_kasambahay", "quantity": 1}]',
  ])
)[0].p;
check(
  "Pro: buying an extra member still prices it (50 pesos a month)",
  addon.amount === 5000 && addon.description === "Pro add-ons",
  addon,
);
for (const uid of [M, U1]) {
  await as(uid);
  await expectError(
    `${uid === M ? "the manager" : "a member"} can't start a payment without the server key`,
    () => q(`SELECT billing_create_payment($1, 'addons', NULL, NULL, '[]'::jsonb)`, [M]),
    /permission denied/,
  );
}
await as(M);
await expectError(
  "nor call the internal checks",
  () => q(`SELECT billing_assert_room($1, 'kasambahay')`, [M]),
  /permission denied/,
);
await expectError(
  "or the pause check",
  () => q(`SELECT billing_assert_active($1, $2)`, [H, HP1]),
  /permission denied/,
);

// --- Remote manager ------------------------------------------------------------
await as(M);
await expectMessage(
  "Pro has no remote managers: inviting one",
  () => q(`SELECT * FROM create_manager_invite('remote_admin')`),
  "Remote manager isn't on this household's plan.",
);
await expectMessage(
  "nor making a co-manager one",
  () => q(`SELECT set_manager_role($1, 'remote_admin')`, [CM]),
  "Remote manager isn't on this household's plan.",
);
await expectMessage(
  "an unknown role to invite",
  () => q(`SELECT * FROM create_manager_invite('owner')`),
  "Invite a co-manager or a remote manager",
);
await as(CM);
await expectMessage(
  "a co-manager still can't invite",
  () => q(`SELECT * FROM create_manager_invite('co_manager')`),
  "Only the primary manager can do that",
);
await setSub("premium");
await as(M);
const inv = await one(`SELECT * FROM create_manager_invite('remote_admin')`);
check(
  "Premium: inviting a remote manager works (same role key)",
  inv?.role === "remote_admin",
  inv,
);

await as(RA);
await expectMessage(
  "a remote manager changing the household's name",
  () => q(`UPDATE households SET name = 'Mine now' WHERE id = $1`, [H]),
  "A remote manager can change the grocery budget, not the household's other settings",
);
await expectOk("but can still set the grocery budget", () =>
  q(`UPDATE households SET petty_cash_budget = 2000 WHERE id = $1`, [H]),
);

// --- Rest off -------------------------------------------------------------------
await as(U2);
await expectMessage(
  "another member can't cancel her rest-off request",
  () => q(`SELECT * FROM cancel_rest_off_request($1)`, [R1]),
  "Forbidden: only the member who asked, or a manager, can cancel this",
);
await as(RA);
await expectMessage(
  "nor a remote manager",
  () => q(`SELECT * FROM cancel_rest_off_request($1)`, [R1]),
  "Forbidden: only the member who asked, or a manager, can cancel this",
);
await as(X);
await expectMessage(
  "another household's manager doesn't even find it",
  () => q(`SELECT * FROM cancel_rest_off_request($1)`, [R1]),
  "Rest-off request not found",
);
await as(U1);
const cancelled = await one(`SELECT * FROM cancel_rest_off_request($1)`, [R1]);
check("she can cancel her own", cancelled?.resulting_status === "cancelled", cancelled);

if (failures) {
  console.log(`\n${failures} FAILED`);
  process.exit(1);
}
console.log("\nall passed");
