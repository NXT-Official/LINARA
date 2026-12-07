-- Member invite codes could be guessed without limit (security review
-- 2026-12-02, finding 1, Medium).
--
-- THE PROBLEM
--   lookup_pending_invite and flag_invite are callable without signing in
--   (fix-claim-flow-rls-gaps.sql grants them to anon); claim_helper_invite and
--   join_household_with_invite need only a signed-in account, and sign-up is
--   open. A code is 6 characters from a 32-letter alphabet (about 1.07
--   billion), and nothing limited attempts, so a fast guesser could find a
--   live code, read the member's name, wage and shift, and claim the job.
--   flag_invite could also be called without end for a code one holds.
--
-- WHAT CHANGES
--   1. A guess limit inside the four functions that check a code. Before a
--      code is looked at, the call is refused when any of these is reached:
--        * 10 failed codes from the caller's network address in the current
--          15-minute window (IPv6: the address's /64, which one subscriber
--          usually holds whole);
--        * 10 failed codes from the signed-in account, when there is one, in
--          the current 15-minute window;
--        * 20 failed codes from everyone together in the current minute, or
--          200 in the current hour (the circuit breaker: an attacker with many
--          addresses still gets at most 200 guesses an hour, and while it is
--          tripped every caller is refused, legitimate ones included, until
--          the minute or hour turns over).
--      A refused call answers exactly as an unknown code does: lookup returns
--      no row; flag_invite raises 'Invitation code not found'; claim and join
--      raise 'Invitation code not found or already claimed'; all SQLSTATE
--      P0001. A correct code is refused too while the caller is over a limit,
--      so guesses past the limit learn nothing. Only a failed code counts; a
--      found code, a refused call and the other errors (not signed in, still
--      employed, not a helper account, an existing account) count nothing.
--      Limits live in invite_guard.limits() so they can be retuned by
--      replacing that one function.
--
--      WHERE THE COUNTS LIVE, AND WHY NOT A TABLE: every failure path of
--      these functions ends with the transaction rolled back. flag_invite,
--      claim_helper_invite and join_household_with_invite raise an exception
--      on an unknown code; and lookup_pending_invite, called as the installed
--      app calls it (.rpc(...).maybeSingle()), is rolled back by PostgREST
--      when an older supabase-js asks for a single object and gets no row.
--      A row written to a table on a failure would vanish with the rollback.
--      Sequences are not transactional (nextval and setval are never rolled
--      back), so the counts are kept in a fixed set of sequences in the
--      private schema invite_guard: 128 for callers (an address or account is
--      hashed to one of them) and one each for the minute and the hour. Each
--      sequence holds window_number * 1000000 + failures, and is reset by the
--      first failure of a new window. Fixed size: nothing grows, nothing to
--      prune, no cron job. Two callers whose keys hash to the same sequence
--      share a count (an attacker on one address can push 1 in 128 other
--      addresses over the limit for the rest of a window); a few failures can
--      go uncounted when two land at the exact moment a window turns over.
--
--      THE CALLER'S ADDRESS: PostgREST passes the HTTP request's headers in
--      current_setting('request.headers'). invite_guard.client_address()
--      reads, in order: cf-connecting-ip (set by Cloudflare at the edge,
--      which overwrites any value the client sent), else the first entry of
--      x-forwarded-for, else x-real-ip. A value that isn't an IP address
--      counts as the single key 'malformed' (so junk can't be used to mint
--      fresh keys); no header at all is the single key 'none' (callers
--      outside PostgREST, such as the SQL editor). LIMITS: if Supabase's
--      gateway does not pass cf-connecting-ip, the first x-forwarded-for
--      entry is whatever the client wrote there, so an attacker can claim a
--      new address on every call and only the account limit and the circuit
--      breaker hold. Check which header arrives on linara dev before running
--      this on the live database (APPLY-2026-12-02-security.md, step 1.2).
--      Members behind one carrier NAT address share the per-address count.
--
--   2. lookup_pending_invite returns NULL for id and household_id. Same
--      columns, same types, same order; only those two values are gone. Every
--      version of the members' app (LINARA_MOBILE services/api/handshake.ts,
--      all five revisions since 2026-08-13) reads only name, station,
--      monthly_rate, shift_start, shift_end and weekly_rest_day from it, and
--      nothing else calls it (the web and the Business Console don't). The
--      six it reads stay: the terms screen shows them before sign-in.
--      It also becomes plpgsql and VOLATILE instead of sql and STABLE: it now
--      writes (to the sequences), and PostgREST runs a STABLE function in a
--      read-only transaction. supabase-js calls .rpc() with POST, which
--      PostgREST accepts for a VOLATILE function; a GET would now be refused,
--      and no client uses GET for it.
--
--   3. flag_invite stores at most 10 flags per invite: past that it writes
--      nothing and returns the newest flag's id, which the app takes as
--      success (it only checks for an id). field is cut to 40 characters and
--      note to 2000. It locks the invite's row while it counts, so parallel
--      calls can't slip past the cap.
--
--   Everything else in the four functions is their latest definition
--   (add-helper-invite-expiry.sql), unchanged: the expiry rule (an expired
--   code is answered as an unknown one), the claim and join logic, return
--   shapes, SECURITY DEFINER, search_path, owner and grants (CREATE OR
--   REPLACE keeps owner and grants). Codes stay 6 characters: the installed
--   app accepts exactly 6 (LINARA_MOBILE lib/invite-code.ts
--   INVITE_CODE_LENGTH, cleanInviteCodeInput(...).slice(0, 6)), so longer
--   codes need an app build first.
--
-- BACKWARD COMPATIBLE
--   The installed Android builds call these four functions the same way and
--   get the same answers for every code, until a caller passes a limit; then
--   they get the "Invalid code or already claimed" answer they already show.
--   A member who mistypes her code a few times is unaffected (10 per 15
--   minutes). The live web and the Business Console don't call them.
--
-- DEPENDS ON (run after): add-helper-invite-expiry.sql (the four functions'
-- latest definitions and helper_profiles.invite_expires_at),
-- fix-claim-flow-rls-gaps.sql, add-employment-end.sql.
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice (IF NOT EXISTS for the schema and sequences, CREATE OR REPLACE for
-- the functions). Tested in PGlite: supabase/tests/invite-code-guessing.test.mjs.

BEGIN;

-- --------------------------------------------------------------------------
-- 1. The private schema and its counters. Not exposed by PostgREST (only
--    public is), and nobody but the owner may use it.
-- --------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS invite_guard;
REVOKE ALL ON SCHEMA invite_guard FROM PUBLIC;
DO $$
DECLARE
    v_role TEXT;
    i INT;
BEGIN
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
            EXECUTE format('REVOKE ALL ON SCHEMA invite_guard FROM %I', v_role);
        END IF;
    END LOOP;
    FOR i IN 0..127 LOOP
        EXECUTE format('CREATE SEQUENCE IF NOT EXISTS invite_guard.%I MINVALUE 0 START 0 NO CYCLE',
                       'k' || lpad(i::text, 3, '0'));
    END LOOP;
END;
$$;
CREATE SEQUENCE IF NOT EXISTS invite_guard.global_minute MINVALUE 0 START 0 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS invite_guard.global_hour MINVALUE 0 START 0 NO CYCLE;
COMMENT ON SCHEMA invite_guard IS
    'Failed invite-code attempts, for the guess limit in lookup_pending_invite, flag_invite, '
    'claim_helper_invite and join_household_with_invite (fix-invite-code-guessing.sql). '
    'Each sequence holds window_number * 1000000 + failures.';

-- The limits, in one place.
CREATE OR REPLACE FUNCTION invite_guard.limits(
    OUT caller_failures INT,
    OUT caller_window_seconds INT,
    OUT global_per_minute INT,
    OUT global_per_hour INT
)
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
    SELECT 10, 900, 20, 200;
$$;

-- The caller's network address as a key: 'ip4:<address>', 'ip6:<its /64>',
-- 'malformed' or 'none'.
CREATE OR REPLACE FUNCTION invite_guard.client_address()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
    v_headers JSONB;
    v_raw TEXT;
    v_addr INET;
BEGIN
    BEGIN
        v_headers := NULLIF(current_setting('request.headers', true), '')::jsonb;
    EXCEPTION WHEN others THEN
        RETURN 'malformed';
    END;
    IF v_headers IS NULL OR jsonb_typeof(v_headers) <> 'object' THEN
        RETURN 'none';
    END IF;
    v_raw := COALESCE(
        NULLIF(btrim(v_headers ->> 'cf-connecting-ip'), ''),
        NULLIF(btrim(split_part(v_headers ->> 'x-forwarded-for', ',', 1)), ''),
        NULLIF(btrim(v_headers ->> 'x-real-ip'), '')
    );
    IF v_raw IS NULL THEN
        RETURN 'none';
    END IF;
    BEGIN
        v_addr := v_raw::inet;
    EXCEPTION WHEN others THEN
        RETURN 'malformed';
    END;
    IF family(v_addr) = 6 THEN
        RETURN 'ip6:' || network(set_masklen(v_addr, 64))::text;
    END IF;
    RETURN 'ip4:' || host(v_addr);
END;
$$;

-- Which of the 128 caller sequences a key counts in.
CREATE OR REPLACE FUNCTION invite_guard.slot(p_key TEXT)
RETURNS REGCLASS
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT ('invite_guard.k' || lpad(((hashtext(p_key)::bigint + 2147483648) % 128)::text, 3, '0'))::regclass;
$$;

-- Failures counted in a sequence for the current window (0 if it holds an
-- older window, or was never used).
CREATE OR REPLACE FUNCTION invite_guard.window_count(p_seq REGCLASS, p_window_seconds INT)
RETURNS BIGINT
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT CASE WHEN v / 1000000 = floor(extract(epoch FROM now()) / p_window_seconds)::bigint
                THEN v % 1000000 ELSE 0 END
      FROM (SELECT COALESCE(pg_sequence_last_value(p_seq), 0) AS v) s;
$$;

-- One more failure in a sequence; the first of a new window starts it at 1.
CREATE OR REPLACE FUNCTION invite_guard.bump(p_seq REGCLASS, p_window_seconds INT)
RETURNS BIGINT
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
    v_window BIGINT := floor(extract(epoch FROM now()) / p_window_seconds)::bigint;
    v BIGINT := nextval(p_seq);
BEGIN
    IF v / 1000000 <> v_window THEN
        PERFORM setval(p_seq, v_window * 1000000 + 1);
        RETURN 1;
    END IF;
    RETURN v % 1000000;
END;
$$;

-- Is this caller over a limit right now? Reads only.
CREATE OR REPLACE FUNCTION invite_guard.refused()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
    l RECORD;
    v_uid UUID := auth.uid();
BEGIN
    SELECT * INTO l FROM invite_guard.limits();
    RETURN invite_guard.window_count('invite_guard.global_minute'::regclass, 60) >= l.global_per_minute
        OR invite_guard.window_count('invite_guard.global_hour'::regclass, 3600) >= l.global_per_hour
        OR invite_guard.window_count(invite_guard.slot('addr:' || invite_guard.client_address()),
                                     l.caller_window_seconds) >= l.caller_failures
        OR (v_uid IS NOT NULL
            AND invite_guard.window_count(invite_guard.slot('user:' || v_uid::text),
                                          l.caller_window_seconds) >= l.caller_failures);
END;
$$;

-- Count one failed code for this caller and for everyone.
CREATE OR REPLACE FUNCTION invite_guard.record_failure()
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
    l RECORD;
    v_uid UUID := auth.uid();
BEGIN
    SELECT * INTO l FROM invite_guard.limits();
    PERFORM invite_guard.bump('invite_guard.global_minute'::regclass, 60);
    PERFORM invite_guard.bump('invite_guard.global_hour'::regclass, 3600);
    PERFORM invite_guard.bump(invite_guard.slot('addr:' || invite_guard.client_address()),
                              l.caller_window_seconds);
    IF v_uid IS NOT NULL THEN
        PERFORM invite_guard.bump(invite_guard.slot('user:' || v_uid::text), l.caller_window_seconds);
    END IF;
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA invite_guard FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA invite_guard FROM PUBLIC;

-- --------------------------------------------------------------------------
-- 2. The four code readers: latest definitions (add-helper-invite-expiry.sql)
--    plus the guard; lookup without id and household_id; flag with its cap.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lookup_pending_invite(p_invite_code text)
RETURNS TABLE (
  id uuid,
  household_id uuid,
  name text,
  station text,
  monthly_rate numeric,
  shift_start time,
  shift_end time,
  weekly_rest_day integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
VOLATILE
AS $$
BEGIN
  IF invite_guard.refused() THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT NULL::uuid, NULL::uuid, hp.name, hp.station, hp.monthly_rate,
         hp.shift_start, hp.shift_end, hp.weekly_rest_day
    FROM public.helper_profiles hp
   WHERE hp.invite_code = p_invite_code
     AND hp.status = 'PENDING_CLAIM'
     AND (hp.invite_expires_at IS NULL OR hp.invite_expires_at > now());

  IF NOT FOUND THEN
    PERFORM invite_guard.record_failure();
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.flag_invite(p_invite_code text, p_field text, p_note text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invite_id uuid;
  v_flag_id uuid;
BEGIN
  IF invite_guard.refused() THEN
    RAISE EXCEPTION 'Invitation code not found';
  END IF;

  SELECT hp.id INTO v_invite_id
    FROM public.helper_profiles hp
   WHERE hp.invite_code = p_invite_code
     AND hp.status = 'PENDING_CLAIM'
     AND (hp.invite_expires_at IS NULL OR hp.invite_expires_at > now())
     FOR UPDATE;

  IF v_invite_id IS NULL THEN
    PERFORM invite_guard.record_failure();
    RAISE EXCEPTION 'Invitation code not found';
  END IF;

  -- At most 10 flags per invite: past that, nothing new is stored.
  IF (SELECT count(*) FROM public.invite_flags f WHERE f.invite_id = v_invite_id) >= 10 THEN
    SELECT f.id INTO v_flag_id
      FROM public.invite_flags f
     WHERE f.invite_id = v_invite_id
     ORDER BY f.created_at DESC, f.id DESC
     LIMIT 1;
    RETURN v_flag_id;
  END IF;

  INSERT INTO public.invite_flags (invite_id, field, note)
  VALUES (v_invite_id, left(p_field, 40), left(p_note, 2000))
  RETURNING id INTO v_flag_id;

  RETURN v_flag_id;
END;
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

  if invite_guard.refused() then
    raise exception 'Invitation code not found or already claimed';
  end if;

  select * into v_helper
  from public.helper_profiles
  where invite_code = p_invite_code
    and status = 'PENDING_CLAIM'
    and (invite_expires_at is null or invite_expires_at > now());

  if v_helper.id is null then
    perform invite_guard.record_failure();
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

    IF invite_guard.refused() THEN
        RAISE EXCEPTION 'Invitation code not found or already claimed';
    END IF;

    SELECT * INTO v_invite FROM public.helper_profiles hp
    WHERE hp.invite_code = p_invite_code AND hp.status = 'PENDING_CLAIM'
      AND (hp.invite_expires_at IS NULL OR hp.invite_expires_at > now())
    FOR UPDATE;
    IF v_invite.id IS NULL THEN
        PERFORM invite_guard.record_failure();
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

-- PostgREST caches each function's volatility; lookup_pending_invite changed.
NOTIFY pgrst, 'reload schema';

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file). Functions first, then the
-- schema they read. Guessing is unlimited again afterwards.
--
-- BEGIN;
-- -- Re-run, unchanged, the four CREATE OR REPLACE blocks for
-- -- lookup_pending_invite, flag_invite, claim_helper_invite and
-- -- join_household_with_invite from add-helper-invite-expiry.sql (section 4
-- -- of that file only; not its column, backfill or renew_helper_invite).
-- -- CREATE OR REPLACE keeps owner and grants. That brings back id and
-- -- household_id in the lookup, sql/STABLE, and uncapped flags.
-- DROP SCHEMA IF EXISTS invite_guard CASCADE;
-- NOTIFY pgrst, 'reload schema';
-- COMMIT;
-- --------------------------------------------------------------------------
