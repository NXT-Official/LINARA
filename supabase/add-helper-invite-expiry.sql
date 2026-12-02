-- Member invite codes expire, and a manager can renew one (plan step 11,
-- documentation/specs/2026-12-02-business-side-and-console-changes-plan.md;
-- drawing hm-47: "expires in 5 days").
--
-- WHAT CHANGES
--   * helper_profiles.invite_expires_at TIMESTAMPTZ, nullable. Only meaningful
--     while status = 'PENDING_CLAIM'; NULL there means "no expiry" (an invite
--     from before this file that the backfill below didn't reach). Claiming
--     doesn't clear it; an ACTIVE or INACTIVE row's value means nothing.
--     Order, for builds already installed:
--       1. the column is added with no default, so no existing row is touched
--          by the ALTER;
--       2. its default becomes now() + 7 days, so an invite made by the
--          installed web (which never sends the column) still gets an expiry;
--       3. every invite still unclaimed (PENDING_CLAIM, expiry NULL) gets
--          now() + 7 days, so nobody's open invite dies the moment this runs.
--          Claimed and ended rows stay NULL.
--   * The four functions that find an invite by its code now also require
--     (invite_expires_at IS NULL OR invite_expires_at > now()). Each is its
--     latest definition with only that line added:
--       lookup_pending_invite(text)        fix-claim-flow-rls-gaps.sql (anon)
--       flag_invite(text, text, text)      fix-claim-flow-rls-gaps.sql (anon)
--       claim_helper_invite(text)          fix-claim-flow-rls-gaps.sql
--       join_household_with_invite(text)   add-employment-end.sql
--     An expired code takes exactly the path an unknown code takes: the same
--     empty result (lookup) or the same exception text and SQLSTATE P0001
--     ('Invitation code not found' / 'Invitation code not found or already
--     claimed'), through the same index lookup, so a caller without a session
--     can't tell an expired code from one that never existed. Nothing else
--     reads helper_profiles.invite_code by value (the web lists a household's
--     own invites under RLS and shows the code; billing_usage and the
--     console's counts go by status, not code).
--   * renew_helper_invite(p_helper_id UUID)
--       RETURNS TABLE (helper_id UUID, code TEXT, expires_at TIMESTAMPTZ)
--     A new code and a fresh 7 days for an invite nobody has claimed yet,
--     expired or not. The old code stops working at once. Allowed to exactly
--     those who may create or cancel a member invite today
--     (helper_profiles_manager_insert / _delete, fix-helper-write-access.sql:
--     household_id = current_household_id() AND is_household_manager()), so
--     the main manager or a co-manager of the household they are in. A remote
--     manager, a member, an ended member, another household's manager and a
--     signed-out caller are refused. Errors, in the order they're checked:
--       'Not authenticated'                                       no current household
--       'Forbidden: only the main manager or a co-manager can renew an invite'
--       'Invite not found'                                        not in your household
--       'Only an invite nobody has claimed yet can be renewed'
--     Codes are made by the web today (people.actions.ts generateInviteCode:
--     6 characters from ABCDEFGHJKLMNPQRSTUVWXYZ23456789, a random byte mod
--     32 each). This makes them in SQL the same way: 6 characters, the same
--     alphabet, from the random bytes of gen_random_uuid() (bytes 0 to 5, all
--     random), drawing again if the code is taken (invite_code is UNIQUE),
--     up to 20 times.
--   * The member limit is unchanged: an expired invite is still
--     PENDING_CLAIM, so it keeps its place in the plan until it is cancelled
--     (plan decision 4 is still open).
--
-- GUESSING CODES (nothing new added; for the record)
--   lookup_pending_invite and flag_invite are callable without signing in,
--   and nothing in the database limits how often. A code is 6 characters from
--   32 (about 1.07 billion). Before this file every unclaimed code stayed
--   guessable forever; now each one is live for 7 days unless renewed, so
--   fewer codes are live at once and each for less time. That narrows the
--   window, it doesn't stop a fast guesser; rate limiting would have to sit
--   in front of the API.
--
-- BACKWARD COMPATIBLE
--   Same signatures, return shapes and grants for the four functions
--   (CREATE OR REPLACE keeps owner and grants). The Android build already
--   installed calls them the same way and gets the same answers for every
--   code that isn't expired; an expired one reads as "Invalid code or already
--   claimed", which the app already shows. The installed web inserts invites
--   without the column and gets a 7-day expiry from the default, and cancels
--   them by deleting the row, unchanged.
--
-- DEPENDS ON (run after): fix-claim-flow-rls-gaps.sql, add-employment-end.sql,
-- fix-helper-write-access.sql, add-billing.sql.
--
-- Apply by hand in the Supabase SQL editor. Safe to run twice (a second run
-- finds no unclaimed invite without an expiry, so it extends nothing). Tested
-- in PGlite: supabase/tests/helper-invite-expiry.test.mjs.

BEGIN;

-- 1-3. The column, its default, and the backfill, in that order.
ALTER TABLE public.helper_profiles ADD COLUMN IF NOT EXISTS invite_expires_at TIMESTAMPTZ;
ALTER TABLE public.helper_profiles ALTER COLUMN invite_expires_at SET DEFAULT now() + interval '7 days';
UPDATE public.helper_profiles
   SET invite_expires_at = now() + interval '7 days'
 WHERE status = 'PENDING_CLAIM' AND invite_expires_at IS NULL;
COMMENT ON COLUMN public.helper_profiles.invite_expires_at IS
    'When an unclaimed invite_code stops working. Only meaningful while status = PENDING_CLAIM; '
    'NULL there means no expiry (legacy). renew_helper_invite() sets a new code and 7 days.';

-- 4. The code readers, each its latest definition plus the expiry line.
create or replace function public.lookup_pending_invite(p_invite_code text)
returns table (
  id uuid,
  household_id uuid,
  name text,
  station text,
  monthly_rate numeric,
  shift_start time,
  shift_end time,
  weekly_rest_day integer
)
language sql
security definer
set search_path = public
stable
as $$
  select id, household_id, name, station, monthly_rate, shift_start, shift_end, weekly_rest_day
  from public.helper_profiles
  where invite_code = p_invite_code
    and status = 'PENDING_CLAIM'
    and (invite_expires_at is null or invite_expires_at > now());
$$;

create or replace function public.flag_invite(p_invite_code text, p_field text, p_note text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite_id uuid;
  v_flag_id uuid;
begin
  select id into v_invite_id
  from public.helper_profiles
  where invite_code = p_invite_code
    and status = 'PENDING_CLAIM'
    and (invite_expires_at is null or invite_expires_at > now());

  if v_invite_id is null then
    raise exception 'Invitation code not found';
  end if;

  insert into public.invite_flags (invite_id, field, note)
  values (v_invite_id, p_field, p_note)
  returning id into v_flag_id;

  return v_flag_id;
end;
$$;

create or replace function public.claim_helper_invite(p_invite_code text)
returns table (helper_id uuid, household_id uuid, full_name text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_helper public.helper_profiles%rowtype;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_helper
  from public.helper_profiles
  where invite_code = p_invite_code
    and status = 'PENDING_CLAIM'
    and (invite_expires_at is null or invite_expires_at > now());

  if v_helper.id is null then
    raise exception 'Invitation code not found or already claimed';
  end if;

  insert into public.user_profiles (id, household_id, full_name, user_type)
  values (v_uid, v_helper.household_id, v_helper.name, 'helper');

  update public.helper_profiles
  set user_id = v_uid, status = 'ACTIVE'
  where id = v_helper.id;

  return query select v_helper.id, v_helper.household_id, v_helper.name;
end;
$$;

CREATE OR REPLACE FUNCTION public.join_household_with_invite(p_invite_code TEXT)
RETURNS TABLE (helper_id UUID, household_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_user_type TEXT;
    v_invite public.helper_profiles%ROWTYPE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT up.user_type INTO v_user_type FROM public.user_profiles up WHERE up.id = v_uid;
    IF v_user_type IS DISTINCT FROM 'helper' THEN
        RAISE EXCEPTION 'Only a helper account can join a household with an invite code';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.helper_profiles hp
        WHERE hp.user_id = v_uid AND hp.status = 'ACTIVE'
    ) THEN
        RAISE EXCEPTION 'This account is still employed in a household';
    END IF;

    SELECT * INTO v_invite FROM public.helper_profiles hp
    WHERE hp.invite_code = p_invite_code AND hp.status = 'PENDING_CLAIM'
      AND (hp.invite_expires_at IS NULL OR hp.invite_expires_at > now())
    FOR UPDATE;
    IF v_invite.id IS NULL THEN
        RAISE EXCEPTION 'Invitation code not found or already claimed';
    END IF;

    UPDATE public.helper_profiles hp
    SET user_id = v_uid, status = 'ACTIVE'
    WHERE hp.id = v_invite.id;

    UPDATE public.user_profiles up
    SET household_id = v_invite.household_id
    WHERE up.id = v_uid;

    RETURN QUERY SELECT v_invite.id, v_invite.household_id;
END;
$$;

-- 5. Renewing an unclaimed invite.
CREATE OR REPLACE FUNCTION public.renew_helper_invite(p_helper_id UUID)
RETURNS TABLE (helper_id UUID, code TEXT, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_alphabet CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_household UUID := public.current_household_id();
    v_hp public.helper_profiles%ROWTYPE;
    v_bytes BYTEA;
    v_code TEXT;
    v_expires TIMESTAMPTZ := now() + interval '7 days';
    v_tries INT := 0;
BEGIN
    IF auth.uid() IS NULL OR v_household IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    -- The rule of helper_profiles_manager_insert / _delete: primary or
    -- co-manager of the household the caller is in.
    IF NOT public.is_household_manager() THEN
        RAISE EXCEPTION 'Forbidden: only the main manager or a co-manager can renew an invite';
    END IF;

    SELECT * INTO v_hp FROM public.helper_profiles hp
     WHERE hp.id = p_helper_id AND hp.household_id = v_household
       FOR UPDATE;
    IF v_hp.id IS NULL THEN
        RAISE EXCEPTION 'Invite not found';
    END IF;
    IF v_hp.status <> 'PENDING_CLAIM' OR v_hp.user_id IS NOT NULL THEN
        RAISE EXCEPTION 'Only an invite nobody has claimed yet can be renewed';
    END IF;

    LOOP
        v_bytes := uuid_send(gen_random_uuid());
        v_code := '';
        FOR i IN 0..5 LOOP
            v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
        END LOOP;
        BEGIN
            UPDATE public.helper_profiles hp
               SET invite_code = v_code, invite_expires_at = v_expires
             WHERE hp.id = v_hp.id;
            EXIT;
        EXCEPTION WHEN unique_violation THEN
            v_tries := v_tries + 1;
            IF v_tries >= 20 THEN
                RAISE EXCEPTION 'Couldn''t make a new code. Try again.';
            END IF;
        END;
    END LOOP;

    RETURN QUERY SELECT v_hp.id, v_code, v_expires;
END;
$$;

REVOKE ALL ON FUNCTION public.renew_helper_invite(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.renew_helper_invite(UUID) TO authenticated;

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file). Functions first: the four
-- readers name the column, so it can only be dropped after they no longer do.
-- Codes that had expired start working again.
--
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.renew_helper_invite(UUID);
-- -- Re-run, unchanged, the CREATE OR REPLACE blocks for lookup_pending_invite,
-- -- flag_invite and claim_helper_invite from fix-claim-flow-rls-gaps.sql
-- -- (functions only, not its policy section), and the block for
-- -- join_household_with_invite from add-employment-end.sql (function only).
-- -- Each is the definition above without the line
-- --     and (invite_expires_at is null or invite_expires_at > now())
-- ALTER TABLE public.helper_profiles ALTER COLUMN invite_expires_at DROP DEFAULT;
-- ALTER TABLE public.helper_profiles DROP COLUMN IF EXISTS invite_expires_at;
-- COMMIT;
-- --------------------------------------------------------------------------
