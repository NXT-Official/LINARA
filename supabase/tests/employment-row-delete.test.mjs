// Runs fix-employment-row-delete.sql against a real Postgres (PGlite), on the
// employment, claim, managers, leave, pay, wage-history and Privacy Wall chain
// as it is on dev today (fix-privacy-wall-user-id.sql and fix-vale-integrity.sql
// applied). helper_profiles_manager_delete (fix-helper-write-access.sql) let a
// main or co-manager DELETE any employment row of the household through the
// API, and the delete cascaded to her private notes, vales, payslips, rest-owed
// ledger, leave, rest-off and tasks: records the household must keep (RA 10361)
// and that are hers. Attacked as every role (main, co-, remote manager, the
// member herself, another household's manager) on every kind of row (claimed
// ACTIVE, INACTIVE former employee, a row whose account was deleted, a row
// carrying a single payslip / vale / note / ledger / leave / rest-off / task /
// quick request, a claimed row flipped back to PENDING_CLAIM). Kept: cancelling
// an unanswered invite (the web's cancelInviteFn, with its auto-made wage row
// and shared-house and label settings), renewing then cancelling, re-inviting
// and claiming, joining from a former job, ending an employment, account
// deletion (process_account_deletion), deleting an auth user, and the
// operator deleting a whole household (SQL editor and the service key).
//
//   node supabase/tests/employment-row-delete.test.mjs
//   MIGRATION=/path/to/empty-or-broken.sql node supabase/tests/employment-row-delete.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/fix-employment-row-delete.sql`;
const db = new PGlite();
let failures = 0;
let passes = 0;

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const check = (label, ok, detail) => {
  if (ok) passes++;
  else failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}${detail !== undefined ? ` -> ${JSON.stringify(detail)}` : ""}`,
  );
};
const errorOf = async (fn) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e.message;
  }
};
const scenario = async (name, fn) => {
  console.log(`\n--- ${name}`);
  try {
    await fn();
  } catch (e) {
    check(`${name}: ran to the end`, false, e.message);
  }
  await db.exec("RESET ROLE");
};
// A signed-in user (API caller), the service key, or the owner (SQL editor).
const as = async (uid) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""]);
  await db.query("SELECT set_config('request.headers', $1, false)", [
    JSON.stringify({ "x-forwarded-for": "203.0.113.7" }),
  ]);
  if (uid) await db.exec("SET ROLE authenticated");
};
const owner = async (sql, params) => {
  await as(null);
  return q(sql, params);
};

// --- The chain ------------------------------------------------------------------------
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
  ALTER TABLE payslips DROP COLUMN payout_reference_id;
  ALTER TABLE user_profiles ALTER COLUMN household_id DROP NOT NULL;
  -- vales as architecture.md section 8 and add-payslips-table.sql make it live.
  ALTER TABLE vales
    ADD COLUMN reason TEXT NOT NULL DEFAULT 'gamot',
    ADD COLUMN approved_by UUID REFERENCES public.user_profiles(id),
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
    ADD CONSTRAINT vales_status_check CHECK (status IN ('pending', 'approved', 'declined')),
    DROP CONSTRAINT vales_settled_in_payslip_id_fkey,
    ADD CONSTRAINT vales_settled_in_payslip_id_fkey FOREIGN KEY (settled_in_payslip_id)
      REFERENCES public.payslips(id) ON DELETE SET NULL;
  ALTER TABLE households ADD COLUMN board_closed BOOLEAN NOT NULL DEFAULT false,
                         ADD COLUMN petty_cash_budget NUMERIC(10,2) NOT NULL DEFAULT 1500;
  ALTER TABLE tickets ADD COLUMN suggested BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false,
                      ADD COLUMN routine_id TEXT;
  ALTER TABLE tickets ALTER COLUMN helper_id DROP NOT NULL;
  ALTER TABLE quick_utos ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE appointments ADD COLUMN scheduled_time TIMESTAMPTZ NOT NULL DEFAULT now();
  -- The columns the web's invite insert sends (staging-migration/01-schema.sql).
  ALTER TABLE helper_profiles ADD COLUMN daily_break_duration INTEGER NOT NULL DEFAULT 60,
                              ADD COLUMN created_by UUID,
                              ADD COLUMN employment TEXT CHECK (employment IN ('live-in', 'live-out')),
                              ADD COLUMN phone TEXT,
                              ADD COLUMN break_start TIME, ADD COLUMN break_end TIME;
  ALTER TABLE helper_notes ADD COLUMN done BOOLEAN NOT NULL DEFAULT false,
                           ADD COLUMN voice TEXT,
                           ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now());
  ALTER TABLE rest_off_requests ADD COLUMN start_time TIME, ADD COLUMN end_time TIME;
  ALTER TABLE payout_attempts ADD COLUMN psp_payout_id TEXT, ADD COLUMN failure_reason TEXT,
    ADD COLUMN resolved_at TIMESTAMPTZ;
  CREATE FUNCTION public.ticket_ledger_source(p UUID, a TIMESTAMPTZ, b BOOLEAN, c BOOLEAN)
  RETURNS TEXT LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
  CREATE FUNCTION public.household_today() RETURNS DATE LANGUAGE sql STABLE AS
  $$ SELECT '2026-10-02'::date $$;
  GRANT EXECUTE ON FUNCTION public.household_today() TO authenticated;
  CREATE SCHEMA storage;
  CREATE TABLE storage.objects (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id TEXT NOT NULL, name TEXT NOT NULL);
  CREATE FUNCTION storage.foldername(name TEXT) RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS
  $$ SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT USAGE ON SCHEMA storage TO authenticated;
  GRANT EXECUTE ON FUNCTION storage.foldername(TEXT) TO authenticated;
  GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;
`);
for (const file of [
  "fix-claim-flow-rls-gaps.sql",
  "fix-helper-write-access.sql",
  "add-employment-end.sql",
  "add-pay-periods.sql",
  "add-account-deletion.sql",
  "add-household-managers.sql",
  "add-leave.sql",
  "add-unpaid-leave-pay.sql",
  "add-remote-admin-pay.sql",
  "add-direct-gcash-pay.sql",
  "restrict-create-household.sql",
  "add-pay-hr-switch.sql",
  "separate-gcash-from-pay-hr.sql",
  "add-billing.sql",
  "add-billing-idempotency.sql",
  "add-teams-and-labels.sql",
  "add-teams-plan-guard.sql",
  "add-billing-plan-changes.sql",
  "add-billing-pause.sql",
  "add-helper-invite-expiry.sql",
  "fix-invite-code-guessing.sql",
  "add-wage-history.sql",
  "fix-privacy-wall-user-id.sql",
  "fix-vale-integrity.sql",
]) {
  await db.exec(readFileSync(`${REPO}/${file}`, "utf8"));
}
// The other tables that point at an employment, as live (staging-migration/01-schema.sql),
// that this chain doesn't make: shared staff, team covers, grocery-run shoppers.
await db.exec(`
  CREATE TABLE IF NOT EXISTS public.helper_households (
    helper_id UUID NOT NULL REFERENCES public.helper_profiles(id) ON DELETE CASCADE,
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    PRIMARY KEY (helper_id, household_id)
  );
  CREATE TABLE IF NOT EXISTS public.helper_team_covers (
    helper_id UUID NOT NULL REFERENCES public.helper_profiles(id) ON DELETE CASCADE,
    team_id UUID NOT NULL,
    PRIMARY KEY (helper_id, team_id)
  );
  CREATE TABLE IF NOT EXISTS public.grocery_run_shoppers (
    run_id UUID NOT NULL,
    helper_id UUID NOT NULL REFERENCES public.helper_profiles(id) ON DELETE CASCADE,
    PRIMARY KEY (run_id, helper_id)
  );
  GRANT USAGE ON SCHEMA public TO anon, service_role;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated, anon, service_role;
  GRANT EXECUTE ON FUNCTION auth.uid() TO service_role, anon;
  GRANT USAGE ON SCHEMA auth TO service_role, anon;
  ALTER ROLE service_role BYPASSRLS;
`);
console.log("chain applied");

