-- Where an event is (plan step 10,
-- documentation/specs/2026-12-02-business-side-and-console-changes-plan.md;
-- drawing hm-22: "Today 3:00 PM: St. Luke's"). Free text for now (plan
-- decision 6 is open: free text or a saved place).
--
-- WHAT CHANGES
--   * appointments.location TEXT, nullable. NULL means no location.
--   * CHECK appointments_location_check: NULL, or 1 to 120 characters with
--     nothing to trim at either end (spaces, tabs, line breaks), so a blank
--     or padded value can't be stored by any path, direct writes included.
--   * set_appointment_location(p_appointment_id UUID, p_location TEXT)
--     RETURNS TEXT: sets or clears the location and returns what was stored
--     (NULL when cleared). It trims spaces, tabs and line breaks, turns empty
--     into NULL, and refuses more than 120 characters. SECURITY DEFINER, like
--     the three appointment functions beside it, and allowed to exactly the
--     people reschedule_appointment_with_preps allows today: a primary or
--     co-manager (user_profiles.user_type of the household they are in), on
--     an appointment of that household. That mirrors the RESTRICTIVE
--     appointments_remote_admin_update policy (add-household-managers.sql):
--     a remote manager is refused here as RLS refuses them. A member, an
--     ended member (no current household), another household's manager and
--     a signed-out caller are refused too. Errors:
--       'Not authenticated'                                  no current household
--       'Forbidden: only managers can change an appointment''s location'
--       'Appointment not found'                              not in your household
--       'Keep the location to 120 characters or fewer'
--   * The billing pause doesn't apply: billing_guard_appointments fires on a
--     new appointment or a moved one (scheduled_time), and a location on an
--     existing event is neither, the same as editing its title.
--
-- WHAT DOESN'T
--   create_appointment_with_preps, reschedule_appointment_with_preps and
--   delete_appointment_with_preps are untouched (same signatures; they never
--   name location, so a reschedule keeps it). Reads: the web lists
--   appointments with select("*") under appointments_isolation (household),
--   so it gets the column with no change; no function or view returns
--   appointment rows; the Android app doesn't read appointments.
--
-- KNOWN, NOT CHANGED HERE: appointments_isolation is FOR ALL by household
-- (KNOWN_GAPS C72 residual), so a member's own session can UPDATE an
-- appointment row directly through the API today, title and time included;
-- the new column is no different. Only the remote manager is held back by a
-- RESTRICTIVE policy. The apps write through the functions.
--
-- BACKWARD COMPATIBLE
--   Additive: a nullable column with no default, a check every existing row
--   passes (all NULL), and a new function. Installed builds never send
--   location and never call the function.
--
-- DEPENDS ON (run after): add-appointment-atomic-writes.sql,
-- add-household-managers.sql, add-billing-pause.sql.
--
-- Apply by hand in the Supabase SQL editor. Safe to run twice. Tested in
-- PGlite: supabase/tests/appointment-location.test.mjs.

BEGIN;

ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS location TEXT;

ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS appointments_location_check;
ALTER TABLE public.appointments ADD CONSTRAINT appointments_location_check
    CHECK (location IS NULL
           OR (location = btrim(location, E' \t\r\n') AND char_length(location) BETWEEN 1 AND 120));

COMMENT ON COLUMN public.appointments.location IS
    'Where the event is, free text. NULL for none; otherwise 1 to 120 characters, already trimmed. '
    'Written through set_appointment_location().';

CREATE OR REPLACE FUNCTION public.set_appointment_location(p_appointment_id UUID, p_location TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_household_id UUID := public.current_household_id();
    v_user_type TEXT;
    v_location TEXT := NULLIF(btrim(p_location, E' \t\r\n'), '');
BEGIN
    IF v_household_id IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT user_type INTO v_user_type FROM public.user_profiles WHERE id = auth.uid();
    IF v_user_type IS NULL OR v_user_type NOT IN ('primary_manager', 'co_manager') THEN
        RAISE EXCEPTION 'Forbidden: only managers can change an appointment''s location';
    END IF;

    IF char_length(v_location) > 120 THEN
        RAISE EXCEPTION 'Keep the location to 120 characters or fewer';
    END IF;

    UPDATE public.appointments
    SET location = v_location
    WHERE id = p_appointment_id AND household_id = v_household_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Appointment not found';
    END IF;

    RETURN v_location;
END;
$$;

REVOKE ALL ON FUNCTION public.set_appointment_location(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_appointment_location(UUID, TEXT) TO authenticated;

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file; it forgets every location):
--
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.set_appointment_location(UUID, TEXT);
-- ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS appointments_location_check;
-- ALTER TABLE public.appointments DROP COLUMN IF EXISTS location;
-- COMMIT;
-- --------------------------------------------------------------------------
