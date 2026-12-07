-- The check-then-call race for database functions that act on "the household
-- the account is in now" (hardening round 2026-12-03, gap E).
--
-- THE PROBLEM
--   A manager's account is in one household at a time
--   (user_profiles.household_id, read by current_household_id()); switching on
--   another device moves the whole account. The web now sends, with every
--   write, the household its screen showed and refuses a mismatch
--   (src/lib/household-scope.server.ts, requireShownHousehold). For table
--   writes the database finishes the job atomically (the row names its
--   household and RLS compares it with the current one). But a function that
--   takes no household and acts on current_household_id() can't tell: a
--   switch landing between the web's check and the call (milliseconds, two
--   round trips) makes it act on the OTHER household. The destructive cases:
--   the primary manager of two houses removes, or changes the role of
--   (including handing over primary), someone who also manages the other one
--   in the other one; leaves the other one; makes a manager invite code for
--   it; or creates an appointment (and its prep tasks for a member shared in
--   both) there.
--
-- WHICH FUNCTIONS ARE ALREADY SAFE (checked 2026-12-03; left alone)
--   Each finds a row by id and requires that row's household to be the
--   current one, so after a switch it refuses (or matches nothing) instead of
--   acting on the other house:
--     reschedule_appointment_with_preps, delete_appointment_with_preps,
--     set_appointment_location (appointment.household_id = current; delete
--       then deletes nothing, without an error);
--     revoke_manager_invite (invite.household_id = current; silent no-op);
--     unassign_tasks_for_leave (the member's home household = current);
--     start_grocery_run (the template's household IN my_household_ids(), which
--       for a manager is the current household only);
--     request_leave, record_leave, decide_leave_request, cancel_leave_request,
--     request_rest_off, decide_rest_off_request, cancel_rest_off_request,
--     set_helper_wage, employment_end_preview, end_helper_employment,
--     helper_pay_cutoff, pay_target, initiate_payslip, record_offapp_payslip,
--     withdraw_offapp_payslip, set_helper_default_resolution,
--     renew_helper_invite (the member's, or the request's member's, home
--       household = current).
--
-- WHAT CHANGES
--   1. public.assert_household_unchanged(p_household_id uuid), internal (not
--      granted to app users). NULL: does nothing at all. Otherwise it locks the
--      caller's own user_profiles row (SELECT ... FOR NO KEY UPDATE) and
--      raises when its household_id is not p_household_id:
--          SQLSTATE P0001, message 'HOUSEHOLD_CHANGED',
--          DETAIL = the household the account is in now (uuid text, '' if none),
--          HINT = 'household_changed'.
--      The lock is what makes it atomic: switch_household() updates that row,
--      so a switch arriving during the call waits until the call's transaction
--      ends, and current_household_id() read later in the same call sees the
--      household that was checked. FOR NO KEY UPDATE, not FOR SHARE, so two
--      calls by the same account can't deadlock upgrading their locks; it
--      doesn't block foreign-key checks (KEY SHARE) from rows that reference
--      the profile.
--   2. An overload, with a REQUIRED trailing p_household_id uuid, of each
--      function that acts on current_household_id() and is not safe:
--        create_appointment_with_preps(text, timestamptz, text, jsonb, uuid)
--        create_manager_invite(text, uuid)
--        remove_manager(uuid, uuid)
--        set_manager_role(uuid, text, uuid)
--        leave_household(uuid)
--        spawn_routine_tasks(uuid)
--      Each calls assert_household_unchanged(p_household_id) and then the
--      existing function, unchanged, in the same transaction, and returns
--      exactly what it returns. Same return shape, SECURITY DEFINER,
--      search_path = public, VOLATILE, owned by whoever runs this file (as the
--      originals); EXECUTE for authenticated only.
--      spawn_routine_tasks only makes tasks the managers already set to repeat
--      (harmless in either house), but without the guard a stale screen's call
--      tops up the other house and the shown one waits for the hourly job.
--
--   WHY AN OVERLOAD WITH A REQUIRED PARAMETER, NOT A DEFAULT: PostgREST picks a
--   function by name and the set of argument names in the request. With
--   f(a) and f(a, p_household_id DEFAULT NULL) both present, a call naming
--   only a matches both and PostgREST answers PGRST203 (ambiguous); replacing
--   f(a) by f(a, p DEFAULT NULL) means DROP + CREATE (grants and dependants
--   re-done) on functions the live web calls. With p_household_id required,
--   {a} matches only the old function and {a, p_household_id} only the new
--   one; the old functions are not touched at all.
--
-- BACKWARD COMPATIBLE
--   The original functions are untouched: every caller that sends no
--   p_household_id (the live web until it is rewired, any older build) gets
--   exactly today's behaviour. Passing p_household_id = null is the same as
--   not passing it. The Android app calls none of these six (checked with a
--   search of LINARA_MOBILE; its manager screens are the web in a WebView),
--   and neither does the Business Console (LINARA_ADMIN).
--
-- DEPENDS ON (run after): add-household-managers.sql (set_manager_role,
-- remove_manager, leave_household, create_manager_invite;
-- fix-billing-wording.sql re-words the latter, either version works),
-- add-appointment-atomic-writes.sql (create_appointment_with_preps),
-- add-repeating-tasks.sql (spawn_routine_tasks). The file checks they exist
-- and stops otherwise.
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice (CREATE OR REPLACE). Tested in PGlite:
-- supabase/tests/household-changed-guard.test.mjs.

BEGIN;

DO $$
DECLARE
    v_sig TEXT;
    v_missing TEXT[] := '{}';
BEGIN
    FOREACH v_sig IN ARRAY ARRAY[
        'public.create_appointment_with_preps(text, timestamptz, text, jsonb)',
        'public.create_manager_invite(text)',
        'public.remove_manager(uuid)',
        'public.set_manager_role(uuid, text)',
        'public.leave_household()',
        'public.spawn_routine_tasks()'
    ] LOOP
        IF to_regprocedure(v_sig) IS NULL THEN
            v_missing := v_missing || v_sig;
        END IF;
    END LOOP;
    IF cardinality(v_missing) > 0 THEN
        RAISE EXCEPTION 'Missing functions (run add-household-managers.sql, add-appointment-atomic-writes.sql, add-repeating-tasks.sql first): %',
            array_to_string(v_missing, ', ');
    END IF;
END;
$$;

-- --------------------------------------------------------------------------
-- 1. The check.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assert_household_unchanged(p_household_id UUID)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_current UUID;
BEGIN
    IF p_household_id IS NULL THEN
        RETURN;
    END IF;
    SELECT up.household_id INTO v_current
      FROM public.user_profiles up
     WHERE up.id = auth.uid()
       FOR NO KEY UPDATE;
    IF v_current IS DISTINCT FROM p_household_id THEN
        RAISE EXCEPTION 'HOUSEHOLD_CHANGED'
            USING ERRCODE = 'P0001',
                  DETAIL = COALESCE(v_current::text, ''),
                  HINT = 'household_changed';
    END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.assert_household_unchanged(UUID) FROM PUBLIC;

-- --------------------------------------------------------------------------
-- 2. The overloads.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_appointment_with_preps(
    p_title TEXT,
    p_scheduled_time TIMESTAMPTZ,
    p_recipe_type TEXT,
    p_preps JSONB,
    p_household_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    PERFORM public.assert_household_unchanged(p_household_id);
    RETURN public.create_appointment_with_preps(p_title, p_scheduled_time, p_recipe_type, p_preps);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_manager_invite(p_role TEXT, p_household_id UUID)
RETURNS TABLE (id UUID, code TEXT, role TEXT, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    PERFORM public.assert_household_unchanged(p_household_id);
    RETURN QUERY SELECT * FROM public.create_manager_invite(p_role);
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_manager(p_user_id UUID, p_household_id UUID)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    PERFORM public.assert_household_unchanged(p_household_id);
    PERFORM public.remove_manager(p_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_manager_role(p_user_id UUID, p_role TEXT, p_household_id UUID)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    PERFORM public.assert_household_unchanged(p_household_id);
    PERFORM public.set_manager_role(p_user_id, p_role);
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_household(p_household_id UUID)
RETURNS TABLE (household_id UUID, user_type TEXT)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    PERFORM public.assert_household_unchanged(p_household_id);
    RETURN QUERY SELECT * FROM public.leave_household();
END;
$$;

CREATE OR REPLACE FUNCTION public.spawn_routine_tasks(p_household_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    PERFORM public.assert_household_unchanged(p_household_id);
    RETURN public.spawn_routine_tasks();
END;
$$;

DO $$
DECLARE
    v_fn TEXT;
BEGIN
    FOREACH v_fn IN ARRAY ARRAY[
        'public.create_appointment_with_preps(text, timestamptz, text, jsonb, uuid)',
        'public.create_manager_invite(text, uuid)',
        'public.remove_manager(uuid, uuid)',
        'public.set_manager_role(uuid, text, uuid)',
        'public.leave_household(uuid)',
        'public.spawn_routine_tasks(uuid)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', v_fn);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', v_fn);
        END IF;
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', v_fn);
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION public.assert_household_unchanged(UUID) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION public.assert_household_unchanged(UUID) FROM authenticated;
    END IF;
END;
$$;

-- PostgREST learns the new overloads.
NOTIFY pgrst, 'reload schema';

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file, and only once no deployed web
-- build sends p_household_id without falling back: a call naming it would get
-- PGRST202 "function not found").
--
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.create_appointment_with_preps(text, timestamptz, text, jsonb, uuid);
-- DROP FUNCTION IF EXISTS public.create_manager_invite(text, uuid);
-- DROP FUNCTION IF EXISTS public.remove_manager(uuid, uuid);
-- DROP FUNCTION IF EXISTS public.set_manager_role(uuid, text, uuid);
-- DROP FUNCTION IF EXISTS public.leave_household(uuid);
-- DROP FUNCTION IF EXISTS public.spawn_routine_tasks(uuid);
-- DROP FUNCTION IF EXISTS public.assert_household_unchanged(uuid);
-- NOTIFY pgrst, 'reload schema';
-- COMMIT;
-- --------------------------------------------------------------------------
