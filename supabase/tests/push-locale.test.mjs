// Runs add-push-locale.sql against a real Postgres (PGlite), on top of
// add-push-tokens.sql, add-push-token-pruning.sql and add-task-reminders.sql:
// each phone records its app language, installed app builds that still call
// register_push_token with two arguments keep working, and every task
// reminder is written per phone in that phone's language (no language ->
// Filipino, word for word as before).
//
// Like task-reminders.test.mjs, pg_net is a stand-in that records what would
// be posted. The shift rule is the real one (add-ticket-ledger.sql).
//
//   npm run test:sql
//   MIGRATION=/path/to/empty-or-broken.sql node supabase/tests/push-locale.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");
const MIGRATION = process.env.MIGRATION ?? `${REPO}/add-push-locale.sql`;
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
// Runs as a signed-in user (role authenticated), as PostgREST would.
const asUser = async (uid, fn) => {
  await db.exec(`SET ROLE authenticated`);
  await as(uid);
  try {
    return await fn();
  } finally {
    await db.exec(`RESET ROLE`);
    await as(null);
  }
};

await db.exec(readFileSync(resolve(HERE, "base-schema.sql"), "utf8"));
// The same live-schema extras and pg_net/cron stand-ins task-reminders.test.mjs uses.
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
`);
await db.exec(`
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
  GRANT USAGE ON SCHEMA public TO anon;
`);
await db.exec(readFileSync(`${REPO}/add-ticket-ledger.sql`, "utf8"));
await db.exec(readFileSync(`${REPO}/add-push-tokens.sql`, "utf8"));
await db.exec(readFileSync(`${REPO}/add-push-token-pruning.sql`, "utf8"));
const reminders = readFileSync(`${REPO}/add-task-reminders.sql`, "utf8").split("-- @schedule")[0];
await db.exec(reminders);

// --- ids and data --------------------------------------------------------
const H = "10000000-0000-0000-0000-000000000001"; // Reyes, Manila
const H2 = "10000000-0000-0000-0000-000000000002"; // Cruz, Manila
const BEN = "00000000-0000-0000-0000-00000000000a"; // manager of H
const CORA = "00000000-0000-0000-0000-00000000000b"; // manager of H2
const ROSA = "00000000-0000-0000-0000-00000000000c"; // helper in H, six phones
const ANA = "00000000-0000-0000-0000-00000000000d"; // helper in H, two phones
const P_ROSA = "20000000-0000-0000-0000-000000000001";
const P_ANA = "20000000-0000-0000-0000-000000000002";
const tokenOf = (who, lang) => `ExponentPushToken[${who}-${lang}]`;

await db.exec(`
  INSERT INTO auth.users VALUES ('${BEN}'), ('${CORA}'), ('${ROSA}'), ('${ANA}');
  INSERT INTO households (id, name, timezone) VALUES
    ('${H}', 'Reyes', 'Asia/Manila'), ('${H2}', 'Cruz', 'Asia/Manila');
  INSERT INTO user_profiles VALUES
    ('${BEN}', '${H}', 'Ben', 'primary_manager', now()),
    ('${CORA}', '${H2}', 'Cora', 'primary_manager', now()),
    ('${ROSA}', '${H}', 'Rosa', 'helper', now()),
    ('${ANA}', '${H}', 'Ana', 'helper', now());
  INSERT INTO helper_profiles (id, user_id, household_id, name, station, monthly_rate, payday_interval,
                               status, shift_start, shift_end, break_start, break_end, weekly_rest_day)
  VALUES
    ('${P_ROSA}', '${ROSA}', '${H}', 'Rosa', 'Cook', 8000, 'monthly', 'ACTIVE', '08:00', '17:00', '12:00', '13:00', 0),
    ('${P_ANA}', '${ANA}', '${H}', 'Ana', 'Yaya', 8000, 'monthly', 'ACTIVE', '08:00', '17:00', '12:00', '13:00', 0);
  -- A phone registered before this change: no language.
  INSERT INTO push_tokens (token, user_id, platform) VALUES ('${tokenOf("rosa", "old")}', '${ROSA}', 'android');
