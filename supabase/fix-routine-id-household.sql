-- A repeating task's series belongs to one household (KNOWN_GAPS.md O75,
-- "left open"; app audit 2026-12-03 follow-up to M5).
--
-- THE PROBLEM
--   tickets_one_per_series_day (add-repeating-tasks.sql) is UNIQUE on
--   (routine_id, occurrence_date) across ALL households, and routine_id is
--   free text with no foreign key. A series is named by the id of its first
--   task (a ticket uuid), which every manager and member of that household can
--   read. Anyone who knows it can insert, in a household they may write to, a
--   ticket with that routine_id and tomorrow's occurrence_date (or set them on
--   one of their own tickets by UPDATE, or upsert). spawn_routine_tasks_for
--   then makes the victim household's task for that day with ON CONFLICT DO
--   NOTHING, hits the squatter's row, and silently skips it: the chore never
--   appears. Writers who can do it: a main or co-manager of any other
--   household (tickets_isolation), and a member in a house she works in or is
--   shared to (tickets_own_insert_shared). A squat can be repeated for every
--   day. fix-billing-loopholes.sql already scoped its pause check to the same
--   household; the index was the remaining cross-household link.
--
-- WHO LEGITIMATELY WRITES routine_id (checked 2026-12-03)
--   * spawn_routine_tasks_for (add-repeating-tasks.sql, SECURITY DEFINER; the
--     only definition: add-household-changed-guard.sql and
--     fix-billing-loopholes.sql re-create neither it nor spawn_routine_tasks()):
--     inserts the next day of a series that already has tasks in the same
--     household, with a targetless ON CONFLICT DO NOTHING.
--   * tickets_series_defaults (add-repeating-tasks.sql): a new repeating task
--     with no routine_id gets its own id.
--   * The web (src/features/tasks/task.actions.ts): insertTicketFn sends
--     routine_id = its own new id for a new repeating task, or the routine of
--     a task of the shown household; insertRoutineTasksFn (the fallback used
--     only before add-repeating-tasks.sql) inserts the next day of a series of
--     the shown household by primary key and treats 23505 as "already made";
--     stopRepeatFn and the edit paths update recurrence, title, time, never
--     routine_id. None names an ON CONFLICT target.
--   * Neither LINARA_MOBILE nor the Business Console (LINARA_ADMIN) writes
--     routine_id (the console only reads it in its visibility queries).
--
-- WHAT CHANGES
--   1. tickets_one_per_series_day is re-made, under the same name, as UNIQUE
--      (routine_id, household_id, occurrence_date), same WHERE. One task per
--      series and day still holds inside a household (two tabs, the hourly
--      job, the web's fallback all still collide), but a row in another
--      household can no longer block it. routine_id leads so the guard below
--      finds a series in any household by index. The new index is looser than
--      the old one, so building it can't fail on data the old one allowed. It
--      keeps the old name so re-running add-repeating-tasks.sql (CREATE UNIQUE
--      INDEX IF NOT EXISTS tickets_one_per_series_day) is a no-op instead of
--      bringing the global index back.
--   2. tickets_series_own_household: BEFORE INSERT OR UPDATE OF routine_id,
--      household_id, for EVERY caller. It asks tickets_series_household_ok
--      (SECURITY DEFINER, so it sees other households' rows through RLS; it
--      refuses to answer outside a trigger, so it is no probe through the
--      API). Who owns a series:
--        * its first task, when routine_id is a ticket id that still exists
--          (any letter case): only that task's household may name it;
--        * otherwise (first task deleted, a legacy text name, or the row's own
--          id for a brand-new routine): a household that already has tasks of
--          it, or any household if no other has one. So a new routine's first
--          task, and a made-up name nobody uses, stay a new series of their
--          own household, as before.
--      Refused: SQLSTATE 42501, HINT 'routine_other_household',
--          'That repeating task belongs to another household'.
--      One exception, for data from before this file: a definer function (the
--      spawn), a foreign-key action or the SQL editor (current_user not
--      authenticated/anon, the test the other guards use) may continue a
--      series the household already holds even though its first task is in
--      another household. Without it, a repeating squat already on dev would
--      make that household's spawn raise, and spawn_routine_tasks_everywhere
--      (one loop, no exception handler) would stop for every household.
--      An UPDATE that changes neither column is let through at once. Moving a
--      series' task to another household while the series' first task stays
--      is refused; a routine's only task may move with its series.
--      The trigger sorts after billing_guard_tasks and tickets_series_defaults
--      (names), so a paused household still gets the pause message first and
--      a new task's own id is already filled in when it runs.
--   No function is re-created: every insert into a series uses no ON
--   CONFLICT target, or a targetless ON CONFLICT DO NOTHING, which any unique
--   index satisfies. No row is changed or deleted.
--
-- WHY BOTH
--   The index alone already ends the denial for every writer and makes old
--   squats harmless the moment it is applied, with nothing re-created. The
--   trigger keeps the invariant "a routine_id names a series of its own
--   household" for new API writes, so a series can't be merged across
--   households in anything that reads routine_id (a member shared to two
--   houses sees her tasks of both). The trigger alone would not be enough:
--   an old squat would keep blocking until someone deleted it by hand.
--
-- OLD DATA
--   Nothing is deleted. A NOTICE gives how many series already have tasks in
--   more than one household and how many tickets name another household's
--   ticket id. After this file they block nothing; list them with:
--     SELECT routine_id, array_agg(DISTINCT household_id) AS households, count(*)
--       FROM public.tickets WHERE routine_id IS NOT NULL
--      GROUP BY routine_id HAVING count(DISTINCT household_id) > 1;
--     SELECT t.id, t.household_id, t.routine_id, f.household_id AS named_household
--       FROM public.tickets t JOIN public.tickets f ON f.id::text = t.routine_id
--      WHERE f.household_id <> t.household_id;
--   (on dev, test data: delete the squatter's rows by hand if you like.)
--
-- BACKWARD COMPATIBLE
--   Every app write above sends a routine_id of its own household and passes.
--   The one-per-series-and-day error (23505) inside a household is unchanged.
--   Re-making the index takes a SHARE lock on tickets for the build (writes
--   wait a moment; the table is small).
--   Left as is: two households inserting the same brand-new routine id in the
--   same instant both pass the trigger (ids are random uuids, so this needs
--   one of them to guess the other's id before it exists); and a household
--   holding an old squat of a series whose first task was since deleted may
--   keep naming it. The index keeps every household's spawn whole in both.
--
-- DEPENDS ON (run after): add-repeating-tasks.sql (tickets.routine_id,
-- tickets.occurrence_date, tickets_one_per_series_day). The file checks and
-- stops otherwise. Independent of fix-billing-loopholes.sql and
-- add-household-changed-guard.sql (re-creates nothing of theirs; their PGlite
-- tests, and repeating-tasks.test.mjs, pass with this file applied on top).
--
-- REVERSE (do not run unless undoing this file; brings the hole back):
--   BEGIN;
--   DROP TRIGGER IF EXISTS tickets_series_own_household ON public.tickets;
--   DROP FUNCTION IF EXISTS public.tickets_series_own_household();
--   DROP FUNCTION IF EXISTS public.tickets_series_household_ok(TEXT, UUID, UUID, BOOLEAN);
--   DROP INDEX IF EXISTS public.tickets_one_per_series_day;
--   CREATE UNIQUE INDEX tickets_one_per_series_day
--       ON public.tickets (routine_id, occurrence_date)
--       WHERE routine_id IS NOT NULL AND occurrence_date IS NOT NULL;
--   COMMIT;
--   (fails while two households hold one series on one day, which this file
--   allows; delete one of each pair first.)
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/routine-id-household.test.mjs.

BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'routine_id'
    ) OR NOT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'occurrence_date'
    ) THEN
        RAISE EXCEPTION 'tickets.routine_id / tickets.occurrence_date are missing: run add-repeating-tasks.sql first';
    END IF;
    IF to_regclass('public.tickets_one_per_series_day') IS NULL THEN
        RAISE EXCEPTION 'tickets_one_per_series_day is missing: run add-repeating-tasks.sql first';
    END IF;
END;
$$;

-- --------------------------------------------------------------------------
-- Old data: report, never delete.
-- --------------------------------------------------------------------------
DO $$
DECLARE
    v_series BIGINT;
    v_by_id BIGINT;
BEGIN
    SELECT count(*) INTO v_series FROM (
        SELECT t.routine_id FROM public.tickets t
         WHERE t.routine_id IS NOT NULL
         GROUP BY t.routine_id
        HAVING count(DISTINCT t.household_id) > 1
    ) s;
    SELECT count(*) INTO v_by_id
      FROM public.tickets t
      JOIN public.tickets f ON f.id::text = t.routine_id
     WHERE f.household_id <> t.household_id;
    IF v_series > 0 OR v_by_id > 0 THEN
        RAISE NOTICE 'Existing data: % series already have tasks in more than one household, and % ticket(s) name a ticket of another household as their series. Nothing was deleted; after this file they block no household''s spawn. The queries in this file''s header list them.',
            v_series, v_by_id;
    END IF;
END;
$$;

-- --------------------------------------------------------------------------
-- 1. One task per series and day, per household.
-- --------------------------------------------------------------------------
DO $$
BEGIN
    IF pg_get_indexdef('public.tickets_one_per_series_day'::regclass)
       NOT LIKE '%(routine_id, household_id, occurrence_date)%' THEN
        DROP INDEX public.tickets_one_per_series_day;
        CREATE UNIQUE INDEX tickets_one_per_series_day
            ON public.tickets (routine_id, household_id, occurrence_date)
            WHERE routine_id IS NOT NULL AND occurrence_date IS NOT NULL;
    END IF;
END;
$$;

-- --------------------------------------------------------------------------
-- 2. A routine_id names a series of the ticket's own household.
-- --------------------------------------------------------------------------

-- The lookup, across households (so SECURITY DEFINER: RLS hides the other
-- household's rows from the caller). Internal: it answers only inside a
-- trigger, so it can't be used through the API to probe other households.
CREATE OR REPLACE FUNCTION public.tickets_series_household_ok(
    p_routine TEXT,
    p_household UUID,
    p_row UUID,
    p_api BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_id UUID;
    v_first_household UUID;
    v_own BOOLEAN;
BEGIN
    IF pg_trigger_depth() < 1 THEN
        RAISE EXCEPTION 'tickets_series_household_ok is internal' USING ERRCODE = '42501';
    END IF;

    -- The series already has a task in this household (not this row).
    v_own := EXISTS (
        SELECT 1 FROM public.tickets t
         WHERE t.routine_id = p_routine AND t.household_id = p_household AND t.id <> p_row
    );

    -- Its first task, when the name is a ticket id (any letter case) that
    -- still exists: that task's household owns the series.
    IF p_routine ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        v_id := p_routine::uuid;
        SELECT t.household_id INTO v_first_household
          FROM public.tickets t WHERE t.id = v_id AND t.id <> p_row;
    END IF;
    IF v_first_household IS NOT NULL THEN
        -- Another household's first task: refused to the API. A definer job
        -- (the spawn) or the SQL editor may still continue a series this
        -- household already holds from before this file, so an old squat
        -- doesn't make that household's whole spawn (and the hourly
        -- every-household loop) fail; the index keeps it harmless.
        RETURN v_first_household = p_household OR (v_own AND NOT p_api);
    END IF;

    -- No first task (deleted, a legacy text name, or this row's own id): it
    -- is this household's if it already has tasks here, or if no other
    -- household has any.
    RETURN v_own OR NOT EXISTS (
        SELECT 1 FROM public.tickets t
         WHERE t.routine_id = p_routine AND t.household_id <> p_household AND t.id <> p_row
    );
END;
$$;

-- The trigger itself is SECURITY INVOKER so current_user tells an API caller
-- (authenticated, anon) from a definer function, a foreign-key action or the
-- SQL editor, as the other guards do.
CREATE OR REPLACE FUNCTION public.tickets_series_own_household()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF NEW.routine_id IS NULL THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE'
       AND NEW.routine_id IS NOT DISTINCT FROM OLD.routine_id
       AND NEW.household_id IS NOT DISTINCT FROM OLD.household_id THEN
        RETURN NEW;
    END IF;
    IF NOT public.tickets_series_household_ok(
        NEW.routine_id, NEW.household_id, NEW.id, current_user IN ('authenticated', 'anon')
    ) THEN
        RAISE EXCEPTION 'That repeating task belongs to another household'
            USING ERRCODE = '42501', HINT = 'routine_other_household';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tickets_series_own_household ON public.tickets;
CREATE TRIGGER tickets_series_own_household
    BEFORE INSERT OR UPDATE OF routine_id, household_id ON public.tickets
    FOR EACH ROW EXECUTE FUNCTION public.tickets_series_own_household();

COMMIT;