// --- People and rows -------------------------------------------------------------------
const M = "00000000-0000-0000-0000-00000000000a"; // main manager, H
const C = "00000000-0000-0000-0000-00000000000b"; // co-manager, H
const R = "00000000-0000-0000-0000-00000000000c"; // remote manager, H
const U = "00000000-0000-0000-0000-00000000000d"; // member, ACTIVE in H (HP_U)
const U2 = "00000000-0000-0000-0000-00000000000e"; // member, ACTIVE in H (HP_U2), no records yet
const F = "00000000-0000-0000-0000-00000000000f"; // former member of H (HP_F, INACTIVE), between jobs
const D = "00000000-0000-0000-0000-000000000010"; // former member of H who deletes her account (HP_D)
const M2 = "00000000-0000-0000-0000-000000000011"; // main manager, H2
const U3 = "00000000-0000-0000-0000-000000000012"; // member of H2 (HP_H2)
const N1 = "00000000-0000-0000-0000-000000000013"; // brand-new account, claims a re-invite
const M3 = "00000000-0000-0000-0000-000000000014"; // the only manager of H3, deletes his account
const U4 = "00000000-0000-0000-0000-000000000015"; // member, ACTIVE in H, whose employment is ended (HP_U4)
const H = "10000000-0000-0000-0000-000000000001";
const H2 = "10000000-0000-0000-0000-000000000002";
const H3 = "10000000-0000-0000-0000-000000000003";
const HP_U = "20000000-0000-0000-0000-000000000001";
const HP_U2 = "20000000-0000-0000-0000-000000000002";
const HP_F = "20000000-0000-0000-0000-000000000003";
const HP_D = "20000000-0000-0000-0000-000000000004";
const HP_H2 = "20000000-0000-0000-0000-000000000005";
const HP_U4 = "20000000-0000-0000-0000-000000000006";
const ROW = `household_id, name, station, monthly_rate, payday_interval, status, shift_start, shift_end, weekly_rest_day`;

