-- An employment row with history can't be deleted through the API (KNOWN_GAPS.md
-- O74, "left open"; app audit 2026-12-03 follow-up).
--
-- THE PROBLEM
--   helper_profiles_manager_delete (fix-helper-write-access.sql) lets a main
--   or co-manager DELETE any employment row of the household straight through
--   the API with their own token (PostgREST DELETE helper_profiles?id=eq.<id>).
--   Almost everything that points at an employment cascades
--   (staging-migration/01-schema.sql, checked 2026-12-03):
--     ON DELETE CASCADE  helper_notes (her private notes), vales, payslips
--                        (-> payout_attempts -> payout_result_log; vales and
--                        leave settled in them go SET NULL), ledger_entries
--                        (rest owed), leave_requests, rest_off_requests,
--                        tickets (-> ticket_comments; ledger, grocery runs and
--                        receipts naming the task go SET NULL),
--                        helper_wage_rates, helper_households, helper_labels,
--                        helper_team_covers, grocery_run_shoppers
--     NO ACTION          quick_utos (blocks the delete while any exist; the
--                        nightly purge and end_helper_employment clear them)
--   So one request wiped a member's payslips (which the household must keep,
--   RA 10361), her vales, leave and rest-off history, her rest-owed balance,
--   her done tasks, and her private notes: records that are hers, on a row an
--   ACTIVE member, a former member or one whose account was deleted.
--   The product's path is end_helper_employment, which keeps the row INACTIVE.
--
-- WHO DELETES helper_profiles ROWS (checked 2026-12-03)
--   * The web: only cancelInviteFn (src/features/people/people.actions.ts,
--     "Cancel invite" in edit-member-sheet.tsx), with the manager's token,
--     WHERE id = .. AND status = 'PENDING_CLAIM'. There is no "remove member"
--     that deletes a claimed row; leaving goes through end_helper_employment.
--   * LINARA_MOBILE: none. The Business Console (LINARA_ADMIN): none directly;
--     its account actions call process_account_deletion.
--   * process_account_deletion (add-household-managers.sql, SECURITY DEFINER):
--     deletes the unanswered invites (PENDING_CLAIM, user_id NULL) of a
--     household whose last manager is leaving, then the empty household.
--   * delete-test-accounts.sql (SQL editor): employments, then households.
--   * Foreign keys: none deletes a helper_profiles row. Deleting an auth user
--     cascades to user_profiles, which sets helper_profiles.user_id NULL
--     (an update). helper_profiles.household_id has no foreign key, so
--     deleting a household deletes no employment row (the operator deletes
--     them first, as delete-test-accounts.sql does).
--
-- WHAT CHANGES
--   helper_profiles_guard_api_delete: BEFORE DELETE on helper_profiles, for
--   API callers only (current_user authenticated or anon, the test the other
--   guards use; SECURITY DEFINER functions, foreign-key actions, the service
--   role and the SQL editor are not affected). Such a delete goes through only
--   for an unanswered invite: user_id IS NULL, status 'PENDING_CLAIM', and no
--   record on it. Otherwise (SQLSTATE 42501, HINT 'end_employment'):
--     claimed or INACTIVE with an account, or any record:
--       'Her employment record can''t be deleted: it keeps her pay, leave and
--        work history. End her employment instead.'
--     INACTIVE:
--       'Her employment has ended. Its record stays with the household and
--        can''t be deleted.'
--   "A record" is any row in a table with a foreign key to helper_profiles,
--   found from the catalog so a table added later counts too, except the
--   settings an invite is made with or given before she answers:
--   helper_wage_rates (add-wage-history.sql writes her offered wage for every
--   invite), helper_households (shared to another house), helper_labels and
--   helper_team_covers. Those still go with a cancelled invite, as today.
--   The check is public.helper_profile_has_records(uuid), SECURITY DEFINER
--   (her notes are hidden from the manager by RLS, and must still count). It
--   answers only inside a trigger, so it can't be used through the API to
--   probe a profile.
--   No policy, row, grant or function of another file is changed.
--
-- BACKWARD COMPATIBLE
--   Cancelling an invite (the only API delete the apps make) works as before.
--   An invite that somehow holds a record (a task or a quick request assigned
--   to it through the API, a payment recorded for someone who never claimed)
--   is now refused with the message above: the web's Cancel invite then shows
--   the invite again after its refresh (use-invites.ts cancel catches the
--   error and re-reads; there is no toast). process_account_deletion keeps
--   deleting a leaving last manager's unanswered invites, records or not
--   (definer; unchanged by request).
--
-- DEPENDS ON (run after): fix-helper-write-access.sql
-- (helper_profiles_manager_delete). The file checks that helper_profiles
-- exists and stops otherwise. Independent of fix-privacy-wall-user-id.sql and
-- fix-vale-integrity.sql (tested with both applied).
--
-- REVERSE (do not run unless undoing this file; managers can delete
-- employment rows with history again):
--   BEGIN;
--   DROP TRIGGER IF EXISTS helper_profiles_guard_api_delete ON public.helper_profiles;
--   DROP FUNCTION IF EXISTS public.helper_profiles_guard_api_delete();
--   DROP FUNCTION IF EXISTS public.helper_profile_has_records(UUID);
--   COMMIT;
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/employment-row-delete.test.mjs.

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.helper_profiles') IS NULL THEN
        RAISE EXCEPTION 'public.helper_profiles is missing';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
         WHERE schemaname = 'public' AND tablename = 'helper_profiles'
           AND policyname = 'helper_profiles_manager_delete'
    ) THEN
        RAISE EXCEPTION 'helper_profiles_manager_delete is missing: run fix-helper-write-access.sql first';
    END IF;
