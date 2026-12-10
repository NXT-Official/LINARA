-- Pushes in the helper's own language (owner decision, 2026-12-10). Until
-- now every push was fixed Filipino, because the server never learned which
-- language her app is set to. Each phone now tells it, and every push is
-- written per phone in that phone's language: en, fil, es, zh-CN or ja.
--
--   push_tokens.locale      -- the app language of that phone, or NULL when
--                              the phone hasn't said (an app build from before
--                              this change). NULL means Filipino, which is
--                              exactly what every push said before.
--   push_locale()           -- turns what a phone sends into one of the five
--                              codes, or NULL. The mobile app calls Filipino
--                              "tl"; that is read as "fil". Anything unknown
--                              is stored as NULL rather than refused, so a
--                              phone on a newer app build with a sixth
--                              language still gets its pushes (in Filipino).
--   register_push_token()   -- gains p_locale, defaulted, so the 2-argument
--                              call every installed app build makes keeps
--                              working. The old 2-argument function is
--                              dropped: with both present PostgREST can't tell
--                              which one {p_token, p_platform} means and
--                              answers PGRST203. Re-registering updates the
--                              language. Everything else is as in
--                              add-push-tokens.sql: signed in only, Expo token
--                              format, a shared phone's token taken over by
--                              whoever signed in on it last.
--   helper_push_tokens()    -- also returns locale, for the web sender
--                              (src/features/notifications/push.ts). Same
--                              manager / same household / ACTIVE checks as
--                              add-push-token-pruning.sql.
--   task_reminders_due()    -- (add-task-reminders.sql) also returns the
--   send_task_reminders()      pieces of each reminder, and the sender writes
--                              the message per phone in that phone's language.
--                              Its title and body columns stay the Filipino
--                              text. Which reminders are due, the claims, the
--                              shift rule, the windows and the cron job are
--                              unchanged; the job keeps calling
--                              send_task_reminders() by name.
--
-- The time in a reminder stays 'h:mm AM' in the household's time zone for
-- every language, as before.
--
-- Re-running add-task-reminders.sql after this file fails on its CREATE OR
-- REPLACE of task_reminders_due (different return type) and changes nothing,
-- since the SQL editor runs a script as one transaction. Run this file again
-- afterwards if add-task-reminders.sql ever has to change.
--
-- Apply by hand in the SQL editor, after add-push-tokens.sql,
-- add-push-token-pruning.sql and add-task-reminders.sql. Safe to run twice.
-- Tested in PGlite: supabase/tests/push-locale.test.mjs (and
-- supabase/tests/task-reminders.test.mjs --with-push-locale, which runs every
-- reminder check again on top of this file).

BEGIN;

-- --------------------------------------------------------------------------
-- 1. The phone's language.
-- --------------------------------------------------------------------------
ALTER TABLE public.push_tokens ADD COLUMN IF NOT EXISTS locale TEXT;

ALTER TABLE public.push_tokens DROP CONSTRAINT IF EXISTS push_tokens_locale_check;
ALTER TABLE public.push_tokens ADD CONSTRAINT push_tokens_locale_check
    CHECK (locale IN ('en', 'fil', 'es', 'zh-CN', 'ja'));