await owner(
  `INSERT INTO auth.users VALUES ${[M, C, R, U, U2, F, D, M2, U3, N1, M3, U4].map((u) => `('${u}')`).join(", ")}`,
);
await owner(
  `INSERT INTO households (id, name) VALUES ('${H}', 'Reyes'), ('${H2}', 'Cruz'), ('${H3}', 'Lim')`,
);
await owner(`INSERT INTO user_profiles (id, household_id, full_name, user_type) VALUES
  ('${M}', '${H}', 'Ben', 'primary_manager'), ('${C}', '${H}', 'Carla', 'co_manager'),
  ('${R}', '${H}', 'Remy', 'remote_admin'), ('${U}', '${H}', 'Marites', 'helper'),
  ('${U2}', '${H}', 'Josie', 'helper'), ('${F}', NULL, 'Fe', 'helper'), ('${D}', NULL, 'Dina', 'helper'),
  ('${M2}', '${H2}', 'Ana', 'primary_manager'), ('${U3}', '${H2}', 'Linda', 'helper'),
  ('${M3}', '${H3}', 'Lito', 'primary_manager'), ('${U4}', '${H}', 'Nena', 'helper')`);
await owner(`INSERT INTO household_managers (household_id, user_id, role) VALUES
  ('${H}', '${M}', 'primary_manager'), ('${H2}', '${M2}', 'primary_manager'), ('${H3}', '${M3}', 'primary_manager')
  ON CONFLICT DO NOTHING`);
for (const mgr of [M, M2, M3]) {
  await owner(
    `INSERT INTO billing_subscriptions (manager_id, plan_version_id, cycle, addons, status, current_period_start, current_period_end)
     VALUES ($1, billing_current_version('premium'), 'monthly', '[]', 'active', now() - interval '1 day', now() + interval '20 days')`,
    [mgr],
  );
}
await owner(`INSERT INTO household_managers (household_id, user_id, role) VALUES
  ('${H}', '${C}', 'co_manager'), ('${H}', '${R}', 'remote_admin') ON CONFLICT DO NOTHING`);
await owner(`UPDATE app_switches SET enabled = true WHERE key = 'staff_pay_hr'`);
await owner(`INSERT INTO helper_profiles (id, user_id, ${ROW}, started_on, created_at) VALUES
  ('${HP_U}', '${U}', '${H}', 'Marites', 'Yaya', 8000, 'semi_monthly', 'ACTIVE', '07:00', '19:00', 0, '2025-01-01', '2025-01-01'),
  ('${HP_U2}', '${U2}', '${H}', 'Josie', 'Cook', 8000, 'semi_monthly', 'ACTIVE', '07:00', '19:00', 0, '2025-01-01', '2025-01-01'),
  ('${HP_F}', '${F}', '${H}', 'Fe', 'Laundry', 8000, 'semi_monthly', 'INACTIVE', '07:00', '19:00', 0, '2025-01-01', '2025-01-01'),
  ('${HP_D}', '${D}', '${H}', 'Dina', 'House', 8000, 'semi_monthly', 'INACTIVE', '07:00', '19:00', 0, '2025-01-01', '2025-01-01'),
  ('${HP_H2}', '${U3}', '${H2}', 'Linda', 'Yaya', 8000, 'semi_monthly', 'ACTIVE', '07:00', '19:00', 0, '2025-01-01', '2025-01-01'),
  ('${HP_U4}', '${U4}', '${H}', 'Nena', 'Hardin', 8000, 'semi_monthly', 'ACTIVE', '07:00', '19:00', 0, '2025-01-01', '2025-01-01')`);

