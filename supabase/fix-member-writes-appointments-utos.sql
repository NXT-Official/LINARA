-- A member's own login could write appointments, house standards and the
-- quick requests sent to her (security review 2026-12-02, finding 2, Medium;
-- the residual of KNOWN_GAPS C72).
--
-- THE PROBLEM
--   Three tables kept one household-wide FOR ALL policy from
--   fix-household-rls-recursion.sql:
--     appointments_isolation  household_id = current_household_id()
--     house_sops_isolation    household_id = current_household_id()
--     quick_utos_isolation    the recipient is a helper_profiles row of the
--                             caller's household
--   current_household_id() is set for members as well as managers, so a
--   member's own session, used straight against the REST API, could add,
--   change (title, time, recipe, location) or delete any appointment of her
--   household; add, change or delete any house standard (SOP) her coworkers
--   follow; and add quick requests to herself, rewrite the text or sender of
--   one a manager sent her, re-open one, or delete it. Since
--   fix-helper-coworker-reads.sql a member sees only her own helper_profiles
--   row, so quick_utos_isolation already limited her to requests sent to her:
--   another member's quick requests were NOT reachable (checked in the test).
--
-- WHAT MEMBERS LEGITIMATELY DO (checked 2026-12-02)
--   * appointments: nothing. The Android app never reads or writes the table;
--     the web writes it only through create/reschedule/delete_appointment_
--     with_preps and set_appointment_location (SECURITY DEFINER, primary or
--     co-manager only) and lists it with a direct SELECT.
--   * house_sops: read only (LINARA_MOBILE services/api/tickets.ts embeds
--     house_sops in the ticket select). The web inserts directly from
--     insertHouseSopFn as a primary or co-manager.
--   * quick_utos: the Android app reads the requests sent to her
--     (services/api/quick-utos.ts getPendingQuickUtos, recipient_id = her)
--     and writes exactly one thing: acknowledgeQuickUto(id, 'seen' | 'done'),
--     .update({ ack_state }).eq('id', id). Nothing else.
--   Every SQL function that writes these tables is SECURITY DEFINER (the
--   appointment functions, end_helper_employment, process_account_deletion,
--   purge_stale_quick_utos), so RLS doesn't apply to them.
--
-- WHAT CHANGES
--   * The three FOR ALL policies keep their names and expressions but become
--     FOR SELECT. Reads are unchanged for everyone.
--   * Writes (INSERT, UPDATE, DELETE) get a policy each with the same
--     household expression plus current_user_type() IS DISTINCT FROM
--     'helper': everyone who could write before except members. That keeps
--     managers exactly as they were: primary and co-managers fully, a remote
--     manager still allowed by the permissive side and held back by the
--     untouched RESTRICTIVE *_remote_admin_* policies from
--     add-household-managers.sql (no appointment writes; quick requests only
--     emergency while she's on shift; house standards as before, which no
--     restrictive policy covers). quick_utos_shared (managers of the other
--     houses a shared member works in) is untouched.
--   * quick_utos_own_ack: a member may UPDATE a request sent to her (her own
--     helper_profiles row, in her current household: what she could reach
--     before). A BEFORE UPDATE trigger, quick_utos_zz_guard_member_update,
--     then allows only ack_state to change, only to 'seen' or 'done', and
--     never backwards: a late or repeated 'seen' on a 'done' request leaves
--     it 'done' (no error, so an app that replays a tap doesn't show one).
--     Like helper_profiles_guard_own_update, it skips managers and anything
--     running inside a SECURITY DEFINER function (current_user is then the
--     function's owner, not 'authenticated').
--   Members can no longer INSERT or DELETE any of the three tables, or UPDATE
--   appointments or house standards at all.
--
-- BACKWARD COMPATIBLE
--   The installed Android builds write only ack_state 'seen'/'done' on their
--   own quick requests, which stays allowed; they read the same rows as
--   before. The live web's manager writes are unchanged (same household
--   expression, managers pass the new condition). The Business Console
--   doesn't touch these tables. Realtime uses the SELECT policies, unchanged.
--
-- DEPENDS ON (run after): fix-household-rls-recursion.sql (the policies
-- replaced), add-household-managers.sql (current_user_type() and the
-- restrictive remote-manager policies), fix-helper-coworker-reads.sql,
-- add-shared-staff-and-places.sql, add-appointment-atomic-writes.sql.
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice (every policy and the trigger are dropped and created). Tested in
-- PGlite: supabase/tests/member-writes-appointments-utos.test.mjs.

BEGIN;

-- --------------------------------------------------------------------------
-- 1. appointments
-- --------------------------------------------------------------------------
DROP POLICY IF EXISTS appointments_isolation ON public.appointments;
CREATE POLICY appointments_isolation ON public.appointments
    FOR SELECT USING (household_id = public.current_household_id());

DROP POLICY IF EXISTS appointments_manager_insert ON public.appointments;
CREATE POLICY appointments_manager_insert ON public.appointments
    FOR INSERT WITH CHECK (
        household_id = public.current_household_id()
        AND public.current_user_type() IS DISTINCT FROM 'helper'
    );
DROP POLICY IF EXISTS appointments_manager_update ON public.appointments;
CREATE POLICY appointments_manager_update ON public.appointments
    FOR UPDATE
    USING (
        household_id = public.current_household_id()
        AND public.current_user_type() IS DISTINCT FROM 'helper'
    )
    WITH CHECK (
        household_id = public.current_household_id()
        AND public.current_user_type() IS DISTINCT FROM 'helper'
    );
DROP POLICY IF EXISTS appointments_manager_delete ON public.appointments;
CREATE POLICY appointments_manager_delete ON public.appointments
    FOR DELETE USING (
        household_id = public.current_household_id()
        AND public.current_user_type() IS DISTINCT FROM 'helper'
    );

-- --------------------------------------------------------------------------
-- 2. house_sops
-- --------------------------------------------------------------------------
DROP POLICY IF EXISTS house_sops_isolation ON public.house_sops;
CREATE POLICY house_sops_isolation ON public.house_sops
    FOR SELECT USING (household_id = public.current_household_id());

DROP POLICY IF EXISTS house_sops_manager_insert ON public.house_sops;
CREATE POLICY house_sops_manager_insert ON public.house_sops
    FOR INSERT WITH CHECK (
        household_id = public.current_household_id()
        AND public.current_user_type() IS DISTINCT FROM 'helper'
    );
DROP POLICY IF EXISTS house_sops_manager_update ON public.house_sops;
CREATE POLICY house_sops_manager_update ON public.house_sops
    FOR UPDATE
    USING (
        household_id = public.current_household_id()
        AND public.current_user_type() IS DISTINCT FROM 'helper'
    )
    WITH CHECK (
        household_id = public.current_household_id()
        AND public.current_user_type() IS DISTINCT FROM 'helper'
    );
DROP POLICY IF EXISTS house_sops_manager_delete ON public.house_sops;
CREATE POLICY house_sops_manager_delete ON public.house_sops
    FOR DELETE USING (
        household_id = public.current_household_id()
        AND public.current_user_type() IS DISTINCT FROM 'helper'
    );

-- --------------------------------------------------------------------------
-- 3. quick_utos
-- --------------------------------------------------------------------------
DROP POLICY IF EXISTS quick_utos_isolation ON public.quick_utos;
CREATE POLICY quick_utos_isolation ON public.quick_utos
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = quick_utos.recipient_id
              AND hp.household_id = public.current_household_id()
        )
    );

