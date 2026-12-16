-- One staff member can carry more than one role (client decision 2026-12-10,
-- e.g. Stella is Yaya + Driver). It is a visual tag only: some jobs are
-- hybrid, but pay, task lanes, routing, appointments and availability all
-- keep following the one MAIN station.
--
--   * helper_profiles.station stays the main station, unchanged.
--   * helper_profiles.extra_stations: extra tags, nothing reads them but the
--     People screen. Each one is one of the household's stations (spelled as
--     the list spells it), never the main one, never twice (whatever the
--     case), at most 4. A NULL list is read as none.
--   * Renaming a station renames it inside everyone's extra tags too.
--   * Removing a station is still refused while anyone current has it as
--     their MAIN station. If it is only somebody's extra tag, the tag just
--     goes from them.
--
-- Builds on add-household-stations.sql (and fix-station-rename.sql, whose
-- rename function this keeps).
--
-- Apply by hand in the SQL editor. Safe to run twice. Tested in PGlite:
-- supabase/tests/extra-stations.test.mjs

ALTER TABLE public.helper_profiles
    ADD COLUMN IF NOT EXISTS extra_stations TEXT[] NOT NULL DEFAULT '{}';

-- --------------------------------------------------------------------------
-- 1. The guard: main station as before, extras tidied.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.helper_profiles_station_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_name TEXT;
    v_extras TEXT[] := '{}';
    v_raw TEXT;
    v_found TEXT;
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.station IS NOT DISTINCT FROM OLD.station
       AND NEW.household_id IS NOT DISTINCT FROM OLD.household_id
       AND NEW.extra_stations IS NOT DISTINCT FROM OLD.extra_stations THEN
        RETURN NEW;
    END IF;

    -- The main station: only checked when it (or the household) changed, so
    -- someone who left keeps the name they had.
    IF TG_OP = 'INSERT'
       OR NEW.station IS DISTINCT FROM OLD.station
       OR NEW.household_id IS DISTINCT FROM OLD.household_id THEN
        v_name := public.household_station_name(NEW.household_id, NEW.station);
        IF v_name IS NULL THEN
            RAISE EXCEPTION 'There''s no station called "%" in this household', NEW.station;
        END IF;
        NEW.station := v_name;
    END IF;

    -- The extras: each one of the household's, spelled its way, no repeats,
    -- not the main station, in the order given.
    FOR v_raw IN SELECT e FROM unnest(coalesce(NEW.extra_stations, '{}')) WITH ORDINALITY AS u(e, ord)
                 ORDER BY ord
    LOOP
        CONTINUE WHEN v_raw IS NULL;
        v_found := public.household_station_name(NEW.household_id, v_raw);
        IF v_found IS NULL THEN
            RAISE EXCEPTION 'There''s no station called "%" in this household', v_raw;
        END IF;
        IF lower(v_found) = lower(NEW.station) THEN
            CONTINUE;
        END IF;
        IF EXISTS (SELECT 1 FROM unnest(v_extras) x WHERE lower(x) = lower(v_found)) THEN
            CONTINUE;
        END IF;
        v_extras := v_extras || v_found;
    END LOOP;
    IF coalesce(array_length(v_extras, 1), 0) > 4 THEN
        RAISE EXCEPTION 'A person can have at most 4 extra stations';
    END IF;
    NEW.extra_stations := v_extras;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS helper_profiles_station_guard ON public.helper_profiles;
CREATE TRIGGER helper_profiles_station_guard
    BEFORE INSERT OR UPDATE OF station, household_id, extra_stations ON public.helper_profiles
    FOR EACH ROW EXECUTE FUNCTION public.helper_profiles_station_guard();

-- --------------------------------------------------------------------------
-- 2. Renaming follows into the extra tags (and keeps the main station and
--    SOP behaviour of fix-station-rename.sql).
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.household_stations_rename()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.name IS NOT DISTINCT FROM OLD.name THEN
        RETURN NEW;
    END IF;
    UPDATE public.helper_profiles
       SET station = CASE WHEN lower(station) = lower(OLD.name) THEN NEW.name ELSE station END,
           extra_stations = ARRAY(
               SELECT CASE WHEN lower(e) = lower(OLD.name) THEN NEW.name ELSE e END
               FROM unnest(extra_stations) WITH ORDINALITY AS u(e, ord)
               ORDER BY ord
           )
     WHERE household_id = NEW.household_id
       AND (lower(station) = lower(OLD.name)
            OR EXISTS (SELECT 1 FROM unnest(extra_stations) x WHERE lower(x) = lower(OLD.name)));
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'house_sops' AND column_name = 'station'
    ) THEN
        EXECUTE 'UPDATE public.house_sops SET station = $1
                 WHERE household_id = $2 AND lower(station) = lower($3)'
        USING NEW.name, NEW.household_id, OLD.name;
    END IF;
    RETURN NEW;
END;
$$;

-- --------------------------------------------------------------------------
-- 3. Removing a station takes it off anyone who only had it as a tag. (A
--    station somebody current has as MAIN is still refused by
--    household_stations_guard, before the row goes.)
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.household_stations_drop_tag()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- The household itself is being deleted: its stations go one by one, and
    -- tidying tags against stations the same delete already took would refuse
    -- the delete. Same test as household_stations_guard.
    IF NOT EXISTS (SELECT 1 FROM public.households WHERE id = OLD.household_id) THEN
        RETURN NULL;
    END IF;
    UPDATE public.helper_profiles hp
       SET extra_stations = ARRAY(
               SELECT e FROM unnest(hp.extra_stations) WITH ORDINALITY AS u(e, ord)
               WHERE lower(e) <> lower(OLD.name)
               ORDER BY ord
           )
     WHERE hp.household_id = OLD.household_id
       AND EXISTS (SELECT 1 FROM unnest(hp.extra_stations) x WHERE lower(x) = lower(OLD.name));
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS household_stations_drop_tag ON public.household_stations;
CREATE TRIGGER household_stations_drop_tag
    AFTER DELETE ON public.household_stations
    FOR EACH ROW EXECUTE FUNCTION public.household_stations_drop_tag();
