-- Three subscription loopholes from the 2026-12-03 app audit
-- (documentation/audits/2026-12-03-app-audit.md, findings M1, M2 and M5).
--
-- M1. LATE PAYERS COULD DODGE "A LATE PAYMENT KEEPS THE RENEWAL DATE"
--   Owner's decision, 2026-10-30 (add-billing-renewal-and-trials.sql): a plan
--   paid while past due or restricted runs from the old renewal date. But
--   past due or restricted, Move to Free (billing_change_to_free) wrote a Free
--   row with no period end, and the next purchase (billing_next_period) then
--   started today: pay 7 days late every month, press Move to Free first, and
--   each payment bought about 37 days.
--   NOW
--   * billing_change_to_free, when the plan is past due or restricted,
--     remembers the renewal date that was missed and the plan's cycle
--     (billing_subscriptions.lapsed_period_end, lapsed_cycle).
--   * billing_subscription_json shows it as lapsedPeriodEnd while it counts:
--     on Free, until one whole cycle of the lapsed plan has passed since that
--     date (a month for monthly, a year for yearly). That is the point where
--     add-billing-renewal-and-trials.sql's "whole cycles" loop stops charging
--     for the time since the renewal date and starts moving on by whole
--     cycles, so it is the horizon the loop already implies.
--   * billing_next_period treats a Free household with lapsedPeriodEnd exactly
--     as a past-due or restricted one with that period end: the same loop,
--     stepping by the cycle being bought. So moving to Free and buying again
--     gives the same dates as paying late without the detour.
--   * Kept only on a Free row: a trigger clears it whenever the subscription
--     is put on any other plan (a payment applied, a trial, a complimentary
--     change from the Business Console). After the horizon it is ignored and
--     cleared by the next paid plan.
--   UNCHANGED: a paid plan cancelled at period end and bought again later
--   starts when it is paid (it never passes through billing_change_to_free
--   while late); Free households that never paid start when they pay; a trial
--   that ended unpaid is Free with no grace and starts when paid; moving to
--   Free during a running trial remembers nothing. What a late payment is
--   charged (M7, a separate product decision) is not touched.
--
-- M2. TRIALS (AND PAYMENTS) WHILE PAYMENTS ARE CLOSED
--   Only the web server functions checked BILLING_CHECKOUT
--   (src/features/plan/plan.actions.ts). billing_start_trial is executable by
--   any signed-in main manager through the API, and the billing-checkout Edge
--   Function accepts any signed-in user's token and calls
--   billing_create_payment with the service key; with Xendit in test mode a
--   test invoice can be "paid" from Xendit's simulator, which applies a real
--   paid plan for nothing.
--   NOW
--   * A database switch, app_switches 'billing_checkout', added OFF (the
--     add-pay-hr-switch.sql pattern: readable by signed-in users, written only
--     from the SQL editor or the Business Console's Global switches; a missing
--     row counts as off). billing_checkout_open() reads it.
--   * billing_start_trial refuses while it is off, and billing_trial_available
--     (my_billing's trialAvailable) answers false.
--   * billing_create_payment refuses while it is off, so billing-checkout
--     opens no Xendit page (it relays the message with a 400, P0001).
--   * The refusal is the web's own text when payments are closed
--     (plan.paymentsNotOpen): "Paid plans and add-ons aren't available yet.
--     Your household keeps its current plan for now."
--   NOT GATED: billing_apply_invoice / billing_apply_invoice_core (a page
--   opened while it was on and paid later still applies: the money was
--   taken), cancel, resume, Move to Free, removing add-ons, choosing what
--   stays active, and the Business Console's complimentary plan change
--   (staff_billing_set_plan in LINARA_ADMIN/supabase/018-billing.sql, server
--   key only). The console has no function that starts a trial: support
--   "grants" a plan with staff_billing_set_plan, which never calls
--   billing_start_trial or billing_create_payment, so the switch can't block
--   it.
--   LAUNCH NOW NEEDS BOTH: BILLING_CHECKOUT=on in Vercel (the web shows and
--   allows buying) AND
--     UPDATE public.app_switches SET enabled = true, updated_at = now()
--      WHERE key = 'billing_checkout';
--   (or the console's Global switches). With only the Vercel variable on, a
--   purchase or trial is refused with the message above.
--
-- M5. THE OVER-LIMIT PAUSE DID NOT STOP TASKS
--   billing_guard_tasks (add-billing-pause.sql) skipped the pause check for
--   any new task whose routine_id was set and differed from its id, so that a
--   repeating task already set up keeps coming in a paused household. But
--   routine_id is free text with no foreign key (add-repeating-tasks.sql):
--   any made-up value skipped the check.
--   NOW the skip is only for a genuine next occurrence, i.e. what
--   spawn_routine_tasks_for (add-repeating-tasks.sql) itself would make:
--   * routine_id names a series that exists in the SAME household (tickets
--     with that routine_id, other than the new row);
--   * the series' newest task (by its day, then time, as the spawn reads it)
--     still repeats (recurrence not empty) and is not a pending suggestion;
--   * the new task is for a later day than that newest task;
--   * its helper is nobody (Unassigned) or the series' usual helper: the one
--     on its newest task that has one. Occurrences are reassigned (the spawn
--     takes the helper from the newest task, so editing today's task hands
--     the days after it to someone else, and a day falls Unassigned when she
--     is away), so the series' FIRST row's helper is not the test.
--   The series' first row is not required to exist: deleting the first day's
--   task does not stop a series (the spawn reads its newest task only), so
--   requiring it would stop real routines in a paused household. There is no
--   record of when a household became paused (it is worked out from the
--   limits and the selection each time), so "set up before the pause" can't
--   be checked; a series can only be started by an insert or update that this
--   guard checks, which is the same thing in practice.
--   Everything else goes through billing_assert_active, as any new task.
--   ALSO: an UPDATE that makes an existing task the newest of a repeating
--   series where it wasn't (routine_id changed, or recurrence set on a task
--   in a series that had stopped repeating) is checked like a new routine.
--   Before, setting routine_id = id and recurrence = '{daily}' on any task
--   through the API started a routine in a paused household. The apps never
--   change routine_id; changing the days of a repeating task, or stopping it,
--   is not checked.
--   UNCHANGED: a task handed to someone (helper_id) is checked as before; a
--   new task in an active household, and every occurrence the spawn makes in
--   a paused one, go in as before.
--
-- FUNCTIONS RE-CREATED here, each from its LATEST definition:
--   billing_subscription_json    add-billing-renewal-and-trials.sql (+ lapsedPeriodEnd)
--   billing_next_period          add-billing-renewal-and-trials.sql (+ lapse)
--   billing_trial_available      add-billing-renewal-and-trials.sql (+ switch)
--   billing_start_trial          add-billing-renewal-and-trials.sql (+ switch)
--   billing_change_to_free       add-billing-plan-changes.sql       (+ remembers the lapse)
--   billing_create_payment       fix-billing-wording.sql            (+ switch)
--   billing_guard_tasks          add-billing-pause.sql              (narrowed skip, update case)
-- NEW: billing_subscriptions.lapsed_period_end and .lapsed_cycle, the trigger
--   billing_subscriptions_lapse, billing_checkout_open(), the
--   'billing_checkout' switch row, and the tickets trigger now also fires on
--   UPDATE OF routine_id, recurrence.
-- CREATE OR REPLACE keeps each re-created function's owner and grants.
--
-- BACKWARD COMPATIBLE
--   The subscription json gains one key (lapsedPeriodEnd, null for everyone
--   but a lapsed household on Free); the web shows the dates such a purchase
--   pays for (src/features/plan); older web builds and the Android app ignore
--   the key. Nothing in either app sends routine_id on an update. The new
--   message is the web's existing catalog text, which the web passes through
--   as it is.
--
-- DEPENDS ON (run after): add-billing.sql, add-billing-idempotency.sql,
-- add-billing-plan-changes.sql, add-billing-pause.sql,
-- add-billing-renewal-and-trials.sql, fix-billing-wording.sql (REQUIRED: the
-- file refuses to run without it, as billing_create_payment is re-created
-- from its text), add-pay-hr-switch.sql (app_switches) and
-- add-repeating-tasks.sql (tickets.occurrence_date). Any later file that
-- re-creates one of the functions above must start from this file's text.
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/billing-loopholes.test.mjs.

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.billing_trials') IS NULL THEN
        RAISE EXCEPTION 'billing_trials is missing: run add-billing-renewal-and-trials.sql first';
    END IF;
    IF to_regclass('public.app_switches') IS NULL THEN
        RAISE EXCEPTION 'app_switches is missing: run add-pay-hr-switch.sql first';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = 'billing_create_payment'
           AND p.prosrc LIKE '%main manager pays for its plan%'
    ) THEN
        RAISE EXCEPTION 'billing_create_payment is not fix-billing-wording.sql''s: run fix-billing-wording.sql first';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'occurrence_date'
    ) THEN
        RAISE EXCEPTION 'tickets.occurrence_date is missing: run add-repeating-tasks.sql first';
    END IF;
    IF to_regprocedure('public.billing_guard_tasks()') IS NULL THEN
        RAISE EXCEPTION 'billing_guard_tasks is missing: run add-billing-pause.sql first';
    END IF;
