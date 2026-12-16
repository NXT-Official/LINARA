-- Customer-facing wording in the database's own messages (plan step 2,
-- documentation/specs/2026-12-02-business-side-and-console-changes-plan.md).
--
-- Customers now read "Pro" for the plan once called Normal, "member" for a
-- kasambahay, and "remote manager" for a remote admin. Nine functions still
-- raised the old words in messages a manager or member can see. This file
-- re-creates each one with ONLY those message texts changed:
--
--   function                       started from (its latest definition)
--   billing_create_payment         add-billing-plan-changes.sql
--   billing_assert_room            add-billing-idempotency.sql
--   billing_assert_active          add-billing-pause.sql
--   billing_save_selection         add-billing-pause.sql
--   billing_guard_managers         add-billing.sql (trigger function)
--   billing_guard_manager_invites  add-billing.sql (trigger function)
--   create_manager_invite          add-household-managers.sql
--   households_remote_admin_guard  add-household-managers.sql (trigger function)
--   cancel_rest_off_request        add-rest-off-validation.sql
--
-- WHAT CHANGES (messages only)
--   * "Add-ons are for paid monthly or yearly plans: Normal and Premium."
--     -> "Add-ons are for paid monthly or yearly plans." (no plan names: the
--     function has no list of paid plans to read them from).
--   * "Only a household's main manager pays for its plan." (was "primary
--     manager"; owner's choice of "main manager", 2026-12-02). The role key
--     'primary_manager' stays.
--   * Limit messages: "The Pro plan allows 1 member, and you have 1." /
--     "... allows 3 members ..." / "The Free plan doesn't include members."
--     The plan name is now the CURRENT published version's name for the
--     subscriber's plan id (billing_current_version), falling back to the
--     subscriber's own version when the plan has none. Before, it printed the
--     name of the version the subscriber is on, so everyone still on Normal
--     v1 would read "The Normal plan ..." after the console published Pro as
--     v2. This is the one change that isn't a string: which version's name is
--     read. Limits, counts and the decision to refuse are untouched.
--   * "This member is paused on the plan, ..." (was "This kasambahay ...").
--   * "Pick up to 1 member." / "Pick up to 3 members." (was "Pick up to %
--     kasambahay."), and "Pick members from the households that stay active."
--   * "Remote manager isn't on this household's plan." (the feature name the
--     two manager guards pass to billing_assert_feature).
--   * "Invite a co-manager or a remote manager".
--   * "A remote manager can change the grocery budget, not the household's
--     other settings".
--   * "Forbidden: only the member who asked, or a manager, can cancel this".
--
-- WHAT DOES NOT CHANGE
--   Every signature, return type, SECURITY DEFINER, search_path, volatility
--   and line of logic is the source file's, byte for byte apart from the
--   strings above and the plan-name lookup in billing_assert_room
--   (supabase/tests/fix-billing-wording.test.mjs compares each body against
--   its source with only these replacements applied).
--   Identifiers stay: the limit and add-on keys 'kasambahay' and
--   'extra_kasambahay', the plan id 'normal', the feature key and role
--   'remote_admin', the column billing_active_selection.kasambahay and the
--   parameter p_kasambahay. CREATE OR REPLACE keeps each function's owner and
--   grants, so no GRANT or REVOKE is repeated here (the test checks the ACLs
--   are the same before and after). No table, row, trigger or policy changes.
--
-- BACKWARD COMPATIBLE
--   Neither app matches on these texts (checked: LINARA/src, LINARA_MOBILE);
--   they only show them, except the web's my_billing fallback, which matches
--   /(primary|main) manager/ on billing_require_owner's message (not changed
--   here). A web or Android build already installed keeps working and simply
--   shows the new words. Plan names in limit messages come from the current
--   published version, which the Business Console renames (plan step 1).
--   Not changed here: billing_create_payment's payment description still
--   uses the paid-for version's name ("Normal add-ons" for a v1 subscriber).
--
-- DEPENDS ON (run after): add-billing.sql, add-billing-idempotency.sql,
-- add-billing-plan-changes.sql, add-billing-pause.sql,
-- add-billing-renewal-and-trials.sql, staff-pay-hr-linara-team.sql,
-- add-household-managers.sql and add-rest-off-validation.sql. Any later file
-- that re-creates one of these functions must start from this file's text.
--
-- Apply by hand in the Supabase SQL editor. Safe to run twice. Tested in
-- PGlite: supabase/tests/fix-billing-wording.test.mjs.

BEGIN;

-- billing_create_payment, from add-billing-plan-changes.sql (its latest definition).
CREATE OR REPLACE FUNCTION public.billing_create_payment(
    p_manager UUID, p_kind TEXT, p_plan_id TEXT, p_cycle TEXT, p_addons JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_sub JSONB;
    v_lines JSONB := public.billing_clean_addons(p_addons);
    v_quote JSONB;
    v_version UUID;
    v_cycle TEXT;
    v_amount BIGINT;
    v_priced TIMESTAMPTZ;
    v_keeps BOOLEAN := false;
    v_key TEXT;
    v_open public.billing_payments%ROWTYPE;
    v_row public.billing_payments%ROWTYPE;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.household_managers hm
                    WHERE hm.user_id = p_manager AND hm.role = 'primary_manager') THEN
        RAISE EXCEPTION 'Only a household''s main manager pays for its plan.';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('billing:' || p_manager::text));
    v_sub := public.billing_subscription_json(p_manager);

    IF p_kind = 'plan' THEN
        v_quote := public.billing_quote(p_manager, p_plan_id, p_cycle, v_lines);
        v_version := (v_quote ->> 'version')::uuid;
        v_cycle := v_quote ->> 'cycle';
        v_amount := (v_quote ->> 'amount')::bigint;
        v_priced := (v_quote ->> 'pricedAgainst')::timestamptz;
        v_keeps := (v_quote ->> 'keepsPeriod')::boolean;
    ELSIF p_kind = 'addons' THEN
        v_version := public.billing_sub_version(v_sub);
        v_cycle := v_sub ->> 'cycle';
        IF v_cycle = 'one_time' OR public.billing_price(v_version, v_cycle, '[]'::jsonb) = 0 THEN
            RAISE EXCEPTION 'Add-ons are for paid monthly or yearly plans.';
        END IF;
        IF v_sub ->> 'status' IN ('past_due', 'restricted') THEN
            RAISE EXCEPTION 'Pay what''s owed first, then add more.';
        END IF;
        IF v_lines = v_sub -> 'addons' THEN
            RAISE EXCEPTION 'Nothing changed.';
        END IF;
        v_amount := public.billing_price(v_version, v_cycle, v_lines)
                  - public.billing_price(v_version, v_cycle, v_sub -> 'addons');
        IF v_amount <= 0 THEN
            RAISE EXCEPTION 'Nothing to pay for this change.';
        END IF;
    ELSE
        RAISE EXCEPTION 'Unknown payment.';
    END IF;
    -- A prorated price moves every second, so its purchase is keyed by the
    -- period it was priced against instead: asking again returns the same page.
    v_key := public.billing_purchase_key(p_kind, v_version, v_cycle, v_lines,
        CASE WHEN v_priced IS NULL THEN v_amount ELSE extract(epoch FROM v_priced)::bigint END);

    -- Tidy what can't be paid any more: a page past its expiry, and a payment
    -- whose page never got made (billing-checkout stopped half way).
    UPDATE public.billing_payments
       SET status = 'expired', failure_reason = 'The payment page expired before it was paid.'
     WHERE manager_id = p_manager AND status = 'pending' AND expires_at <= now();
    UPDATE public.billing_payments
       SET status = 'failed', failure_reason = 'The payment page was never opened.'
     WHERE manager_id = p_manager AND status = 'pending' AND xendit_invoice_id IS NULL
       AND created_at < now() - public.billing_opening_grace();

    SELECT * INTO v_open FROM public.billing_payments
     WHERE manager_id = p_manager AND status = 'pending';
    IF v_open.id IS NOT NULL THEN
        IF v_open.xendit_invoice_id IS NULL THEN
            RAISE EXCEPTION 'A payment page is already being opened. Try again in a moment.';
        END IF;
        IF v_open.purchase_key = v_key THEN
            RETURN jsonb_build_object('id', v_open.id, 'amount', v_open.amount, 'kind', v_open.kind,
                                      'reuse', true, 'invoiceUrl', v_open.invoice_url);
        END IF;
        RETURN jsonb_build_object('supersede', jsonb_build_object(
            'id', v_open.id, 'invoiceId', v_open.xendit_invoice_id));
    END IF;

    INSERT INTO public.billing_payments
        (manager_id, kind, plan_version_id, cycle, addons, amount, purchase_key,
         priced_against, keeps_period)
    VALUES (p_manager, p_kind, v_version, v_cycle, v_lines, v_amount, v_key, v_priced, v_keeps)
    RETURNING * INTO v_row;
    RETURN jsonb_build_object('id', v_row.id, 'amount', v_row.amount, 'kind', v_row.kind,
        'description', (SELECT pv.name FROM public.billing_plan_versions pv WHERE pv.id = v_version)
            || CASE WHEN p_kind = 'addons' THEN ' add-ons' ELSE
               CASE v_cycle WHEN 'annual' THEN ', yearly' WHEN 'monthly' THEN ', monthly' ELSE '' END END
            || CASE WHEN v_keeps THEN ' (upgrade, rest of this period)' ELSE '' END);
