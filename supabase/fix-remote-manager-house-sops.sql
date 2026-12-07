-- A remote manager could write the house standards (SOPs) (hardening round
-- 2026-12-03, gap C).
--
-- THE PROBLEM
--   add-household-managers.sql made the remote manager (remote_admin, the
--   OFW parent of plan.md 1.2) view-only in the database for appointments,
--   invite flags and payout attempts, and limited her tasks and quick requests,
--   with RESTRICTIVE policies. house_sops was left out: its write policies
--   (house_sops_isolation FOR ALL before fix-member-writes-appointments-utos.sql,
--   house_sops_manager_insert / _update / _delete after it) admit every
--   non-member of the household, so her login, straight against the REST API,
--   could add, rewrite or delete the standards the members follow.
--
-- THE PRODUCT RULE (checked 2026-12-03)
--   * plan.md 1.2: the remote manager approves vales and budgets, pays, keeps
--     the pantry list, suggests tasks; schedules and household setup are
--     view-only for her.
--   * The web refuses her: insertHouseSopFn (src/features/tasks/task.actions.ts)
--     throws tasks.errManagersOnlyStandards unless the caller is a primary or
--     co-manager, and has since 2026-08-14 (git log -S on the role check), so
--     no web build the live site could be serving lets her save a standard.
--     Nothing in the web updates or deletes house_sops.
--   * The Android app only reads house_sops (embedded in the ticket select);
--     the Business Console doesn't touch it.
--   So her database rights were wider than any UI: this closes the API path.
--
-- WHAT CHANGES
--   Three RESTRICTIVE policies, house_sops_remote_admin_insert / _update /
--   _delete, TO authenticated, NOT public.is_remote_admin(): the same shape
--   add-household-managers.sql uses for appointments and invite_flags. They
--   only narrow: primary and co-managers, members (whatever the permissive
--   policies give them) and reads are unchanged; a remote manager still reads
--   every standard of her household.
--
-- BACKWARD COMPATIBLE
--   No client lets a remote manager write a standard (above). Primary and
--   co-managers' saves, the members' reads and Realtime are unaffected.
--
-- DEPENDS ON (run after): add-household-managers.sql (is_remote_admin()).
-- Works with or without fix-member-writes-appointments-utos.sql (RESTRICTIVE
-- policies narrow whichever permissive ones are there).
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/remote-manager-house-sops.test.mjs.

BEGIN;

DO $$
BEGIN
    IF to_regprocedure('public.is_remote_admin()') IS NULL THEN
        RAISE EXCEPTION 'Run add-household-managers.sql first (is_remote_admin)';
    END IF;
    IF to_regclass('public.house_sops') IS NULL THEN
        RAISE EXCEPTION 'public.house_sops is missing';
    END IF;
END;
$$;

DROP POLICY IF EXISTS house_sops_remote_admin_insert ON public.house_sops;
CREATE POLICY house_sops_remote_admin_insert ON public.house_sops AS RESTRICTIVE
    FOR INSERT TO authenticated WITH CHECK (NOT public.is_remote_admin());
DROP POLICY IF EXISTS house_sops_remote_admin_update ON public.house_sops;
CREATE POLICY house_sops_remote_admin_update ON public.house_sops AS RESTRICTIVE
    FOR UPDATE TO authenticated USING (NOT public.is_remote_admin());
DROP POLICY IF EXISTS house_sops_remote_admin_delete ON public.house_sops;
CREATE POLICY house_sops_remote_admin_delete ON public.house_sops AS RESTRICTIVE
    FOR DELETE TO authenticated USING (NOT public.is_remote_admin());

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file). A remote manager can write
-- house standards through the API again.
--
-- BEGIN;
-- DROP POLICY IF EXISTS house_sops_remote_admin_insert ON public.house_sops;
-- DROP POLICY IF EXISTS house_sops_remote_admin_update ON public.house_sops;
-- DROP POLICY IF EXISTS house_sops_remote_admin_delete ON public.house_sops;
-- COMMIT;
-- --------------------------------------------------------------------------