END;
$$;

-- --------------------------------------------------------------------------
-- M2. The switch.
-- --------------------------------------------------------------------------
INSERT INTO public.app_switches (key, enabled, note)
VALUES ('billing_checkout', false,
        'Paid plans, add-ons and free trials. Turn on together with BILLING_CHECKOUT=on in Vercel when Xendit is live.')
ON CONFLICT (key) DO NOTHING;

-- A missing row counts as off: deleting it can't open payments.
CREATE OR REPLACE FUNCTION public.billing_checkout_open()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT COALESCE((SELECT enabled FROM public.app_switches WHERE key = 'billing_checkout'), false)
$$;

-- --------------------------------------------------------------------------
-- M1. The renewal date a household lapsed on, kept while it's on Free.
-- --------------------------------------------------------------------------
ALTER TABLE public.billing_subscriptions ADD COLUMN IF NOT EXISTS lapsed_period_end TIMESTAMPTZ;
ALTER TABLE public.billing_subscriptions ADD COLUMN IF NOT EXISTS lapsed_cycle TEXT
    CHECK (lapsed_cycle IN ('monthly', 'annual'));

-- Only a Free row keeps it, and only whole (both set). Any other plan put on
-- the subscription, by any path, clears it.
CREATE OR REPLACE FUNCTION public.billing_subscriptions_lapse()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NEW.lapsed_period_end IS NULL OR NEW.lapsed_cycle IS NULL
       OR NOT EXISTS (SELECT 1 FROM public.billing_plan_versions pv
                       WHERE pv.id = NEW.plan_version_id AND pv.plan_id = 'free') THEN
        NEW.lapsed_period_end := NULL;
        NEW.lapsed_cycle := NULL;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS billing_subscriptions_lapse ON public.billing_subscriptions;
