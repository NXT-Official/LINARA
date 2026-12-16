-- Live updates (Supabase Realtime), 2026-12-14.
--
-- 1. The policies on these four tables were written for every role, signed
--    out included. Some call functions a signed-out reader may not run, so
--    such a read fails ("permission denied for function ...") instead of
--    finding nothing. Realtime checks each change against every listener, and
--    that one failure dropped the change for all of them: a single signed-out
--    listener stopped live tasks and quick requests for every phone and every
--    manager. They now apply to signed-in readers only. Signed out, there is
--    no policy at all, which means no rows and no error.
--    Nobody gains or loses access: signed out, these reads already failed or
--    found nothing.
-- 2. appointments and pantry_items join the live list: the manager's app has
--    listened for both since August, but they were never added.
--
-- Apply by hand in the SQL editor. Safe to run twice.
BEGIN;

DO $$
DECLARE
    p RECORD;
BEGIN
    FOR p IN
        SELECT tablename, policyname FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename IN ('tickets', 'quick_utos', 'appointments', 'pantry_items')
           AND roles = '{public}'
    LOOP
        EXECUTE format('ALTER POLICY %I ON public.%I TO authenticated', p.policyname, p.tablename);
    END LOOP;

    FOR p IN
        SELECT t AS tablename FROM unnest(ARRAY['tickets', 'quick_utos', 'appointments', 'pantry_items']) t
         WHERE NOT EXISTS (
               SELECT 1 FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t)
    LOOP
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', p.tablename);
    END LOOP;
END $$;

-- So a deleted row still says which household it was in (the listeners' filter).
ALTER TABLE public.appointments REPLICA IDENTITY FULL;
ALTER TABLE public.pantry_items REPLICA IDENTITY FULL;

COMMIT;

-- Check: no rows from the first, four from the second.
--   SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public'
--      AND tablename IN ('tickets', 'quick_utos', 'appointments', 'pantry_items') AND roles = '{public}';
--   SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime';
