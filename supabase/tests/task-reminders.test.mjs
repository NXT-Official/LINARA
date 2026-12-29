// Runs add-task-reminders.sql against a real Postgres (PGlite): a helper on
// her shift gets one "Malapit na" push before a task and one "Ngayon na" push
// when it starts, each naming her next task that day; nothing twice, nothing
// off her shift (before/after hours, rest day, break, time off, leave, quiet
// hours), nothing for tasks that aren't hers to do, and one message per phone.
//
// PGlite has no pg_net, pg_cron or Vault: net.http_post records its calls in
// a table, cron.schedule/unschedule keep a cron.job table, and Vault is a plain
// view. The shift rule is the real one (add-ticket-ledger.sql).
//
//   npm run test:sql
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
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

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
// Columns and tables the live schema has that base-schema.sql doesn't carry.
await db.exec(`
  ALTER TABLE helper_profiles ADD COLUMN break_start TIME, ADD COLUMN break_end TIME;
  ALTER TABLE rest_off_requests ADD COLUMN start_time TIME, ADD COLUMN end_time TIME;
  ALTER TABLE tickets
    ALTER COLUMN helper_id DROP NOT NULL,
    ADD COLUMN actual_end TIMESTAMPTZ,
    ADD COLUMN is_after_hours BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN emergency BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN suggested BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN queued BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN queued_for_shift BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN cancelled_at TIMESTAMPTZ,
    ADD COLUMN duration_minutes INT,
    ADD COLUMN occurrence_date DATE,
    ADD CONSTRAINT tickets_status_check
      CHECK (status IN ('todo', 'in_progress', 'done', 'blocked', 'cancelled'));
  ALTER TABLE ledger_entries
    ADD COLUMN source_type TEXT,
    ADD COLUMN associated_ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
    ADD COLUMN title TEXT NOT NULL DEFAULT '',
    ADD COLUMN kind TEXT NOT NULL DEFAULT 'task',
    ADD COLUMN resolved BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN resolved_at TIMESTAMPTZ,
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();
  CREATE TABLE public.leave_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    helper_id UUID NOT NULL REFERENCES helper_profiles(id) ON DELETE CASCADE,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
  );
  -- The live household_timezone (add-household-timezone-and-cutoffs.sql):
  -- base-schema.sql's always answers Manila.
  CREATE OR REPLACE FUNCTION public.household_timezone(p_household_id UUID)
  RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
  DECLARE v_tz TEXT;
  BEGIN
    SELECT timezone INTO v_tz FROM public.households WHERE id = p_household_id;
    IF v_tz IS NULL OR NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_tz) THEN
      RETURN 'Asia/Manila';
    END IF;
    RETURN v_tz;
  END $$;

  -- pg_net stand-in: records what would be sent. A body containing
  -- net.fail.pattern raises, like a bad request would.
  CREATE SCHEMA net;
  CREATE TABLE net.calls (
    id BIGSERIAL PRIMARY KEY,
    url TEXT, body JSONB, headers JSONB, timeout_milliseconds INT
  );
  CREATE TABLE net.fail (pattern TEXT);
  INSERT INTO net.fail VALUES (NULL);
  CREATE FUNCTION net.http_post(
    url TEXT,
    body JSONB DEFAULT '{}'::jsonb,
    params JSONB DEFAULT '{}'::jsonb,
    headers JSONB DEFAULT '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds INT DEFAULT 5000
  ) RETURNS BIGINT LANGUAGE plpgsql AS $$
  DECLARE v_id BIGINT;
  BEGIN
    IF body::text LIKE '%' || (SELECT pattern FROM net.fail) || '%' THEN
      RAISE EXCEPTION 'simulated pg_net failure';
    END IF;
    INSERT INTO net.calls (url, body, headers, timeout_milliseconds)
    VALUES (url, body, headers, timeout_milliseconds) RETURNING id INTO v_id;
    RETURN v_id;
  END $$;

  -- pg_cron stand-in.
  CREATE SCHEMA cron;
  CREATE TABLE cron.job (
    jobid BIGSERIAL PRIMARY KEY, jobname TEXT, schedule TEXT, command TEXT,
    active BOOLEAN NOT NULL DEFAULT true
  );
  CREATE FUNCTION cron.schedule(p_name TEXT, p_schedule TEXT, p_command TEXT)
  RETURNS BIGINT LANGUAGE sql AS $$
    INSERT INTO cron.job (jobname, schedule, command) VALUES (p_name, p_schedule, p_command)
    RETURNING jobid $$;
  CREATE FUNCTION cron.unschedule(p_jobid BIGINT) RETURNS BOOLEAN LANGUAGE sql AS $$
    WITH d AS (DELETE FROM cron.job WHERE jobid = p_jobid RETURNING 1)
    SELECT EXISTS (SELECT 1 FROM d) $$;
`);
// Supabase grants every new table and function in public to anon and
// authenticated by default; the migration has to take that back itself.
await db.exec(`
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
  GRANT USAGE ON SCHEMA public TO anon;
`);
await db.exec(readFileSync(`${REPO}/add-ticket-ledger.sql`, "utf8"));
await db.exec(readFileSync(`${REPO}/add-push-tokens.sql`, "utf8"));
await db.exec(readFileSync(`${REPO}/add-push-token-pruning.sql`, "utf8"));