CREATE TRIGGER billing_subscriptions_lapse BEFORE INSERT OR UPDATE ON public.billing_subscriptions
    FOR EACH ROW EXECUTE FUNCTION public.billing_subscriptions_lapse();

-- billing_subscription_json, from add-billing-renewal-and-trials.sql (its
-- latest definition), plus lapsedPeriodEnd: the renewal date a household on
-- Free lapsed on, while it still counts (one cycle of the lapsed plan).
CREATE OR REPLACE FUNCTION public.billing_subscription_json(p_manager UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    s public.billing_subscriptions%ROWTYPE;
    v public.billing_plan_versions%ROWTYPE;
    v_status TEXT;
BEGIN
    SELECT * INTO s FROM public.billing_subscriptions WHERE manager_id = p_manager;
    IF s.manager_id IS NOT NULL THEN
        SELECT * INTO v FROM public.billing_plan_versions WHERE id = s.plan_version_id;
    END IF;
    IF s.manager_id IS NULL
       OR ((s.cancel_at_period_end OR s.status = 'trialing')
           AND s.current_period_end IS NOT NULL AND s.current_period_end <= now()) THEN
        SELECT * INTO v FROM public.billing_plan_versions
         WHERE id = public.billing_current_version('free');
        RETURN jsonb_build_object(
            'planId', COALESCE(v.plan_id, 'free'), 'planVersion', COALESCE(v.version, 1),
            'cycle', 'monthly', 'addons', '[]'::jsonb, 'status', 'active',
            'cancelAtPeriodEnd', false, 'periodStart', NULL, 'periodEnd', NULL,
            'lapsedPeriodEnd', NULL);
    END IF;
    v_status := CASE
        WHEN s.current_period_end IS NULL OR now() < s.current_period_end THEN s.status
        WHEN now() < s.current_period_end + interval '7 days' THEN 'past_due'
        ELSE 'restricted' END;
    RETURN jsonb_build_object(
        'planId', v.plan_id, 'planVersion', v.version, 'cycle', s.cycle, 'addons', s.addons,
        'status', v_status, 'cancelAtPeriodEnd', s.cancel_at_period_end,
        'periodStart', to_jsonb(s.current_period_start),
        'periodEnd', to_jsonb(s.current_period_end),
        'lapsedPeriodEnd', CASE
            WHEN v.plan_id = 'free' AND s.lapsed_period_end IS NOT NULL
                 AND now() < s.lapsed_period_end + make_interval(
                     months => CASE s.lapsed_cycle WHEN 'annual' THEN 12 ELSE 1 END)
            THEN to_jsonb(s.lapsed_period_end) END);
END;
$$;

-- billing_next_period, from add-billing-renewal-and-trials.sql (its latest
-- definition). A household that moved to Free while late (lapsedPeriodEnd)
-- is treated as late, from the renewal date it missed.
CREATE OR REPLACE FUNCTION public.billing_next_period(p_manager UUID, p_months INT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_sub JSONB := public.billing_subscription_json(p_manager);
    v_end TIMESTAMPTZ := (v_sub ->> 'periodEnd')::timestamptz;
    v_start TIMESTAMPTZ := now();
    v_k INT := 0;
BEGIN
    IF p_months IS NULL THEN
        RETURN jsonb_build_object('start', now(), 'end', NULL);
    END IF;
    IF v_sub ->> 'status' = 'trialing' AND v_end > now() THEN
        RETURN jsonb_build_object('start', now(),
                                  'end', v_end + make_interval(months => p_months));
    END IF;
    -- Moved to Free while late: the same as paying late (billing_change_to_free).
    IF v_sub ->> 'planId' = 'free' AND v_sub ->> 'lapsedPeriodEnd' IS NOT NULL THEN
        v_end := (v_sub ->> 'lapsedPeriodEnd')::timestamptz;
    ELSIF NOT (v_sub ->> 'status' IN ('past_due', 'restricted') AND v_end IS NOT NULL) THEN
        RETURN jsonb_build_object('start', now(), 'end', now() + make_interval(months => p_months));
    END IF;
    -- Whole cycles from the old renewal date, until the period covers today.
    WHILE v_end + make_interval(months => p_months * (v_k + 1)) <= now() LOOP
        v_k := v_k + 1;
    END LOOP;
    v_start := v_end + make_interval(months => p_months * v_k);
    RETURN jsonb_build_object('start', v_start,
        'end', v_end + make_interval(months => p_months * (v_k + 1)));
END;
$$;

-- billing_change_to_free, from add-billing-plan-changes.sql (its latest
-- definition). Past due or restricted, the renewal date missed and the cycle
-- are kept on the Free row (billing_next_period reads them).
CREATE OR REPLACE FUNCTION public.billing_change_to_free()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid UUID := public.billing_require_owner();
    v_free UUID := public.billing_current_version('free');
    v_sub JSONB;
    v_lapsed TIMESTAMPTZ;
    v_lapsed_cycle TEXT;
BEGIN
    IF v_free IS NULL THEN
        RAISE EXCEPTION 'That plan isn''t offered.';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('billing:' || v_uid::text));
    v_sub := public.billing_subscription_json(v_uid);
    IF v_sub ->> 'planId' = 'free' THEN
        RAISE EXCEPTION 'That''s the plan you already have.';
    END IF;
    IF public.billing_period_running(v_sub) THEN
        RAISE EXCEPTION 'To move to Free, cancel your plan. You keep it until %, then you''re on Free.',
            public.billing_date_text((v_sub ->> 'periodEnd')::timestamptz);
    END IF;
    IF v_sub ->> 'status' IN ('past_due', 'restricted')
       AND v_sub ->> 'cycle' IN ('monthly', 'annual') THEN
        v_lapsed := (v_sub ->> 'periodEnd')::timestamptz;
        v_lapsed_cycle := v_sub ->> 'cycle';
    END IF;
    INSERT INTO public.billing_subscriptions AS s
        (manager_id, plan_version_id, cycle, addons, status, current_period_start,
         current_period_end, cancel_at_period_end, updated_at, lapsed_period_end, lapsed_cycle)
    VALUES (v_uid, v_free, 'monthly', '[]'::jsonb, 'active', now(), NULL, false, now(),
            v_lapsed, v_lapsed_cycle)
    ON CONFLICT (manager_id) DO UPDATE SET
        plan_version_id = v_free, cycle = 'monthly', addons = '[]'::jsonb, status = 'active',
        current_period_start = now(), current_period_end = NULL, cancel_at_period_end = false,
        updated_at = now(), lapsed_period_end = v_lapsed, lapsed_cycle = v_lapsed_cycle;
    DELETE FROM public.billing_active_selection WHERE manager_id = v_uid;
    RETURN public.billing_subscription_json(v_uid);
END;
$$;

-- --------------------------------------------------------------------------
-- M2. Trials and payments honour the switch.
-- --------------------------------------------------------------------------

-- billing_trial_available, from add-billing-renewal-and-trials.sql (its
-- latest definition): never while payments are closed.
CREATE OR REPLACE FUNCTION public.billing_trial_available(p_manager UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.billing_checkout_open()
       AND NOT EXISTS (SELECT 1 FROM public.billing_trials t WHERE t.manager_id = p_manager)
       AND NOT EXISTS (SELECT 1 FROM public.billing_payments bp
                        WHERE bp.manager_id = p_manager AND bp.status IN ('paid', 'review'))
       AND public.billing_subscription_json(p_manager) ->> 'planId' = 'free'
$$;

-- billing_start_trial, from add-billing-renewal-and-trials.sql (its latest
-- definition): refused while payments are closed.
CREATE OR REPLACE FUNCTION public.billing_start_trial(p_plan_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_uid UUID := public.billing_require_owner();
    v_version UUID;
    v public.billing_plan_versions%ROWTYPE;
    v_end TIMESTAMPTZ;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('billing:' || v_uid::text));
    IF NOT public.billing_checkout_open() THEN
        RAISE EXCEPTION 'Paid plans and add-ons aren''t available yet. Your household keeps its current plan for now.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.billing_plans p
                    WHERE p.id = p_plan_id AND p.status = 'published') THEN
        RAISE EXCEPTION 'That plan isn''t offered.';
    END IF;
    v_version := public.billing_current_version(p_plan_id);
    SELECT * INTO v FROM public.billing_plan_versions WHERE id = v_version;
    IF v.id IS NULL OR v.trial_days = 0
       OR COALESCE(NULLIF(v.price_monthly, 0), NULLIF(v.price_annual, 0)) IS NULL THEN
        RAISE EXCEPTION 'That plan doesn''t have a free trial.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.billing_trials t WHERE t.manager_id = v_uid) THEN
        RAISE EXCEPTION 'You''ve already had a free trial.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.billing_payments bp
                WHERE bp.manager_id = v_uid AND bp.status IN ('paid', 'review')) THEN
        RAISE EXCEPTION 'Free trials are for a first plan.';
    END IF;
    IF public.billing_subscription_json(v_uid) ->> 'planId' <> 'free' THEN
        RAISE EXCEPTION 'A free trial starts from Free.';
    END IF;
    v_end := now() + make_interval(days => v.trial_days);
    INSERT INTO public.billing_subscriptions AS s
        (manager_id, plan_version_id, cycle, addons, status, current_period_start,
         current_period_end, cancel_at_period_end, updated_at)
    VALUES (v_uid, v_version, CASE WHEN COALESCE(v.price_monthly, 0) > 0 THEN 'monthly' ELSE 'annual' END,
            '[]'::jsonb, 'trialing', now(), v_end, false, now())
    ON CONFLICT (manager_id) DO UPDATE SET
        plan_version_id = EXCLUDED.plan_version_id, cycle = EXCLUDED.cycle, addons = '[]'::jsonb,
        status = 'trialing', current_period_start = now(), current_period_end = v_end,
        cancel_at_period_end = false, updated_at = now();
    INSERT INTO public.billing_trials (manager_id, plan_version_id, started_at, ends_at)
    VALUES (v_uid, v_version, now(), v_end);
    DELETE FROM public.billing_active_selection WHERE manager_id = v_uid;
    RETURN public.billing_subscription_json(v_uid);