END;
$$;

-- --------------------------------------------------------------------------
-- 1. Whether an employment row holds any record.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.helper_profile_has_records(p_helper_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_fk RECORD;
    v_found BOOLEAN;
BEGIN
    IF pg_trigger_depth() < 1 THEN
        RAISE EXCEPTION 'helper_profile_has_records is internal' USING ERRCODE = '42501';
    END IF;
    FOR v_fk IN
        SELECT c.conrelid::regclass AS tbl, a.attname AS col
          FROM pg_constraint c
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
         WHERE c.contype = 'f'
           AND c.confrelid = 'public.helper_profiles'::regclass
           AND array_length(c.conkey, 1) = 1
           AND c.conrelid <> ALL (ARRAY(
               SELECT to_regclass(s.t)::oid
                 FROM unnest(ARRAY['public.helper_wage_rates', 'public.helper_households',
                                   'public.helper_labels', 'public.helper_team_covers']) AS s(t)
                WHERE to_regclass(s.t) IS NOT NULL
           ))
    LOOP
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I = $1)', v_fk.tbl, v_fk.col)
            INTO v_found USING p_helper_id;
        IF v_found THEN
            RETURN TRUE;
        END IF;
    END LOOP;
    RETURN FALSE;
END;
$$;

-- --------------------------------------------------------------------------
-- 2. What an API caller may delete: an unanswered invite, nothing else.
--    SECURITY INVOKER, so current_user is the caller.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.helper_profiles_guard_api_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF current_user NOT IN ('authenticated', 'anon') THEN
        RETURN OLD;
    END IF;
    IF OLD.user_id IS NULL
       AND OLD.status = 'PENDING_CLAIM'
       AND NOT public.helper_profile_has_records(OLD.id) THEN
        RETURN OLD;
    END IF;
    IF OLD.status = 'INACTIVE' THEN
        RAISE EXCEPTION 'Her employment has ended. Its record stays with the household and can''t be deleted.'
            USING ERRCODE = '42501', HINT = 'end_employment';
    END IF;
    RAISE EXCEPTION 'Her employment record can''t be deleted: it keeps her pay, leave and work history. End her employment instead.'
        USING ERRCODE = '42501', HINT = 'end_employment';
END;
$$;

DROP TRIGGER IF EXISTS helper_profiles_guard_api_delete ON public.helper_profiles;
CREATE TRIGGER helper_profiles_guard_api_delete
    BEFORE DELETE ON public.helper_profiles
    FOR EACH ROW EXECUTE FUNCTION public.helper_profiles_guard_api_delete();

COMMIT;