// What a household and a member leave behind (made as the owner).
let slipN = 0;
const RECORDS = {
  payslip: async (hp) => {
    slipN++;
    const start = new Date(Date.UTC(2024, 0, 1 + slipN * 3)).toISOString().slice(0, 10);
    await owner(
      `INSERT INTO payslips (helper_id, cutoff_start, cutoff_end, base_pay, statutory_employee_share, net_pay, payout_channel_code, payout_status)
       VALUES ($1, $2::date, $2::date + 1, 4000, 200, 3800, 'PH_GCASH', 'succeeded')`,
      [hp, start],
    );
  },
  vale: (hp) =>
    owner(
      `INSERT INTO vales (helper_id, amount, reason, status) VALUES ($1, 500, 'gamot', 'declined')`,
      [hp],
    ),
  note: (hp) => owner(`INSERT INTO helper_notes (helper_id, text) VALUES ($1, 'private')`, [hp]),
  ledger: (hp) =>
    owner(`INSERT INTO ledger_entries (helper_id, duration_minutes) VALUES ($1, 90)`, [hp]),
  leave: (hp) =>
    owner(
      `INSERT INTO leave_requests (helper_id, start_date, end_date, days, status, kind) VALUES ($1, '2025-03-03', '2025-03-03', 1, 'approved', 'sil')`,
      [hp],
    ),
  "rest-off": (hp) =>
    owner(
      `INSERT INTO rest_off_requests (helper_id, rest_date, minutes, status) VALUES ($1, '2025-03-04', 60, 'approved')`,
      [hp],
    ),
  task: (hp) =>
    owner(
      `INSERT INTO tickets (household_id, title, helper_id, status) SELECT household_id, 'Sweep', id, 'done' FROM helper_profiles WHERE id = $1`,
      [hp],
    ),
  "quick request": (hp) =>
    owner(`INSERT INTO quick_utos (recipient_id, content) VALUES ($1, 'Buy rice')`, [hp]),
};
// Everything but a quick request: its foreign key has no ON DELETE action, so one
// would block the delete by itself until the nightly purge clears it.
for (const kind of Object.keys(RECORDS)) if (kind !== "quick request") await RECORDS[kind](HP_U);
await RECORDS.payslip(HP_F);
await RECORDS.vale(HP_F);
await RECORDS.payslip(HP_D);
await RECORDS.ledger(HP_D);
await RECORDS.payslip(HP_H2);
await RECORDS.vale(HP_H2);

// An unanswered invite as the web makes it (people.actions.ts inviteHelperFn), by a manager.
let codeN = 0;
const invite = async (who, household = H, name = "Invited") => {
  codeN++;
  const code = `CODE${String(codeN).padStart(2, "0")}`;
  await as(who);
  const row = await one(
    `INSERT INTO helper_profiles (${ROW}, invite_code, invite_expires_at, created_by)
     VALUES ($1, $2, 'Hardin', 8000, 'semi_monthly', 'PENDING_CLAIM', '07:00', '19:00', 0, $3, now() + interval '7 days', $4)
     RETURNING id`,
    [household, name, code, who],
  );
  await db.exec("RESET ROLE");
  return { id: row.id, code };
};

// --- The file, twice ---------------------------------------------------------------------
await as(null);
const applyErr = await errorOf(async () => {
  await db.exec(readFileSync(MIGRATION, "utf8"));
  await db.exec(readFileSync(MIGRATION, "utf8"));
});
check("applies, twice", applyErr === null, applyErr);
console.log(`migration applied twice: ${MIGRATION.split(/[\\/]/).pop()}`);

const exists = async (hp) =>
  (await owner(`SELECT 1 FROM helper_profiles WHERE id = $1`, [hp])).length === 1;
const countOf = async (table, hp, col = "helper_id") =>
  Number((await owner(`SELECT count(*) AS n FROM ${table} WHERE ${col} = $1`, [hp]))[0].n);
