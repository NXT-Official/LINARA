-- Task photos, kept one week (client request and owner decisions,
-- 3 December 2026; contract: documentation/specs/task-photos-contract.md).
--
-- WHAT THIS ADDS
--   A manager (main, co or remote) or the member a task is assigned to can add
--   up to 5 photos to a task, at any status. Every task photo, the completion
--   photo included, is deleted 7 days after it was uploaded; receipts stay at
--   60 days.
--
--   1. public.ticket_photos, one row per photo, exactly as the contract says:
--        id, ticket_id (FK tickets ON DELETE CASCADE), storage_path (unique),
--        uploaded_by (default auth.uid()), uploader_name, source ('added' or
--        'completion'), created_at (the week starts here).
--      Two additions the contract leaves open: uploaded_by references
--      user_profiles ON DELETE SET NULL (as ticket_comments.author_id, so a
--      deleted account leaves no id behind), and uploader_name is NOT NULL
--      DEFAULT '' (as ticket_comments.author_name). Index on ticket_id; at
--      most one 'completion' row per task (partial unique index).
--      RLS on. authenticated may SELECT, INSERT and DELETE; nobody else, and
--      no UPDATE for anyone through the API (Supabase's default grants to
--      anon and authenticated are revoked first).
--   2. Policies:
--        read    can_see_ticket_thread(ticket_id) (add-ticket-comments.sql):
--                main, co and remote managers of the task's household and the
--                member the task is assigned to. Not the house's other
--                members, not another household.
--        insert  the same, and the row must be source 'added' under the
--                caller's own id (the trigger below makes it so).
--        delete  the same, and either the caller uploaded it or she is a
--                main or co-manager (is_household_manager(); together with
--                can_see_ticket_thread that means of the task's household).
--                A remote manager deletes only her own; a member only her
--                own, and only while the task is still hers.
--   3. ticket_photos_stamp_insert, BEFORE INSERT, for API callers
--      (current_user 'authenticated' or 'anon', the test the other guards
--      use; SECURITY DEFINER functions, the service role and the SQL editor
--      are trusted). It stamps uploaded_by = auth.uid(), uploader_name from
--      user_profiles.full_name (the comment author stamp's source), and
--      forces source = 'added' and created_at = now(), whatever was sent.
--      Then, through ticket_photos_check_add() (SECURITY DEFINER, so it can
--      lock and count rows the caller's RLS would hide):
--        * the caller must see the task, else 42501;
--        * the path must be "<task's household>/tickets/<ticket id>-<name>.jpg"
--          with <name> 1 to 100 of [A-Za-z0-9._-] not starting with a dot,
--          lower-case ".jpg", not a ".thumb.jpg", no "..", 200 characters at
--          most (so no "//", backslash, control character, space, "%" or
--          non-ASCII letter), and not already used by any row:
--          P0001, HINT 'ticket_photos_path';
--        * at most 5 'added' rows per task: P0001, HINT 'ticket_photos_limit'.
--          Race-safe: a transaction-scoped advisory lock on the ticket id is
--          taken before counting, so two inserts for the same task run one
--          after the other and the second one counts the first. Rows added
--          earlier in the same multi-row INSERT are counted too.
--      A shared-staff member's task belongs to the OTHER household, so the
--      folder must be the task's household, not her own. The storage policy
--      household_evidence_shared_staff (add-shared-staff-and-places.sql) lets
--      a helper write "<household>/..." for every household in
--      my_household_ids() (her home and each house she is shared into while
--      ACTIVE), so she can upload there. (The phone already puts the
--      completion photo in the task's house: today.tsx taskHouseholdId.)
--   4. The completion photo is one of the list, with a real upload time.
--      tickets_zz_mirror_completion_photo, AFTER INSERT OR UPDATE OF
--      photo_evidence_url ON tickets: when the column changes to a value that
--      resolves (household_evidence_path(): a signed URL as the phone writes
--      it, or a bare path) to a file in THIS ticket's
--      "<household>/tickets/" folder, the task's 'completion' row points at
--      that file, created now (one row per task; a new file replaces the old
--      row's path, uploader and time; the same file under a fresh signed URL
--      changes nothing). A value that doesn't resolve there (another
--      household, receipts/, a thumbnail, "..", garbage, a file already
--      listed) or NULL removes the 'completion' row. The mirror never fails
--      the ticket write: installed Android builds complete tasks with
--      exactly this UPDATE and must keep working, so any error inside it is
--      turned into a WARNING and the task is saved without the row.
--      Deleting a 'completion' row through the API (or the purge) clears
--      tickets.photo_evidence_url when it still points at that file
--      (ticket_photos_clear_completion, AFTER DELETE). Recursion guard: that
--      trigger only acts at pg_trigger_depth() = 1, so deletes made by the
--      mirror itself and the cascade of a deleted task don't write tickets
--      back; and the mirror replaces with UPDATE, not delete + insert.
--      Backfill: every ticket whose photo_evidence_url resolves as above gets
--      its 'completion' row now, created_at = the file's storage.objects
--      created_at when that table and row exist, else the task's actual_end
--      (else updated_at, created_at, now()). Uploader: the assigned member.
--   5. Retention. release_expired_evidence() re-created from its latest
--      definition (add-evidence-photo-retention.sql) with:
--        * p_task_days DEFAULT 7 (was 30); p_receipt_days stays 60. The Edge
--          Function calls it with p_limit only, so the defaults are what runs.
--        * A task photo file (and its "<name>.thumb.jpg") that has a
--          ticket_photos row expires at LEAST(file's created_at, row's
--          created_at) + 7 days; a file with no row by its own age, as before.
--          Receipts by file age, as before.
--        * ticket_photos rows whose file is released are deleted, and so are
--          rows older than 7 days whose file is already gone (not returned:
--          there is nothing to remove). A 'completion' row deleted this way
--          clears tickets.photo_evidence_url through the trigger in 4; the
--          direct clearing of tickets.photo_evidence_url stays as it was.
--        * Same signature, return value (TEXT[] of paths to remove), SECURITY
--          DEFINER, grants (service role only). purge-expired-evidence needs
--          no change (its comment still says 30 days).
--
-- WHY THE EARLIER OF THE TWO TIMES
--   In every normal flow the row and the file are made seconds apart (the
--   phone uploads, then completes or inserts), so they agree. They differ
--   only when a row points at a file uploaded long before (a client
--   re-pointing photo_evidence_url at an old file, or a manager deleting a
--   row and a member re-adding the same old file under a fresh row) or when
--   a file is overwritten in place. Going by the row alone would let any
--   such re-point keep a file past 7 days after upload, which breaks the
--   owner's rule ("deleted 7 days after upload") and the one-week promise to
--   the people in the photos; it would also stop the existing purge from
--   removing a 31-day-old file that a fresh row points at
--   (evidence-retention.test.mjs). Going by the earlier time never keeps a
--   file longer than the countdown shows: the countdown (row created_at + 7
--   days) is an upper bound, and in the rare re-pointed case the photo goes
--   sooner, which clients already handle ("a photo whose signed URL fails is
--   gone").
--
-- AFTER APPLYING, THE FIRST NIGHTLY PURGE removes every task photo uploaded
-- more than 7 days earlier (until now 30). Preview, read only:
--   SELECT count(*) FROM storage.objects o
--   LEFT JOIN public.ticket_photos p ON p.storage_path =
--        CASE WHEN o.name LIKE '%.thumb.jpg' THEN left(o.name, -10) || '.jpg' ELSE o.name END
--   WHERE o.bucket_id = 'household-evidence' AND split_part(o.name, '/', 2) = 'tickets'
--     AND LEAST(o.created_at, p.created_at) < now() - interval '7 days';
--
-- NOT CHANGED: storage policies (see the report on household_evidence_*),
-- realtime (clients poll), tickets policies and guards, grocery_receipts,
-- the Edge Function, the pg_cron schedule.
--
-- BACKWARD COMPATIBLE
--   Installed Android builds: completing with a photo is the same UPDATE of
--   tickets and still succeeds whatever it sends (the mirror can't fail it).
--   The helper guard (tickets_zz_guard_helper_update) is untouched: she still
--   writes photo_evidence_url on her own task only. The live web reads
--   photo_evidence_url as before. Nothing reads ticket_photos until the new
--   clients ship.
--
-- DEPENDS ON (run after): add-ticket-comments.sql (can_see_ticket_thread),
-- add-evidence-photo-retention.sql above its "@schedule" line
-- (household_evidence_path, release_expired_evidence), add-grocery-receipts.sql
-- (which that one needs), fix-helper-write-access.sql (is_household_manager).
-- Recommended before it, for the behaviour described above:
-- add-helper-task-edit.sql and add-shared-staff-and-places.sql. Re-running
-- add-evidence-photo-retention.sql afterwards puts the 30-day function back
-- (without the ticket_photos clean-up): run this file again after it.
--
-- CHECKS TO RUN AFTER (expected results in brackets)
--   SELECT relrowsecurity FROM pg_class WHERE oid = 'public.ticket_photos'::regclass;   [true]
--   SELECT grantee, string_agg(privilege_type, ',' ORDER BY privilege_type)
--     FROM information_schema.role_table_grants
--    WHERE table_schema = 'public' AND table_name = 'ticket_photos'
--      AND grantee IN ('anon', 'authenticated') GROUP BY grantee;   [authenticated | DELETE,INSERT,SELECT]
--   SELECT policyname, cmd FROM pg_policies WHERE tablename = 'ticket_photos' ORDER BY 1;
--     [ticket_photos_add INSERT, ticket_photos_delete DELETE, ticket_photos_read SELECT]
--   SELECT tgname FROM pg_trigger WHERE NOT tgisinternal
--      AND tgname IN ('ticket_photos_stamp_insert', 'ticket_photos_clear_completion',
--                     'tickets_zz_mirror_completion_photo') ORDER BY 1;   [3 rows]
--   SELECT pg_get_function_arguments('public.release_expired_evidence(integer,integer,integer)'::regprocedure);
--     [p_task_days integer DEFAULT 7, p_receipt_days integer DEFAULT 60, p_limit integer DEFAULT 1000]
--   SELECT has_function_privilege('anon', 'public.ticket_photos_check_add(uuid,text)', 'EXECUTE') AS anon,
--          has_function_privilege('authenticated', 'public.release_expired_evidence(integer,integer,integer)', 'EXECUTE') AS signed_in;
--     [false, false]
--   -- Every task photo that resolves to its own folder is listed (expect 0):
--   SELECT count(*) FROM public.tickets t
--    WHERE public.ticket_completion_photo_path(t.household_id, t.photo_evidence_url) IS NOT NULL
--      AND NOT EXISTS (SELECT 1 FROM public.ticket_photos p
--                      WHERE p.ticket_id = t.id AND p.source = 'completion');
--   -- For the record: photos left out (another household's folder, receipts,
--   -- garbage, or a file two tasks point at):
--   SELECT id, household_id, photo_evidence_url FROM public.tickets t
--    WHERE photo_evidence_url IS NOT NULL
--      AND NOT EXISTS (SELECT 1 FROM public.ticket_photos p WHERE p.ticket_id = t.id);
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/task-photos.test.mjs.

BEGIN;

-- --------------------------------------------------------------------------
-- 0. Prerequisites.
-- --------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'photo_evidence_url'
    ) THEN
        RAISE EXCEPTION 'tickets.photo_evidence_url is missing: this is not the LINARA schema';
    END IF;
    IF to_regprocedure('public.can_see_ticket_thread(uuid)') IS NULL THEN
        RAISE EXCEPTION 'Run add-ticket-comments.sql first (can_see_ticket_thread)';
    END IF;
    IF to_regprocedure('public.household_evidence_path(text)') IS NULL
       OR to_regprocedure('public.release_expired_evidence(integer,integer,integer)') IS NULL THEN
        RAISE EXCEPTION 'Run add-evidence-photo-retention.sql (above its @schedule line) first (release_expired_evidence)';
    END IF;
    IF to_regclass('public.grocery_receipts') IS NULL THEN
        RAISE EXCEPTION 'Run add-grocery-receipts.sql first (grocery_receipts)';
    END IF;
    IF to_regprocedure('public.is_household_manager()') IS NULL THEN
        RAISE EXCEPTION 'Run fix-helper-write-access.sql first (is_household_manager)';
    END IF;
END;
$$;

-- --------------------------------------------------------------------------
-- 1. The table.
-- --------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ticket_photos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    storage_path TEXT NOT NULL UNIQUE,
    uploaded_by UUID DEFAULT auth.uid() REFERENCES public.user_profiles(id) ON DELETE SET NULL,
    uploader_name TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'added' CHECK (source IN ('added', 'completion')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ticket_photos_ticket_idx
    ON public.ticket_photos (ticket_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS ticket_photos_one_completion
    ON public.ticket_photos (ticket_id) WHERE source = 'completion';

-- --------------------------------------------------------------------------
-- 2. Paths.
-- --------------------------------------------------------------------------

-- The file a completion photo reference points at, if it is in this ticket's
-- household's tickets/ folder; NULL otherwise. Looser than an added photo's
-- name rule on purpose: older builds named it "<ticket id>.jpg".
CREATE OR REPLACE FUNCTION public.ticket_completion_photo_path(p_household_id UUID, p_ref TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT x.p
    FROM (SELECT public.household_evidence_path(p_ref) AS p) x
    WHERE p_household_id IS NOT NULL
      AND x.p IS NOT NULL
      AND char_length(x.p) <= 300
      AND left(x.p, char_length(p_household_id::text) + 9) = p_household_id::text || '/tickets/'
      AND substr(x.p, char_length(p_household_id::text) + 10) ~ '^[A-Za-z0-9_-][A-Za-z0-9._-]*$'
      AND position('..' IN x.p) = 0
      AND lower(x.p) NOT LIKE '%.thumb.jpg';
$$;
REVOKE ALL ON FUNCTION public.ticket_completion_photo_path(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- --------------------------------------------------------------------------
-- 3. An added photo, from the API.
-- --------------------------------------------------------------------------

-- Checks one new 'added' photo for the signed-in caller and returns her name
-- for the row. Called by the trigger below (so granted to authenticated); a
-- direct call does the same checks and returns only the caller's own name.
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
BEGIN
    IF auth.uid() IS NULL OR p_ticket_id IS NULL OR NOT public.can_see_ticket_thread(p_ticket_id) THEN
        RAISE EXCEPTION 'You can only add photos to a task you can see' USING ERRCODE = '42501';
    END IF;

    SELECT household_id INTO v_household FROM public.tickets WHERE id = p_ticket_id;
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
    IF v_added >= 5 THEN
        RAISE EXCEPTION 'A task can have at most 5 photos'
            USING ERRCODE = 'P0001', HINT = 'ticket_photos_limit';
    END IF;

    RETURN COALESCE((SELECT full_name FROM public.user_profiles WHERE id = auth.uid()), '');
END;
$$;
REVOKE ALL ON FUNCTION public.ticket_photos_check_add(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ticket_photos_check_add(UUID, TEXT) TO authenticated;

-- Runs as the caller: current_user tells an API caller from the mirror below
-- (a SECURITY DEFINER function), the backfill, the service role and the SQL
-- editor.
CREATE OR REPLACE FUNCTION public.ticket_photos_stamp_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF current_user NOT IN ('authenticated', 'anon') THEN
        RETURN NEW;
    END IF;
    NEW.uploader_name := public.ticket_photos_check_add(NEW.ticket_id, NEW.storage_path);
    NEW.uploaded_by := auth.uid();
    NEW.source := 'added';
    NEW.created_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ticket_photos_stamp_insert ON public.ticket_photos;
CREATE TRIGGER ticket_photos_stamp_insert
    BEFORE INSERT ON public.ticket_photos
    FOR EACH ROW EXECUTE FUNCTION public.ticket_photos_stamp_insert();

-- --------------------------------------------------------------------------
-- 4. The completion photo.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tickets_mirror_completion_photo()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_path TEXT;
    v_cur_id UUID;
    v_cur_path TEXT;
    v_uid UUID;
    v_name TEXT;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.photo_evidence_url IS NOT DISTINCT FROM OLD.photo_evidence_url THEN
        RETURN NULL;
    END IF;
    IF TG_OP = 'INSERT' AND NEW.photo_evidence_url IS NULL THEN
        RETURN NULL;
    END IF;

    -- Never fail the task's own write (installed apps complete this way).
    BEGIN
        v_path := public.ticket_completion_photo_path(NEW.household_id, NEW.photo_evidence_url);

        IF v_path IS NULL OR EXISTS (
            SELECT 1 FROM public.ticket_photos
            WHERE storage_path = v_path AND NOT (ticket_id = NEW.id AND source = 'completion')
        ) THEN
            DELETE FROM public.ticket_photos WHERE ticket_id = NEW.id AND source = 'completion';
            RETURN NULL;
        END IF;

        SELECT id, storage_path INTO v_cur_id, v_cur_path
        FROM public.ticket_photos
        WHERE ticket_id = NEW.id AND source = 'completion';
        IF v_cur_path = v_path THEN
            RETURN NULL; -- the same file, signed again
        END IF;

        SELECT up.id, up.full_name INTO v_uid, v_name
        FROM public.user_profiles up WHERE up.id = auth.uid();
        IF v_uid IS NULL THEN
            SELECT up.id, COALESCE(up.full_name, hp.name) INTO v_uid, v_name
            FROM public.helper_profiles hp
            LEFT JOIN public.user_profiles up ON up.id = hp.user_id
            WHERE hp.id = NEW.helper_id;
        END IF;

        IF v_cur_id IS NOT NULL THEN
            UPDATE public.ticket_photos
            SET storage_path = v_path, uploaded_by = v_uid,
                uploader_name = COALESCE(v_name, ''), created_at = now()
            WHERE id = v_cur_id;
        ELSE
            INSERT INTO public.ticket_photos
                (ticket_id, storage_path, uploaded_by, uploader_name, source, created_at)
            VALUES (NEW.id, v_path, v_uid, COALESCE(v_name, ''), 'completion', now());
        END IF;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'ticket_photos: completion photo of task % not listed: %', NEW.id, SQLERRM;
    END;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS tickets_zz_mirror_completion_photo ON public.tickets;
CREATE TRIGGER tickets_zz_mirror_completion_photo
    AFTER INSERT OR UPDATE OF photo_evidence_url ON public.tickets
    FOR EACH ROW EXECUTE FUNCTION public.tickets_mirror_completion_photo();

-- A 'completion' row deleted by a person (or the purge) takes the task's
-- reference with it. Not when the delete comes from another trigger (the
-- mirror's own, a deleted task's cascade).
CREATE OR REPLACE FUNCTION public.ticket_photos_clear_completion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF OLD.source = 'completion' AND pg_trigger_depth() = 1 THEN
        UPDATE public.tickets
        SET photo_evidence_url = NULL
        WHERE id = OLD.ticket_id
          AND photo_evidence_url IS NOT NULL
          AND public.household_evidence_path(photo_evidence_url) = OLD.storage_path;
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS ticket_photos_clear_completion ON public.ticket_photos;
CREATE TRIGGER ticket_photos_clear_completion
    AFTER DELETE ON public.ticket_photos
    FOR EACH ROW EXECUTE FUNCTION public.ticket_photos_clear_completion();

-- --------------------------------------------------------------------------
-- 5. Who.
-- --------------------------------------------------------------------------
ALTER TABLE public.ticket_photos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ticket_photos_read ON public.ticket_photos;
CREATE POLICY ticket_photos_read ON public.ticket_photos
    FOR SELECT TO authenticated
    USING (public.can_see_ticket_thread(ticket_id));

DROP POLICY IF EXISTS ticket_photos_add ON public.ticket_photos;
CREATE POLICY ticket_photos_add ON public.ticket_photos
    FOR INSERT TO authenticated
    WITH CHECK (
        public.can_see_ticket_thread(ticket_id)
        AND source = 'added'
        AND uploaded_by = auth.uid()
    );

DROP POLICY IF EXISTS ticket_photos_delete ON public.ticket_photos;
CREATE POLICY ticket_photos_delete ON public.ticket_photos
    FOR DELETE TO authenticated
    USING (
        public.can_see_ticket_thread(ticket_id)
        AND (uploaded_by = auth.uid() OR public.is_household_manager())
    );

REVOKE ALL ON public.ticket_photos FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.ticket_photos TO authenticated;

-- --------------------------------------------------------------------------
-- 6. Backfill: the completion photos already on tasks.
-- --------------------------------------------------------------------------
DO $$
DECLARE
    v_file_time TEXT := 'NULL::timestamptz';
    v_count BIGINT;
BEGIN
    IF to_regclass('storage.objects') IS NOT NULL
       AND (SELECT count(*) FROM information_schema.columns
            WHERE table_schema = 'storage' AND table_name = 'objects'
              AND column_name IN ('bucket_id', 'name', 'created_at')) = 3 THEN
        v_file_time := '(SELECT max(o.created_at) FROM storage.objects o '
                    || 'WHERE o.bucket_id = ''household-evidence'' AND o.name = x.path)';
    END IF;

    EXECUTE format($sql$
        INSERT INTO public.ticket_photos
            (ticket_id, storage_path, uploaded_by, uploader_name, source, created_at)
        SELECT x.id, x.path, x.uid, x.uname, 'completion', COALESCE(%s, x.finished, now())
        FROM (
            SELECT t.id,
                   public.ticket_completion_photo_path(t.household_id, t.photo_evidence_url) AS path,
                   up.id AS uid,
                   COALESCE(up.full_name, hp.name, '') AS uname,
                   COALESCE((to_jsonb(t) ->> 'actual_end')::timestamptz,
                            (to_jsonb(t) ->> 'updated_at')::timestamptz,
                            (to_jsonb(t) ->> 'created_at')::timestamptz) AS finished
            FROM public.tickets t
            LEFT JOIN public.helper_profiles hp ON hp.id = t.helper_id
            LEFT JOIN public.user_profiles up ON up.id = hp.user_id
            WHERE t.photo_evidence_url IS NOT NULL
        ) x
        WHERE x.path IS NOT NULL
        ORDER BY x.id
        ON CONFLICT DO NOTHING
    $sql$, v_file_time);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RAISE NOTICE 'ticket_photos: % completion photo(s) listed from tickets.photo_evidence_url', v_count;
END;
$$;

-- --------------------------------------------------------------------------
-- 7. Retention: task photos 7 days, receipts 60. Latest definition:
--    add-evidence-photo-retention.sql.
-- --------------------------------------------------------------------------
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
    v_task_cutoff CONSTANT TIMESTAMPTZ := now() - make_interval(days => p_task_days);
    v_receipt_cutoff CONSTANT TIMESTAMPTZ := now() - make_interval(days => p_receipt_days);
    v_paths TEXT[];
BEGIN
    -- A task photo, or its thumbnail, with a row goes 7 days after the
    -- earlier of the file's upload and the row (header: WHY THE EARLIER OF
    -- THE TWO TIMES); without a row, by the file's own age. LEAST skips NULL.
    SELECT COALESCE(array_agg(expired.name ORDER BY expired.aged_from), '{}')
    INTO v_paths
    FROM (
        SELECT o.name, LEAST(o.created_at, p.created_at) AS aged_from
        FROM storage.objects o
        LEFT JOIN public.ticket_photos p
          ON split_part(o.name, '/', 2) = 'tickets'
         AND p.storage_path = CASE WHEN o.name LIKE '%.thumb.jpg'
                                   THEN left(o.name, -10) || '.jpg'
                                   ELSE o.name END
        WHERE o.bucket_id = 'household-evidence'
          AND (
              (split_part(o.name, '/', 2) = 'tickets'
                  AND LEAST(o.created_at, p.created_at) < v_task_cutoff)
              OR (split_part(o.name, '/', 2) = 'receipts'
                  AND o.created_at < v_receipt_cutoff)
          )
        ORDER BY 2
        LIMIT p_limit
    ) expired;

    IF cardinality(v_paths) > 0 THEN
        -- A palengke run's photo is its receipt (receipts/...), so it is kept
        -- the receipts' 60 days.
        UPDATE public.tickets
        SET photo_evidence_url = NULL
        WHERE photo_evidence_url IS NOT NULL
          AND public.household_evidence_path(photo_evidence_url) = ANY (v_paths);

        -- A receipt row is only its photo; the costs are on grocery_items.
        DELETE FROM public.grocery_receipts
        WHERE storage_path = ANY (v_paths);
    END IF;

    -- A task photo row goes with its file, or once the week is over and the
    -- file is already gone.
    DELETE FROM public.ticket_photos p
    WHERE p.storage_path = ANY (v_paths)
       OR (p.created_at < v_task_cutoff
           AND NOT EXISTS (
               SELECT 1 FROM storage.objects o
               WHERE o.bucket_id = 'household-evidence' AND o.name = p.storage_path
           ));

    RETURN v_paths;
END;
$$;

-- Only the Edge Function (service role) calls this.
REVOKE ALL ON FUNCTION public.release_expired_evidence(INTEGER, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_expired_evidence(INTEGER, INTEGER, INTEGER) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_evidence(INTEGER, INTEGER, INTEGER) TO service_role;

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file; it forgets which photos were
-- added to which task, though the files stay in storage until purged).
--
-- BEGIN;
-- DROP TRIGGER IF EXISTS tickets_zz_mirror_completion_photo ON public.tickets;
-- DROP TABLE IF EXISTS public.ticket_photos;   -- its triggers and policies go with it
-- DROP FUNCTION IF EXISTS public.tickets_mirror_completion_photo();
-- DROP FUNCTION IF EXISTS public.ticket_photos_clear_completion();
-- DROP FUNCTION IF EXISTS public.ticket_photos_stamp_insert();
-- DROP FUNCTION IF EXISTS public.ticket_photos_check_add(UUID, TEXT);
-- DROP FUNCTION IF EXISTS public.ticket_completion_photo_path(UUID, TEXT);
-- COMMIT;
-- Then run add-evidence-photo-retention.sql above its "@schedule" line: it
-- puts back release_expired_evidence() with task photos at 30 days. (It also
-- re-creates household_evidence_path(), unchanged.)
-- --------------------------------------------------------------------------