END;
$$;

-- billing_assert_room, from add-billing-idempotency.sql (its latest definition).
CREATE OR REPLACE FUNCTION public.billing_assert_room(p_owner UUID, p_key TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_sub JSONB;
    v_limit JSONB;
    v_max INT;
    v_used INT;
    v_name TEXT;
    v_one TEXT := CASE p_key WHEN 'households' THEN 'household'
                             WHEN 'kasambahay' THEN 'member' ELSE 'co-manager' END;
    v_many TEXT := CASE p_key WHEN 'households' THEN 'households'
                              WHEN 'kasambahay' THEN 'members' ELSE 'co-managers' END;
BEGIN
    IF p_owner IS NULL THEN
        RETURN;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('billing:' || p_owner::text));
    v_sub := public.billing_subscription_json(p_owner);
    IF v_sub ->> 'status' = 'restricted' THEN
        RAISE EXCEPTION 'The plan''s payment is overdue, so nothing new can be added until it''s paid.'
            USING ERRCODE = 'P0001';
    END IF;
    v_limit := public.billing_limits(v_sub) -> p_key;
    IF v_limit IS NULL OR v_limit = 'null'::jsonb THEN
        RETURN;
    END IF;
    v_max := (v_limit #>> '{}')::int;
    v_used := (public.billing_usage(p_owner) ->> p_key)::int;
    IF v_used + 1 > v_max THEN
        -- The plan's name as it is sold now (its current published version),
        -- not the name the subscriber's own version was published under.
        SELECT pv.name INTO v_name FROM public.billing_plan_versions pv
         WHERE pv.id = COALESCE(public.billing_current_version(v_sub ->> 'planId'),
                                public.billing_sub_version(v_sub));
        IF v_max = 0 THEN
            RAISE EXCEPTION 'The % plan doesn''t include %.', COALESCE(v_name, 'current'), v_many
                USING ERRCODE = 'P0001';
        END IF;
        RAISE EXCEPTION 'The % plan allows % %, and you have %.',
            COALESCE(v_name, 'current'), v_max, CASE WHEN v_max = 1 THEN v_one ELSE v_many END, v_used
            USING ERRCODE = 'P0001';
    END IF;
END;
$$;

-- billing_assert_active, from add-billing-pause.sql (its latest definition).
CREATE OR REPLACE FUNCTION public.billing_assert_active(p_household UUID, p_helper UUID)
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF public.billing_household_paused(p_household) THEN
        RAISE EXCEPTION 'This household is paused on the plan, so nothing new can be added to it. Choose what stays active on Your plan, or upgrade.'
            USING ERRCODE = 'P0001';
    END IF;
    IF p_helper IS NOT NULL AND public.billing_helper_paused(p_helper) THEN
        RAISE EXCEPTION 'This member is paused on the plan, so new tasks and schedule changes for her wait. Choose who stays active on Your plan, or upgrade.'
            USING ERRCODE = 'P0001';
    END IF;
END;
$$;

-- billing_save_selection, from add-billing-pause.sql (its latest definition).
CREATE OR REPLACE FUNCTION public.billing_save_selection(p_households UUID[], p_kasambahay UUID[])
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid UUID := public.billing_require_owner();
    v_limits JSONB := public.billing_limits(public.billing_subscription_json(v_uid));
    v_households UUID[] := COALESCE(p_households, '{}');
    v_kasambahay UUID[] := COALESCE(p_kasambahay, '{}');
BEGIN
    IF cardinality(v_households) <> (SELECT count(DISTINCT x) FROM unnest(v_households) x)
       OR cardinality(v_kasambahay) <> (SELECT count(DISTINCT x) FROM unnest(v_kasambahay) x) THEN
        RAISE EXCEPTION 'Something is picked twice.';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(v_households) x
                WHERE x NOT IN (SELECT public.billing_owned_households(v_uid)))
       OR EXISTS (SELECT 1 FROM unnest(v_kasambahay) x
                   WHERE x NOT IN (SELECT hp.id FROM public.helper_profiles hp
                                    WHERE hp.household_id IN
                                          (SELECT public.billing_owned_households(v_uid)))) THEN
        RAISE EXCEPTION 'Something picked isn''t there any more. Pick again.';
    END IF;
    IF cardinality(v_households) = 0 THEN
        RAISE EXCEPTION 'Keep at least one household active.';
    END IF;
    IF v_limits -> 'households' <> 'null'::jsonb
       AND cardinality(v_households) > (v_limits ->> 'households')::int THEN
        RAISE EXCEPTION 'Pick up to % households.', v_limits ->> 'households';
    END IF;
    IF v_limits -> 'kasambahay' <> 'null'::jsonb
       AND cardinality(v_kasambahay) > (v_limits ->> 'kasambahay')::int THEN
        RAISE EXCEPTION 'Pick up to % %.', v_limits ->> 'kasambahay',
            CASE WHEN (v_limits ->> 'kasambahay')::int = 1 THEN 'member' ELSE 'members' END;
    END IF;
    IF v_limits -> 'households' <> 'null'::jsonb AND EXISTS (
        SELECT 1 FROM public.helper_profiles hp
         WHERE hp.id = ANY (v_kasambahay) AND NOT (hp.household_id = ANY (v_households))) THEN
        RAISE EXCEPTION 'Pick members from the households that stay active.';
    END IF;
    INSERT INTO public.billing_active_selection (manager_id, households, kasambahay, updated_at)
    VALUES (v_uid, v_households, v_kasambahay, now())
    ON CONFLICT (manager_id) DO UPDATE SET households = EXCLUDED.households,
        kasambahay = EXCLUDED.kasambahay, updated_at = now();