const source = readFileSync(`${REPO}/add-task-reminders.sql`, "utf8");
const [migration, schedulePart] = source.split("-- @schedule");
await db.exec(migration);
await db.exec(migration);
console.log("migration applied twice");
// --with-push-locale: every check below runs again on add-push-locale.sql's
// task_reminders_due/send_task_reminders, which must keep all of this as is
// (phones with no language get exactly this Filipino).
if (process.argv.includes("--with-push-locale")) {
  const locale = readFileSync(`${REPO}/add-push-locale.sql`, "utf8");
  await db.exec(locale);
  await db.exec(locale);
  console.log("add-push-locale.sql applied twice on top");
}

// --any-hour: the same checks on stop-shift-reminder-filter.sql, except section
// 5, which turns around: shift, break, rest day and night no longer stop one.
const ANY_HOUR = process.argv.includes("--any-hour");
if (ANY_HOUR) {
  const anyHour = readFileSync(`${REPO}/stop-shift-reminder-filter.sql`, "utf8");
  await db.exec(anyHour);
  await db.exec(anyHour);
  console.log("stop-shift-reminder-filter.sql applied twice on top");
}

// Ids.
const H = "10000000-0000-0000-0000-000000000001"; // Reyes, Manila
const H2 = "10000000-0000-0000-0000-000000000002"; // Cruz, Manila
const HNY = "10000000-0000-0000-0000-000000000003"; // Santos, New York
const BEN = "00000000-0000-0000-0000-00000000000a"; // manager of H
const ROSA = "00000000-0000-0000-0000-00000000000b"; // helper in H (and H2), two phones
const ANA = "00000000-0000-0000-0000-00000000000c"; // helper in H, no phone
const LITO = "00000000-0000-0000-0000-00000000000d"; // left H, phone still signed in
const MILA = "00000000-0000-0000-0000-00000000000e"; // helper in H, long shift
const NINA = "00000000-0000-0000-0000-00000000000f"; // helper in New York
const P_ROSA = "20000000-0000-0000-0000-000000000001";
const P_ANA = "20000000-0000-0000-0000-000000000002";
const P_LITO = "20000000-0000-0000-0000-000000000003";
const P_PEND = "20000000-0000-0000-0000-000000000004";
const P_MILA = "20000000-0000-0000-0000-000000000005";
const P_ROSA2 = "20000000-0000-0000-0000-000000000006"; // Rosa at Cruz's
const P_NINA = "20000000-0000-0000-0000-000000000007";
const ROSA_PHONES = ["ExponentPushToken[rosa-android]", "ExponentPushToken[rosa-iphone]"];