DROP POLICY IF EXISTS quick_utos_manager_insert ON public.quick_utos;
CREATE POLICY quick_utos_manager_insert ON public.quick_utos
    FOR INSERT WITH CHECK (
        public.current_user_type() IS DISTINCT FROM 'helper'
        AND EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = quick_utos.recipient_id
              AND hp.household_id = public.current_household_id()
        )
    );
DROP POLICY IF EXISTS quick_utos_manager_update ON public.quick_utos;
CREATE POLICY quick_utos_manager_update ON public.quick_utos
    FOR UPDATE
    USING (
        public.current_user_type() IS DISTINCT FROM 'helper'
        AND EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = quick_utos.recipient_id
              AND hp.household_id = public.current_household_id()
        )
    )
    WITH CHECK (
        public.current_user_type() IS DISTINCT FROM 'helper'
        AND EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = quick_utos.recipient_id
              AND hp.household_id = public.current_household_id()
        )
    );
DROP POLICY IF EXISTS quick_utos_manager_delete ON public.quick_utos;
CREATE POLICY quick_utos_manager_delete ON public.quick_utos
    FOR DELETE USING (
        public.current_user_type() IS DISTINCT FROM 'helper'
        AND EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = quick_utos.recipient_id
              AND hp.household_id = public.current_household_id()
        )
    );