const recordsOf = async (hp) => ({
  payslips: await countOf("payslips", hp),
  vales: await countOf("vales", hp),
  notes: await countOf("helper_notes", hp),
  ledger: await countOf("ledger_entries", hp),
  leave: await countOf("leave_requests", hp),
  restOff: await countOf("rest_off_requests", hp),
  tasks: await countOf("tickets", hp),
  utos: await countOf("quick_utos", hp, "recipient_id"),
});
// The web's cancelInviteFn: DELETE ... WHERE id AND status = 'PENDING_CLAIM' RETURNING id.
const cancelInvite = async (who, hp) => {
  await as(who);
  try {
    const rows = await q(
      `DELETE FROM helper_profiles WHERE id = $1 AND status = 'PENDING_CLAIM' RETURNING id`,
      [hp],
    );
    return { err: null, n: rows.length };
  } catch (e) {
    return { err: e.message, n: 0 };
  }
};
// Any API delete (PostgREST DELETE helper_profiles?id=eq.<id>).
const apiDelete = async (who, hp) => {
  await as(who);
  try {
    const res = await db.query(`DELETE FROM helper_profiles WHERE id = $1`, [hp]);
    return { err: null, n: res.affectedRows ?? 0 };
  } catch (e) {
    return { err: e.message, n: 0 };
  }
};
const END_INSTEAD = /end (her|the) employment/i;
// Refused: the row and every record on it are exactly as before.
const kept = async (label, who, hp, { message = false } = {}) => {
  const before = await recordsOf(hp);
  const r = await apiDelete(who, hp);
  const after = await recordsOf(hp);
  const ok =
    (await exists(hp)) &&
    JSON.stringify(before) === JSON.stringify(after) &&
    (r.err !== null || r.n === 0) &&
    (!message || END_INSTEAD.test(r.err ?? ""));
  check(label, ok, { r, after });
};

// --- Every role on a claimed, ACTIVE member with history ------------------------------------
await scenario("a claimed, ACTIVE member with history", async () => {
  await kept("main manager can't delete her employment row (told to end it instead)", M, HP_U, {
    message: true,
  });
  await kept("co-manager can't either", C, HP_U, { message: true });
  await kept("remote manager can't", R, HP_U);
  await kept("she can't delete her own row", U, HP_U);
  await kept("her coworker can't", U2, HP_U);
  await kept("another household's manager can't", M2, HP_U);
  const r = await cancelInvite(M, HP_U);
  check("the web's cancel-invite call on her does nothing", r.n === 0 && (await exists(HP_U)), r);
});

await scenario("a claimed row flipped back to PENDING_CLAIM", async () => {
  await as(M);
  const flip = await errorOf(() =>
    q(`UPDATE helper_profiles SET status = 'PENDING_CLAIM' WHERE id = $1`, [HP_U2]),
  );
  const st = (await owner(`SELECT status FROM helper_profiles WHERE id = $1`, [HP_U2]))[0].status;
  if (flip === null && st === "PENDING_CLAIM") {
    const r = await cancelInvite(M, HP_U2);
    check(
      "then 'cancelling' it as an invite is refused (she claimed it)",
      r.err !== null && (await exists(HP_U2)),
      r,
    );
    await owner(`UPDATE helper_profiles SET status = 'ACTIVE' WHERE id = $1`, [HP_U2]);
  } else {
    check("the status flip itself is refused, so nothing to cancel", await exists(HP_U2), {
      flip,
      st,
    });
  }
});

// --- Former employees ---------------------------------------------------------------------------
await scenario("an INACTIVE former employee", async () => {
  await kept("main manager can't delete her old employment", M, HP_F);
  await kept("co-manager can't", C, HP_F);
  await kept("another household's manager can't", M2, HP_F);
});

// --- Every single kind of record, on a row with no account -----------------------------------------
await scenario("one record of each kind, on a row with no account", async () => {
  for (const kind of Object.keys(RECORDS)) {
    for (const status of ["INACTIVE", "PENDING_CLAIM"]) {
      const hp = (
        await owner(
          `INSERT INTO helper_profiles (${ROW}, started_on) VALUES ($1, $2, 'House', 8000, 'semi_monthly', $3, '07:00', '19:00', 0, '2025-01-01') RETURNING id`,
          [H, `${kind} ${status}`, status],
        )
      )[0].id;
      await RECORDS[kind](hp);
      await kept(
        `${status}, user_id NULL, holding a ${kind}: the main manager can't delete it`,
        M,
        hp,
      );
      if (status === "PENDING_CLAIM") {
        const r = await cancelInvite(C, hp);
        check(
          `  nor can the co-manager 'cancel' it as an invite`,
          r.err !== null && (await exists(hp)),
          r,
        );
      }
    }
  }
});

