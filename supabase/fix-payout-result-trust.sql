-- Any manager of a household, a remote manager included, could mark a payout
-- succeeded or failed directly (security review 2026-12-02, finding 3,
-- Medium-low).
--
-- THE PROBLEM
--   record_payout_attempt_result (latest: fix-payout-result-auth.sql) lets a
--   signed-in primary manager, co-manager or remote manager of the payslip's
--   household record ANY status on ANY attempt, any number of times. With
--   their own token (the web keeps it in the browser) they could call it
--   straight through the API: mark a payout succeeded that the payment
--   provider never confirmed (her payslip then says she was paid), mark a
--   succeeded one failed (its vales and unpaid leave are released and taken
--   again from the next payslip), or flip an attempt back and forth. The web
--   path that is meant to use it asks Xendit first, but nothing in the
--   database required that.
--   Separately, payout_attempts_isolation (fix-helper-coworker-reads.sql) is
--   FOR ALL, so a primary or co-manager could also UPDATE payout_attempts rows
--   directly (status, amount_sent, psp_payout_id), bypassing the function.
--
-- WHO LEGITIMATELY RECORDS A RESULT (checked 2026-12-02)
--   * xendit-payout-webhook (supabase/functions): the service role, after
--     checking Xendit's X-CALLBACK-TOKEN. It skips attempts already succeeded,
--     failed or cancelled, and records succeeded / failed / cancelled.
--   * The web, with the manager's own session (src/features/pay/
--     pay.actions.ts recordAttempt):
--       - initiatePayoutFn, right after initiate_payslip created the attempt
--         ('sending') under the same session, records the send's outcome:
--         accepted, succeeded, failed or ambiguous. initiate_payslip goes
--         through pay_target(), which allows a remote manager too
--         (add-remote-admin-pay.sql), so a remote manager records the result
--         of a payout they sent themselves.
--       - reconcilePayoutFn, on the latest attempt when it is not yet final
--         (sending, accepted, ambiguous), after asking Xendit: accepted,
--         succeeded, failed or cancelled.
--     Both refuse to run while PAY_HR_ENABLED is off (assertPayHrEnabled).
--   * The Business Console reads payout_attempts with the service key and
--     never records a result.
--   Is it reachable while pay & HR is off? Yes, for attempts that already
--   exist: the database switch (add-pay-hr-switch.sql, now the
--   'household_pay_hr' key) blocks new payslips, so no new attempt can be
--   made, but it allows payslip updates, and this function never checked it.
--   The web won't call it while off; a manager's own token could.
--
-- WHAT CHANGES
--   * record_payout_attempt_result, its latest definition with these added
--     for a signed-in caller (the no-user path, i.e. the webhook's service
--     role and the SQL editor, is unchanged apart from the log line):
--       1. Refused while pay & HR is off (public.pay_hr_enabled()), with the
--          switch's own message and hint, as every other refused pay write.
--       2. Who: a primary or co-manager of the payslip's household
--          (household_managers), as before; a remote manager only for an
--          attempt they requested themselves (payout_attempts.requested_by)
--          that is still 'sending', which is exactly initiatePayoutFn's
--          recording of their own send. A remote manager can no longer
--          resolve someone else's payout or reconcile one later.
--       3. Legal moves only:
--            sending   -> accepted, succeeded, failed, cancelled, ambiguous
--            accepted  -> succeeded, failed, cancelled (or accepted again)
--            ambiguous -> accepted, succeeded, failed, cancelled (or ambiguous again)
--          succeeded, failed and cancelled are final: no second result, and
--          never back to pending. Re-recording the same not-yet-final status
--          (reconcile while Xendit still has it in progress) stays allowed.
--       4. The attempt row is locked (FOR UPDATE) before the checks, so two
--          results racing (the webhook and a reconcile) can't both apply: the
--          second sees the first's status.
--     Errors, in the order checked (signed-in callers):
--       'Invalid attempt status: %'                                  (unchanged)
--       'Forbidden: only a manager of this household can record a payout result'  (unchanged)
--       the pay & HR switch's message, SQLSTATE P0001, HINT pay_hr_disabled
--       'Forbidden: a remote manager can only record the result of a payout they just sent'
--       'This payout already has its result'                         (final status)
--       'A payout that is % can''t be recorded as %'                  (other illegal move)
--   * payout_result_log: one row per recorded result (attempt, from status,
--     to status, who: auth.uid() or NULL for the service role, via 'session'
--     or 'service', the manager's role, when). RLS on with no policy and no
--     grants to anon or authenticated: read it in the SQL editor or with the
--     service key. Rows go when their attempt is deleted.
--   * payout_attempts_isolation becomes FOR SELECT (same expression). No
--     client writes payout_attempts directly: the web reads it, the webhook
--     and the Console use the service role, and every function that writes it
--     (initiate_payslip, record_payout_attempt_result) is SECURITY DEFINER.
--     The RESTRICTIVE payout_attempts_manager_* policies stay as they are.
--   No pay amount, payslip row, vale, leave or switch value is changed by
--   this file; the payslip rollup and the vale and leave release are the
--   function's own, unchanged.
--
-- WHAT STAYS TRUSTED ON THE MANAGER
--   A primary or co-manager's own token can still record a legal result
--   without Xendit having said so, for their own household's payout that is
--   not yet final, while pay & HR is on (it is off everywhere today). Closing
--   that needs the web to record with the service key on the server after its
--   own Xendit call (see APPLY-2026-12-02-security.md), after which the
--   signed-in branch can be removed.
--
-- BACKWARD COMPATIBLE
--   Same signature, return shape, SECURITY DEFINER, search_path, volatility,
--   owner and grants (CREATE OR REPLACE). The webhook is unaffected (service
--   role; it already skips final attempts). The web's two paths make only
--   moves listed above; a refused re-record (e.g. reconciling an attempt that
--   already got its result) is only logged by recordAttempt, never shown.
--   The Android app doesn't call it or write payout_attempts. While pay & HR
--   is off nobody legitimate calls it.
--
-- DEPENDS ON (run after): fix-payout-result-auth.sql (the latest body),
-- add-household-managers.sql, add-pay-hr-switch.sql (pay_hr_enabled),
-- staff-pay-hr-linara-team.sql (if present, pay_hr_enabled reads
-- 'household_pay_hr'), fix-helper-coworker-reads.sql (the policy replaced).
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/payout-result-trust.test.mjs.

BEGIN;

-- --------------------------------------------------------------------------
-- 1. Who recorded what.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payout_result_log (
    id BIGSERIAL PRIMARY KEY,
    attempt_id UUID NOT NULL REFERENCES public.payout_attempts(id) ON DELETE CASCADE,
    from_status TEXT,
    to_status TEXT NOT NULL,
    recorded_by UUID,
    recorded_via TEXT NOT NULL CHECK (recorded_via IN ('session', 'service')),
    manager_role TEXT,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payout_result_log_attempt ON public.payout_result_log (attempt_id);
ALTER TABLE public.payout_result_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payout_result_log FROM PUBLIC;
DO $$
DECLARE
    v_role TEXT;
BEGIN
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
            EXECUTE format('REVOKE ALL ON public.payout_result_log FROM %I', v_role);
            EXECUTE format('REVOKE ALL ON SEQUENCE public.payout_result_log_id_seq FROM %I', v_role);
        END IF;
    END LOOP;
END;
$$;
COMMENT ON TABLE public.payout_result_log IS
    'One row per payout result recorded through record_payout_attempt_result: who (NULL = service role), '
    'how (session or service), and the move. fix-payout-result-trust.sql.';

-- --------------------------------------------------------------------------
-- 2. record_payout_attempt_result: fix-payout-result-auth.sql's body plus the
--    switch, the remote-manager rule, legal moves, the lock and the log.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_payout_attempt_result(
    p_attempt_id UUID,
    p_status TEXT,
    p_psp_payout_id TEXT DEFAULT NULL,
    p_failure_reason TEXT DEFAULT NULL
)
RETURNS TABLE (payslip_id UUID, payslip_status TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_jwt_role TEXT := NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
    v_payslip_id UUID;
    v_new_payslip_status TEXT;
    v_role TEXT;
    v_current TEXT;
    v_requested_by UUID;
BEGIN
    IF p_status NOT IN ('accepted', 'succeeded', 'failed', 'cancelled', 'ambiguous') THEN
        RAISE EXCEPTION 'Invalid attempt status: %', p_status;
    END IF;

    IF v_uid IS NOT NULL THEN
        -- The caller's role in the payslip's household (household_managers'
        -- key is household + user, so one row at most), with the attempt
        -- locked so a racing result waits and then sees this one's status.
        SELECT hm.role, pa.status, pa.requested_by
          INTO v_role, v_current, v_requested_by
          FROM public.payout_attempts pa
          JOIN public.payslips p ON p.id = pa.payslip_id
          JOIN public.helper_profiles hp ON hp.id = p.helper_id
          JOIN public.household_managers hm
            ON hm.household_id = hp.household_id AND hm.user_id = v_uid
         WHERE pa.id = p_attempt_id
           AND hm.role IN ('primary_manager', 'co_manager', 'remote_admin')
           FOR UPDATE OF pa;
        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Forbidden: only a manager of this household can record a payout result';
        END IF;

        IF NOT public.pay_hr_enabled() THEN
            RAISE EXCEPTION 'Pay and HR features are temporarily disabled while we make sure they follow the law.'
                USING ERRCODE = 'P0001', HINT = 'pay_hr_disabled';
        END IF;

        IF v_role = 'remote_admin'
           AND NOT (v_current = 'sending' AND v_requested_by IS NOT DISTINCT FROM v_uid) THEN
            RAISE EXCEPTION 'Forbidden: a remote manager can only record the result of a payout they just sent';
        END IF;

        IF v_current IN ('succeeded', 'failed', 'cancelled') THEN
            RAISE EXCEPTION 'This payout already has its result';
        END IF;
        IF NOT (
            v_current = 'sending'
            OR (v_current = 'accepted' AND p_status IN ('accepted', 'succeeded', 'failed', 'cancelled'))
            OR (v_current = 'ambiguous' AND p_status IN ('ambiguous', 'accepted', 'succeeded', 'failed', 'cancelled'))
        ) THEN
            RAISE EXCEPTION 'A payout that is % can''t be recorded as %', v_current, p_status;
        END IF;
    ELSIF v_jwt_role IN ('anon', 'authenticated') THEN
        RAISE EXCEPTION 'Forbidden: sign in to record a payout result';
    ELSE
        SELECT pa.status INTO v_current
          FROM public.payout_attempts pa WHERE pa.id = p_attempt_id FOR UPDATE;
    END IF;

    UPDATE public.payout_attempts
    SET status = p_status,
        psp_payout_id = COALESCE(p_psp_payout_id, psp_payout_id),
        failure_reason = p_failure_reason,
        resolved_at = CASE
            WHEN p_status IN ('succeeded', 'failed', 'cancelled') THEN timezone('utc', now())
            ELSE resolved_at
        END
    WHERE id = p_attempt_id
    RETURNING payout_attempts.payslip_id INTO v_payslip_id;

    IF v_payslip_id IS NULL THEN
        RAISE EXCEPTION 'Payout attempt not found';
    END IF;

    INSERT INTO public.payout_result_log (attempt_id, from_status, to_status, recorded_by, recorded_via, manager_role)
    VALUES (p_attempt_id, v_current, p_status, v_uid,
            CASE WHEN v_uid IS NULL THEN 'service' ELSE 'session' END, v_role);

    v_new_payslip_status := CASE p_status
        WHEN 'accepted'  THEN 'processing'
        WHEN 'succeeded' THEN 'succeeded'
        WHEN 'failed'    THEN 'failed'
        WHEN 'cancelled' THEN 'failed'
        WHEN 'ambiguous' THEN 'needs_review'
    END;

    UPDATE public.payslips
    SET payout_status = v_new_payslip_status,
        failure_reason = p_failure_reason,
        payout_external_id = COALESCE(p_psp_payout_id, payout_external_id),
        confirmed_at = CASE
            WHEN p_status IN ('succeeded', 'failed', 'cancelled') THEN timezone('utc', now())
            ELSE confirmed_at
        END
    WHERE id = v_payslip_id;

    -- Only a definitively-not-paid outcome releases what the payslip took.
    -- 'ambiguous' must NOT: it may already have been paid out.
    IF p_status IN ('failed', 'cancelled') THEN
        UPDATE public.vales
        SET settled_in_payslip_id = NULL
        WHERE settled_in_payslip_id = v_payslip_id;
        UPDATE public.leave_requests
        SET settled_in_payslip_id = NULL
        WHERE settled_in_payslip_id = v_payslip_id;
    END IF;

    RETURN QUERY SELECT v_payslip_id, v_new_payslip_status;
END;
$$;

-- Grants exactly as fix-payout-result-auth.sql left them (CREATE OR REPLACE
-- keeps them; repeated so a run on a database that drifted lands the same).
REVOKE ALL ON FUNCTION public.record_payout_attempt_result(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_payout_attempt_result(UUID, TEXT, TEXT, TEXT) TO authenticated;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.record_payout_attempt_result(UUID, TEXT, TEXT, TEXT) TO service_role;
    END IF;
END;
$$;

-- --------------------------------------------------------------------------
-- 3. payout_attempts: read-only through the API.
-- --------------------------------------------------------------------------
DROP POLICY IF EXISTS payout_attempts_isolation ON public.payout_attempts;
CREATE POLICY payout_attempts_isolation ON public.payout_attempts
    FOR SELECT USING (
        public.current_user_type() IS DISTINCT FROM 'helper'
        AND EXISTS (
            SELECT 1
            FROM public.payslips p
            JOIN public.helper_profiles hp ON hp.id = p.helper_id
            WHERE p.id = payout_attempts.payslip_id
              AND hp.household_id = public.current_household_id()
        )
    );

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file). Any manager of the
-- household can record any result again, and primary and co-managers can
-- write payout_attempts directly.
--
-- BEGIN;
-- -- 1. Re-run, unchanged, the CREATE OR REPLACE FUNCTION block of
-- --    record_payout_attempt_result and its REVOKE / GRANT lines from
-- --    fix-payout-result-auth.sql.
-- -- 2. The policy as fix-helper-coworker-reads.sql made it:
-- DROP POLICY IF EXISTS payout_attempts_isolation ON public.payout_attempts;
-- CREATE POLICY payout_attempts_isolation ON public.payout_attempts
--     FOR ALL USING (
--         public.current_user_type() IS DISTINCT FROM 'helper'
--         AND EXISTS (
--             SELECT 1
--             FROM public.payslips p
--             JOIN public.helper_profiles hp ON hp.id = p.helper_id
--             WHERE p.id = payout_attempts.payslip_id
--               AND hp.household_id = public.current_household_id()
--         )
--     );
-- -- 3. Only once nothing reads it (the function from step 1 doesn't); this
-- --    drops the record of who set each result:
-- DROP TABLE IF EXISTS public.payout_result_log;
-- COMMIT;
-- --------------------------------------------------------------------------
