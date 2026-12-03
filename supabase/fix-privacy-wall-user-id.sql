-- A main or co-manager could read a member's private notes (audit
-- 2026-12-03, finding S1, High).
--
-- THE PROBLEM
--   helper_notes_privacy (add-employment-end.sql) admits a row when its
--   helper_id is one of the caller's employments, i.e. when
--   helper_profiles.user_id = auth.uid(). helper_profiles_update and
--   helper_profiles_manager_insert (fix-helper-write-access.sql) let a primary
--   or co-manager write ANY column of a row in their household, and
--   helper_profiles_guard_own_update skips managers. So with the REST API and
--   their own login a manager could:
--     * PATCH a member's row to user_id = <own id>, read (and rewrite or
--       delete) her notes, and PATCH it back. Also on an ended (INACTIVE)
--       employment that stays in the household, so a former employer could do
--       it long after she left;
--     * INSERT an ACTIVE row carrying any account id they know, attaching that
--       person to their household.
--   Everything else that trusts helper_profiles.user_id opened the same way:
--   her GCash or Maya number and QR (can_pay_person), her phone's push tokens
--   (helper_push_tokens / settle_helper_push_tokens), her user_profiles row
--   (user_profiles_former_staff_read), acting as her in her own functions
--   (acknowledge_offapp_payslip, give_notice, withdraw_notice, leave and
--   rest-off acknowledgements and cancellations, is_own_helper_profile), and
--   blocking her from joining another household ("still employed").
--
-- WHO WRITES helper_profiles.user_id (checked 2026-12-03: every .sql file in
-- supabase/, LINARA src/, LINARA_MOBILE services/ app/ hooks/ components/,
-- the Business Console LINARA_ADMIN, e2e specs and the live schema dump in
-- staging-migration/01-schema.sql)
--   * claim_helper_invite and join_household_with_invite (every version:
--     fix-claim-flow-rls-gaps.sql, add-employment-end.sql,
--     add-helper-invite-expiry.sql, fix-invite-code-guessing.sql). SECURITY
--     DEFINER, so current_user is the function's owner, not `authenticated`.
--   * Account deletion: process_account_deletion (add-account-deletion.sql,
--     add-household-managers.sql) runs as the operator, and user_id goes NULL
--     through the foreign key's ON DELETE SET NULL, which runs as the table
--     owner.
--   * Seed scripts (seed-*.sql): run in the SQL editor as postgres.
--   * The web's "invite a member" (people.actions.ts inviteHelperFn) inserts a
--     PENDING_CLAIM row WITHOUT user_id (NULL). No other web or mobile write
--     sends user_id: the web updates shift, rate, station, employment, team,
--     pantry role and pay days; the member app updates manual_status /
--     manual_available_until only, and claims and joins through the two
--     functions above. The Business Console never writes helper_profiles.
--   * Manager invites (create/accept) write household_managers, not
--     helper_profiles.
--
-- WHAT CHANGES
--   1. helper_profiles_zz_lock_user_id, BEFORE INSERT OR UPDATE on
--      helper_profiles. For API callers (current_user `authenticated` or
--      `anon`, the test helper_profiles_guard_own_update already uses) it
--      refuses an UPDATE that changes user_id (to anything, NULL included)
--      and an INSERT with a non-NULL user_id (42501). The trigger function is
--      deliberately NOT SECURITY DEFINER: inside one, current_user would be
--      its owner and the test would never fire. Definer functions, the
--      operator, the service role and foreign-key actions are unaffected.
--   2. The Privacy Wall stops depending on helper_profiles at all for reads:
--        * helper_notes.owner_user_id, the account that wrote the note.
--          Default auth.uid(), so the member app's insert (helper_id, text,
--          done) fills it without sending it. References auth.users with ON
--          DELETE CASCADE: when her login is deleted her notes go with it, as
--          process_account_deletion already intends.
--        * Backfilled from each note's employment link, only where the linked
--          account is a member (user_type 'helper'). A helper_profiles row is
--          only ever linked to a member account (claim creates one, join
--          requires one, and helper accounts can't become managers), so a
--          link to a manager is exactly the S1 swap; a note under such a link
--          is left with no owner (nobody can read it, as nobody but its
--          writer could before) rather than handed to the manager. The
--          number of notes left with no owner is printed as a NOTICE.
--        * helper_notes_privacy (permissive) is replaced: read, change and
--          delete your own notes (owner_user_id = auth.uid()); write only as
--          yourself, on one of your own employments.
--        * helper_notes_owner_only (RESTRICTIVE, new name): owner_user_id =
--          auth.uid() for every command. Restrictive policies are ANDed with
--          every permissive one, so a later slip -- a broader policy on
--          helper_notes, or add-employment-end.sql re-run and putting its
--          join-based helper_notes_privacy back -- still cannot show anyone a
--          note they didn't write.
--        * helper_notes_zz_lock_owner: owner_user_id can't change once set
--          (anyone), and API callers can't change it at all.
--
-- BACKWARD COMPATIBLE
--   * Member app (LINARA_MOBILE services/api/notes.ts, the offline queue's
--     add_text_note replay in hooks/use-offline-sync.ts): getMyNotes selects
--     id, text, done, created_at with no filter; createTextNote /
--     createVoiceNote insert helper_id, text, done for one of her
--     employments; updateNote / markNotePromoted update text / done by id;
--     deleteNote deletes by id. All keep working unchanged, and her notes
--     from an ended employment stay hers after she joins another household
--     (owner, not the employment, decides). No app sends owner_user_id.
--   * Managers keep every helper_profiles write the web makes. Claiming,
--     joining and account deletion keep linking and unlinking accounts.
--   * Nothing in either app reads helper_notes as a manager (AGENTS.md).
--
-- NOT CHANGED (for the record)
--   A manager may still DELETE an employment row (helper_profiles_manager_
--   delete), and helper_notes.helper_id cascades, so her notes on that
--   employment are deleted with it. That destroys, it does not reveal; see
--   the report that came with this file.
--
-- DEPENDS ON (run after): fix-helper-write-access.sql (the policies this
-- closes, helper_profiles_guard_own_update), add-employment-end.sql (the
-- helper_notes_privacy it replaces), add-account-deletion.sql and
-- add-household-managers.sql (process_account_deletion, which keeps working).
-- Independent of fix-invite-code-guessing.sql, fix-claim-invite-grant.sql and
-- add-direct-gcash-pay.sql / add-push-token-pruning.sql (it protects them,
-- before or after).
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/privacy-wall-user-id.test.mjs.

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.helper_notes') IS NULL OR to_regclass('public.helper_profiles') IS NULL THEN
        RAISE EXCEPTION 'public.helper_notes / public.helper_profiles is missing';
    END IF;
    IF to_regprocedure('public.helper_profiles_guard_own_update()') IS NULL THEN
        RAISE EXCEPTION 'Run fix-helper-write-access.sql first (helper_profiles_guard_own_update)';
    END IF;
END;
$$;

-- --------------------------------------------------------------------------
-- 1. helper_profiles.user_id: set only by claim / join (definer functions),
--    the operator, and foreign-key actions.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.helper_profiles_lock_user_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF current_user NOT IN ('authenticated', 'anon') THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'INSERT' AND NEW.user_id IS NOT NULL THEN
        RAISE EXCEPTION 'A member''s account is linked only by claiming or joining with her invite code'
            USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        RAISE EXCEPTION 'A member''s account is linked only by claiming or joining with her invite code'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.helper_profiles_lock_user_id() FROM PUBLIC;

DROP TRIGGER IF EXISTS helper_profiles_zz_lock_user_id ON public.helper_profiles;
CREATE TRIGGER helper_profiles_zz_lock_user_id
    BEFORE INSERT OR UPDATE ON public.helper_profiles
    FOR EACH ROW EXECUTE FUNCTION public.helper_profiles_lock_user_id();

-- --------------------------------------------------------------------------
-- 2. helper_notes.owner_user_id: who wrote it. Added without a default first,
--    so existing rows aren't filled with whoever runs this file.
-- --------------------------------------------------------------------------
ALTER TABLE public.helper_notes
    ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

COMMENT ON COLUMN public.helper_notes.owner_user_id IS
    'The member who wrote the note; the only account that may read, change or '
    'delete it (helper_notes_privacy, helper_notes_owner_only). Set from '
    'auth.uid() on insert, never changed (helper_notes_zz_lock_owner).';

UPDATE public.helper_notes n
   SET owner_user_id = hp.user_id
  FROM public.helper_profiles hp
  JOIN public.user_profiles up ON up.id = hp.user_id AND up.user_type = 'helper'
 WHERE n.helper_id = hp.id
   AND n.owner_user_id IS NULL;

DO $$
DECLARE
    v_unowned INTEGER;
BEGIN
    SELECT count(*) INTO v_unowned FROM public.helper_notes WHERE owner_user_id IS NULL;
    IF v_unowned > 0 THEN
        RAISE NOTICE '% private note(s) have no owner (their employment is not linked to a member account) and are readable by nobody', v_unowned;
    END IF;
END;
$$;

ALTER TABLE public.helper_notes ALTER COLUMN owner_user_id SET DEFAULT auth.uid();

CREATE INDEX IF NOT EXISTS helper_notes_owner_user_id_idx ON public.helper_notes (owner_user_id);

-- Immutable once set. NULL -> a value is left to the operator (the backfill
-- above, on a re-run); an API caller can't change it at all, and can't even
-- see a row with no owner.
CREATE OR REPLACE FUNCTION public.helper_notes_lock_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id
       AND (OLD.owner_user_id IS NOT NULL OR current_user IN ('authenticated', 'anon')) THEN
        RAISE EXCEPTION 'A private note always belongs to the member who wrote it'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.helper_notes_lock_owner() FROM PUBLIC;

DROP TRIGGER IF EXISTS helper_notes_zz_lock_owner ON public.helper_notes;
CREATE TRIGGER helper_notes_zz_lock_owner
    BEFORE UPDATE ON public.helper_notes
    FOR EACH ROW EXECUTE FUNCTION public.helper_notes_lock_owner();

-- --------------------------------------------------------------------------
-- 3. The wall: the writer, and nobody else, whatever helper_profiles says.
-- --------------------------------------------------------------------------
ALTER TABLE public.helper_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS helper_notes_privacy ON public.helper_notes;
CREATE POLICY helper_notes_privacy ON public.helper_notes
    FOR ALL
    USING (owner_user_id = auth.uid())
    WITH CHECK (
        owner_user_id = auth.uid()
        AND helper_id IN (SELECT hp.id FROM public.helper_profiles hp WHERE hp.user_id = auth.uid())
    );

DROP POLICY IF EXISTS helper_notes_owner_only ON public.helper_notes;
CREATE POLICY helper_notes_owner_only ON public.helper_notes
    AS RESTRICTIVE
    FOR ALL
    USING (owner_user_id = auth.uid())
    WITH CHECK (owner_user_id = auth.uid());

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file). Puts back the policy
-- add-employment-end.sql created; the column stays (dropping it loses who
-- wrote each note).
--
-- BEGIN;
-- DROP TRIGGER IF EXISTS helper_profiles_zz_lock_user_id ON public.helper_profiles;
-- DROP FUNCTION IF EXISTS public.helper_profiles_lock_user_id();
-- DROP POLICY IF EXISTS helper_notes_owner_only ON public.helper_notes;
-- DROP POLICY IF EXISTS helper_notes_privacy ON public.helper_notes;
-- CREATE POLICY helper_notes_privacy ON public.helper_notes
--     FOR ALL USING (
--         helper_id IN (SELECT hp.id FROM public.helper_profiles hp WHERE hp.user_id = auth.uid())
--     );
-- DROP TRIGGER IF EXISTS helper_notes_zz_lock_owner ON public.helper_notes;
-- DROP FUNCTION IF EXISTS public.helper_notes_lock_owner();
-- ALTER TABLE public.helper_notes ALTER COLUMN owner_user_id DROP DEFAULT;
-- COMMIT;
-- --------------------------------------------------------------------------