// Shifts: 08:00-17:00, break 12:00-13:00, rest day Sunday (0). Mon 14 Dec
// 2026 is a working day; Sun 13 Dec her rest day. Manila is +08 all year.
await db.exec(`
  INSERT INTO auth.users VALUES ('${BEN}'), ('${ROSA}'), ('${ANA}'), ('${LITO}'), ('${MILA}'), ('${NINA}');
  INSERT INTO households (id, name, timezone) VALUES
    ('${H}', 'Reyes', 'Asia/Manila'), ('${H2}', 'Cruz', 'Asia/Manila'),
    ('${HNY}', 'Santos', 'America/New_York');
  INSERT INTO user_profiles VALUES
    ('${BEN}', '${H}', 'Ben', 'primary_manager', now()),
    ('${ROSA}', '${H}', 'Rosa', 'helper', now()),
    ('${ANA}', '${H}', 'Ana', 'helper', now()),
    ('${LITO}', '${H}', 'Lito', 'helper', now()),
    ('${MILA}', '${H}', 'Mila', 'helper', now()),
    ('${NINA}', '${HNY}', 'Nina', 'helper', now());
  INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval,
                               status, shift_start, shift_end, break_start, break_end, weekly_rest_day)
  VALUES
    ('${P_ROSA}', '${ROSA}', '${H}', 'Rosa', 'Cook', 8000, 'monthly', 'ACTIVE', '08:00', '17:00', '12:00', '13:00', 0),
    ('${P_ANA}', '${ANA}', '${H}', 'Ana', 'Yaya', 8000, 'monthly', 'ACTIVE', '08:00', '17:00', '12:00', '13:00', 0),
    ('${P_LITO}', '${LITO}', '${H}', 'Lito', 'Driver', 8000, 'monthly', 'INACTIVE', '08:00', '17:00', NULL, NULL, 0),
    ('${P_PEND}', NULL, '${H}', 'Nena', 'House', 8000, 'monthly', 'PENDING_CLAIM', '08:00', '17:00', NULL, NULL, 0),
    ('${P_MILA}', '${MILA}', '${H}', 'Mila', 'House', 8000, 'monthly', 'ACTIVE', '05:00', '23:59', NULL, NULL, 0),
    ('${P_ROSA2}', '${ROSA}', '${H2}', 'Rosa', 'Cook', 8000, 'monthly', 'ACTIVE', '07:00', '19:00', NULL, NULL, 0),
    ('${P_NINA}', '${NINA}', '${HNY}', 'Nina', 'Yaya', 8000, 'monthly', 'ACTIVE', '08:00', '17:00', NULL, NULL, 0);
  INSERT INTO push_tokens (token, user_id, platform) VALUES
    ('${ROSA_PHONES[0]}', '${ROSA}', 'android'),
    ('${ROSA_PHONES[1]}', '${ROSA}', 'ios'),
    ('ExponentPushToken[lito]', '${LITO}', 'android'),
    ('ExponentPushToken[mila]', '${MILA}', 'android'),
    ('ExponentPushToken[nina]', '${NINA}', 'ios');
  -- Approved time off Mon 14 Dec 14:00-16:00; a pending one Tue 15 Dec
  -- 09:00-10:00 doesn't count; approved leave Wed 16 Dec.
  INSERT INTO rest_off_requests (helper_id, rest_date, minutes, status, start_time, end_time) VALUES
    ('${P_ROSA}', '2026-12-14', 120, 'approved', '14:00', '16:00'),
    ('${P_ROSA}', '2026-12-15', 60, 'pending', '09:00', '10:00');
  INSERT INTO leave_requests (helper_id, start_date, end_date, status)
    VALUES ('${P_ROSA}', '2026-12-16', '2026-12-16', 'approved');
`);

// --- helpers --------------------------------------------------------------
const mnl = (day, time) => `2026-12-${day} ${time}+08`;
const MON = "14";
let n = 0;
const task = async (title, at, extra = {}) => {
  n++;
  const id = `40000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
  await q(
    `INSERT INTO tickets (id, household_id, title, helper_id, status, scheduled_start,
                          suggested, queued, cancelled_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      extra.household ?? H,
      title,
      extra.helper === undefined ? P_ROSA : extra.helper,
      extra.status ?? "todo",
      at,
      extra.suggested ?? false,
      extra.queued ?? false,
      extra.cancelledAt ?? null,
    ],
  );
  return id;
};
let seen = 0;
// Runs the job at `at` and returns what it posted since the last run.
const run = async (at) => {
  const [{ sent }] = await q(`SELECT public.send_task_reminders($1) AS sent`, [at]);
  const calls = await q(`SELECT * FROM net.calls WHERE id > $1 ORDER BY id`, [seen]);
  if (calls.length) seen = Number(calls[calls.length - 1].id);
  return { sent, calls };
};
const reset = async () => {
  await db.exec(`DELETE FROM tickets; DELETE FROM task_reminders_sent;`);
};
// One request per phone. The messages of a run, and the message when the run
// posted exactly one reminder (to however many phones), else {}.
const only = (calls) => calls.map((c) => c.body);
const first = (calls) =>
  calls.length > 0 && new Set(calls.map((c) => `${c.body.title}|${c.body.body}`)).size === 1
    ? calls[0].body
    : {};