`);

// --- 0. the migration, twice --------------------------------------------
await db.exec(readFileSync(MIGRATION, "utf8"));
await db.exec(readFileSync(MIGRATION, "utf8"));
console.log("migration applied twice");

// --- 1. register_push_token: one function, the 2-argument call still works ---
const overloads = await q(
  `SELECT pg_get_function_identity_arguments(p.oid) AS args, p.pronargdefaults AS defaults
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'register_push_token'`,
);
check(
  "one register_push_token (no overload for PostgREST to trip on), p_locale defaulted",
  overloads.length === 1 &&
    overloads[0].args === "p_token text, p_platform text, p_locale text" &&
    overloads[0].defaults === 1,
  overloads,
);
check(
  "the existing row survived the migration, language unknown",
  JSON.stringify(
    await q(`SELECT locale FROM push_tokens WHERE token = $1`, [tokenOf("rosa", "old")]),
  ) === JSON.stringify([{ locale: null }]),
);

const register = (uid, args) =>
  asUser(uid, () => fails(`SELECT public.register_push_token(${args.sql})`, args.params));
const localeOf = async (token) =>
  (await q(`SELECT user_id, platform, locale FROM push_tokens WHERE token = $1`, [token]))[0];

const oldApp = tokenOf("rosa", "oldapp");
check(
  "old app build, named 2-argument call (what supabase-js sends today)",
  (await register(ROSA, {
    sql: `p_token => $1, p_platform => $2`,
    params: [oldApp, "android"],
  })) === null,
);
check(
  "stored with no language",
  JSON.stringify(await localeOf(oldApp)) ===
    JSON.stringify({ user_id: ROSA, platform: "android", locale: null }),
  await localeOf(oldApp),
);
check(
  "positional 2-argument call works too",
  (await register(ROSA, { sql: `$1, $2`, params: [oldApp, "ios"] })) === null &&
    (await localeOf(oldApp)).platform === "ios",
);

const langs = { en: "en", fil: "fil", es: "es", "zh-CN": "zh-CN", ja: "ja" };
for (const [sent, stored] of Object.entries(langs)) {
  const tok = tokenOf("rosa", sent);
  await register(ROSA, {
    sql: `p_token => $1, p_platform => $2, p_locale => $3`,
    params: [tok, "android", sent],
  });
  check(`locale ${sent} stored`, (await localeOf(tok))?.locale === stored, await localeOf(tok));
}

const anaPhone = tokenOf("ana", "a");
await register(ANA, {
  sql: `p_token => $1, p_platform => $2, p_locale => $3`,
  params: [anaPhone, "android", "en"],
});
await register(ANA, {
  sql: `p_token => $1, p_platform => $2, p_locale => $3`,
  params: [anaPhone, "android", "ja"],
});
check("re-registering updates the language", (await localeOf(anaPhone)).locale === "ja");

const normalised = [
  ["tl", "fil"], // the mobile app's own code for Filipino
  ["ZH-cn", "zh-CN"],
  [" en ", "en"],
  ["fr", null],
  ["", null],
  ["zh", null],
  ["en-US", null],
  ["'); DROP TABLE push_tokens; --", null],
  ["ja".repeat(100_000), null],
  ["日本語", null],
  [null, null],
];
for (const [sent, stored] of normalised) {
  const err = await register(ANA, {
    sql: `p_token => $1, p_platform => $2, p_locale => $3`,
    params: [anaPhone, "android", sent],
  });
  const row = await localeOf(anaPhone);
  check(
    `locale ${JSON.stringify(String(sent).slice(0, 20))} -> ${stored} (no error)`,
    err === null && row?.locale === stored,
    { err, locale: row?.locale },
  );
}
check(
  "the table survived a hostile locale",
  (await q(`SELECT count(*)::int AS c FROM push_tokens`))[0].c > 0,
);

// Takeover of a shared phone: the new owner's language, never the previous one's.
const shared = tokenOf("shared", "x");
await register(ROSA, {
  sql: `p_token => $1, p_platform => $2, p_locale => $3`,
  params: [shared, "android", "es"],
});
await register(ANA, { sql: `p_token => $1, p_platform => $2`, params: [shared, "android"] });
check(
  "a shared phone taken over by an old app build: hers now, language unknown",
  JSON.stringify(await localeOf(shared)) ===
    JSON.stringify({ user_id: ANA, platform: "android", locale: null }),
  await localeOf(shared),
);
await register(ROSA, {
  sql: `p_token => $1, p_platform => $2, p_locale => $3`,
  params: [shared, "android", "zh-CN"],
});
check(
  "taken back with a language",
  (await localeOf(shared)).user_id === ROSA && (await localeOf(shared)).locale === "zh-CN",
);
await q(`DELETE FROM push_tokens WHERE token = $1`, [shared]);

// Everything add-push-tokens.sql refused is still refused.
check(
  "not signed in: refused",
  /Not authenticated/.test(
    (await register(null, { sql: `$1, $2, $3`, params: [tokenOf("x", "y"), "android", "en"] })) ??
      "",
  ),
);
check(
  "not an Expo token: refused",
  /Not an Expo push token/.test(
    (await register(ROSA, { sql: `$1, $2, $3`, params: ["not-a-token", "android", "en"] })) ?? "",
  ),
);
check(
  "bad platform still refused by the table",
  /check/i.test(
    (await register(ROSA, {
      sql: `$1, $2, $3`,
      params: [tokenOf("rosa", "pc"), "windows", "en"],
    })) ?? "",
  ),
);
check(
  "a bad language can't be written around the function",
  /push_tokens_locale_check/.test(
    (await fails(`UPDATE push_tokens SET locale = 'fr' WHERE token = $1`, [anaPhone])) ?? "",
  ),
);
await db.exec(`SET ROLE anon`);
check(
  "anon can't register",
  /permission denied/.test(
    (await fails(`SELECT public.register_push_token($1, $2, $3)`, [
      tokenOf("anon", "x"),
      "android",
      "en",
    ])) ?? "",
  ),
);
check(
  "nor with the old 2-argument call",
  /permission denied/.test(
    (await fails(`SELECT public.register_push_token($1, $2)`, [tokenOf("anon", "x"), "android"])) ??
      "",
  ),
);
await db.exec(`RESET ROLE`);

// --- 2. helper_push_tokens returns the language ---------------------------
const tokensFor = (uid, helper) =>
  asUser(uid, async () => {
    try {
      return await q(
        `SELECT token, last_ticket_id, last_sent_at, locale FROM helper_push_tokens($1) ORDER BY token`,
        [helper],
      );
    } catch (err) {
      return err.message;
    }
  });
const anaTokens = await tokensFor(BEN, P_ANA);
check(
  "her manager reads each phone with its language (existing columns kept)",
  Array.isArray(anaTokens) &&
    anaTokens.length === 1 &&
    anaTokens[0].token === anaPhone &&
    anaTokens[0].locale === null &&
    "last_ticket_id" in anaTokens[0] &&
    "last_sent_at" in anaTokens[0],
  anaTokens,
);
const rosaTokens = await tokensFor(BEN, P_ROSA);
check(
  "every language comes back as stored",
  Array.isArray(rosaTokens) &&
    JSON.stringify(rosaTokens.map((t) => t.locale).sort()) ===
      JSON.stringify(["en", "es", "fil", "ja", "zh-CN", null, null].sort()),
  Array.isArray(rosaTokens) ? rosaTokens.map((t) => t.locale) : rosaTokens,
);
check(
  "another household's manager gets nothing",
  JSON.stringify(await tokensFor(CORA, P_ROSA)) === "[]",
);
check(
  "a helper can't read anyone's phones",
  /Forbidden/.test(String(await tokensFor(ANA, P_ROSA))),
);
await db.exec(`SET ROLE anon`);
check(
  "anon can't read phones",
  /permission denied/.test((await fails(`SELECT * FROM helper_push_tokens($1)`, [P_ROSA])) ?? ""),
);
await db.exec(`RESET ROLE`);

// --- 3. reminders, per phone, per language ---------------------------------
// Rosa's phones: old (NULL), oldapp (NULL), en, fil, es, zh-CN, ja.
await q(`DELETE FROM push_tokens WHERE user_id = $1`, [ANA]);
const mnl = (day, time) => `2026-12-${day} ${time}+08`;
const MON = "14";
let n = 0;
const task = async (title, at, helper = P_ROSA) => {
  n++;
  const id = `40000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
  await q(
    `INSERT INTO tickets (id, household_id, title, helper_id, status, scheduled_start)
     VALUES ($1, $2, $3, $4, 'todo', $5)`,
    [id, H, title, helper, at],
  );
  return id;
};
let seen = 0;
const run = async (at) => {
  const [{ sent }] = await q(`SELECT public.send_task_reminders($1) AS sent`, [at]);
  const calls = await q(`SELECT * FROM net.calls WHERE id > $1 ORDER BY id`, [seen]);
  if (calls.length) seen = Number(calls[calls.length - 1].id);
  return { sent, calls };
};
const reset = async () => db.exec(`DELETE FROM tickets; DELETE FROM task_reminders_sent;`);
const byPhone = (calls) =>
  Object.fromEntries(calls.map((c) => [c.body.to, { title: c.body.title, body: c.body.body }]));

