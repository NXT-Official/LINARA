-- Photos by plan, Premium's 12 members, and the add-on prices (dev lead and
-- owner decisions, 21 December 2026; spec:
-- documentation/specs/2026-12-21-plan-photos-and-limits.md).
--
--   Plan      Photos a task   Kept      Members
--   Free      none            -         1
--   Pro       5               7 days    3
--   Premium   15              30 days   12 (was unlimited)
--   Add-ons: extra member 49 pesos a month (was 50), extra household 149 (was 100).
--
-- WHAT THIS DOES
--   1. public.billing_photo_rules: one row per plan. Kept beside the plan
--      versions, not inside them, so the Business Console's plan editor (which
--      saves an exact list of features and limits) keeps working. A plan with
--      no row here gets none if it is free, Pro's rule otherwise.
--   2. The household's rule is its OWNER'S plan as it applies now: an overdue
--      plan past its grace days reads as Free, like every other feature.
--   3. Adding a photo (ticket_photos_check_add): refused when the plan has none
--      (P0001, HINT 'ticket_photos_plan') or at the plan's number (HINT
--      'ticket_photos_limit', DETAIL the number). A paused household adds none.
--   4. The photo a task is finished with: on a plan with no photos the task
--      still saves, without the photo. Installed apps finish a task with that
--      one UPDATE and retry it from an offline queue, so refusing it would
--      leave tasks stuck. Receipts (their own folder, Pantry's) are untouched.
--   5. ticket_photos.expires_at, set by the database when a photo is added.
--      A later upgrade or downgrade doesn't move it: nobody loses a photo early
--      by moving down. Photos already here keep their 7 days.
--   6. release_expired_evidence() goes by expires_at for photos with a row.
--      Files without a row (7 days) and receipts (60 days) are as before.
--   7. ticket_photo_rule(ticket): the rule, for anyone who can see the task.
--   8. The catalog's plans carry 'photos': {perTask, keepDays}.
--   9. Premium gets a new published version with 12 members. Published versions
--      can't change, so anyone already on Premium keeps unlimited members.
--
-- NOT CHANGED: a member's payout QR, receipts, the storage policies, who may
-- see or delete a photo. Reading and deleting work on every plan.
--
-- SAFE TO RUN TWICE. The add-on prices are only changed from the old 50 and
-- 100, so if marketing later sets the extra household to 100 in the console,
-- running this again would put 149 back: don't.
--
-- OLD CLIENTS: the live web and installed apps keep working. On Free their add
-- button is refused by the database; Premium's 6th photo needs the new code.
--
-- DEPENDS ON: add-task-photos.sql, add-billing-pause.sql,
-- set-marketing-prices.sql. Re-running add-task-photos.sql afterwards puts the
-- fixed 5 photos and 7 days back: run this again after it.
--
-- CHECKS AFTER
--   SELECT * FROM public.billing_photo_rules ORDER BY per_task;            [0/7, 5/7, 15/30]
--   SELECT limits ->> 'kasambahay' FROM public.billing_plan_versions
--    WHERE id = public.billing_current_version('premium');                 [12]
--   SELECT id, monthly_price FROM public.billing_addons ORDER BY id;       [14900, 4900]
--   -- Who keeps unlimited members:
--   SELECT count(*) FROM public.billing_subscriptions s
--     JOIN public.billing_plan_versions v ON v.id = s.plan_version_id
--    WHERE v.plan_id = 'premium' AND v.limits -> 'kasambahay' = 'null'::jsonb;
--
-- Apply by hand in the Supabase SQL editor. Tested in PGlite:
-- supabase/tests/plan-photos-and-limits.test.mjs.

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.ticket_photos') IS NULL THEN
        RAISE EXCEPTION 'Run add-task-photos.sql first (ticket_photos)';
    END IF;
    IF to_regprocedure('public.billing_effective_version(jsonb)') IS NULL
       OR to_regprocedure('public.billing_assert_active(uuid,uuid)') IS NULL THEN
        RAISE EXCEPTION 'Run add-billing-pause.sql first (billing_effective_version)';
    END IF;
END;
$$;

-- --------------------------------------------------------------------------
-- 1. The rules.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_photo_rules (
    plan_id TEXT PRIMARY KEY REFERENCES public.billing_plans(id) ON DELETE CASCADE,
    -- Photos people may add to one task; the finished-work photo isn't counted.
    per_task INT NOT NULL CHECK (per_task BETWEEN 0 AND 50),
    keep_days INT NOT NULL CHECK (keep_days BETWEEN 1 AND 365)
);
ALTER TABLE public.billing_photo_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.billing_photo_rules FROM PUBLIC, anon, authenticated;

INSERT INTO public.billing_photo_rules (plan_id, per_task, keep_days)
SELECT v.* FROM (VALUES ('free', 0, 7), ('normal', 5, 7), ('premium', 15, 30))
              AS v(plan_id, per_task, keep_days)
  JOIN public.billing_plans p ON p.id = v.plan_id
ON CONFLICT (plan_id) DO UPDATE SET per_task = EXCLUDED.per_task, keep_days = EXCLUDED.keep_days;

CREATE OR REPLACE FUNCTION public.billing_plan_photos(p_version_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT jsonb_build_object(
        'perTask', COALESCE(r.per_task, CASE
            WHEN COALESCE(pv.price_monthly, pv.price_annual, pv.price_one_time, 0) = 0 THEN 0
            ELSE 5 END),
        'keepDays', COALESCE(r.keep_days, 7))
      FROM (SELECT 1) one
      LEFT JOIN public.billing_plan_versions pv ON pv.id = p_version_id
      LEFT JOIN public.billing_photo_rules r ON r.plan_id = pv.plan_id
$$;

CREATE OR REPLACE FUNCTION public.billing_household_photos(p_household UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.billing_plan_photos(public.billing_effective_version(
        public.billing_subscription_json(public.billing_household_owner(p_household))))
$$;
REVOKE ALL ON FUNCTION public.billing_plan_photos(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.billing_household_photos(UUID) FROM PUBLIC, anon, authenticated;

-- For the apps: null for a task the caller can't see.
CREATE OR REPLACE FUNCTION public.ticket_photo_rule(p_ticket_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT public.billing_household_photos(t.household_id)
      FROM public.tickets t
     WHERE t.id = p_ticket_id AND public.can_see_ticket_thread(t.id)
$$;
REVOKE ALL ON FUNCTION public.ticket_photo_rule(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ticket_photo_rule(UUID) TO authenticated;

-- --------------------------------------------------------------------------
-- 2. Adding a photo. As add-task-photos.sql, with the plan's number.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ticket_photos_check_add(p_ticket_id UUID, p_storage_path TEXT)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_household UUID;
    v_prefix TEXT;
    v_rest TEXT;
    v_added INTEGER;
    v_max INTEGER;
BEGIN
    IF auth.uid() IS NULL OR p_ticket_id IS NULL OR NOT public.can_see_ticket_thread(p_ticket_id) THEN
        RAISE EXCEPTION 'You can only add photos to a task you can see' USING ERRCODE = '42501';
    END IF;

    SELECT household_id INTO v_household FROM public.tickets WHERE id = p_ticket_id;

    v_max := (public.billing_household_photos(v_household) ->> 'perTask')::int;
    IF v_max <= 0 THEN
        RAISE EXCEPTION 'Photos aren''t on this household''s plan'
            USING ERRCODE = 'P0001', HINT = 'ticket_photos_plan';
    END IF;
    PERFORM public.billing_assert_active(v_household, NULL);

    v_prefix := v_household::text || '/tickets/' || p_ticket_id::text || '-';
    v_rest := substr(p_storage_path, char_length(v_prefix) + 1);
    IF p_storage_path IS NULL
       OR char_length(p_storage_path) > 200
       OR left(p_storage_path, char_length(v_prefix)) IS DISTINCT FROM v_prefix
       OR v_rest !~ '^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}[.]jpg$'
       OR position('..' IN p_storage_path) > 0
       OR lower(p_storage_path) LIKE '%.thumb.jpg' THEN
        RAISE EXCEPTION 'A task photo must be a .jpg file in the task''s own folder'
            USING ERRCODE = 'P0001', HINT = 'ticket_photos_path',
                  DETAIL = format('Expected %s<name>.jpg', v_prefix);
    END IF;

    -- One add at a time per task, so the count below sees the other one.
    PERFORM pg_advisory_xact_lock(hashtextextended('ticket_photos:' || p_ticket_id::text, 0));

    IF EXISTS (SELECT 1 FROM public.ticket_photos WHERE storage_path = p_storage_path) THEN
        RAISE EXCEPTION 'This photo is already on the task'
            USING ERRCODE = 'P0001', HINT = 'ticket_photos_path';
    END IF;

    SELECT count(*) INTO v_added
    FROM public.ticket_photos
    WHERE ticket_id = p_ticket_id AND source = 'added';
    IF v_added >= v_max THEN
        RAISE EXCEPTION 'A task can have at most % photos', v_max
            USING ERRCODE = 'P0001', HINT = 'ticket_photos_limit', DETAIL = v_max::text;
    END IF;

    RETURN COALESCE((SELECT full_name FROM public.user_profiles WHERE id = auth.uid()), '');
END;
$$;
REVOKE ALL ON FUNCTION public.ticket_photos_check_add(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ticket_photos_check_add(UUID, TEXT) TO authenticated;

-- --------------------------------------------------------------------------
-- 3. The finished-work photo on a plan without photos: the task saves, the
--    photo isn't attached. Named to run after tickets_zz_guard_helper_update,
--    so what a member may change is judged on what she sent.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tickets_drop_unplanned_photo()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NEW.photo_evidence_url IS NULL
       OR (TG_OP = 'UPDATE' AND NEW.photo_evidence_url IS NOT DISTINCT FROM OLD.photo_evidence_url)
       OR split_part(COALESCE(public.household_evidence_path(NEW.photo_evidence_url), ''), '/', 2)
          IS DISTINCT FROM 'tickets' THEN
        RETURN NEW;
    END IF;
    IF (public.billing_household_photos(NEW.household_id) ->> 'perTask')::int <= 0 THEN
        NEW.photo_evidence_url := CASE WHEN TG_OP = 'UPDATE' THEN OLD.photo_evidence_url END;
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tickets_drop_unplanned_photo() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS tickets_zzz_drop_unplanned_photo ON public.tickets;
CREATE TRIGGER tickets_zzz_drop_unplanned_photo
    BEFORE INSERT OR UPDATE OF photo_evidence_url ON public.tickets
    FOR EACH ROW EXECUTE FUNCTION public.tickets_drop_unplanned_photo();

-- --------------------------------------------------------------------------
-- 4. When each photo goes.
-- --------------------------------------------------------------------------
ALTER TABLE public.ticket_photos ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
UPDATE public.ticket_photos SET expires_at = created_at + interval '7 days' WHERE expires_at IS NULL;
ALTER TABLE public.ticket_photos ALTER COLUMN expires_at SET NOT NULL;

-- Whatever was sent, the database decides. After ticket_photos_stamp_insert
-- (created_at), and again when the mirror swaps in a new finished-work photo.
CREATE OR REPLACE FUNCTION public.ticket_photos_set_expiry()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    NEW.expires_at := NEW.created_at + make_interval(days => (
        public.billing_household_photos(
            (SELECT t.household_id FROM public.tickets t WHERE t.id = NEW.ticket_id)
        ) ->> 'keepDays')::int);
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.ticket_photos_set_expiry() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS ticket_photos_zz_set_expiry ON public.ticket_photos;
CREATE TRIGGER ticket_photos_zz_set_expiry
    BEFORE INSERT OR UPDATE OF storage_path, created_at ON public.ticket_photos
    FOR EACH ROW EXECUTE FUNCTION public.ticket_photos_set_expiry();

-- As add-task-photos.sql. A photo with a row lasts its own number of days
-- (expires_at - created_at) from the earlier of the file and the row;
-- p_task_days is now only for files without a row.
CREATE OR REPLACE FUNCTION public.release_expired_evidence(
    p_task_days INTEGER DEFAULT 7,
    p_receipt_days INTEGER DEFAULT 60,
    p_limit INTEGER DEFAULT 1000
)
RETURNS TEXT[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_task_keep CONSTANT INTERVAL := make_interval(days => p_task_days);
    v_receipt_keep CONSTANT INTERVAL := make_interval(days => p_receipt_days);
    v_paths TEXT[];
BEGIN
    SELECT COALESCE(array_agg(expired.name ORDER BY expired.due), '{}')
    INTO v_paths
    FROM (
        SELECT f.name, f.due
        FROM (
            SELECT o.name,
                   CASE split_part(o.name, '/', 2)
                       WHEN 'tickets' THEN LEAST(o.created_at, p.created_at)
                                           + COALESCE(p.expires_at - p.created_at, v_task_keep)
                       WHEN 'receipts' THEN o.created_at + v_receipt_keep
                   END AS due
            FROM storage.objects o
            LEFT JOIN public.ticket_photos p
              ON split_part(o.name, '/', 2) = 'tickets'
             AND p.storage_path = CASE WHEN o.name LIKE '%.thumb.jpg'
                                       THEN left(o.name, -10) || '.jpg'
                                       ELSE o.name END
            WHERE o.bucket_id = 'household-evidence'
        ) f
        WHERE f.due < now()
        ORDER BY f.due
        LIMIT p_limit
    ) expired;

    IF cardinality(v_paths) > 0 THEN
        UPDATE public.tickets
        SET photo_evidence_url = NULL
        WHERE photo_evidence_url IS NOT NULL
          AND public.household_evidence_path(photo_evidence_url) = ANY (v_paths);

        DELETE FROM public.grocery_receipts
        WHERE storage_path = ANY (v_paths);
    END IF;

    DELETE FROM public.ticket_photos p
    WHERE p.storage_path = ANY (v_paths)
       OR (p.expires_at < now()
           AND NOT EXISTS (
               SELECT 1 FROM storage.objects o
               WHERE o.bucket_id = 'household-evidence' AND o.name = p.storage_path
           ));

    RETURN v_paths;
END;
$$;
REVOKE ALL ON FUNCTION public.release_expired_evidence(INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_evidence(INTEGER, INTEGER, INTEGER) TO service_role;

-- --------------------------------------------------------------------------
-- 5. The catalog shows it. As add-billing.sql, plus 'photos'.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.billing_version_json(p_version_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT jsonb_build_object(
        'id', pv.plan_id, 'name', pv.name, 'description', pv.description,
        'prices', jsonb_build_object('monthly', pv.price_monthly, 'annual', pv.price_annual,
                                     'one_time', pv.price_one_time),
        'trialDays', pv.trial_days, 'features', pv.features, 'limits', pv.limits,
        'version', pv.version, 'pricePlaceholder', pv.price_placeholder,
        'photos', public.billing_plan_photos(pv.id))
      FROM public.billing_plan_versions pv WHERE pv.id = p_version_id
$$;

-- --------------------------------------------------------------------------
-- 6. Premium's 12 members, and the add-on prices.
-- --------------------------------------------------------------------------
INSERT INTO public.billing_plan_versions
    (plan_id, version, name, description, price_monthly, price_annual, price_one_time,
     trial_days, features, limits, price_placeholder, published_at, summary)
SELECT v.plan_id,
       (SELECT max(x.version) + 1 FROM public.billing_plan_versions x WHERE x.plan_id = v.plan_id),
       v.name, v.description, v.price_monthly, v.price_annual, v.price_one_time,
       v.trial_days, v.features, jsonb_set(v.limits, '{kasambahay}', '12'), v.price_placeholder,
       now(), 'Up to 12 members, was unlimited'
  FROM public.billing_plan_versions v
 WHERE v.id = public.billing_current_version('premium')
   AND v.limits -> 'kasambahay' = 'null'::jsonb;

UPDATE public.billing_addons a
   SET monthly_price = n.price, updated_at = now()
  FROM (VALUES ('extra_kasambahay', 5000::bigint, 4900::bigint),
               ('extra_household', 10000, 14900)) AS n(id, was, price)
 WHERE a.id = n.id AND a.monthly_price = n.was;

COMMIT;