// --- 1. soon, then now, once each, with the next task -----------------------
const laba = await task("Maglaba", mnl(MON, "09:10"));
await task("Magluto ng tanghalian", mnl(MON, "10:30"));
// None of these may be "Susunod" for Maglaba (all before 10:30):
await task("Kinansela", mnl(MON, "09:20"), { status: "cancelled", cancelledAt: mnl(MON, "08:00") });
await task("Tapos na", mnl(MON, "09:30"), { status: "done" });
await task("Mungkahi lang", mnl(MON, "09:40"), { suggested: true });
await task("Naka-hold", mnl(MON, "09:50"), { queued: true });
await task("Sinimulan na", mnl(MON, "10:00"), { status: "in_progress" });
await task("Naka-block", mnl(MON, "10:10"), { status: "blocked" });
await task("Kay Ana ito", mnl(MON, "10:15"), { helper: P_ANA });
await task("Sa ibang bahay", mnl(MON, "09:45"), { household: H2, helper: P_ROSA2 });
// Tue 07:30 Manila is still Mon 23:30 UTC: not the same day.
await task("Bukas na", mnl("15", "07:30"));

let r = await run(mnl(MON, "09:00:00"));
const soonMsgs = only(r.calls) ?? [];
check(
  "soon: one reminder at 09:00 for a 09:10 task",
  r.sent === 1 && r.calls.length === 2,
  r.calls.length,
);
check(
  "soon: one message per phone",
  JSON.stringify(soonMsgs.map((m) => m.to)) === JSON.stringify(ROSA_PHONES),
  soonMsgs.map((m) => m.to),
);
check("soon: title", first(r.calls).title === "Malapit na: Maglaba", first(r.calls).title);
check(
  "soon: body names the next real to-do, same house, same day",
  first(r.calls).body === "9:10 AM · Susunod: Magluto ng tanghalian, 10:30 AM",
  first(r.calls).body,
);
check(
  "message shape matches the app's sender",
  JSON.stringify({ ...first(r.calls), to: undefined, title: undefined, body: undefined }) ===
    JSON.stringify({
      data: { url: "/today" },
      sound: "default",
      priority: "high",
      channelId: "alerts",
    }),
  first(r.calls),
);
check(
  "posted to Expo, JSON, no Authorization without a Vault secret",
  r.calls[0]?.url === "https://exp.host/--/api/v2/push/send" &&
    r.calls[0]?.headers["Content-Type"] === "application/json" &&
    !("Authorization" in (r.calls[0]?.headers ?? {})),
  r.calls[0]?.headers,
);

r = await run(mnl(MON, "09:00:30"));
check(
  "a second run in the same minute sends nothing",
  r.calls.length === 0 && r.sent === 0,
  r.calls.length,
);
r = await run(mnl(MON, "09:05:00"));
check("nor five minutes later", r.calls.length === 0, r.calls.length);

r = await run(mnl(MON, "09:10:00"));
check("now: one reminder when it starts", r.sent === 1, r.calls.length);
check("now: title", first(r.calls).title === "Ngayon na: Maglaba", first(r.calls).title);
check(
  "now: body names the next task",
  first(r.calls).body === "Susunod: Magluto ng tanghalian, 10:30 AM",
  first(r.calls).body,
);
r = await run(mnl(MON, "09:11:00"));
check("now: not again a minute later", r.calls.length === 0, r.calls.length);
r = await run(mnl(MON, "09:11:59"));
check("nor at the end of its window", r.calls.length === 0, r.calls.length);

r = await run(mnl(MON, "10:22:00"));
check(
  "soon with no later task that day: just the time",
  first(r.calls).title === "Malapit na: Magluto ng tanghalian" &&
    first(r.calls).body === "10:30 AM",
  first(r.calls),
);
r = await run(mnl(MON, "10:30:00"));
check(
  "now with no later task that day",
  first(r.calls).title === "Ngayon na: Magluto ng tanghalian" &&
    first(r.calls).body === "Oras na para dito.",
  first(r.calls),
);
check(
  "every claim recorded once",
  (await q(`SELECT count(*)::int AS c FROM task_reminders_sent WHERE ticket_id = $1`, [laba]))[0]
    .c === 2,
);
r = await run(mnl(MON, "09:40:00"));
check(
  "Rosa's task at the other house reminded on its own, never mixed in",
  first(r.calls).title === "Malapit na: Sa ibang bahay" && first(r.calls).body === "9:45 AM",
  r.calls.map((c) => c.body),
);

