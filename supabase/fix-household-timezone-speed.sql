-- Repeating tasks time out when several screens open at once, 2026-12-16.
--
-- household_timezone() checked every household's zone against
-- pg_timezone_names. That view reads every time zone file on the server each
-- time it is asked (50 to 800 ms on dev), and one board load asks several
-- times. A few screens opening together passed the 8 second limit and
-- "today's repeating tasks" failed to load.
--
-- Asia/Manila is both the default zone and what an unknown zone falls back
-- to, so it needs no check: it is now returned at once. Any other zone is
-- still checked against the list, so the answer is the same for every
-- household. Who may call it doesn't change.
--
-- Apply by hand in the SQL editor. Safe to run twice.
CREATE OR REPLACE FUNCTION public.household_timezone(p_household_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tz TEXT;
BEGIN
    SELECT timezone INTO v_tz FROM public.households WHERE id = p_household_id;

    IF v_tz IS NULL OR v_tz = 'Asia/Manila' THEN
        RETURN 'Asia/Manila';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = v_tz) THEN
        RETURN 'Asia/Manila';
    END IF;

    RETURN v_tz;
END;
$$;
