-- A quick request could be filed under a household the sender is not in
-- (hardening round 2026-12-03, gap A).
--
-- THE PROBLEM
--   fix-member-writes-appointments-utos.sql gave managers three write
--   policies on quick_utos. quick_utos_manager_insert and _update check that
--   the RECIPIENT's home household (helper_profiles.household_id) is the
--   caller's current household, but never look at the row's own household_id
--   (add-shared-staff-and-places.sql: "which household sent it"). So a manager
--   whose account is in household 2 could insert a request naming household 1
--   for a member employed by household 2 and shared into household 1, or move
--   one of household 2's requests to household 1 with an UPDATE. The row then
--   shows to household 1's managers (quick_utos_shared reads by household_id)
--   as a request their house sent, and to the member as coming from it. The
--   sender need not manage household 1 at all: a co-manager of household 2
--   only is enough. It is also the one table the web's stale-screen check
--   (src/lib/household-scope.server.ts) could not rely on the database for:
--   a stale tab naming household 1 for such a member slipped through.
--   quick_utos_shared already requires household_id = current household; the
--   gap is only in the two home-household policies.
--
-- WHAT CHANGES
--   * quick_utos_manager_insert: same as before plus
--     household_id = current_household_id(). A request is filed under the
--     household the sender is in, or not at all. That is what every client
--     already does: the web names its household (insertUtoFn) and an older web
--     build leaves the column out, so its default (current_household_id())
--     fills it; both pass. An explicit NULL household is refused (no client
--     sends one).
--   * quick_utos_zz_guard_household_move: a BEFORE UPDATE trigger. When an API
--     caller changes a row's household_id, the new value must be the caller's
--     current household. A policy cannot do this: WITH CHECK sees only the new
--     row, and requiring household_id = current there would also refuse the
--     home household's managers acking or editing a request another house sent
--     to their member (the web lists them all by recipient; ackUtoFn), which
--     is allowed today and doesn't move anything. The trigger only looks at a
--     change of household, so every other update is exactly as before. Like
--     quick_utos_guard_member_update it skips anything that isn't the API's
--     'authenticated' role (SECURITY DEFINER functions, service role).
--   Unchanged: quick_utos_manager_update and _delete (so NULL-household rows
--   from before the column existed are read, acked and cleared exactly as
--   today: the web's "Start new day" deletes household_id = shown OR NULL),
--   quick_utos_isolation, quick_utos_own_ack and the member guard,
--   quick_utos_shared, and the RESTRICTIVE remote-manager policies (her
--   emergency request while the member is on shift still goes in: it names, or
--   defaults to, her current household).
--
-- BACKWARD COMPATIBLE
--   Installed Android builds only read requests and mark them seen/done (an
--   UPDATE of ack_state, no household change): unaffected. The live web, old
--   or new build, inserts into its current household (named or by default):
--   unaffected. The Business Console doesn't touch quick_utos. Realtime reads
--   through the SELECT policies, unchanged.
--
-- DEPENDS ON (run after): fix-member-writes-appointments-utos.sql (REQUIRED:
-- this file replaces its quick_utos_manager_insert; on a database still on the
-- FOR ALL quick_utos_isolation policy the gap stays open through that policy,
-- so the file refuses to run there), add-shared-staff-and-places.sql
-- (quick_utos.household_id), add-household-managers.sql (current_user_type()).
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/quick-utos-household-check.test.mjs.

BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'quick_utos' AND column_name = 'household_id'
    ) THEN
        RAISE EXCEPTION 'quick_utos.household_id is missing: run add-shared-staff-and-places.sql first';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'quick_utos'
          AND policyname = 'quick_utos_isolation' AND cmd = 'SELECT'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'quick_utos' AND policyname = 'quick_utos_manager_insert'
    ) THEN
        RAISE EXCEPTION 'Run fix-member-writes-appointments-utos.sql first (quick_utos_isolation must be FOR SELECT)';
    END IF;
END;
$$;

DROP POLICY IF EXISTS quick_utos_manager_insert ON public.quick_utos;
CREATE POLICY quick_utos_manager_insert ON public.quick_utos
    FOR INSERT WITH CHECK (
        public.current_user_type() IS DISTINCT FROM 'helper'
        AND household_id = public.current_household_id()
        AND EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = quick_utos.recipient_id
              AND hp.household_id = public.current_household_id()
        )
    );

CREATE OR REPLACE FUNCTION public.quick_utos_guard_household_move()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF current_user <> 'authenticated' THEN
        RETURN NEW;
    END IF;
    IF NEW.household_id IS DISTINCT FROM OLD.household_id
       AND NEW.household_id IS DISTINCT FROM public.current_household_id() THEN
        RAISE EXCEPTION 'A quick request can only be moved into the household you are in'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS quick_utos_zz_guard_household_move ON public.quick_utos;
CREATE TRIGGER quick_utos_zz_guard_household_move
    BEFORE UPDATE OF household_id ON public.quick_utos
    FOR EACH ROW EXECUTE FUNCTION public.quick_utos_guard_household_move();

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file). The gap is open again.
--
-- BEGIN;
-- DROP TRIGGER IF EXISTS quick_utos_zz_guard_household_move ON public.quick_utos;
-- DROP FUNCTION IF EXISTS public.quick_utos_guard_household_move();
-- -- quick_utos_manager_insert as fix-member-writes-appointments-utos.sql made it:
-- DROP POLICY IF EXISTS quick_utos_manager_insert ON public.quick_utos;
-- CREATE POLICY quick_utos_manager_insert ON public.quick_utos
--     FOR INSERT WITH CHECK (
--         public.current_user_type() IS DISTINCT FROM 'helper'
--         AND EXISTS (
--             SELECT 1 FROM public.helper_profiles hp
--             WHERE hp.id = quick_utos.recipient_id
--               AND hp.household_id = public.current_household_id()
--         )
--     );
-- COMMIT;
-- --------------------------------------------------------------------------
