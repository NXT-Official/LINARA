-- A second line on a saved place, and editing a place (plan step 9,
-- documentation/specs/2026-12-02-business-side-and-console-changes-plan.md;
-- drawing hm-36: "School / Ateneo Grade School, Katipunan" with a chevron).
--
-- WHAT CHANGES
--   * household_places.detail TEXT, nullable: the second line (an address, a
--     branch, a note). NULL means none.
--   * CHECK household_places_detail_check: NULL, or 1 to 80 characters with
--     nothing to trim at either end (spaces, tabs, line breaks). So an empty
--     or blank detail can't be stored, and the 80 can't be padded past with
--     spaces. The app sends value.trim() or null; the limit counts characters
--     (code points), so one emoji is one.
--
-- WHAT DOESN'T (checked, nothing added)
--   * Who may edit: household_places_write (add-shared-staff-and-places.sql)
--     is FOR ALL with household_id = current_household_id() AND
--     is_household_manager(), so UPDATE is already covered and already only
--     the primary and co-managers of the household the caller is in. A remote
--     manager (is_household_manager() is false for remote_admin), a member,
--     an ended member and another household's manager update nothing (zero
--     rows, as RLS does today). authenticated already has UPDATE on the
--     table. No policy or grant is needed or added.
--   * Renaming: name keeps its own check (1 to 40 characters trimmed) and
--     the unique index household_places_name_key on (household_id,
--     lower(btrim(name))), so renaming to a name the household already has
--     fails exactly as adding one does (duplicate key, 23505).
--   * Trips that point at a place (tickets.from_place_id / to_place_id) hold
--     its id, so renaming or adding a detail changes nothing on them.
--
-- BACKWARD COMPATIBLE
--   Additive: one nullable column with no default and a check that existing
--   rows pass (all NULL). The web and Android builds already installed select
--   "id, name" or "*" and insert or delete by name and id; none sends detail,
--   so none can trip the check. A new web build must treat detail as
--   possibly missing (file not applied yet) and must not send it until then.
--
-- DEPENDS ON (run after): add-shared-staff-and-places.sql,
-- fix-trip-places-guard.sql.
--
-- Apply by hand in the Supabase SQL editor. Safe to run twice. Tested in
-- PGlite: supabase/tests/place-detail.test.mjs.

BEGIN;

ALTER TABLE public.household_places ADD COLUMN IF NOT EXISTS detail TEXT;

ALTER TABLE public.household_places DROP CONSTRAINT IF EXISTS household_places_detail_check;
ALTER TABLE public.household_places ADD CONSTRAINT household_places_detail_check
    CHECK (detail IS NULL
           OR (detail = btrim(detail, E' \t\r\n') AND char_length(detail) BETWEEN 1 AND 80));

COMMENT ON COLUMN public.household_places.detail IS
    'Second line shown under the place''s name (address, branch). NULL for none; '
    'otherwise 1 to 80 characters, already trimmed.';

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file; it forgets every detail):
--
-- BEGIN;
-- ALTER TABLE public.household_places DROP CONSTRAINT IF EXISTS household_places_detail_check;
-- ALTER TABLE public.household_places DROP COLUMN IF EXISTS detail;
-- COMMIT;
-- --------------------------------------------------------------------------
