-- A member could change or delete the flags on her own invite, and nothing
-- checked what a flag says (hardening round 2026-12-03, gap B).
--
-- THE PROBLEM
--   invite_flags_isolation (fix-claim-flow-rls-gaps.sql) is FOR ALL: anyone
--   whose current household is the invite's may insert, update and delete its
--   flags. Managers need that; a member does not. Her own login, straight
--   against the REST API, could rewrite a flag she raised (or the web's
--   minimum-wage check on her invite) or delete it, so her manager never sees
--   it in Needs You, or never sees the system's warning. The table also took
--   any `field`, a note of any size, and an empty "other" notice: the apps
--   refuse those themselves (LINARA_MOBILE lib/notice-reason.ts, QA 2026-12-02
--   F-02), the database did not, and flag_invite() already cut field and note
--   to 40 / 2000 characters while a direct insert stored whatever it got.
--
-- WHAT THE CLIENTS SEND (checked 2026-12-03, both apps and their git history)
--   * Member, before sign-in: flag_invite(code, field, note), field one of
--     wage, shift, restDay, station (every revision of app/(auth)/flag-terms
--     since 2026-08-13; the default was 'wage' until 2026-12-02, and the note
--     was note.trim(), so an older build sends 'wage' with ''), and 'other'
--     from the 2026-12-02 build when no option is chosen (only with a real
--     note: the app refuses otherwise).
--   * Member, signed in (My Record, services/api/record.ts flagMyTerms, since
--     2026-10-01): a direct INSERT {invite_id: her helper_profiles id, field,
--     note: note || null}, field one of wage, shift, restDay, station,
--     employment, other. Builds before 2026-12-02 default to 'wage' and may
--     send note null.
--   * Manager, web: inviteHelperFn inserts 'wage_below_minimum' (since
--     2026-10-01; 'wage' before), listInviteFlagsFn reads, resolveInviteFlagFn
--     DELETEs ("Mark resolved"). Nothing UPDATEs a flag.
--   * The Business Console doesn't touch invite_flags.
--
-- WHAT CHANGES
--   1. invite_flags_isolation becomes FOR SELECT, same expression: everyone
--      reads exactly what they read today (a member: the flags on her own
--      invite, through her helper_profiles row; managers: their household's).
--   2. invite_flags_insert: the household expression as before, and a member
--      (current_user_type() = 'helper') only on her OWN helper_profiles row
--      (hp.user_id = auth.uid()), not on a coworker's even where coworker
--      reads are not yet narrowed (fix-helper-coworker-reads.sql).
--   3. invite_flags_manager_update / _delete: the household expression and
--      not a member. Only managers resolve (delete) or change a flag.
--   The RESTRICTIVE invite_flags_remote_admin_* policies
--   (add-household-managers.sql) are untouched: a remote manager stays
--   read-only here.
--   4. invite_flags_zz_validate, a BEFORE INSERT / UPDATE OF field, note
--      trigger, for every writer (direct inserts and flag_invite() alike):
--        * field must be one of wage, shift, restDay, station, employment,
--          other, wage_below_minimum; anything else is refused with
--          'Unknown flag field: <value>' (SQLSTATE 23514);
--        * note is cut to 2000 characters (what flag_invite() already does;
--          a direct insert used to keep everything);
--        * field 'other' with a note that is empty once whitespace and
--          invisible characters (the same set lib/notice-reason.ts strips,
--          plus every character JavaScript's trim() removes) are taken out is
--          refused with 'A notice needs a reason' (23514), the app's own text.
--      Existing rows are not re-judged (only new values are checked).
--
-- BACKWARD COMPATIBLE
--   Every field value any installed build or web build has sent is accepted,
--   including an older build's default 'wage' with a null or empty note. Only
--   'other' with no words is refused, which the apps already refuse before
--   sending (an older My Record build could send it if the member picked
--   "other" and typed nothing: that is exactly the empty notice this closes).
--   Members keep inserting and reading as before. Managers keep reading,
--   inserting and resolving. flag_invite() keeps its own 10-per-invite cap.
--
-- DEPENDS ON (run after): fix-claim-flow-rls-gaps.sql (the policy replaced),
-- add-household-managers.sql (current_user_type(), the remote-manager
-- policies). Independent of fix-invite-code-guessing.sql (flag_invite works
-- with this trigger before or after it).
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/invite-flags-writes.test.mjs.

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.invite_flags') IS NULL THEN
        RAISE EXCEPTION 'public.invite_flags is missing';
    END IF;
    IF to_regprocedure('public.current_user_type()') IS NULL THEN
        RAISE EXCEPTION 'Run add-household-managers.sql first (current_user_type)';
    END IF;
END;
$$;

-- 1. Reads: unchanged.
DROP POLICY IF EXISTS invite_flags_isolation ON public.invite_flags;
CREATE POLICY invite_flags_isolation ON public.invite_flags
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = invite_flags.invite_id
              AND hp.household_id = public.current_household_id()
        )
    );

