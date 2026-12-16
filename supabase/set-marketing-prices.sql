-- Plan prices from marketing's landing page files (Linara-Landing-Page-Desktop
-- and -Mobile, 2026-12-01), in place of the placeholders add-billing.sql seeded.
--
--   Pro      ₱199 a month, ₱1,499 a year   (was ₱199 and ₱1,990)
--   Premium  ₱349 a month, ₱2,499 a year   (was ₱399 and ₱3,990)
--
-- Each plan gets a new published version, as saving it in the Business Console
-- does. Published versions can't be edited, and current subscribers stay on
-- theirs. Everything but the price is copied from the version on sale now.
-- Safe to run again: a plan already at these prices is skipped.
--
-- Same numbers as PRICES in src/features/landing/landing.constants.ts.

BEGIN;

INSERT INTO public.billing_plan_versions
    (plan_id, version, name, description, price_monthly, price_annual, price_one_time,
     trial_days, features, limits, price_placeholder, published_at, summary)
SELECT v.plan_id,
       (SELECT max(x.version) + 1 FROM public.billing_plan_versions x WHERE x.plan_id = v.plan_id),
       v.name, v.description, n.monthly, n.annual, v.price_one_time,
       v.trial_days, v.features, v.limits, false, now(), 'Prices from marketing''s landing page'
  FROM (VALUES ('normal', 19900::bigint, 149900::bigint),
               ('premium', 34900, 249900)) AS n(plan_id, monthly, annual)
  JOIN public.billing_plan_versions v ON v.id = public.billing_current_version(n.plan_id)
 WHERE (v.price_monthly, v.price_annual, v.price_placeholder)
       IS DISTINCT FROM (n.monthly, n.annual, false);

COMMIT;