// A missed cron minute: 'now' still goes out at +1:59, not at +2:00.
await reset();
await task("Late cron", mnl(MON, "09:10"));
r = await run(mnl(MON, "09:12:00"));
check("now: window closes 2 minutes after the start", r.calls.length === 0, r.calls.length);
await reset();
await task("Late cron", mnl(MON, "09:10"));
r = await run(mnl(MON, "09:11:59"));
check("now: a missed minute still gets it out", first(r.calls).title === "Ngayon na: Late cron");
await reset();
await task("Sampung minuto", mnl(MON, "09:10:30"));
check("soon: not more than 10 minutes ahead", (await run(mnl(MON, "09:00:00"))).calls.length === 0);
check(
  "soon: from 10 minutes ahead",
  first((await run(mnl(MON, "09:01:00"))).calls).body === "9:10 AM",
);

// --- 2. started early: soon yes, now no -----------------------------------
await reset();
await task("Nauna na", mnl(MON, "09:10"), { status: "in_progress" });
check("started early still gets soon", (await run(mnl(MON, "09:00"))).sent === 1);
check("but no 'now'", (await run(mnl(MON, "09:10"))).calls.length === 0);

// --- 3. rescheduled ---------------------------------------------------------
await reset();
const moved = await task("Linisin ang ref", mnl(MON, "09:10"));
await run(mnl(MON, "09:00"));
await run(mnl(MON, "09:10"));
await q(`UPDATE tickets SET scheduled_start = $2 WHERE id = $1`, [moved, mnl(MON, "09:40")]);
r = await run(mnl(MON, "09:30"));
check(
  "moved to a new time: reminded again",
  first(r.calls).title === "Malapit na: Linisin ang ref" && first(r.calls).body === "9:40 AM",
  first(r.calls),
);
r = await run(mnl(MON, "09:40"));
check("and again when the new time comes", first(r.calls).title === "Ngayon na: Linisin ang ref");
await q(`UPDATE tickets SET scheduled_start = $2 WHERE id = $1`, [moved, mnl(MON, "09:10")]);
check(
  "moved back to a time already reminded: not twice",
  (await run(mnl(MON, "09:00"))).calls.length + (await run(mnl(MON, "09:10"))).calls.length === 0,
);

// --- 4. not hers to do -------------------------------------------------------
const nothing = async (label, extra) => {
  await reset();
  await task(label, mnl(MON, "09:10"), extra);
  const a = await run(mnl(MON, "09:00"));
  const b = await run(mnl(MON, "09:10"));
  const claims = (await q(`SELECT count(*)::int AS c FROM task_reminders_sent`))[0].c;
  check(`nothing for: ${label}`, a.calls.length + b.calls.length === 0 && claims === 0, {
    calls: a.calls.length + b.calls.length,
    claims,
  });
};
await nothing("done", { status: "done" });
await nothing("cancelled", { status: "cancelled", cancelledAt: mnl(MON, "08:00") });
await nothing("cancel stamp on a to-do", { cancelledAt: mnl(MON, "08:00") });
await nothing("blocked", { status: "blocked" });
await nothing("a suggestion", { suggested: true });
await nothing("held off the board", { queued: true });
await nothing("unassigned", { helper: null });
await nothing("someone who left (phone still signed in)", { helper: P_LITO });
await nothing("an invite not yet claimed", { helper: P_PEND });

