-- claim_helper_invite was executable without signing in on the live database
-- (hardening round 2026-12-03, gap D).
--
-- THE PROBLEM
--   staging-migration/06-permissions.sql (the live database's grants, copied
--   from linara dev's catalog on 2026-11-03) grants
--   claim_helper_invite(text) to PUBLIC, anon, authenticated and service_role.
--   The repo means it for signed-in callers only (fix-claim-flow-rls-gaps.sql:
--   GRANT ... TO authenticated), but never revoked the PUBLIC default or
--   Supabase's automatic anon grant, so every database built from the repo has
--   the same wide grant. Today the function itself refuses a caller without a
--   session ('Not authenticated', before the invite-code guess limit is even
--   consulted), so this is not exploitable now; the grant is defence in depth
--   that should match the intent, and a future edit of the function body must
--   not silently open a signed-out claim.
--
-- WHO CALLS IT (checked 2026-12-03)
--   Only the member app: services/api/handshake.ts claimProfile, in every
--   revision since 2026-08-13 (5d5d9c3 to 9e61d3c), calls auth.signUp, then
--   signInWithPassword when signUp returned no session, and only then
--   .rpc('claim_helper_invite'), with that session. The web called it from
--   claimInviteFn between 2026-08-13 and 2026-10-09, also after sign-in; it no
--   longer does. The Business Console never calls it.
--
-- WHAT CHANGES
--   REVOKE EXECUTE from PUBLIC and anon; GRANT EXECUTE to authenticated and
--   service_role (a no-op where already granted; service_role is granted
--   explicitly so a database where it only had EXECUTE through PUBLIC keeps
--   it).
--   The function body, owner, SECURITY DEFINER and search_path are untouched.
--   lookup_pending_invite and flag_invite stay callable by anon on purpose (the
--   terms screen and "something's not right" come before sign-in).
--
-- BACKWARD COMPATIBLE
--   Every real call is made with a session (above), so it keeps EXECUTE. A
--   signed-out call used to get 'Not authenticated' (P0001); it now gets
--   'permission denied for function claim_helper_invite' (42501, HTTP 401 from
--   PostgREST). No client makes that call.
--
-- DEPENDS ON (run after): fix-claim-flow-rls-gaps.sql (the function). Safe on
-- any later version of the function (add-helper-invite-expiry.sql,
-- fix-invite-code-guessing.sql): it only changes grants. Harmless where the
-- grants are already right.
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/claim-invite-grant.test.mjs.

BEGIN;

DO $$
BEGIN
    IF to_regprocedure('public.claim_helper_invite(text)') IS NULL THEN
        RAISE EXCEPTION 'public.claim_helper_invite(text) is missing: run fix-claim-flow-rls-gaps.sql first';
    END IF;
    REVOKE EXECUTE ON FUNCTION public.claim_helper_invite(text) FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE EXECUTE ON FUNCTION public.claim_helper_invite(text) FROM anon;
    END IF;
    GRANT EXECUTE ON FUNCTION public.claim_helper_invite(text) TO authenticated;
    -- Kept explicitly: where it only had EXECUTE through PUBLIC, it would lose it.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.claim_helper_invite(text) TO service_role;
    END IF;
END;
$$;

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file): the live grants as
-- staging-migration/06-permissions.sql set them.
--
-- BEGIN;
-- GRANT EXECUTE ON FUNCTION public.claim_helper_invite(text) TO PUBLIC;
-- GRANT EXECUTE ON FUNCTION public.claim_helper_invite(text) TO anon;
-- COMMIT;
-- --------------------------------------------------------------------------
