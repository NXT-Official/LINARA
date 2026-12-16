-- Who added a grocery item (plan step 8,
-- documentation/specs/2026-12-02-business-side-and-console-changes-plan.md;
-- drawing hm-26: "Added by Lourdes" / "Added by you").
--
-- WHAT CHANGES
--   * grocery_items.added_by UUID, nullable, REFERENCES user_profiles(id)
--     ON DELETE SET NULL (the table every other author column in the grocery
--     tables points at: grocery_runs.created_by, grocery_templates.created_by).
--     Its default is auth.uid(), so every insert from either app stamps the
--     person signed in without the app sending anything.
--   * Existing rows stay NULL ("we don't know"): the column is added with no
--     default first and the default is set after, so the ALTER can't stamp
--     every old row with whoever ran it.
--   * Trigger grocery_items_zz_added_by (named to run after the other row
--     guards, so it judges the final row):
--       - INSERT by an app user (the API's authenticated or anon role): the
--         author is always the caller, whatever was sent. Naming someone else
--         is corrected, not refused, the same way grocery_runs_guard stamps
--         created_by: no app sends the column, so a mismatch can only be a
--         hand-made request, and refusing it would gain nothing.
--       - INSERT from inside the database (a SECURITY DEFINER function, a
--         trigger running as its owner, the server key): kept as given, which
--         is the default auth.uid() unless the statement names one. The only
--         such insert today is start_grocery_run(), which names none, so the
--         lines it creates are stamped with the manager or pantry lead who
--         started the run. Lines it moves from the pool keep their author.
--       - UPDATE: never to a different person, by anyone. An app user can't
--         change it at all, not even to NULL. Only the database itself may
--         clear it, which is what ON DELETE SET NULL does when an account is
--         deleted (that update runs as the table's owner).
--
-- WHO CAN READ IT
--   Whoever can read the line today, and nobody else: it is a column of a row
--   the existing policies already scope (grocery_items_isolation,
--   grocery_items_shared_staff, the RESTRICTIVE grocery_items_run_visible) and
--   the table-level grant to authenticated covers new columns. No policy is
--   added. The author's NAME comes from user_profiles, whose own policies
--   decide whether it is visible (same household, co-managers, yourself).
--
-- BACKWARD COMPATIBLE
--   Additive: a nullable column with a default, and a trigger that only sets
--   or keeps that column. The web and Android builds already installed never
--   send added_by, so their inserts get the caller as author and their
--   updates never touch it; select("*") just returns one more field. Nothing
--   else on the row changes, and the pantry-role and run guards see the same
--   row they saw before. A new web build that reads added_by must expect it
--   to be missing (column not there yet) or NULL (an older row).
--
-- DEPENDS ON (run after): add-grocery-runs.sql (and so the grocery, pantry,
-- manager and shared-staff files before it), add-grocery-pantry-link.sql,
-- add-run-change-limit.sql, add-run-closes-task.sql.
--
-- Apply by hand in the Supabase SQL editor. Safe to run twice. Tested in
-- PGlite: supabase/tests/grocery-item-author.test.mjs.

BEGIN;

ALTER TABLE public.grocery_items
    ADD COLUMN IF NOT EXISTS added_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL;
ALTER TABLE public.grocery_items ALTER COLUMN added_by SET DEFAULT auth.uid();
COMMENT ON COLUMN public.grocery_items.added_by IS
    'Who put this line on the list (user_profiles.id). Set by the database, never by the app; '
    'NULL for lines added before 2026-12-02 or by someone whose account was deleted.';

CREATE OR REPLACE FUNCTION public.grocery_items_added_by_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF current_user IN ('authenticated', 'anon') THEN
            NEW.added_by := auth.uid();
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.added_by IS DISTINCT FROM OLD.added_by
       AND (current_user IN ('authenticated', 'anon') OR NEW.added_by IS NOT NULL) THEN
        RAISE EXCEPTION 'Who added this item can''t be changed';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.grocery_items_added_by_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS grocery_items_zz_added_by ON public.grocery_items;
CREATE TRIGGER grocery_items_zz_added_by
    BEFORE INSERT OR UPDATE ON public.grocery_items
    FOR EACH ROW EXECUTE FUNCTION public.grocery_items_added_by_guard();

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file; it forgets every author):
--
-- BEGIN;
-- DROP TRIGGER IF EXISTS grocery_items_zz_added_by ON public.grocery_items;
-- DROP FUNCTION IF EXISTS public.grocery_items_added_by_guard();
-- ALTER TABLE public.grocery_items DROP COLUMN IF EXISTS added_by;
-- COMMIT;
--
-- A web build that reads added_by must be one that falls back when the
-- column is missing before this is run.
-- --------------------------------------------------------------------------