// --- Account deleted, then the manager tries -------------------------------------------------------
await scenario(
  "a former member deletes her account; her records stay and stay undeletable",
  async () => {
    const before = await recordsOf(HP_D);
    const r = await owner(`SELECT process_account_deletion($1) AS r`, [D]);
    check("account deletion still works (a definer function)", !!r[0]?.r, r[0]?.r);
    const row = (
      await owner(`SELECT user_id, status FROM helper_profiles WHERE id = $1`, [HP_D])
    )[0];
    check(
      "her employment row is kept, unlinked",
      row?.user_id === null && row?.status === "INACTIVE",
      row,
    );
    const after = await recordsOf(HP_D);
    check(
      "her payslip and ledger rows are kept",
      after.payslips === before.payslips && after.ledger === before.ledger && after.payslips === 1,
      after,
    );
    await kept("main manager can't delete it now", M, HP_D);
    await as(M);
    const flip = await errorOf(() =>
      q(`UPDATE helper_profiles SET status = 'PENDING_CLAIM' WHERE id = $1`, [HP_D]),
    );
    await kept(`nor after setting it back to PENDING_CLAIM (${flip ?? "flip allowed"})`, M, HP_D);
  },
);

// --- What must keep working ---------------------------------------------------------------------------
await scenario("cancelling an unanswered invite", async () => {
  for (const [who, uid] of [
    ["main manager", M],
    ["co-manager", C],
  ]) {
    const inv = await invite(uid);
    // The settings a manager may put on an invite: shared to another house, a team cover.
    await owner(`INSERT INTO helper_households (helper_id, household_id) VALUES ($1, $2)`, [
      inv.id,
      H3,
    ]);
    await owner(
      `INSERT INTO helper_team_covers (helper_id, team_id) VALUES ($1, gen_random_uuid())`,
      [inv.id],
    );
    const wages = await countOf("helper_wage_rates", inv.id);
    const r = await cancelInvite(uid, inv.id);
    check(
      `${who} cancels it (its auto-made wage row and settings go with it)`,
      r.err === null &&
        r.n === 1 &&
        !(await exists(inv.id)) &&
        wages === 1 &&
        (await countOf("helper_wage_rates", inv.id)) === 0 &&
        (await countOf("helper_households", inv.id)) === 0,
      { r, wages },
    );
  }
  const inv = await invite(M);
  let r = await apiDelete(R, inv.id);
  check(
    "a remote manager still can't (as before: the policy is main and co-managers')",
    r.n === 0 && (await exists(inv.id)),
    r,
  );
  r = await apiDelete(M2, inv.id);
  check("another household's manager can't", r.n === 0 && (await exists(inv.id)), r);
  r = await apiDelete(U, inv.id);
  check("a member can't", r.n === 0 && (await exists(inv.id)), r);
  // Renewed (new code, new expiry), then cancelled.
  await as(M);
  const renewErr = await errorOf(() => q(`SELECT * FROM renew_helper_invite($1)`, [inv.id]));
  check("renewing the invite still works", renewErr === null, renewErr);
  r = await cancelInvite(M, inv.id);
  check("and the renewed invite can be cancelled", r.n === 1 && !(await exists(inv.id)), r);
  // Through the service key (the Business Console) nothing is in the way.
  const inv2 = await invite(M);
  await as(null);
  await db.exec("SET ROLE service_role");
  const svc = await errorOf(() => q(`DELETE FROM helper_profiles WHERE id = $1`, [inv2.id]));
  await db.exec("RESET ROLE");
  check("the service key can delete an invite", svc === null && !(await exists(inv2.id)), svc);
});