END;
$$;

-- billing_create_payment, from fix-billing-wording.sql (its latest
-- definition): nothing is bought while payments are closed.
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
    IF NOT public.billing_checkout_open() THEN
        RAISE EXCEPTION 'Paid plans and add-ons aren''t available yet. Your household keeps its current plan for now.';
    END IF;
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

-- --------------------------------------------------------------------------
-- M5. Only a genuine next occurrence of a repeating task skips the pause.
-- --------------------------------------------------------------------------

-- billing_guard_tasks, from add-billing-pause.sql (its latest definition).
-- A new task skips the pause check only when it is what
-- spawn_routine_tasks_for would make: the next day of a series that exists in
-- this household and still repeats, for nobody or the series' usual helper.
-- An update that makes a task a repeating series' newest (a new routine) is
-- checked too.
CREATE OR REPLACE FUNCTION public.billing_guard_tasks()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_routine TEXT := NEW.routine_id;
    n public.tickets%ROWTYPE;
    v_usual UUID;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF v_routine IS NOT NULL AND v_routine <> NEW.id::text THEN
            -- The series' newest task, the way spawn_routine_tasks_for reads it.
            SELECT t.* INTO n FROM public.tickets t
             WHERE t.household_id = NEW.household_id AND t.routine_id = v_routine AND t.id <> NEW.id
             ORDER BY COALESCE(t.occurrence_date,
                               (t.scheduled_start AT TIME ZONE public.household_timezone(t.household_id))::date) DESC,
                      t.scheduled_start DESC
             LIMIT 1;
            IF n.id IS NOT NULL AND cardinality(n.recurrence) > 0 AND NOT n.suggested
               AND COALESCE(NEW.occurrence_date,
                            (NEW.scheduled_start AT TIME ZONE public.household_timezone(NEW.household_id))::date)
                 > COALESCE(n.occurrence_date,
                            (n.scheduled_start AT TIME ZONE public.household_timezone(n.household_id))::date) THEN
                IF NEW.helper_id IS NULL THEN
                    RETURN NEW;
                END IF;
                -- Her usual helper: the one on the newest task that has one.
                SELECT t.helper_id INTO v_usual FROM public.tickets t
                 WHERE t.household_id = NEW.household_id AND t.routine_id = v_routine
                   AND t.id <> NEW.id AND t.helper_id IS NOT NULL
                 ORDER BY COALESCE(t.occurrence_date,
                                   (t.scheduled_start AT TIME ZONE public.household_timezone(t.household_id))::date) DESC,
                          t.scheduled_start DESC
                 LIMIT 1;
                IF NEW.helper_id = v_usual THEN
                    RETURN NEW;
                END IF;
            END IF;
        END IF;
        PERFORM public.billing_assert_active(NEW.household_id, NEW.helper_id);
    ELSE
        IF NEW.helper_id IS NOT NULL AND NEW.helper_id IS DISTINCT FROM OLD.helper_id THEN
            PERFORM public.billing_assert_active(NULL, NEW.helper_id);
        END IF;
        -- Becoming a repeating series' pattern where it wasn't one: a new routine.
        IF NEW.routine_id IS NOT NULL AND cardinality(NEW.recurrence) > 0
           AND (NEW.routine_id IS DISTINCT FROM OLD.routine_id
                OR COALESCE(cardinality(OLD.recurrence), 0) = 0) THEN
            PERFORM public.billing_assert_active(NEW.household_id, NEW.helper_id);
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS billing_guard_tasks ON public.tickets;
CREATE TRIGGER billing_guard_tasks BEFORE INSERT OR UPDATE OF helper_id, routine_id, recurrence
    ON public.tickets
    FOR EACH ROW EXECUTE FUNCTION public.billing_guard_tasks();

