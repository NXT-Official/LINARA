-- DEVELOPMENT ONLY. Test accounts skip the email confirmation link (owner
-- request, 2026-12-11). The confirmation email itself is tested with real
-- addresses, which keep needing the link.
--
-- A test account is an email with a word starting "test", any case:
-- qa.test@gmail.com, name+test1@gmail.com, tester@gmail.com,
-- owner@linara.test. "test" inside a word doesn't count (latest@, contest@,
-- qatest@), so a real person's address isn't caught. The live database uses
-- the same rule to block these accounts (live-block-test-accounts.sql). Such a sign-up
-- is created already confirmed: Supabase Auth reloads the new row after
-- insert, sees it confirmed, sends no email and signs the person straight in.
-- This works the same for the web's manager sign-up and the phone's member
-- sign-up, because both go through supabase.auth.signUp.
--
-- Not touched: addresses without "test", invited accounts (invited_at set, so
-- the console's invite email still works), and anything already confirmed.
--
-- It does nothing until the switch is on:
--   UPDATE public.app_switches SET enabled = true, updated_at = now()
--    WHERE key = 'auto_confirm_test_emails';
-- The file leaves the switch as it finds it (new: off), so running this file
-- on the live database by mistake changes nothing for sign-ups. Never turn
-- the switch on for live: anyone could sign up as "test" there.
--
-- Refuses to run on a database that blocks test accounts (the live one, after
-- live-block-test-accounts.sql), and never confirms anyone there even if the
-- switch is on.
--
-- Builds on add-pay-hr-switch.sql (public.app_switches). Safe to run twice.
-- Apply by hand. Tested in PGlite: supabase/tests/dev-auto-confirm-test-emails.test.mjs
--
-- To undo:
--   DROP TRIGGER IF EXISTS auth_users_auto_confirm_test_email ON auth.users;
--   DROP FUNCTION IF EXISTS public.auto_confirm_test_email();
--   DROP FUNCTION IF EXISTS public.is_test_email(text);
--   DELETE FROM public.app_switches WHERE key = 'auto_confirm_test_emails';

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.app_switches WHERE key = 'block_test_accounts') THEN
        RAISE EXCEPTION 'This database blocks test accounts (live). dev-auto-confirm-test-emails.sql is for the development database only.';
    END IF;
END;
$$;

INSERT INTO public.app_switches (key, enabled, note)
VALUES ('auto_confirm_test_emails', false,
        'Development only: sign-ups whose email contains "test" skip the confirmation link. Never on for live.')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.is_test_email(p_email TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT coalesce(lower(p_email) ~ '(^|[^a-z])test', false)
$$;

-- Runs as the inserting role (Supabase Auth's own), which can't read
-- public.app_switches: SECURITY DEFINER with a fixed search_path.
CREATE OR REPLACE FUNCTION public.auto_confirm_test_email()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.email_confirmed_at IS NULL
       AND NEW.invited_at IS NULL
       AND public.is_test_email(NEW.email)
       AND coalesce((SELECT s.enabled FROM public.app_switches s
                      WHERE s.key = 'auto_confirm_test_emails'), false)
       AND NOT EXISTS (SELECT 1 FROM public.app_switches b
                        WHERE b.key = 'block_test_accounts')
    THEN
        NEW.email_confirmed_at := now();
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.auto_confirm_test_email() FROM PUBLIC;

DROP TRIGGER IF EXISTS auth_users_auto_confirm_test_email ON auth.users;
CREATE TRIGGER auth_users_auto_confirm_test_email
    BEFORE INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.auto_confirm_test_email();
