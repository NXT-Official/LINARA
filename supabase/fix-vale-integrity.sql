-- Vales (cash advances) could be rewritten after they were decided or
-- deducted, filed for a negative amount, and settled without being deducted
-- (app audit 2026-12-03, findings M3 and M11).
--
-- THE PROBLEM
--   1. vales_manager_update (add-household-managers.sql) lets any manager of
--      the household, a remote manager included, UPDATE any column of any of
--      its vales, straight through the API with their own token: clear
--      settled_in_payslip_id on a vale already deducted so the next payslip
--      deducts it again, move helper_id to a coworker, change the amount or
--      reason of an approved or settled vale, put an approved vale back to
--      pending, or turn a declined one into approved. vales_insert
--      (fix-helper-write-access.sql) also lets a primary or co-manager insert
--      a vale that is already approved, or already "settled" in a payslip.
--      vales_manager_delete lets a primary or co-manager delete a vale that
--      was approved or deducted, wiping the record of the advance.
--      The pay & HR switch (add-pay-hr-switch.sql) only looks at status
--      becoming 'approved', so all of this works today with pay and HR off.
--   2. vales.amount has no CHECK: a member can ask for a vale of -5000 (or
--      0, or NaN, which NUMERIC accepts and which compares greater than every
--      number); approved, a negative vale raises net pay.
--   3. M11: record_offapp_payslip and initiate_payslip (latest:
--      add-unpaid-leave-pay.sql) SUM the unsettled approved vales, insert the
--      payslip, then UPDATE every unsettled approved vale as settled. Under
--      READ COMMITTED the UPDATE sees a vale approved (and committed) after
--      the SUM, so it is marked settled without having been deducted.
--
-- WHO LEGITIMATELY WRITES VALES (checked 2026-12-03)
--   * The member, from the Android app (services/api/vales.ts requestVale):
--     INSERT { helper_id, amount, reason, status: 'pending' } for herself.
--     The app never updates or deletes a vale (no edit or withdraw exists).
--   * The web (src/features/ledger/ledger.actions.ts):
--       insertValeFn: INSERT { helper_id, amount, reason, status: 'pending' }
--         (no web caller today; a manager's or her own token);
--       decideValeFn: UPDATE { status: 'approved' | 'declined',
--         approved_by: <the caller> } by id, for a primary, co- or remote
--         manager (plan.md 1.2: a remote manager approves vales, "usually the
--         funding source"; add-household-managers.sql). The Pass page only
--         offers it on pending vales.
--     Nothing in either app edits amount, reason, helper or payslip, or
--     deletes a vale.
--   * SECURITY DEFINER functions, which run as their owner: the payslip
--     functions settle vales, record_payout_attempt_result and
--     withdraw_offapp_payslip release them, end_helper_employment declines
--     pending ones. Foreign-key actions (a payslip deleted -> SET NULL, a
--     member's profile deleted -> CASCADE) also run as the table owner.
--
-- WHAT CHANGES
--   1. vales_amount_range: CHECK (amount > 0 AND amount <= 100000). The upper
--      bound also refuses NaN. Neither app has a vale-specific limit (the web's
--      R.positiveMoney stops at the column's own 99,999,999.99; the Android
--      form only requires a number above 0), so 100,000 pesos is this file's
--      choice: many months of any helper's pay, far above any real advance,
--      and it stops a mistyped or forged figure. Added NOT VALID (so applying
--      never fails on old rows) and then VALIDATEd in the same run only if no
--      existing row is outside it; otherwise it stays NOT VALID, a NOTICE
--      gives the count, and the query below lists them. NOT VALID still checks
--      every new row and every UPDATE of an old one, so an old bad row can't
--      be approved, and a payslip settling an old approved bad row fails until
--      that row is fixed by hand in the SQL editor. Re-running the file
--      validates it once the rows are fixed.
--   2. vales_zz_guard_api_write: a BEFORE INSERT OR UPDATE OR DELETE trigger
--      for API callers (current_user = 'authenticated', the same test as
--      helper_profiles_guard_own_update and quick_utos_guard_member_update;
--      SECURITY DEFINER functions, foreign-key actions, the service role and
--      the SQL editor are not affected):
--        INSERT  a new vale is a request: status 'pending', approved_by and
--                settled_in_payslip_id NULL. (Her own insert was already held
--                to this by vales_insert; now a manager's is too.)
--        UPDATE  only a pending, unsettled vale changes, and only its
--                decision: status 'pending' -> 'approved' or 'declined', by a
--                manager of her household (is_household_admin(): primary,
--                co- or remote manager, the rights vales_manager_update
--                already gives), with approved_by set to the caller (sent or
--                not; sending someone else is refused). Every other column
--                (helper_id, amount, reason, created_at, settled_in_payslip_id,
--                id and any column added later) must stay as it was. An
--                approved, declined or settled vale is frozen: any UPDATE of
--                it is refused, the same values included, so a second approve,
--                approve-then-pending and declined-then-approved all fail. An
--                UPDATE of a pending vale that changes nothing still passes.
--        DELETE  an approved or settled vale can't be deleted. A pending or
--                declined one can, by whoever vales_manager_delete allows
--                today (primary and co-managers).
--      Errors (SQLSTATE 42501, HINT 'vale_locked'):
--        'A new vale must be a pending request'
--        'This vale was already decided and can''t be changed'
--        'Only a vale''s decision can be changed'
--        'Only a manager of her household can approve or decline a vale'
--        'A vale''s decision is recorded under the manager who makes it'
--        'An approved or deducted vale can''t be deleted'
--   3. record_offapp_payslip and initiate_payslip, their latest definitions
--      (add-unpaid-leave-pay.sql; record_offapp_payslip with the GCash and
--      Maya methods add-direct-gcash-pay.sql added) with one change each: the
--      vales are selected once, FOR UPDATE, into an id list; that list is
--      summed for vale_deductions and exactly those ids are settled. A vale
--      approved after the select stays unsettled and comes off the next
--      payslip. Nothing else in either function changes (same signature,
--      result, SECURITY DEFINER, search_path, owner and grants).
--   No vale, payslip, policy, grant or switch value is changed by this file.
--   The policies stay as they are; the trigger narrows what they allow.
--
-- BACKWARD COMPATIBLE
--   Her request (Android) and the web's request and decide send exactly what
--   the trigger allows. A decide on a vale that was already decided (two
--   managers on two screens) now fails instead of overwriting the first
--   decision; the web shows its usual "couldn't save" toast and refreshes.
--   While pay & HR is off, approving is refused by the switch as before (it
--   fires first); declining a pending vale still works.
--
-- DEPENDS ON (run after): fix-helper-write-access.sql (the vale policies),
-- add-household-managers.sql (is_household_admin(), vales_manager_update),
-- add-unpaid-leave-pay.sql and add-direct-gcash-pay.sql (the function bodies
-- copied here), add-remote-admin-pay.sql (pay_target, which both call),
-- add-pay-hr-switch.sql. Re-running add-unpaid-leave-pay.sql puts the old
-- payslip functions back: run add-direct-gcash-pay.sql and then this file
-- again after it.
--
-- Old rows outside the amount range (run before or after; expect none):
--   SELECT id, helper_id, amount, status, settled_in_payslip_id FROM public.vales
--    WHERE NOT (amount > 0 AND amount <= 100000);
--
-- UNDO: DROP TRIGGER vales_zz_guard_api_write ON public.vales;
--       ALTER TABLE public.vales DROP CONSTRAINT vales_amount_range;
--       and re-run add-unpaid-leave-pay.sql then add-direct-gcash-pay.sql for
--       the two functions.
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/vale-integrity.test.mjs.

BEGIN;

-- --------------------------------------------------------------------------
-- 1. The amount.
-- --------------------------------------------------------------------------
DO $$
DECLARE
    v_bad BIGINT;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.vales'::regclass AND conname = 'vales_amount_range'
    ) THEN
        ALTER TABLE public.vales
            ADD CONSTRAINT vales_amount_range CHECK (amount > 0 AND amount <= 100000) NOT VALID;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.vales'::regclass AND conname = 'vales_amount_range'
          AND NOT convalidated
    ) THEN
        SELECT count(*) INTO v_bad FROM public.vales WHERE NOT (amount > 0 AND amount <= 100000);
        IF v_bad = 0 THEN
            ALTER TABLE public.vales VALIDATE CONSTRAINT vales_amount_range;
        ELSE
            RAISE NOTICE 'vales_amount_range stays NOT VALID: % existing vale(s) are not above 0 and at most 100000. New and changed rows are checked; fix those rows and run this file again to validate it.', v_bad;
        END IF;
    END IF;
END;
$$;

-- --------------------------------------------------------------------------
-- 2. What an API caller may write.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vales_guard_api_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_decision TEXT[] := ARRAY['status', 'approved_by'];
BEGIN
    IF current_user <> 'authenticated' THEN
        IF TG_OP = 'DELETE' THEN
            RETURN OLD;
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.status IS DISTINCT FROM 'pending'
           OR NEW.approved_by IS NOT NULL
           OR NEW.settled_in_payslip_id IS NOT NULL THEN
            RAISE EXCEPTION 'A new vale must be a pending request'
                USING ERRCODE = '42501', HINT = 'vale_locked';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF OLD.status = 'approved' OR OLD.settled_in_payslip_id IS NOT NULL THEN
            RAISE EXCEPTION 'An approved or deducted vale can''t be deleted'
                USING ERRCODE = '42501', HINT = 'vale_locked';
        END IF;
        RETURN OLD;
    END IF;

    -- UPDATE
    IF OLD.status IS DISTINCT FROM 'pending' OR OLD.settled_in_payslip_id IS NOT NULL THEN
        RAISE EXCEPTION 'This vale was already decided and can''t be changed'
            USING ERRCODE = '42501', HINT = 'vale_locked';
    END IF;
    IF (to_jsonb(NEW) - v_decision) IS DISTINCT FROM (to_jsonb(OLD) - v_decision) THEN
        RAISE EXCEPTION 'Only a vale''s decision can be changed'
            USING ERRCODE = '42501', HINT = 'vale_locked';
    END IF;
    IF NEW.status = 'pending' THEN
        IF NEW.approved_by IS DISTINCT FROM OLD.approved_by THEN
            RAISE EXCEPTION 'Only a vale''s decision can be changed'
                USING ERRCODE = '42501', HINT = 'vale_locked';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.status NOT IN ('approved', 'declined') THEN
        RAISE EXCEPTION 'Only a vale''s decision can be changed'
            USING ERRCODE = '42501', HINT = 'vale_locked';
    END IF;
    IF NOT public.is_household_admin() THEN
        RAISE EXCEPTION 'Only a manager of her household can approve or decline a vale'
            USING ERRCODE = '42501', HINT = 'vale_locked';
    END IF;
    IF NEW.approved_by IS DISTINCT FROM OLD.approved_by
       AND NEW.approved_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'A vale''s decision is recorded under the manager who makes it'
            USING ERRCODE = '42501', HINT = 'vale_locked';
    END IF;
    NEW.approved_by := auth.uid();
    RETURN NEW;
END;
$$;

-- Sorts after pay_hr_switch, so with pay & HR off an approval gets the
-- switch's message.
DROP TRIGGER IF EXISTS vales_zz_guard_api_write ON public.vales;
CREATE TRIGGER vales_zz_guard_api_write
    BEFORE INSERT OR UPDATE OR DELETE ON public.vales
    FOR EACH ROW EXECUTE FUNCTION public.vales_guard_api_write();

-- --------------------------------------------------------------------------
-- 3. M11: a payment made outside Linara settles exactly the vales it summed.
--    add-unpaid-leave-pay.sql's definition, with add-direct-gcash-pay.sql's
--    method list; only the vale select and settle differ.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_offapp_payslip(
    p_helper_id UUID,
    p_base_pay NUMERIC,
    p_statutory_employee_share NUMERIC,
    p_method TEXT,
    p_paid_on DATE,
    p_note TEXT DEFAULT NULL,
    p_cutoff_start DATE DEFAULT NULL,
    p_kind TEXT DEFAULT 'regular'
)
RETURNS TABLE (payslip_id UUID, net_pay NUMERIC, cutoff_start DATE, cutoff_end DATE)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_variable
DECLARE
    v_household_id UUID := public.current_household_id();
    v_target RECORD;
    v_base NUMERIC := p_base_pay;
    v_statutory NUMERIC := p_statutory_employee_share;
    v_vales NUMERIC := 0;
    v_vale_ids UUID[] := '{}';
    v_final BOOLEAN;
    v_leave_days INT := 0;
    v_leave_total NUMERIC := 0;
    v_net NUMERIC;
    v_id UUID;
BEGIN
    IF p_method NOT IN ('CASH', 'BANK_TRANSFER', 'OTHER', 'PH_GCASH', 'PH_PAYMAYA') THEN
        RAISE EXCEPTION 'Unknown payment method: %', p_method;
    END IF;
    IF p_paid_on IS NULL
       OR p_paid_on > (now() AT TIME ZONE public.household_timezone(v_household_id))::date THEN
        RAISE EXCEPTION 'The payment date must be today or earlier';
    END IF;

    SELECT * INTO v_target FROM public.pay_target(p_helper_id, p_cutoff_start, p_kind) t;

    -- After pay_target's manager and household checks: the lock every leave
    -- function takes first, so no leave is approved between reading and settling.
    SELECT (hp.status = 'INACTIVE' AND hp.ended_on = v_target.cutoff_end) INTO v_final
    FROM public.helper_profiles hp
    WHERE hp.id = p_helper_id
    FOR UPDATE;

    IF p_kind = 'thirteenth_month' THEN
        v_base := v_target.thirteenth_amount;
        v_statutory := 0;
    ELSE
        -- Selected once and locked: exactly these are deducted and settled
        -- below (M11).
        SELECT COALESCE(array_agg(s.id), '{}'), COALESCE(SUM(s.amount), 0)
        INTO v_vale_ids, v_vales
        FROM (
            SELECT v.id, v.amount
            FROM public.vales v
            WHERE v.helper_id = p_helper_id
              AND v.status = 'approved'
              AND v.settled_in_payslip_id IS NULL
            FOR UPDATE
        ) s;
        SELECT d.leave_days, d.deduction INTO v_leave_days, v_leave_total
        FROM public.unpaid_leave_due(p_helper_id, v_target.cutoff_end, COALESCE(v_final, false)) d;
    END IF;

    v_net := GREATEST(0, v_base - v_statutory - v_vales - v_leave_total);

    IF v_target.reuse_payslip_id IS NULL THEN
        INSERT INTO public.payslips (
            helper_id, kind, cutoff_start, cutoff_end, base_pay, statutory_employee_share,
            vale_deductions, unpaid_leave_days, unpaid_leave_deduction, net_pay,
            payout_provider, payout_channel_code,
            payout_status, requested_by, confirmed_at,
            paid_on, manual_note, helper_ack
        )
        VALUES (
            p_helper_id, p_kind, v_target.cutoff_start, v_target.cutoff_end, v_base, v_statutory,
            v_vales, v_leave_days, v_leave_total, v_net,
            'manual', p_method,
            'succeeded', auth.uid(), timezone('utc', now()),
            p_paid_on, NULLIF(TRIM(p_note), ''), 'pending'
        )
        RETURNING id INTO v_id;
    ELSE
        v_id := v_target.reuse_payslip_id;
        UPDATE public.payslips SET
            kind = p_kind,
            base_pay = v_base,
            statutory_employee_share = v_statutory,
            vale_deductions = v_vales,
            unpaid_leave_days = v_leave_days,
            unpaid_leave_deduction = v_leave_total,
            net_pay = v_net,
            payout_provider = 'manual',
            payout_channel_code = p_method,
            payout_external_id = NULL,
            payout_status = 'succeeded',
            failure_reason = NULL,
            requested_by = auth.uid(),
            requested_at = timezone('utc', now()),
            confirmed_at = timezone('utc', now()),
            paid_on = p_paid_on,
            manual_note = NULLIF(TRIM(p_note), ''),
            helper_ack = 'pending',
            helper_ack_at = NULL,
            helper_ack_note = NULL
        WHERE id = v_id;
    END IF;

    IF p_kind = 'regular' THEN
        UPDATE public.vales v
        SET settled_in_payslip_id = v_id
        WHERE v.id = ANY (v_vale_ids);
        UPDATE public.leave_requests l
        SET settled_in_payslip_id = v_id
        WHERE l.id IN (
            SELECT u.leave_id
            FROM public.unpaid_leave_for_cutoff(p_helper_id, v_target.cutoff_end, COALESCE(v_final, false)) u
        );
    END IF;

    RETURN QUERY SELECT v_id, v_net, v_target.cutoff_start, v_target.cutoff_end;
END;
$$;

REVOKE ALL ON FUNCTION public.record_offapp_payslip(UUID, NUMERIC, NUMERIC, TEXT, DATE, TEXT, DATE, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_offapp_payslip(UUID, NUMERIC, NUMERIC, TEXT, DATE, TEXT, DATE, TEXT) TO authenticated;

-- --------------------------------------------------------------------------
-- 4. M11: a GCash / Maya payout settles exactly the vales it summed.
--    add-unpaid-leave-pay.sql's definition; only the vale select and settle
--    differ. Same result columns, so CREATE OR REPLACE keeps owner and grants.
--
--    Kept LAST in this file on purpose: src/features/pay/net-pay.test.ts
--    reads everything from this function onward and asserts it never touches
--    the ledger.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.initiate_payslip(
    p_helper_id UUID,
    p_base_pay NUMERIC,
    p_statutory_employee_share NUMERIC,
    p_channel_code TEXT,
    p_cutoff_start DATE DEFAULT NULL,
    p_kind TEXT DEFAULT 'regular'
)
RETURNS TABLE (
    payslip_id UUID,
    vale_deductions NUMERIC,
    unpaid_leave_deduction NUMERIC,
    net_pay NUMERIC,
    attempt_id UUID,
    reference_id TEXT,
    attempt_number INT,
    cutoff_start DATE,
    cutoff_end DATE
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target RECORD;
    v_cutoff_start DATE;
    v_cutoff_end DATE;
    v_final BOOLEAN;
    v_vale_total NUMERIC := 0;
    v_vale_ids UUID[] := '{}';
    v_leave_days INT := 0;
    v_leave_total NUMERIC := 0;
    v_net_pay NUMERIC;
    v_payslip_id UUID;
    v_attempt_id UUID;
    v_attempt_no INT;
    v_reference_id TEXT;
BEGIN
    IF p_channel_code NOT IN ('PH_GCASH', 'PH_PAYMAYA') THEN
        RAISE EXCEPTION 'Linara pays out by GCash or Maya only';
    END IF;

    -- Manager check, household check, which period, and the double-pay
    -- guards across both kinds of payment.
    SELECT * INTO v_target FROM public.pay_target(p_helper_id, p_cutoff_start, p_kind) t;
    v_cutoff_start := v_target.cutoff_start;
    v_cutoff_end := v_target.cutoff_end;
    v_payslip_id := v_target.reuse_payslip_id;

    -- The lock every leave function takes first (see the header).
    SELECT (hp.status = 'INACTIVE' AND hp.ended_on = v_cutoff_end) INTO v_final
    FROM public.helper_profiles hp
    WHERE hp.id = p_helper_id
    FOR UPDATE;

    IF p_kind = 'thirteenth_month' THEN
        p_base_pay := v_target.thirteenth_amount;
        p_statutory_employee_share := 0;
    ELSE
        -- Selected once and locked: exactly these are deducted and settled
        -- below (M11).
        SELECT COALESCE(array_agg(s.id), '{}'), COALESCE(SUM(s.amount), 0)
        INTO v_vale_ids, v_vale_total
        FROM (
            SELECT v.id, v.amount
            FROM public.vales v
            WHERE v.helper_id = p_helper_id
              AND v.status = 'approved'
              AND v.settled_in_payslip_id IS NULL
            FOR UPDATE
        ) s;
        SELECT d.leave_days, d.deduction INTO v_leave_days, v_leave_total
        FROM public.unpaid_leave_due(p_helper_id, v_cutoff_end, COALESCE(v_final, false)) d;
    END IF;

    v_net_pay := GREATEST(0, p_base_pay - p_statutory_employee_share - v_vale_total - v_leave_total);

    IF v_payslip_id IS NULL THEN
        BEGIN
            INSERT INTO public.payslips (
                helper_id, kind, cutoff_start, cutoff_end, base_pay, statutory_employee_share,
                vale_deductions, unpaid_leave_days, unpaid_leave_deduction, net_pay,
                payout_channel_code, requested_by
            )
            VALUES (
                p_helper_id, p_kind, v_cutoff_start, v_cutoff_end, p_base_pay, p_statutory_employee_share,
                v_vale_total, v_leave_days, v_leave_total, v_net_pay,
                p_channel_code, auth.uid()
            )
            RETURNING id INTO v_payslip_id;
        EXCEPTION WHEN unique_violation THEN
            RAISE EXCEPTION 'A payslip already exists for this cutoff'
                USING ERRCODE = 'unique_violation';
        END;
    ELSE
        UPDATE public.payslips p
        SET kind = p_kind,
            payout_provider = 'xendit',
            payout_status = 'pending_send',
            failure_reason = NULL,
            payout_external_id = NULL,
            base_pay = p_base_pay,
            statutory_employee_share = p_statutory_employee_share,
            vale_deductions = v_vale_total,
            unpaid_leave_days = v_leave_days,
            unpaid_leave_deduction = v_leave_total,
            net_pay = v_net_pay,
            payout_channel_code = p_channel_code,
            requested_by = auth.uid(),
            requested_at = timezone('utc', now()),
            confirmed_at = NULL,
            paid_on = NULL,
            manual_note = NULL,
            helper_ack = NULL,
            helper_ack_at = NULL,
            helper_ack_note = NULL
        WHERE p.id = v_payslip_id;
    END IF;

    SELECT COALESCE(MAX(a.attempt_number), 0) + 1 INTO v_attempt_no
    FROM public.payout_attempts a
    WHERE a.payslip_id = v_payslip_id;

    v_reference_id := gen_random_uuid()::text;

    INSERT INTO public.payout_attempts (
        payslip_id, attempt_number, reference_id, status,
        amount_sent, channel_code, requested_by
    )
    VALUES (
        v_payslip_id, v_attempt_no, v_reference_id, 'sending',
        v_net_pay, p_channel_code, auth.uid()
    )
    RETURNING id INTO v_attempt_id;

    IF p_kind = 'regular' THEN
        UPDATE public.vales v
        SET settled_in_payslip_id = v_payslip_id
        WHERE v.id = ANY (v_vale_ids);
        UPDATE public.leave_requests l
        SET settled_in_payslip_id = v_payslip_id
        WHERE l.id IN (
            SELECT u.leave_id
            FROM public.unpaid_leave_for_cutoff(p_helper_id, v_cutoff_end, COALESCE(v_final, false)) u
        );
    END IF;

    RETURN QUERY SELECT v_payslip_id, v_vale_total, v_leave_total, v_net_pay,
                        v_attempt_id, v_reference_id, v_attempt_no,
                        v_cutoff_start, v_cutoff_end;
END;
$$;

REVOKE ALL ON FUNCTION public.initiate_payslip(UUID, NUMERIC, NUMERIC, TEXT, DATE, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.initiate_payslip(UUID, NUMERIC, NUMERIC, TEXT, DATE, TEXT)
    TO authenticated;

COMMIT;
