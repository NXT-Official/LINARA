-- Task reminders at any hour (the client's decision, 2026-12-28).
--
-- Hours and shifts are hidden in both client apps (SHIFT_SECTION_ENABLED in
-- lib/shift-section.ts). task_reminders_due still skipped a reminder outside
-- her saved shift, on her break, rest day or approved time off, and from
-- 22:00 to 06:00. This is the function from add-push-locale.sql without that
-- one check. No data changes and nothing is deleted.
--
-- Run after add-push-locale.sql. Safe to run more than once. To count shifts
-- again, run add-push-locale.sql again.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.task_reminders_due(p_now TIMESTAMPTZ)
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

REVOKE ALL ON FUNCTION public.task_reminders_due(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

COMMIT;