await scenario("re-invite flows", async () => {
  // Cancelled, invited again, claimed by a brand-new account.
  const first = await invite(M, H, "Nena");
  let r = await cancelInvite(M, first.id);
  check("cancel the first invite", r.n === 1, r);
  const again = await invite(M, H, "Nena");
  await as(N1);
  const claim = await errorOf(() =>
    q(`SELECT * FROM claim_helper_invite(p_invite_code := $1)`, [again.code]),
  );
  const claimed = (
    await owner(`SELECT user_id, status FROM helper_profiles WHERE id = $1`, [again.id])
  )[0];
  check(
    "the new invite is claimed",
    claim === null && claimed?.user_id === N1 && claimed?.status === "ACTIVE",
    { claim, claimed },
  );
  await kept("and once claimed it can't be deleted", M, again.id, { message: true });
  r = await cancelInvite(M, again.id);
  check("nor 'cancelled' as an invite", r.n === 0 && (await exists(again.id)), r);
  // A former employee invited back: joins with her existing account.
  const back = await invite(M2, H2, "Fe");
  await as(F);
  const join = await errorOf(() =>
    q(`SELECT * FROM join_household_with_invite(p_invite_code := $1)`, [back.code]),
  );
  const joined = (
    await owner(`SELECT user_id, status FROM helper_profiles WHERE id = $1`, [back.id])
  )[0];
  check(
    "a former employee joins a new household with her account",
    join === null && joined?.user_id === F,
    { join, joined },
  );
  await kept("her old employment row in H still can't be deleted", M, HP_F);
  await kept("nor her new one in H2", M2, back.id);
});

await scenario("ending an employment", async () => {
  await as(M);
  await RECORDS.payslip(HP_U4);
  await as(M);
  const err = await errorOf(() => q(`SELECT end_helper_employment($1, '2026-10-01')`, [HP_U4]));
  const row = (
    await owner(`SELECT status, user_id FROM helper_profiles WHERE id = $1`, [HP_U4])
  )[0];
  check(
    "ending an employment still works and keeps the row as INACTIVE",
    err === null && row?.status === "INACTIVE" && row?.user_id === U4,
    { err, row },
  );
  await kept("and afterwards the row can't be deleted", C, HP_U4);
});

await scenario("deleting an auth user, and the last manager's account", async () => {
  // Deleting a login: user_profiles cascades, the employment's user_id goes NULL, nothing deleted.
  const uErr = await errorOf(() => owner(`DELETE FROM auth.users WHERE id = $1`, [U3]));
  const row = (await owner(`SELECT user_id FROM helper_profiles WHERE id = $1`, [HP_H2]))[0];
  check(
    "deleting a login keeps her employment, unlinked",
    uErr === null && row && row.user_id === null,
    { uErr, row },
  );
  // The last manager of H3 deletes his account: process_account_deletion deletes its
  // unanswered invites (a definer function) and then the empty household.
  const inv = await invite(M3, H3, "Pending");
  const r = await owner(`SELECT process_account_deletion($1) AS r`, [M3]);
  check(
    "the last manager's account deletion still removes the household's open invite and the household",
    !(await exists(inv.id)) &&
      (await owner(`SELECT 1 FROM households WHERE id = $1`, [H3])).length === 0,
    r[0]?.r,
  );
});

await scenario("the operator deletes a whole household", async () => {
  // As delete-test-accounts.sql does it, from the SQL editor: employments first, then the house.
  const err = await errorOf(async () => {
    await owner(`DELETE FROM helper_profiles WHERE household_id = $1`, [H2]);
    await owner(`DELETE FROM households WHERE id = $1`, [H2]);
  });
  check(
    "the SQL editor can still delete every employment (with records) and the household",
    err === null &&
      !(await exists(HP_H2)) &&
      (await countOf("payslips", HP_H2)) === 0 &&
      (await countOf("vales", HP_H2)) === 0 &&
      (await owner(`SELECT 1 FROM households WHERE id = $1`, [H2])).length === 0,
    err,
  );
});

await scenario("the service key deletes a row with records", async () => {
  await as(null);
  await db.exec("SET ROLE service_role");
  const err = await errorOf(() => q(`DELETE FROM helper_profiles WHERE id = $1`, [HP_F]));
  await db.exec("RESET ROLE");
  check(
    "the service key (Business Console, operator scripts) is not held back",
    err === null && !(await exists(HP_F)) && (await countOf("payslips", HP_F)) === 0,
    err,
  );
});

await scenario("the record check can't be called through the API", async () => {
  await as(M);
  const probe = await errorOf(() => q(`SELECT helper_profile_has_records($1) AS r`, [HP_U]));
  check("calling it directly is refused", /internal/.test(probe ?? ""), probe);
});

console.log(failures ? `\n${failures} FAILED, ${passes} passed` : `\nall ${passes} passed`);
process.exit(failures ? 1 : 0);
