-- Phone reminders for a helper's tasks: one a few minutes before a task
-- starts ("Malapit na"), one when it starts ("Ngayon na"), each saying what
-- comes after it that day ("Susunod: ..."). Client decision, 2026-12-10.
--
-- The "no pings after hours" rule (src/features/notifications/push.ts) still
-- holds: a reminder only goes out while she is on her shift right now, by the
-- rest-owed trigger's own rule (ticket_ledger_source(..., FALSE, FALSE) IS
-- NULL, add-ticket-ledger.sql): not quiet hours (22:00-06:00), her rest day,
-- her break, outside her shift hours, or approved time off / leave. A task
-- starting within ten minutes while she is off shift gets no "Malapit na"; if
-- her shift has begun by the time it starts, she still gets "Ngayon na".
--
-- How it runs. pg_cron calls send_task_reminders() every minute. It asks
-- task_reminders_due() what is due (pure: a function of the tickets and the
-- time passed in, so it is tested without a clock), claims each one in
-- task_reminders_sent, and queues the Expo push through pg_net, one request
-- per phone of hers (a single-object body each). The job returns how many
-- reminders reached at least one phone.
--
--   soon  -- the task starts within the next 10 minutes; to-do or already
--            started early.
--   now   -- the task started within the last 2 minutes (so one missed cron
--            minute still gets it out) and is still a to-do.
--
-- Claimed means sent: task_reminders_sent is keyed on (ticket, stage,
-- scheduled time), and the claim is INSERT ... ON CONFLICT DO NOTHING, so two
-- runs that overlap never both send, and a task moved to a new time is
-- reminded again for that time but never twice for the same time. pg_net
-- only sends what is queued by a committed transaction, so a run that fails
-- sends nothing and claims nothing; one reminder that fails on its own is
-- rolled back alone and tried again the next minute while still in its
-- window. Claims older than two days are pruned by the job itself.
--
-- Not reminded: done, blocked or cancelled tasks, suggestions waiting for a
-- manager, tasks held off the board (queued: ended day, waiting for her
-- shift), unassigned tasks, and anyone not an ACTIVE, claimed helper.
--
-- Dead phones (DeviceNotRegistered) are still pruned only by the app's own
-- sender (push.ts reads the previous send's receipts). This job doesn't read
-- Expo's response; a dead token here costs one wasted message per reminder
-- until the next app push to her settles it. The Expo access token, if
-- "Enhanced push security" is on for the Expo project, is read from Vault
-- (name 'expo_access_token'), the same value as the web's EXPO_ACCESS_TOKEN.
--
-- Apply by hand in the SQL editor, after add-ticket-ledger.sql,
-- add-push-token-pruning.sql, add-cancelled-tasks.sql and
-- add-ticket-board-columns.sql. Safe to run twice. The part under
-- "@schedule" needs pg_cron and pg_net, both already on.
-- Tested in PGlite: supabase/tests/task-reminders.test.mjs.

-- --------------------------------------------------------------------------
-- 1. What has been sent. Server only: RLS on, no policies.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_reminders_sent (
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    stage TEXT NOT NULL CHECK (stage IN ('soon', 'now')),
    scheduled_for TIMESTAMPTZ NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (ticket_id, stage, scheduled_for)
);

CREATE INDEX IF NOT EXISTS task_reminders_sent_scheduled_for_idx
    ON public.task_reminders_sent (scheduled_for);

ALTER TABLE public.task_reminders_sent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.task_reminders_sent FROM PUBLIC, anon, authenticated;

-- The job looks at a 12-minute window of tickets every minute.
CREATE INDEX IF NOT EXISTS tickets_open_scheduled_start_idx
    ON public.tickets (scheduled_start)
    WHERE status IN ('todo', 'in_progress');

-- --------------------------------------------------------------------------
-- 2. A task title fit for a notification: one line, at most 80 characters
--    (an ellipsis, U+2026, when cut), never empty. Cut by character, so a
--    multi-byte letter or emoji is never split into broken UTF-8.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.task_reminder_title(p_title TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN char_length(c) > 80 THEN rtrim(left(c, 79)) || U&'\2026'
        ELSE c
    END
    FROM (
        SELECT COALESCE(
            NULLIF(btrim(regexp_replace(left(p_title, 400), '[[:space:][:cntrl:]]+', ' ', 'g')), ''),
            'Task'
        ) AS c
    ) cleaned
$$;

-- --------------------------------------------------------------------------
-- 3. What is due at p_now, with its text. One row per (task, stage).
--    "Susunod" is her next to-do task after this one on the same day in the
--    household's clock, in the same household, by the same exclusions.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.task_reminders_due(p_now TIMESTAMPTZ)
RETURNS TABLE (
    ticket_id UUID,
    stage TEXT,
    scheduled_for TIMESTAMPTZ,
    helper_id UUID,
    user_id UUID,
    title TEXT,
    body TEXT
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
    )
    SELECT d.id,
           d.stage,
           d.scheduled_start,
           d.helper_id,
           d.user_id,
           CASE d.stage WHEN 'soon' THEN 'Malapit na: ' ELSE 'Ngayon na: ' END
               || public.task_reminder_title(d.title),
           CASE
               WHEN d.stage = 'soon' AND nx.scheduled_start IS NULL THEN
                   to_char(d.scheduled_start AT TIME ZONE d.tz, 'FMHH12:MI AM')
               WHEN d.stage = 'soon' THEN
                   -- U+00B7 middle dot between the time and what's next.
                   to_char(d.scheduled_start AT TIME ZONE d.tz, 'FMHH12:MI AM')
                   || U&' \00B7 Susunod: ' || public.task_reminder_title(nx.title)
                   || ', ' || to_char(nx.scheduled_start AT TIME ZONE d.tz, 'FMHH12:MI AM')
               WHEN nx.scheduled_start IS NULL THEN
                   'Oras na para dito.'
               ELSE
                   'Susunod: ' || public.task_reminder_title(nx.title)
                   || ', ' || to_char(nx.scheduled_start AT TIME ZONE d.tz, 'FMHH12:MI AM')
           END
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
$$;

-- --------------------------------------------------------------------------
-- 4. Claim and send. p_now is for tests; the job passes nothing.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.send_task_reminders(p_now TIMESTAMPTZ DEFAULT now())
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    r RECORD;
    v_headers JSONB := jsonb_build_object(
        'Accept', 'application/json',
        'Content-Type', 'application/json'
    );
    v_token TEXT;
    v_claimed UUID;
    v_to TEXT;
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

            -- One request per phone, each a single JSON object. No phone
            -- signed in: nothing to send, and nothing to retry.
            v_phones := 0;
            FOR v_to IN
                SELECT pt.token FROM public.push_tokens pt
                 WHERE pt.user_id = r.user_id
                 ORDER BY pt.token
            LOOP
                PERFORM net.http_post(
                    url := 'https://exp.host/--/api/v2/push/send',
                    body := jsonb_build_object(
                        'to', v_to,
                        'title', r.title,
                        'body', r.body,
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

-- Only the scheduler (running as postgres) calls these.
REVOKE ALL ON FUNCTION public.task_reminders_due(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.send_task_reminders(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

-- @schedule (supabase/tests stop reading here: PGlite has no pg_cron/pg_net/vault)
--
-- Optional, once, and only if "Enhanced push security" is on for the Expo
-- project: put the web's EXPO_ACCESS_TOKEN in Vault (never in this file):
--   SELECT vault.create_secret('<token>', 'expo_access_token');
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'send-task-reminders';
SELECT cron.schedule('send-task-reminders', '* * * * *', 'SELECT public.send_task_reminders()');

-- Check it's there, that it ran, and what Expo said:
--   SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'send-task-reminders';
--   SELECT status, return_message, start_time FROM cron.job_run_details
--    WHERE jobid = (SELECT jobid FROM cron.job WHERE jobname = 'send-task-reminders')
--    ORDER BY start_time DESC LIMIT 5;
--   SELECT ticket_id, stage, scheduled_for, sent_at FROM public.task_reminders_sent
--    ORDER BY sent_at DESC LIMIT 20;
--   SELECT status_code, content, created FROM net._http_response ORDER BY created DESC LIMIT 5;