-- --------------------------------------------------------------------------
-- Grants for the new functions (re-created ones keep theirs).
-- --------------------------------------------------------------------------
DO $$
BEGIN
    REVOKE ALL ON FUNCTION public.billing_subscriptions_lapse() FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON FUNCTION public.billing_checkout_open() FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.billing_checkout_open() TO authenticated;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION public.billing_checkout_open() TO service_role;
    END IF;
END;
$$;

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file), in one transaction:
--
-- BEGIN;
--   -- Re-run each function's CREATE OR REPLACE block, unchanged, from:
--   --   billing_subscription_json, billing_next_period, billing_trial_available,
--   --   billing_start_trial        add-billing-renewal-and-trials.sql
--   --   billing_change_to_free     add-billing-plan-changes.sql
--   --   billing_create_payment     fix-billing-wording.sql
--   --   billing_guard_tasks        add-billing-pause.sql (and its
--   --                              DROP/CREATE TRIGGER billing_guard_tasks lines)
--   DROP TRIGGER IF EXISTS billing_subscriptions_lapse ON public.billing_subscriptions;
--   DROP FUNCTION IF EXISTS public.billing_subscriptions_lapse();
--   ALTER TABLE public.billing_subscriptions DROP COLUMN IF EXISTS lapsed_period_end,
--                                            DROP COLUMN IF EXISTS lapsed_cycle;
--   DROP FUNCTION IF EXISTS public.billing_checkout_open();
--   DELETE FROM public.app_switches WHERE key = 'billing_checkout';
-- COMMIT;
--
-- The functions must be re-created before billing_checkout_open is dropped
-- (three of them call it). Undoing brings back all three loopholes.
-- --------------------------------------------------------------------------