-- A member answers a request sent to her: Sige (seen), Tapos na (done).
DROP POLICY IF EXISTS quick_utos_own_ack ON public.quick_utos;
CREATE POLICY quick_utos_own_ack ON public.quick_utos
    FOR UPDATE
    USING (
        public.current_user_type() = 'helper'
        AND EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = quick_utos.recipient_id
              AND hp.user_id = auth.uid()
              AND hp.household_id = public.current_household_id()
        )
    )
    WITH CHECK (
        public.current_user_type() = 'helper'
        AND EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = quick_utos.recipient_id
              AND hp.user_id = auth.uid()
              AND hp.household_id = public.current_household_id()
        )
    );

CREATE OR REPLACE FUNCTION public.quick_utos_guard_member_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF current_user <> 'authenticated' OR public.current_user_type() IS DISTINCT FROM 'helper' THEN
        RETURN NEW;
    END IF;
    IF (to_jsonb(NEW) - 'ack_state') IS DISTINCT FROM (to_jsonb(OLD) - 'ack_state')
       OR (NEW.ack_state IS DISTINCT FROM OLD.ack_state AND NEW.ack_state NOT IN ('seen', 'done')) THEN
        RAISE EXCEPTION 'From your app you can only mark a request seen or done';
    END IF;
    -- Never backwards: a late or repeated "seen" doesn't undo "done".
    IF OLD.ack_state = 'done' THEN
        NEW.ack_state := 'done';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS quick_utos_zz_guard_member_update ON public.quick_utos;
CREATE TRIGGER quick_utos_zz_guard_member_update
    BEFORE UPDATE ON public.quick_utos
    FOR EACH ROW EXECUTE FUNCTION public.quick_utos_guard_member_update();

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file). Members can write the three
-- tables again afterwards.
--
-- BEGIN;
-- DROP TRIGGER IF EXISTS quick_utos_zz_guard_member_update ON public.quick_utos;
-- DROP FUNCTION IF EXISTS public.quick_utos_guard_member_update();
-- DROP POLICY IF EXISTS quick_utos_own_ack ON public.quick_utos;
-- DROP POLICY IF EXISTS quick_utos_manager_insert ON public.quick_utos;
-- DROP POLICY IF EXISTS quick_utos_manager_update ON public.quick_utos;
-- DROP POLICY IF EXISTS quick_utos_manager_delete ON public.quick_utos;
-- DROP POLICY IF EXISTS house_sops_manager_insert ON public.house_sops;
-- DROP POLICY IF EXISTS house_sops_manager_update ON public.house_sops;
-- DROP POLICY IF EXISTS house_sops_manager_delete ON public.house_sops;
-- DROP POLICY IF EXISTS appointments_manager_insert ON public.appointments;
-- DROP POLICY IF EXISTS appointments_manager_update ON public.appointments;
-- DROP POLICY IF EXISTS appointments_manager_delete ON public.appointments;
-- -- The three FOR ALL policies, as fix-household-rls-recursion.sql made them:
-- DROP POLICY IF EXISTS appointments_isolation ON public.appointments;
-- CREATE POLICY appointments_isolation ON public.appointments
--     FOR ALL USING (household_id = public.current_household_id());
-- DROP POLICY IF EXISTS house_sops_isolation ON public.house_sops;
-- CREATE POLICY house_sops_isolation ON public.house_sops
--     FOR ALL USING (household_id = public.current_household_id());
-- DROP POLICY IF EXISTS quick_utos_isolation ON public.quick_utos;
-- CREATE POLICY quick_utos_isolation ON public.quick_utos
--     FOR ALL USING (
--         EXISTS (
--             SELECT 1 FROM public.helper_profiles hp
--             WHERE hp.id = quick_utos.recipient_id
--               AND hp.household_id = public.current_household_id()
--         )
--     );
-- COMMIT;
-- --------------------------------------------------------------------------