// --- 5. off her shift --------------------------------------------------------
if (ANY_HOUR) {
  for (const [label, day, soon, start, extra] of [
    ["before her shift", MON, "05:50", "06:00"],
    ["after her shift", MON, "18:50", "19:00"],
    ["on her break", MON, "12:20", "12:30"],
    ["on her rest day", "13", "09:00", "09:10"],
    ["in approved time off", MON, "14:20", "14:30"],
    ["on approved leave", "16", "09:00", "09:10"],
    ["late at night", MON, "22:20", "22:30", { helper: P_MILA }],
    ["after midnight", "15", "00:20", "00:30"],
  ]) {
    await reset();
    await task(label, mnl(day, start), extra);
    const a = first((await run(mnl(day, soon))).calls).title;
    const b = first((await run(mnl(day, start))).calls).title;
    const again = (await run(mnl(day, start))).calls.length;
    check(
      `${label}: 'soon' and 'now' both go, once`,
      a === `Malapit na: ${label}` && b === `Ngayon na: ${label}` && again === 0,
      [a, b, again],
    );
  }
} else {
  await reset();
  await task("Agahan", mnl(MON, "08:05"));
  check("before her shift: no 'soon'", (await run(mnl(MON, "07:55"))).calls.length === 0);
  check(
    "her shift has begun when it starts: 'now' goes",
    first((await run(mnl(MON, "08:05"))).calls).title === "Ngayon na: Agahan",
  );

  await reset();
  await task("Linggo", mnl("13", "09:10"));
  check(
    "rest day: nothing",
    (await run(mnl("13", "09:00"))).calls.length + (await run(mnl("13", "09:10"))).calls.length ===
      0,
  );

  await reset();
  await task("Sa gitna ng break", mnl(MON, "12:30"));
  const afterBreak = await task("Pagkatapos ng break", mnl(MON, "13:05"));
  check(
    "on her break: nothing",
    (await run(mnl(MON, "12:20"))).calls.length +
      (await run(mnl(MON, "12:30"))).calls.length +
      (await run(mnl(MON, "12:55"))).calls.length ===
      0,
  );
  r = await run(mnl(MON, "13:05"));
  check(
    "break over: 'now' goes, afternoon time formatted",
    first(r.calls).title === "Ngayon na: Pagkatapos ng break" &&
      first(r.calls).body === "Oras na para dito.",
    first(r.calls),
  );
  check(
    "a break-time 'soon' was never claimed",
    (
      await q(
        `SELECT count(*)::int AS c FROM task_reminders_sent WHERE ticket_id = $1 AND stage = 'soon'`,
        [afterBreak],
      )
    )[0].c === 0,
  );

  await reset();
  await task("Huling task", mnl(MON, "17:05"));
  r = await run(mnl(MON, "16:55"));
  check(
    "still on shift at 16:55: 'soon' goes, PM time",
    first(r.calls).body === "5:05 PM",
    first(r.calls),
  );
  check("off shift at 17:05: no 'now'", (await run(mnl(MON, "17:05"))).calls.length === 0);

  await reset();
  await task("Habang naka-time off", mnl(MON, "14:30"));
  check(
    "approved time off: nothing",
    (await run(mnl(MON, "14:20"))).calls.length + (await run(mnl(MON, "14:30"))).calls.length === 0,
  );
  await reset();
  await task("Pending time off", mnl("15", "09:30"));
  check("a pending time-off request doesn't stop it", (await run(mnl("15", "09:20"))).sent === 1);
  await reset();
  await task("Naka-leave", mnl("16", "09:10"));
  check(
    "approved leave: nothing",
    (await run(mnl("16", "09:00"))).calls.length + (await run(mnl("16", "09:10"))).calls.length ===
      0,
  );

  // Quiet hours win over a shift that runs late (Mila: 05:00-23:59).
  await reset();
  await task("Gabi na", mnl(MON, "22:30"), { helper: P_MILA });
  await task("Bago mag-alas diyes", mnl(MON, "21:50"), { helper: P_MILA });
  check(
    "quiet hours (22:00-06:00): nothing",
    (await run(mnl(MON, "22:20"))).calls.length + (await run(mnl(MON, "22:30"))).calls.length === 0,
  );
  r = await run(mnl(MON, "21:45"));
  check(
    "before quiet hours: goes, naming the 22:30 task",
    first(r.calls).body === "9:50 PM · Susunod: Gabi na, 10:30 PM" &&
      first(r.calls).to === "ExponentPushToken[mila]",
    first(r.calls),
  );
}

// Another household's clock (New York, -05 in December).
await reset();
await task("Sa New York", "2026-12-14 09:10-05", { household: HNY, helper: P_NINA });
r = await run("2026-12-14 09:00-05");
check(
  "time and shift in the household's own time zone",
  first(r.calls).body === "9:10 AM" && first(r.calls).to === "ExponentPushToken[nina]",
  first(r.calls),
);

// --- 6. phones --------------------------------------------------------------
await reset();
const noPhone = await task("Walang phone", mnl(MON, "09:10"), { helper: P_ANA });
r = await run(mnl(MON, "09:00"));
check("no phone: nothing posted, no error", r.calls.length === 0 && r.sent === 0, r);
check(
  "and the reminder counts as handled",
  (await q(`SELECT count(*)::int AS c FROM task_reminders_sent WHERE ticket_id = $1`, [noPhone]))[0]
    .c === 1,
);