const EXPECT = {
  soonNext: {
    fil: ["Malapit na: Maglaba", "9:10 AM · Susunod: Magluto, 10:30 AM"],
    en: ["Coming up: Maglaba", "9:10 AM · Next: Magluto, 10:30 AM"],
    es: ["Próxima: Maglaba", "9:10 AM · Siguiente: Magluto, 10:30 AM"],
    "zh-CN": ["即将开始：Maglaba", "9:10 AM · 下一项：Magluto，10:30 AM"],
    ja: ["まもなく：Maglaba", "9:10 AM · 次：Magluto、10:30 AM"],
  },
  nowNext: {
    fil: ["Ngayon na: Maglaba", "Susunod: Magluto, 10:30 AM"],
    en: ["Now: Maglaba", "Next: Magluto, 10:30 AM"],
    es: ["Ahora: Maglaba", "Siguiente: Magluto, 10:30 AM"],
    "zh-CN": ["现在开始：Maglaba", "下一项：Magluto，10:30 AM"],
    ja: ["今から：Maglaba", "次：Magluto、10:30 AM"],
  },
  soonLast: {
    fil: ["Malapit na: Magluto", "10:30 AM"],
    en: ["Coming up: Magluto", "10:30 AM"],
    es: ["Próxima: Magluto", "10:30 AM"],
    "zh-CN": ["即将开始：Magluto", "10:30 AM"],
    ja: ["まもなく：Magluto", "10:30 AM"],
  },
  nowLast: {
    fil: ["Ngayon na: Magluto", "Oras na para dito."],
    en: ["Now: Magluto", "Time to start."],
    es: ["Ahora: Magluto", "Es hora de empezar."],
    "zh-CN": ["现在开始：Magluto", "该开始了。"],
    ja: ["今から：Magluto", "始める時間です。"],
  },
};
const PHONES = {
  [tokenOf("rosa", "old")]: "fil",
  [tokenOf("rosa", "oldapp")]: "fil",
  [tokenOf("rosa", "en")]: "en",
  [tokenOf("rosa", "fil")]: "fil",
  [tokenOf("rosa", "es")]: "es",
  [tokenOf("rosa", "zh-CN")]: "zh-CN",
  [tokenOf("rosa", "ja")]: "ja",
};
const expectRun = (label, r, table) => {
  const got = byPhone(r.calls);
  check(`${label}: one reminder, one message per phone`, r.sent === 1 && r.calls.length === 7, {
    sent: r.sent,
    calls: r.calls.length,
  });
  for (const [phone, lang] of Object.entries(PHONES)) {
    const [title, body] = table[lang];
    const tag = phone.includes("old") ? `${lang} (no language stored)` : lang;
    check(
      `${label} [${tag}]`,
      got[phone]?.title === title && got[phone]?.body === body,
      got[phone],
    );
  }
};

