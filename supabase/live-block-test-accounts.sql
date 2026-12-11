-- LIVE ONLY (linara-staging). Test accounts can't sign in on the live
-- database (owner request, 2026-12-11). Never run this on development: test
-- accounts are how development is tested.
--
-- A test account is an email with a word starting "test", any case:
-- qa.test@gmail.com, name+test1@gmail.com, tester@gmail.com,
-- owner@linara.test. "test" inside a word doesn't count (latest@, contest@,
-- qatest@), so a real person's address isn't caught. Same rule as
-- dev-auto-confirm-test-emails.sql.
--
-- While the switch app_switches.block_test_accounts is on (this file turns it
-- on):
--   * Existing test accounts are banned until 2999 (Supabase Auth's own ban:
--     password sign-in and session refresh both answer "User is banned"),
--     and their sessions are ended. A token already handed out still works
--     until it expires (one hour at most).
--   * A new sign-up, invite or Google sign-in with a test email is refused.
--   * A real account can't change its email to a test one.
--   * Lifting a test account's ban doesn't stick: the next write puts it back.
--
-- Refuses to run on the development database (auto_confirm_test_emails on).
-- If dev-auto-confirm-test-emails.sql was run here by mistake (switch off),
-- this file removes it.
--
-- Builds on add-pay-hr-switch.sql (public.app_switches). Safe to run twice.
-- Apply by hand. Tested in PGlite: supabase/tests/live-block-test-accounts.test.mjs
--
-- See who it would catch first:
--   SELECT email, last_sign_in_at FROM auth.users
--    WHERE lower(email) ~ '(^|[^a-z])test' ORDER BY 1;
--
-- To undo:
--   UPDATE public.app_switches SET enabled = false, updated_at = now()
--    WHERE key = 'block_test_accounts';
--   UPDATE auth.users SET banned_until = NULL
--    WHERE public.is_test_email(email) AND banned_until = '2999-12-31';

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.app_switches
                WHERE key = 'auto_confirm_test_emails' AND enabled) THEN
        RAISE EXCEPTION 'This is the development database (auto_confirm_test_emails is on). live-block-test-accounts.sql is for the live database only.';
    END IF;
END;
$$;

-- A mistaken run of the dev file here: take it out.
DROP TRIGGER IF EXISTS auth_users_auto_confirm_test_email ON auth.users;
DROP FUNCTION IF EXISTS public.auto_confirm_test_email();
DELETE FROM public.app_switches WHERE key = 'auto_confirm_test_emails';

INSERT INTO public.app_switches (key, enabled, note)
VALUES ('block_test_accounts', true,
        'Live only: accounts whose email has a word starting "test" are banned and can''t be created.')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.is_test_email(p_email TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT coalesce(lower(p_email) ~ '(^|[^a-z])test', false)
$$;

-- Runs as Supabase Auth's own role, which can't read public.app_switches:
-- SECURITY DEFINER with a fixed search_path.
CREATE OR REPLACE FUNCTION public.block_test_account()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.is_test_email(NEW.email)
       OR NOT coalesce((SELECT s.enabled FROM public.app_switches s
                         WHERE s.key = 'block_test_accounts'), false) THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'INSERT' OR NOT public.is_test_email(OLD.email) THEN
        RAISE EXCEPTION 'Test accounts can''t be used on Linara.'
            USING ERRCODE = 'check_violation';
    END IF;
    -- An existing test account: keep it banned.
    NEW.banned_until := '2999-12-31 00:00:00+00';
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.block_test_account() FROM PUBLIC;

DROP TRIGGER IF EXISTS auth_users_block_test_account ON auth.users;
CREATE TRIGGER auth_users_block_test_account
    BEFORE INSERT OR UPDATE ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.block_test_account();

-- Ban the ones already there and end their sessions (refresh tokens go with
-- their session).
DO $$
DECLARE
    v_banned INT;
    v_sessions INT;
BEGIN
    IF NOT coalesce((SELECT enabled FROM public.app_switches
                      WHERE key = 'block_test_accounts'), false) THEN
        RAISE NOTICE 'block_test_accounts is off: no accounts banned.';
        RETURN;
    END IF;
    UPDATE auth.users SET banned_until = '2999-12-31 00:00:00+00'
     WHERE public.is_test_email(email)
       AND banned_until IS DISTINCT FROM '2999-12-31 00:00:00+00';
    GET DIAGNOSTICS v_banned = ROW_COUNT;
    DELETE FROM auth.sessions s
     USING auth.users u
     WHERE u.id = s.user_id AND public.is_test_email(u.email);
    GET DIAGNOSTICS v_sessions = ROW_COUNT;
    RAISE NOTICE 'Test accounts banned: %, sessions ended: %', v_banned, v_sessions;
END;
$$;