END;
$$;

-- billing_guard_managers, from add-billing.sql (its latest definition).
CREATE OR REPLACE FUNCTION public.billing_guard_managers()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.role = OLD.role THEN
        RETURN NEW;
    END IF;
    IF NEW.role = 'primary_manager' THEN
        PERFORM public.billing_assert_room(NEW.user_id, 'households');
    ELSE
        IF NEW.role = 'remote_admin' THEN
            PERFORM public.billing_assert_feature(NEW.household_id, 'remote_admin', 'Remote manager');
        END IF;
        -- A co-manager made a remote admin (or back) already has a place.
        IF TG_OP = 'INSERT' OR OLD.role = 'primary_manager' THEN
            -- Claiming an invite (claim_manager_invite adds the member, then
            -- closes the invite): the open invite already holds the place.
            IF NOT EXISTS (SELECT 1 FROM public.manager_invites mi
                            WHERE mi.household_id = NEW.household_id AND mi.role = NEW.role
                              AND mi.claimed_at IS NULL AND mi.revoked_at IS NULL
                              AND mi.expires_at > now()) THEN
                PERFORM public.billing_assert_room(
                    public.billing_household_owner(NEW.household_id), 'co_managers');
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

-- billing_guard_manager_invites, from add-billing.sql (its latest definition).
CREATE OR REPLACE FUNCTION public.billing_guard_manager_invites()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NEW.role = 'remote_admin' THEN
        PERFORM public.billing_assert_feature(NEW.household_id, 'remote_admin', 'Remote manager');
    END IF;
    PERFORM public.billing_assert_room(public.billing_household_owner(NEW.household_id), 'co_managers');
    RETURN NEW;