await reset();
await task("Maglaba", mnl(MON, "09:10"));
await task("Magluto", mnl(MON, "10:30"));
expectRun("soon, with the next task", await run(mnl(MON, "09:00")), EXPECT.soonNext);
check("soon: not again a minute later", (await run(mnl(MON, "09:01"))).calls.length === 0);
expectRun("now, with the next task", await run(mnl(MON, "09:10")), EXPECT.nowNext);
expectRun("soon, last task of the day", await run(mnl(MON, "10:22")), EXPECT.soonLast);
expectRun("now, last task of the day", await run(mnl(MON, "10:30")), EXPECT.nowLast);
check(
  "every message keeps the app sender's shape",
  (await q(`SELECT body FROM net.calls`)).every(
    ({ body }) =>
      body.data?.url === "/today" &&
      body.sound === "default" &&
      body.priority === "high" &&
      body.channelId === "alerts",
  ),
);

// task_reminders_due still answers in Filipino, with the pieces alongside.
await reset();
await task("Maglaba", mnl(MON, "09:10"));
await task("Magluto", mnl(MON, "10:30"));
const due = await q(
  `SELECT stage, title, body, task_title, task_time, next_title, next_time
     FROM task_reminders_due($1)`,
  [mnl(MON, "09:00")],
);
check(
  "task_reminders_due: Filipino title/body as before, plus the pieces",
  JSON.stringify(due) ===
    JSON.stringify([
      {
        stage: "soon",
        title: "Malapit na: Maglaba",
        body: "9:10 AM · Susunod: Magluto, 10:30 AM",
        task_title: "Maglaba",
        task_time: "9:10 AM",
        next_title: "Magluto",
        next_time: "10:30 AM",
      },
    ]),
  due,
);