// --- 7. hostile titles ----------------------------------------------------
await reset();
const huge = "\u{1F373} Lutuin\n\tang  adobó ni Lola " + "ñ".repeat(1_000_000);
await task(huge, mnl(MON, "09:10"));
await task("\u{1F469}‍\u{1F373}".repeat(200), mnl(MON, "09:30"));
await task(" \n\t ", mnl(MON, "09:40"));
r = await run(mnl(MON, "09:00"));
const t = first(r.calls).title ?? "";
const tTitle = t.replace(/^Malapit na: /, "");
check("1MB title: still one push", r.sent === 1, r.calls.length);
check(
  "1MB title: cut to 80 characters with an ellipsis, one line",
  [...tTitle].length <= 80 &&
    tTitle.endsWith("…") &&
    !/[\n\t]/.test(tTitle) &&
    tTitle.startsWith("\u{1F373} Lutuin ang adobó ni Lola ñ"),
  { length: [...tTitle].length, start: tTitle.slice(0, 30) },
);
const nextPart = (first(r.calls).body ?? "").split("Susunod: ")[1] ?? "";
check(
  "emoji title cut on a character, never broken UTF-8",
  nextPart.endsWith("…, 9:30 AM") &&
    !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(nextPart) &&
    [...nextPart.replace(", 9:30 AM", "")].length <= 80,
  { length: [...nextPart].length },
);
check(
  "whole message well under Expo's 4KB",
  Buffer.byteLength(JSON.stringify(r.calls[0]?.body ?? {}), "utf8") < 4096,
  Buffer.byteLength(JSON.stringify(r.calls[0]?.body ?? {}), "utf8"),
);
r = await run(mnl(MON, "09:30"));
const emojiNow = r.calls.find((c) => c.body.title.startsWith("Ngayon na: "))?.body ?? {};
const blankSoon = r.calls.find((c) => c.body.title.startsWith("Malapit na: "))?.body ?? {};
check(
  "blank-looking title next: 'Task', not empty",
  emojiNow.body === "Susunod: Task, 9:40 AM",
  emojiNow.body,
);
check(
  "blank-looking title itself: 'Task'",
  blankSoon.title === "Malapit na: Task",
  blankSoon.title,
);

// --- 8. claims and failures -----------------------------------------------
// Another run claimed it first (the overlap case PGlite can't race for real).
await reset();
const claimed = await task("Kinuha na ng ibang run", mnl(MON, "09:10"));
await q(
  `INSERT INTO task_reminders_sent (ticket_id, stage, scheduled_for) VALUES ($1, 'soon', $2)`,
  [claimed, mnl(MON, "09:10")],
);
check(
  "already claimed by another run: not sent",
  (await run(mnl(MON, "09:00"))).calls.length === 0,
);

// One reminder failing doesn't stop the others, and is tried again.
await reset();
const bad = await task("FAIL-ME", mnl(MON, "09:10"));
await task("Ayos lang", mnl(MON, "09:10"), { helper: P_MILA });
await q(`UPDATE net.fail SET pattern = 'FAIL-ME'`);
r = await run(mnl(MON, "09:00"));
check(
  "one push failing: the other still goes",
  r.sent === 1 && first(r.calls).title === "Malapit na: Ayos lang",
  r.calls.map((c) => c.body.title),
);
check(
  "the failed one isn't marked sent",
  (await q(`SELECT count(*)::int AS c FROM task_reminders_sent WHERE ticket_id = $1`, [bad]))[0]
    .c === 0,
);
await q(`UPDATE net.fail SET pattern = NULL`);
r = await run(mnl(MON, "09:01"));
check("and goes on the next run", first(r.calls).title === "Malapit na: FAIL-ME", first(r.calls));

// Her second phone failing takes back the first phone's request too, so the
// retry never double-buzzes the first phone.
await reset();
const partial = await task("Dalawang phone", mnl(MON, "09:10"));
await q(`UPDATE net.fail SET pattern = 'rosa-iphone'`);
r = await run(mnl(MON, "09:00"));
check(
  "second phone fails: nothing posted, nothing claimed",
  r.calls.length === 0 &&
    (
      await q(`SELECT count(*)::int AS c FROM task_reminders_sent WHERE ticket_id = $1`, [partial])
    )[0].c === 0,
  r.calls.map((c) => c.body.to),
);
await q(`UPDATE net.fail SET pattern = NULL`);
r = await run(mnl(MON, "09:01"));
check(
  "retry: each phone exactly once",
  JSON.stringify(r.calls.map((c) => c.body.to)) === JSON.stringify(ROSA_PHONES),
  r.calls.map((c) => c.body.to),
);
await reset();
const bad2 = await task("FAIL-ME", mnl(MON, "09:10"));
await q(
  `INSERT INTO task_reminders_sent (ticket_id, stage, scheduled_for) VALUES ($1, 'soon', $2)`,
  [bad2, mnl(MON, "09:10")],
);