CREATE OR REPLACE FUNCTION public.push_locale(p_raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE lower(btrim(left(p_raw, 20)))
        WHEN 'en' THEN 'en'
        WHEN 'fil' THEN 'fil'
        WHEN 'tl' THEN 'fil'
        WHEN 'es' THEN 'es'
        WHEN 'zh-cn' THEN 'zh-CN'
        WHEN 'ja' THEN 'ja'
        ELSE NULL
    END
$$;

-- --------------------------------------------------------------------------
-- 2. register_push_token(p_token, p_platform, p_locale DEFAULT NULL).
-- --------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.register_push_token(TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.register_push_token(
    p_token TEXT,
    p_platform TEXT,
    p_locale TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF p_token IS NULL OR p_token !~ '^Expo(nent)?PushToken\[.+\]$' THEN
        RAISE EXCEPTION 'Not an Expo push token';
    END IF;

    INSERT INTO public.push_tokens (token, user_id, platform, locale, updated_at)
    VALUES (p_token, auth.uid(), p_platform, public.push_locale(p_locale), now())
    ON CONFLICT (token) DO UPDATE
        SET user_id = excluded.user_id,
            platform = excluded.platform,
            -- A phone that doesn't say (an old app build, or a new owner of a
            -- shared phone) gets NULL, never the previous owner's language.
            locale = excluded.locale,
            updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.register_push_token(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_push_token(TEXT, TEXT, TEXT) TO authenticated;

-- --------------------------------------------------------------------------
-- 3. helper_push_tokens: + locale. The return type changes, which CREATE OR
--    REPLACE can't do.
-- --------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.helper_push_tokens(UUID);

CREATE FUNCTION public.helper_push_tokens(p_helper_id UUID)
RETURNS TABLE (token TEXT, last_ticket_id TEXT, last_sent_at TIMESTAMPTZ, locale TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_type TEXT;
BEGIN
    SELECT user_type INTO v_user_type FROM public.user_profiles WHERE id = auth.uid();
    IF v_user_type IS NULL OR v_user_type NOT IN ('primary_manager', 'co_manager') THEN
        RAISE EXCEPTION 'Forbidden: only managers can notify a helper';
    END IF;

    RETURN QUERY
        SELECT pt.token, pt.last_ticket_id, pt.last_sent_at, pt.locale
        FROM public.helper_profiles hp
        JOIN public.push_tokens pt ON pt.user_id = hp.user_id
        WHERE hp.id = p_helper_id
          AND hp.status = 'ACTIVE'
          AND hp.household_id = public.current_household_id();
END;
$$;

REVOKE ALL ON FUNCTION public.helper_push_tokens(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helper_push_tokens(UUID) TO authenticated;

-- --------------------------------------------------------------------------
-- 4. A reminder's text in one language. The pieces come in ready: the title
--    already cut by task_reminder_title(), the times already formatted. An
--    unknown or NULL language is Filipino, word for word what
--    add-task-reminders.sql sent.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.task_reminder_heading(p_locale TEXT, p_stage TEXT, p_title TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE COALESCE(public.push_locale(p_locale), 'fil')
        WHEN 'en' THEN CASE p_stage WHEN 'soon' THEN 'Coming up: ' ELSE 'Now: ' END
        WHEN 'es' THEN CASE p_stage WHEN 'soon' THEN 'Próxima: ' ELSE 'Ahora: ' END
        WHEN 'zh-CN' THEN CASE p_stage WHEN 'soon' THEN '即将开始：' ELSE '现在开始：' END
        WHEN 'ja' THEN CASE p_stage WHEN 'soon' THEN 'まもなく：' ELSE '今から：' END
        ELSE CASE p_stage WHEN 'soon' THEN 'Malapit na: ' ELSE 'Ngayon na: ' END
    END || p_title
$$;

-- soon: "<time>" or "<time> · <Next> <next title><sep><next time>"
-- now:  "<Next> <next title><sep><next time>" or the language's "time to start".
CREATE OR REPLACE FUNCTION public.task_reminder_body(
    p_locale TEXT,
    p_stage TEXT,
    p_time TEXT,
    p_next_title TEXT,
    p_next_time TEXT
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN p_stage = 'soon' AND p_next_time IS NULL THEN p_time
        -- U+00B7 middle dot between the time and what's next.
        WHEN p_stage = 'soon' THEN p_time || U&' \00B7 ' || w.next || p_next_title || w.sep || p_next_time
        WHEN p_next_time IS NULL THEN w.start
        ELSE w.next || p_next_title || w.sep || p_next_time
    END
    FROM (
        SELECT * FROM (VALUES
            ('fil', 'Susunod: ', ', ', 'Oras na para dito.'),
            ('en', 'Next: ', ', ', 'Time to start.'),
            ('es', 'Siguiente: ', ', ', 'Es hora de empezar.'),
            ('zh-CN', '下一项：', '，', '该开始了。'),
            ('ja', '次：', '、', '始める時間です。')
        ) AS t(code, next, sep, start)
        WHERE t.code = COALESCE(public.push_locale(p_locale), 'fil')
    ) w
$$;

-- --------------------------------------------------------------------------
-- 5. task_reminders_due: what is due, as in add-task-reminders.sql, plus the
--    pieces each phone's text is built from. title/body stay the Filipino.
--    The return type changes, so DROP first; the job's function is replaced
--    below in this same transaction.
-- --------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.task_reminders_due(TIMESTAMPTZ);

CREATE FUNCTION public.task_reminders_due(p_now TIMESTAMPTZ)
RETURNS TABLE (
    ticket_id UUID,
    stage TEXT,
    scheduled_for TIMESTAMPTZ,
    helper_id UUID,
    user_id UUID,
    title TEXT,
    body TEXT,
    task_title TEXT,
    task_time TEXT,
    next_title TEXT,
    next_time TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH due AS (
        SELECT t.id,
               t.household_id,
               t.helper_id,
               t.title,
               t.scheduled_start,
               hp.user_id,
               CASE WHEN t.scheduled_start > p_now THEN 'soon' ELSE 'now' END AS stage,
               public.household_timezone(t.household_id) AS tz
          FROM public.tickets t
          JOIN public.helper_profiles hp ON hp.id = t.helper_id
         WHERE t.scheduled_start > p_now - INTERVAL '2 minutes'
           AND t.scheduled_start <= p_now + INTERVAL '10 minutes'
           AND t.status IN ('todo', 'in_progress')
           -- Started early: she needs no "Ngayon na".
           AND (t.status = 'todo' OR t.scheduled_start > p_now)
           AND t.suggested IS NOT TRUE
           AND t.queued IS NOT TRUE
           AND t.cancelled_at IS NULL
           AND hp.status = 'ACTIVE'
           AND hp.user_id IS NOT NULL
           AND hp.household_id = t.household_id
    ),
    parts AS (
        SELECT d.id,
               d.stage,
               d.scheduled_start,
               d.helper_id,
               d.user_id,
               public.task_reminder_title(d.title) AS task_title,
               to_char(d.scheduled_start AT TIME ZONE d.tz, 'FMHH12:MI AM') AS task_time,
               CASE WHEN nx.scheduled_start IS NOT NULL
                    THEN public.task_reminder_title(nx.title) END AS next_title,
               to_char(nx.scheduled_start AT TIME ZONE d.tz, 'FMHH12:MI AM') AS next_time
          FROM due d
          LEFT JOIN LATERAL (
              SELECT n.title, n.scheduled_start
                FROM public.tickets n
               WHERE n.helper_id = d.helper_id
                 AND n.household_id = d.household_id
                 AND n.status = 'todo'
                 AND n.suggested IS NOT TRUE
                 AND n.queued IS NOT TRUE
                 AND n.cancelled_at IS NULL
                 AND (n.scheduled_start, n.id) > (d.scheduled_start, d.id)
                 AND (n.scheduled_start AT TIME ZONE d.tz)::date
                     = (d.scheduled_start AT TIME ZONE d.tz)::date
               ORDER BY n.scheduled_start, n.id
               LIMIT 1
          ) nx ON TRUE
         WHERE NOT EXISTS (
                   SELECT 1 FROM public.task_reminders_sent s
                    WHERE s.ticket_id = d.id
                      AND s.stage = d.stage
                      AND s.scheduled_for = d.scheduled_start
               )
           -- On her shift right now (NULL = on shift, nothing owed).
           AND public.ticket_ledger_source(d.helper_id, p_now, FALSE, FALSE) IS NULL
    )
    SELECT p.id,
           p.stage,
           p.scheduled_start,
           p.helper_id,
           p.user_id,
           public.task_reminder_heading(NULL, p.stage, p.task_title),
           public.task_reminder_body(NULL, p.stage, p.task_time, p.next_title, p.next_time),
           p.task_title,
           p.task_time,
           p.next_title,
           p.next_time
      FROM parts p
$$;

-- --------------------------------------------------------------------------
-- 6. Claim and send, as in add-task-reminders.sql, with each phone's message
--    in its own language.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.send_task_reminders(p_now TIMESTAMPTZ DEFAULT now())
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    r RECORD;
    v_phone RECORD;
    v_headers JSONB := jsonb_build_object(
        'Accept', 'application/json',
        'Content-Type', 'application/json'
    );
    v_token TEXT;
    v_claimed UUID;
    v_phones INTEGER;
    v_sent INTEGER := 0;
BEGIN
    -- Only needed once "Enhanced push security" is on for the Expo project.
    IF to_regclass('vault.decrypted_secrets') IS NOT NULL THEN
        EXECUTE $q$SELECT decrypted_secret FROM vault.decrypted_secrets
                    WHERE name = 'expo_access_token' LIMIT 1$q$
           INTO v_token;
        IF NULLIF(btrim(v_token), '') IS NOT NULL THEN
            v_headers := v_headers || jsonb_build_object('Authorization', 'Bearer ' || btrim(v_token));
        END IF;
    END IF;

    DELETE FROM public.task_reminders_sent WHERE scheduled_for < p_now - INTERVAL '2 days';

    FOR r IN SELECT * FROM public.task_reminders_due(p_now) LOOP
        BEGIN
            INSERT INTO public.task_reminders_sent (ticket_id, stage, scheduled_for)
            VALUES (r.ticket_id, r.stage, r.scheduled_for)
            ON CONFLICT DO NOTHING
            RETURNING ticket_id INTO v_claimed;

            -- Another run got there first.
            CONTINUE WHEN v_claimed IS NULL;

            -- One request per phone, each a single JSON object, in that
            -- phone's language. No phone signed in: nothing to send, and
            -- nothing to retry.
            v_phones := 0;
            FOR v_phone IN
                SELECT pt.token, pt.locale FROM public.push_tokens pt
                 WHERE pt.user_id = r.user_id
                 ORDER BY pt.token
            LOOP
                PERFORM net.http_post(
                    url := 'https://exp.host/--/api/v2/push/send',
                    body := jsonb_build_object(
                        'to', v_phone.token,
                        'title', public.task_reminder_heading(v_phone.locale, r.stage, r.task_title),
                        'body', public.task_reminder_body(
                            v_phone.locale, r.stage, r.task_time, r.next_title, r.next_time
                        ),
                        'data', jsonb_build_object('url', '/today'),
                        'sound', 'default',
                        'priority', 'high',
                        -- Created by the mobile app (lib/notifications.ts).
                        'channelId', 'alerts'
                    ),
                    headers := v_headers,
                    timeout_milliseconds := 10000
                );
                v_phones := v_phones + 1;
            END LOOP;
            IF v_phones > 0 THEN
                v_sent := v_sent + 1;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            -- Rolls back this reminder's claim and queued request only.
            RAISE WARNING 'task reminder % (%) not sent: %', r.ticket_id, r.stage, SQLERRM;
        END;
    END LOOP;

    RETURN v_sent;
END;
$$;

-- Only the scheduler (running as postgres) calls these. task_reminders_due is
-- a new function after the DROP, so its default grants come back and are
-- taken away again here.
REVOKE ALL ON FUNCTION public.task_reminders_due(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.send_task_reminders(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

-- PostgREST learns the new register_push_token and helper_push_tokens.
NOTIFY pgrst, 'reload schema';

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file). Re-run add-push-tokens.sql's
-- register_push_token and add-push-token-pruning.sql's helper_push_tokens
-- after the drops below, then add-task-reminders.sql (its part above
-- "@schedule" is enough). App builds that send p_locale fall back to the
-- 2-argument call on their own (PGRST202).
--
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.register_push_token(text, text, text);
-- DROP FUNCTION IF EXISTS public.helper_push_tokens(uuid);
-- DROP FUNCTION IF EXISTS public.task_reminders_due(timestamptz);
-- DROP FUNCTION IF EXISTS public.task_reminder_heading(text, text, text);
-- DROP FUNCTION IF EXISTS public.task_reminder_body(text, text, text, text, text);
-- ALTER TABLE public.push_tokens DROP COLUMN IF EXISTS locale;
-- DROP FUNCTION IF EXISTS public.push_locale(text);
-- NOTIFY pgrst, 'reload schema';
-- COMMIT;
-- --------------------------------------------------------------------------
