-- The Remote manager role is no longer given out (dev lead's decision,
-- 21 December 2026: it repeats what a co-manager does).
--
-- WHAT THIS DOES
--   1. Nobody can be invited as a remote manager, made one, or join as one,
--      from any version of the app: the database refuses it.
--   2. Open codes for that role are cancelled, which frees the place they held.
--
-- NOT CHANGED: anyone who is a remote manager now stays one, with the same
-- access. A co-manager can do more (create and edit tasks, house standards,
-- quick requests), so moving them up is the main manager's choice: People,
-- Managers, change the role to Co-manager. The billing feature 'remote_admin'
-- stays in the plan data, because the Business Console saves an exact list.
--
-- BEFORE RUNNING, who has it:
--   SELECT count(*) FROM public.household_managers WHERE role = 'remote_admin';
-- CHECK AFTER
--   SELECT count(*) FROM pg_trigger WHERE tgname = 'aa_no_new_remote_manager';   [2]
-- UNDO: drop the two triggers and the function. Cancelled codes stay cancelled.
--
-- DEPENDS ON: add-household-managers.sql. Safe to run twice. Apply by hand in
-- the Supabase SQL editor. Tested in PGlite: supabase/tests/retire-remote-manager.test.mjs.

BEGIN;

CREATE OR REPLACE FUNCTION public.no_new_remote_manager()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF NEW.role = 'remote_admin' AND (TG_OP = 'INSERT' OR OLD.role IS DISTINCT FROM NEW.role) THEN
        RAISE EXCEPTION 'The Remote manager role is no longer available. Use Co-manager instead.'
            USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.no_new_remote_manager() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS aa_no_new_remote_manager ON public.household_managers;
CREATE TRIGGER aa_no_new_remote_manager
    BEFORE INSERT OR UPDATE OF role ON public.household_managers
    FOR EACH ROW EXECUTE FUNCTION public.no_new_remote_manager();

DROP TRIGGER IF EXISTS aa_no_new_remote_manager ON public.manager_invites;
CREATE TRIGGER aa_no_new_remote_manager
    BEFORE INSERT OR UPDATE OF role ON public.manager_invites
    FOR EACH ROW EXECUTE FUNCTION public.no_new_remote_manager();

UPDATE public.manager_invites SET revoked_at = now()
 WHERE role = 'remote_admin' AND claimed_at IS NULL AND revoked_at IS NULL;

COMMIT;