-- 2. Inserts: managers on their household's invites, a member on her own.
DROP POLICY IF EXISTS invite_flags_insert ON public.invite_flags;
CREATE POLICY invite_flags_insert ON public.invite_flags
    FOR INSERT WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = invite_flags.invite_id
              AND hp.household_id = public.current_household_id()
              AND (public.current_user_type() IS DISTINCT FROM 'helper' OR hp.user_id = auth.uid())
        )
    );

-- 3. Changes and "Mark resolved": managers only.
DROP POLICY IF EXISTS invite_flags_manager_update ON public.invite_flags;
CREATE POLICY invite_flags_manager_update ON public.invite_flags
    FOR UPDATE
    USING (
        public.current_user_type() IS DISTINCT FROM 'helper'
        AND EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = invite_flags.invite_id
              AND hp.household_id = public.current_household_id()
        )
    )
    WITH CHECK (
        public.current_user_type() IS DISTINCT FROM 'helper'
        AND EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = invite_flags.invite_id
              AND hp.household_id = public.current_household_id()
        )
    );
DROP POLICY IF EXISTS invite_flags_manager_delete ON public.invite_flags;
CREATE POLICY invite_flags_manager_delete ON public.invite_flags
    FOR DELETE USING (
        public.current_user_type() IS DISTINCT FROM 'helper'
        AND EXISTS (
            SELECT 1 FROM public.helper_profiles hp
            WHERE hp.id = invite_flags.invite_id
              AND hp.household_id = public.current_household_id()
        )
    );

-- 4. What a flag may say.
-- True when nothing visible is left once whitespace and invisible characters
-- are removed: JavaScript trim()'s whitespace (tab, line breaks, NBSP, U+1680,
-- U+2000-U+200A, U+2028/U+2029, U+202F, U+205F, U+3000, U+FEFF) and
-- lib/notice-reason.ts's INVISIBLE set (soft hyphen, U+034F, U+061C, Hangul
-- fillers, U+17B4/U+17B5, U+180E, U+200B-U+200F, bidi controls U+202A-U+202E,
-- U+2060-U+206F, U+3164, U+FFA0).
CREATE OR REPLACE FUNCTION public.invite_flag_note_is_blank(p_note TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
    SELECT regexp_replace(
        COALESCE(p_note, ''),
        E'[\t\n\u000B\f\r \u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u17B4\u17B5\u180E\u2000-\u200F\u2028-\u202F\u205F-\u206F\u3000\u3164\uFEFF\uFFA0]',
        '', 'g') = '';
$$;
REVOKE ALL ON FUNCTION public.invite_flag_note_is_blank(TEXT) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION public.invite_flag_note_is_blank(TEXT) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION public.invite_flag_note_is_blank(TEXT) FROM authenticated;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_flags_validate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.field IS NULL OR NEW.field NOT IN (
        'wage', 'shift', 'restDay', 'station', 'employment', 'other', 'wage_below_minimum'
    ) THEN
        RAISE EXCEPTION 'Unknown flag field: %', COALESCE(NEW.field, 'none')
            USING ERRCODE = '23514';
    END IF;
    NEW.note := left(NEW.note, 2000);
    IF NEW.field = 'other' AND public.invite_flag_note_is_blank(NEW.note) THEN
        RAISE EXCEPTION 'A notice needs a reason' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.invite_flags_validate() FROM PUBLIC;

DROP TRIGGER IF EXISTS invite_flags_zz_validate ON public.invite_flags;
CREATE TRIGGER invite_flags_zz_validate
    BEFORE INSERT OR UPDATE OF field, note ON public.invite_flags
    FOR EACH ROW EXECUTE FUNCTION public.invite_flags_validate();

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file). Members can change and
-- delete flags again, and any field or note size is stored again.
--
-- BEGIN;
-- DROP TRIGGER IF EXISTS invite_flags_zz_validate ON public.invite_flags;
-- DROP FUNCTION IF EXISTS public.invite_flags_validate();
-- DROP FUNCTION IF EXISTS public.invite_flag_note_is_blank(TEXT);
-- DROP POLICY IF EXISTS invite_flags_insert ON public.invite_flags;
-- DROP POLICY IF EXISTS invite_flags_manager_update ON public.invite_flags;
-- DROP POLICY IF EXISTS invite_flags_manager_delete ON public.invite_flags;
-- -- invite_flags_isolation as fix-claim-flow-rls-gaps.sql made it:
-- DROP POLICY IF EXISTS invite_flags_isolation ON public.invite_flags;
-- CREATE POLICY invite_flags_isolation ON public.invite_flags
--     FOR ALL USING (
--         EXISTS (
--             SELECT 1 FROM public.helper_profiles hp
--             WHERE hp.id = invite_flags.invite_id
--               AND hp.household_id = public.current_household_id()
--         )
--     );
-- COMMIT;
-- --------------------------------------------------------------------------