// Old claims pruned, recent ones kept; a deleted task takes its claims.
await q(
  `INSERT INTO task_reminders_sent (ticket_id, stage, scheduled_for) VALUES ($1, 'now', $2)`,
  [bad2, mnl("01", "09:00")],
);
await run(mnl(MON, "09:02"));
check(
  "claims older than two days pruned, today's kept",
  JSON.stringify(
    (
      await q(`SELECT stage FROM task_reminders_sent WHERE ticket_id = $1 ORDER BY stage`, [bad2])
    ).map((x) => x.stage),
  ) === JSON.stringify(["soon"]),
);
await q(`DELETE FROM tickets WHERE id = $1`, [bad2]);
check(
  "a deleted task's claims go with it",
  (await q(`SELECT count(*)::int AS c FROM task_reminders_sent WHERE ticket_id = $1`, [bad2]))[0]
    .c === 0,
);

// --- 9. Expo access token from Vault --------------------------------------
await db.exec(`
  CREATE SCHEMA vault;
  CREATE TABLE vault.secrets (name TEXT UNIQUE, secret TEXT, created_at TIMESTAMPTZ DEFAULT now());
  CREATE VIEW vault.decrypted_secrets AS
    SELECT name, secret AS decrypted_secret, created_at FROM vault.secrets;
  INSERT INTO vault.secrets (name, secret) VALUES ('expo_access_token', '  tok-123  ');
`);
await reset();
await task("May token", mnl(MON, "09:10"));
r = await run(mnl(MON, "09:00"));
check(
  "Vault's expo_access_token sent as a Bearer header",
  r.calls[0]?.headers.Authorization === "Bearer tok-123",
  r.calls[0]?.headers,
);
await q(`UPDATE vault.secrets SET secret = '   ' WHERE name = 'expo_access_token'`);
r = await run(mnl(MON, "09:10"));
check(
  "a blank secret sends no Authorization",
  r.sent === 1 && r.calls.every((c) => !("Authorization" in c.headers)),
  r.calls[0]?.headers,
);

// --- 10. who may call it ----------------------------------------------------
await db.exec(`SET ROLE authenticated`);
await as(BEN);
const denied = (msg) => (msg ?? "").includes("permission denied");
check(
  "a manager can't run the sender",
  denied(await fails(`SELECT public.send_task_reminders($1)`, [mnl(MON, "09:00")])),
);
check(
  "nor read what's due (every household's titles)",
  denied(await fails(`SELECT * FROM public.task_reminders_due($1)`, [mnl(MON, "09:00")])),
);
await as(ROSA);
check("a helper can't read the sent log", denied(await fails(`SELECT * FROM task_reminders_sent`)));
check(
  "nor fake a claim to silence a reminder",
  denied(
    await fails(
      `INSERT INTO task_reminders_sent (ticket_id, stage, scheduled_for) VALUES ($1, 'now', now())`,
      [moved],
    ),
  ),
);
await db.exec(`RESET ROLE`);
await db.exec(`SET ROLE anon`);
check("anon can't run it", denied(await fails(`SELECT public.send_task_reminders()`)));
await db.exec(`RESET ROLE`);

// --- 11. the schedule -------------------------------------------------------
const scheduleSql = `-- @schedule${schedulePart}`.replace(/^CREATE EXTENSION.*$/gm, "");
await db.exec(scheduleSql);
await db.exec(scheduleSql);
const jobs = await q(
  `SELECT jobname, schedule, command FROM cron.job WHERE jobname = 'send-task-reminders'`,
);
check(
  "scheduled once, every minute, even when run twice",
  jobs.length === 1 && jobs[0].schedule === "* * * * *",
  jobs,
);
check("the job's command runs", (await fails(jobs[0]?.command ?? "SELECT missing_job()")) === null);

console.log(failures === 0 ? "\nall passed" : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