END;
$$;

-- create_manager_invite, from add-household-managers.sql (its latest definition).
CREATE OR REPLACE FUNCTION public.create_manager_invite(p_role TEXT)
RETURNS TABLE (id UUID, code TEXT, role TEXT, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_household UUID := public.require_primary_manager();
    v_row public.manager_invites%ROWTYPE;
BEGIN
    IF p_role NOT IN ('co_manager', 'remote_admin') THEN
        RAISE EXCEPTION 'Invite a co-manager or a remote manager';
    END IF;
    LOOP
        BEGIN
            INSERT INTO public.manager_invites (household_id, code, role, created_by)
            VALUES (v_household, public.new_manager_invite_code(), p_role, auth.uid())
            RETURNING * INTO v_row;
            EXIT;
        EXCEPTION WHEN unique_violation THEN
            -- That code is taken; draw another.
        END;
    END LOOP;
    RETURN QUERY SELECT v_row.id, v_row.code, v_row.role, v_row.expires_at;
END;
$$;

-- households_remote_admin_guard, from add-household-managers.sql (its latest definition).
CREATE OR REPLACE FUNCTION public.households_remote_admin_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF public.is_remote_admin()
       AND (to_jsonb(NEW) - 'petty_cash_budget') IS DISTINCT FROM (to_jsonb(OLD) - 'petty_cash_budget') THEN
        RAISE EXCEPTION 'A remote manager can change the grocery budget, not the household''s other settings';
    END IF;
    RETURN NEW;
END;
$$;

-- cancel_rest_off_request, from add-rest-off-validation.sql (its latest definition).
CREATE OR REPLACE FUNCTION public.cancel_rest_off_request(p_request_id UUID)
RETURNS TABLE (request_id UUID, resulting_status TEXT, balance_after INT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_household_id UUID := public.current_household_id();
    v_user_type TEXT;
    v_helper_id UUID;
    v_status TEXT;
    v_owner_user_id UUID;
BEGIN
    IF v_household_id IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT user_type INTO v_user_type FROM public.user_profiles WHERE id = auth.uid();

    -- Lock the request itself: two taps on a slow connection must not both
    -- transition it, and the status check below has to hold until the UPDATE.
    SELECT r.helper_id, r.status, hp.user_id
      INTO v_helper_id, v_status, v_owner_user_id
    FROM public.rest_off_requests r
    JOIN public.helper_profiles hp ON hp.id = r.helper_id
    WHERE r.id = p_request_id
      AND hp.household_id = v_household_id
    FOR UPDATE OF r;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Rest-off request not found';
    END IF;

    IF v_user_type NOT IN ('primary_manager', 'co_manager')
       AND (v_owner_user_id IS NULL OR v_owner_user_id <> auth.uid()) THEN
        RAISE EXCEPTION 'Forbidden: only the member who asked, or a manager, can cancel this';
    END IF;

    IF v_status <> 'pending' THEN
        RAISE EXCEPTION 'That request was already %', v_status;
    END IF;

    UPDATE public.rest_off_requests r
    SET status = 'cancelled',
        decided_at = timezone('utc', now())
    WHERE r.id = p_request_id;

    -- Cancelling a PENDING request cannot change the balance -- pending minutes
    -- were never debited (rest_owed_balance_minutes subtracts approved rows
    -- only). Returned anyway so the caller can refresh from one place.
    RETURN QUERY SELECT p_request_id, 'cancelled'::TEXT,
                        public.rest_owed_balance_minutes(v_helper_id);
END;
$$;

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file). Wording only, so there is
-- no data to restore: re-run each function's CREATE OR REPLACE block,
-- unchanged, from the file it started from, in one transaction:
--
-- BEGIN;
--   -- public.billing_create_payment(uuid, text, text, text, jsonb)
--   --     the block in add-billing-plan-changes.sql
--   -- public.billing_assert_room(uuid, text)
--   --     the block in add-billing-idempotency.sql
--   -- public.billing_assert_active(uuid, uuid) and
--   -- public.billing_save_selection(uuid[], uuid[])
--   --     the blocks in add-billing-pause.sql
--   -- public.billing_guard_managers() and public.billing_guard_manager_invites()
--   --     the blocks in add-billing.sql (just the two functions, not their
--   --     DROP/CREATE TRIGGER lines, which this file never touched)
--   -- public.create_manager_invite(text) and public.households_remote_admin_guard()
--   --     the blocks in add-household-managers.sql (functions only)
--   -- public.cancel_rest_off_request(uuid)
--   --     the block in add-rest-off-validation.sql (function only)
-- COMMIT;
--
-- Each block is one CREATE OR REPLACE FUNCTION statement and keeps the
-- function's grants, so nothing else needs re-running.
-- --------------------------------------------------------------------------