// Two helpers' phones never mix, and one helper's two phones each get theirs.
await reset();
await db.exec(`
  INSERT INTO push_tokens (token, user_id, platform, locale) VALUES
    ('${tokenOf("ana", "es")}', '${ANA}', 'android', 'es'),
    ('${tokenOf("ana", "ja")}', '${ANA}', 'ios', 'ja');
`);
await task("Plantsa", mnl(MON, "09:10"), P_ANA);
let r = await run(mnl(MON, "09:00"));
let got = byPhone(r.calls);
check(
  "a helper with two phones in two languages: each phone in its own",
  r.calls.length === 2 &&
    got[tokenOf("ana", "es")]?.title === "Próxima: Plantsa" &&
    got[tokenOf("ana", "ja")]?.title === "まもなく：Plantsa",
  got,
);
check(
  "and nothing to Rosa's phones",
  r.calls.every((c) => c.body.to.includes("ana")),
);

// Her phone switches language between reminders: the next one follows it.
await asUser(ANA, () =>
  q(`SELECT public.register_push_token($1, 'ios', 'en')`, [tokenOf("ana", "ja")]),
);
r = await run(mnl(MON, "09:10"));
got = byPhone(r.calls);
check(
  "a language change applies from the next reminder",
  got[tokenOf("ana", "ja")]?.title === "Now: Plantsa" &&
    got[tokenOf("ana", "es")]?.title === "Ahora: Plantsa",
  got,
);

// A title that looks like another language's prefix, or SQL, is just a title.
await reset();
await q(`DELETE FROM push_tokens WHERE user_id = $1 AND token <> $2`, [ANA, tokenOf("ana", "es")]);
await task("Malapit na: '); DROP TABLE tickets; --", mnl(MON, "09:10"), P_ANA);
r = await run(mnl(MON, "09:00"));
check(
  "hostile title passed through as text",
  byPhone(r.calls)[tokenOf("ana", "es")]?.title ===
    "Próxima: Malapit na: '); DROP TABLE tickets; --",
  byPhone(r.calls),
);

// A huge title in a CJK language stays one short line under Expo's 4KB.
await reset();
await q(`UPDATE push_tokens SET locale = 'zh-CN' WHERE token = $1`, [tokenOf("ana", "es")]);
await task("洗衣服".repeat(300_000), mnl(MON, "09:10"), P_ANA);
await task("做饭".repeat(300_000), mnl(MON, "09:30"), P_ANA);
r = await run(mnl(MON, "09:00"));
const zh = r.calls[0]?.body ?? {};
check(
  "huge CJK titles cut to 80 characters, message under 4KB",
  zh.title?.startsWith("即将开始：洗衣服") &&
    [...zh.title.replace("即将开始：", "")].length <= 80 &&
    zh.body?.startsWith("9:10 AM · 下一项：做饭") &&
    Buffer.byteLength(JSON.stringify(zh), "utf8") < 4096,
  { title: [...(zh.title ?? "")].length, bytes: Buffer.byteLength(JSON.stringify(zh), "utf8") },
);

// One phone's language failing to post takes the whole reminder back (as before).
await reset();
await q(`UPDATE push_tokens SET locale = 'ja' WHERE token = $1`, [tokenOf("ana", "es")]);
await db.exec(`
  INSERT INTO push_tokens (token, user_id, platform, locale)
  VALUES ('${tokenOf("ana", "en")}', '${ANA}', 'android', 'en');
`);
const partial = await task("Dalawa", mnl(MON, "09:10"), P_ANA);
await q(`UPDATE net.fail SET pattern = 'まもなく'`);
r = await run(mnl(MON, "09:00"));
check(
  "the Japanese phone fails: nothing posted, nothing claimed",
  r.calls.length === 0 &&
    (
      await q(`SELECT count(*)::int AS c FROM task_reminders_sent WHERE ticket_id = $1`, [partial])
    )[0].c === 0,
  r.calls.map((c) => c.body.to),
);
await q(`UPDATE net.fail SET pattern = NULL`);
r = await run(mnl(MON, "09:01"));
check(
  "retry: each phone once, each in its own language",
  r.calls.length === 2 &&
    JSON.stringify(
      Object.values(byPhone(r.calls))
        .map((m) => m.title)
        .sort(),
    ) === JSON.stringify(["Coming up: Dalawa", "まもなく：Dalawa"].sort()),
  byPhone(r.calls),
);

// --- 4. who may call the reminder functions (new after the DROP) -----------
await db.exec(`SET ROLE authenticated`);
await as(BEN);
check(
  "a manager can't read what's due (re-created function, grants taken back)",
  /permission denied/.test(
    (await fails(`SELECT * FROM public.task_reminders_due($1)`, [mnl(MON, "09:00")])) ?? "",
  ),
);
check(
  "nor run the sender",
  /permission denied/.test(
    (await fails(`SELECT public.send_task_reminders($1)`, [mnl(MON, "09:00")])) ?? "",
  ),
);
await db.exec(`RESET ROLE`);
await db.exec(`SET ROLE anon`);
check(
  "anon can't read what's due",
  /permission denied/.test((await fails(`SELECT * FROM public.task_reminders_due(now())`)) ?? ""),
);
await db.exec(`RESET ROLE`);
await as(null);

// --- 5. re-running add-task-reminders.sql afterwards changes nothing --------
let rerun = null;
try {
  await db.exec(reminders);
} catch (err) {
  rerun = err.message;
}
check("re-running add-task-reminders.sql after this file fails loudly", rerun !== null, rerun);
await reset();
await task("Pagkatapos", mnl(MON, "09:10"), P_ANA);
r = await run(mnl(MON, "09:00"));
check(
  "and the reminders are still per language (the failed script left nothing behind)",
  JSON.stringify(
    Object.values(byPhone(r.calls))
      .map((m) => m.title)
      .sort(),
  ) === JSON.stringify(["Coming up: Pagkatapos", "まもなく：Pagkatapos"].sort()),
  byPhone(r.calls),
);

console.log(failures === 0 ? "\nall passed" : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
