-- The files in household-evidence get the same rules as their rows (audit
-- 2026-12-03 S3; KNOWN_GAPS O80 "Left open").
--
-- THE GAP
--   storage.objects had two FOR ALL policies on the bucket:
--     household_evidence_isolation    (LINARA_MOBILE/supabase/storage-policies.sql)
--       anyone whose current household is the first folder;
--     household_evidence_shared_staff (add-shared-staff-and-places.sql)
--       a helper, for every household in my_household_ids().
--   So every member of a house, and every helper shared into it, could read,
--   overwrite and delete every task photo, completion photo and receipt in its
--   folder, whatever ticket_photos_read / _delete and grocery_receipts say.
--   The payout QR policies (add-direct-gcash-pay.sql) were already per
--   operation; they are folded in here so the bucket has one rule.
--
-- WHAT THIS DOES
--   1. public.household_evidence_access(op, name, owner): the one rule for the
--      bucket, SECURITY DEFINER (it reads tickets and calls the other
--      definer helpers), STABLE, executable by authenticated only.
--   2. Drops household_evidence_isolation, household_evidence_shared_staff,
--      payout_qr_read and payout_qr_own_insert / _update / _delete.
--   3. Creates, for SELECT, INSERT, UPDATE and DELETE, TO authenticated:
--        household_evidence_<op>      PERMISSIVE  bucket = household-evidence AND the rule
--        household_evidence_cap_<op>  RESTRICTIVE bucket <> household-evidence OR the rule
--      The restrictive cap keeps the rule in force if an older file that
--      creates a FOR ALL policy on this bucket (storage-policies.sql,
--      add-shared-staff-and-places.sql, add-direct-gcash-pay.sql) is run
--      again: a restrictive policy is ANDed with every permissive one. Any
--      new kind of object in this bucket must be added to the function.
--      Other buckets are not affected (there are none today).
--   "owner" is the object's uploader as Storage records it: owner_id (text)
--   and owner (uuid) are both set from the caller's token on every upload;
--   the policy passes COALESCE(owner_id, owner::text), or whichever exists.
--
-- THE RULE (op x object; "in the house": the first folder is her current
-- household, or she is a helper and it is a house in my_household_ids(), as
-- the two old policies had it)
--
--   Every object: 3 parts "<a>/<b>/<file>", ASCII letters, digits, ".", "_",
--   "-" only, no part empty or starting with ".", no "..", 300 characters at
--   most. Anything else (traversal, "//", 2 or 4 parts, a leading or trailing
--   slash, spaces, "%", unicode, NULL or empty): nobody, any op.
--
--   Task photo  "<household>/tickets/<ticket id>[-<rest>].jpg" (+ ".thumb.jpg")
--     The ticket must exist, be THAT household's, and the caller must be in
--     the house and pass can_see_ticket_thread(ticket) (= ticket_photos_read:
--     main, co and remote managers of the task's household, the member it is
--     assigned to; not the other members, not a helper shared in on someone
--     else's task, not another household).
--       read    the above
--       insert  the above, and the file ends in ".jpg"
--       update  the above, ".jpg", and she uploaded the object (old and new)
--       delete  the above, and she uploaded it or is a main/co-manager
--               (= ticket_photos_delete: a remote manager or a member deletes
--               only her own)
--   Old task-folder file with no ticket id in its name ("<household>/tickets/
--   <ms>.jpg", palengke runs before 2026-10-02)
--       read    main, co and remote managers of that (current) household
--       delete  main and co-managers of that household
--       insert, update: nobody (no current client writes this shape)
--   Receipt  "<household>/receipts/<file>"   (grocery_receipts is household-wide)
--       read    in the house
--       insert  in the house, ".jpg"
--       update  in the house, ".jpg", and she uploaded it
--       delete  in the house, and she uploaded it or is a main/co-manager of
--               her current household (= grocery_receipts_delete)
--   Payout QR  "payout/<user id>/<file>"
--       read    that user, or a manager who can pay her (can_pay_person)
--       insert, update, delete: that user only
--   Anything else in the bucket (another second folder, a top-level file):
--   nobody.
--
-- WHY UPDATE IS ALLOWED AT ALL
--   The member app uploads with upsert: true (services/media-upload.ts),
--   which is INSERT ... ON CONFLICT DO UPDATE: the UPDATE policy is used when
--   the path already exists. The offline queue re-uploads to the same path
--   "<ticket>-<queue id>.jpg" when a drain failed after the upload, and the
--   payout QR is always "payout/<her id>/qr.jpg". So the uploader may
--   overwrite her own object; nobody may overwrite anyone else's.
--
-- BACKWARD COMPATIBLE (checked against every caller, 2026-12-04)
--   Member app (production AAB and current build): completion photo
--   "<task's household>/tickets/<ticket>-<ms>.jpg" (online) and
--   "-<queue id>.jpg" (offline), added photos "<ticket>-<suffix>.jpg", their
--   ".thumb.jpg", receipts "<house>/receipts/<ms>.jpg", payout
--   "payout/<her id>/qr.jpg"; signed URLs right after upload; remove of her
--   own added photo after its row is deleted. Web (as the signed-in manager):
--   task photos "<household>/tickets/<ticket>-<ms>-<hex>.jpg", receipts
--   "<household>/receipts/<ms>.jpg", cleanup removes, signing of task photos,
--   completion photos and receipts, the payout QR read. All allowed.
--   The nightly purge (purge-expired-evidence) and release_expired_evidence()
--   run as service_role, which bypasses row-level security: unchanged.
--
-- NARROWER THAN BEFORE, ON PURPOSE
--   * A member reads, overwrites or deletes only the task photos of her own
--     tasks (and receipts); a helper shared in, only her own task's.
--   * A remote manager or a member can't delete someone else's task photo;
--     a member or remote manager can't delete someone else's receipt.
--   * Nobody overwrites an object someone else uploaded.
--   * Members can no longer open old palengke photos stored as
--     "<household>/tickets/<ms>.jpg" (managers still can). The 30-day purge
--     should have removed every such file already: preview below.
--   * Objects of any other shape in a household folder can't be read, written
--     or deleted from the apps any more: preview below.
--
-- NOT CHANGED: ticket_photos, grocery_receipts and helper_payout_accounts
-- rules; the bucket's settings; the purge function and its Edge Function.
--
-- PREVIEW, read only, before applying (each should be 0 or understood):
--   -- Objects no client can reach after this file (other shapes):
--   SELECT name FROM storage.objects WHERE bucket_id = 'household-evidence'
--     AND name !~ '^[A-Za-z0-9_-][A-Za-z0-9._-]*/(tickets|receipts)/[A-Za-z0-9_-][A-Za-z0-9._-]*$'
--     AND name !~ '^payout/[0-9a-f-]{36}/[A-Za-z0-9_-][A-Za-z0-9._-]*$';
--   -- Task-folder files with no ticket id (members lose access):
--   SELECT name, created_at FROM storage.objects WHERE bucket_id = 'household-evidence'
--     AND split_part(name, '/', 2) = 'tickets'
--     AND split_part(name, '/', 3) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[-.]';
--
-- DEPENDS ON (run after): fix-household-rls-recursion.sql
-- (current_household_id), add-household-managers.sql (current_user_type,
-- is_household_admin), fix-helper-write-access.sql (is_household_manager),
-- add-shared-staff-and-places.sql (my_household_ids), add-ticket-comments.sql
-- (can_see_ticket_thread), add-direct-gcash-pay.sql (can_pay_person). Re-running
-- storage-policies.sql, add-shared-staff-and-places.sql or
-- add-direct-gcash-pay.sql afterwards re-creates their policies beside these;
-- the caps keep this rule in force, but run this file again to drop them.
--
-- CHECKS TO RUN AFTER (expected results in brackets)
--   SELECT policyname, permissive, cmd FROM pg_policies
--    WHERE schemaname = 'storage' AND tablename = 'objects' ORDER BY 1;
--     [household_evidence_cap_delete RESTRICTIVE DELETE, _cap_insert RESTRICTIVE INSERT,
--      _cap_read RESTRICTIVE SELECT, _cap_update RESTRICTIVE UPDATE,
--      household_evidence_delete PERMISSIVE DELETE, _insert PERMISSIVE INSERT,
--      _read PERMISSIVE SELECT, _update PERMISSIVE UPDATE; 8 rows]
--   SELECT has_function_privilege('anon', 'public.household_evidence_access(text,text,text)', 'EXECUTE') AS anon,
--          has_function_privilege('authenticated', 'public.household_evidence_access(text,text,text)', 'EXECUTE') AS signed_in;
--     [false, true]
--
-- Apply by hand in the Supabase SQL editor. One transaction; safe to run
-- twice. Tested in PGlite: supabase/tests/evidence-storage-policies.test.mjs.

BEGIN;

-- --------------------------------------------------------------------------
-- 0. Prerequisites.
-- --------------------------------------------------------------------------
DO $$
DECLARE
    v_fn TEXT;
BEGIN
    FOREACH v_fn IN ARRAY ARRAY[
        'public.current_household_id()',
        'public.current_user_type()',
        'public.is_household_admin()',
        'public.is_household_manager()',
        'public.my_household_ids()',
        'public.can_see_ticket_thread(uuid)',
        'public.can_pay_person(uuid)'
    ] LOOP
        IF to_regprocedure(v_fn) IS NULL THEN
            RAISE EXCEPTION '% is missing: run the files listed under DEPENDS ON first', v_fn;
        END IF;
    END LOOP;
END;
$$;

-- --------------------------------------------------------------------------
-- 1. The rule.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.household_evidence_access(p_op TEXT, p_name TEXT, p_owner TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid CONSTANT UUID := auth.uid();
    v_uuid CONSTANT TEXT := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
    v_part TEXT[];
    v_house UUID;
    v_mine BOOLEAN;
    v_jpg BOOLEAN;
    v_ticket UUID;
    v_ticket_house UUID;
BEGIN
    IF v_uid IS NULL OR p_name IS NULL OR p_op IS NULL
       OR p_op NOT IN ('select', 'insert', 'update', 'delete') THEN
        RETURN FALSE;
    END IF;

    -- Three parts, safe characters only, nothing hidden, no way up.
    IF char_length(p_name) > 300
       OR p_name !~ '^[A-Za-z0-9_-][A-Za-z0-9._-]*/[A-Za-z0-9_-][A-Za-z0-9._-]*/[A-Za-z0-9_-][A-Za-z0-9._-]*$'
       OR position('..' IN p_name) > 0 THEN
        RETURN FALSE;
    END IF;
    v_part := string_to_array(p_name, '/');
    v_mine := p_owner IS NOT NULL AND p_owner = v_uid::text;
    v_jpg := v_part[3] ~ '[.]jpg$';

    -- Her payout QR: payout/<her user id>/<file>.
    IF v_part[1] = 'payout' THEN
        IF v_part[2] = v_uid::text THEN
            RETURN TRUE;
        END IF;
        RETURN p_op = 'select'
           AND v_part[2] ~ ('^' || v_uuid || '$')
           AND COALESCE(public.can_pay_person(v_part[2]::uuid), FALSE);
    END IF;

    -- A household folder she is in (the two old policies' reach, no wider).
    IF v_part[1] !~ ('^' || v_uuid || '$') THEN
        RETURN FALSE;
    END IF;
    v_house := v_part[1]::uuid;
    IF NOT COALESCE(
        v_house = public.current_household_id()
        OR (public.current_user_type() = 'helper'
            AND v_house IN (SELECT public.my_household_ids())),
        FALSE) THEN
        RETURN FALSE;
    END IF;

    -- Receipts: household-wide, as grocery_receipts.
    IF v_part[2] = 'receipts' THEN
        RETURN CASE p_op
            WHEN 'select' THEN TRUE
            WHEN 'insert' THEN v_jpg
            WHEN 'update' THEN v_jpg AND v_mine
            ELSE v_mine OR (public.is_household_manager() AND v_house = public.current_household_id())
        END;
    END IF;

    IF v_part[2] <> 'tickets' THEN
        RETURN FALSE;
    END IF;

    -- Task photos: the ticket in the name decides, as ticket_photos does.
    v_ticket := substring(v_part[3] FROM ('^(' || v_uuid || ')[-.]'))::uuid;
    IF v_ticket IS NULL THEN
        -- An old file with no ticket id: the household's managers only.
        RETURN v_house = public.current_household_id()
           AND CASE p_op
                   WHEN 'select' THEN public.is_household_admin()
                   WHEN 'delete' THEN public.is_household_manager()
                   ELSE FALSE
               END;
    END IF;

    SELECT t.household_id INTO v_ticket_house FROM public.tickets t WHERE t.id = v_ticket;
    IF v_ticket_house IS DISTINCT FROM v_house OR NOT public.can_see_ticket_thread(v_ticket) THEN
        RETURN FALSE;
    END IF;
    RETURN CASE p_op
        WHEN 'select' THEN TRUE
        WHEN 'insert' THEN v_jpg
        WHEN 'update' THEN v_jpg AND v_mine
        ELSE v_mine OR public.is_household_manager()
    END;
END;
$$;
REVOKE ALL ON FUNCTION public.household_evidence_access(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.household_evidence_access(TEXT, TEXT, TEXT) TO authenticated;

-- --------------------------------------------------------------------------
-- 2 and 3. The policies.
-- --------------------------------------------------------------------------
DO $$
DECLARE
    v_has_owner BOOLEAN;
    v_has_owner_id BOOLEAN;
    v_owner TEXT;
    v_op TEXT;
    v_cmd TEXT;
    v_suffix TEXT;
    v_rule TEXT;
    v_old TEXT;
BEGIN
    IF to_regclass('storage.objects') IS NULL THEN
        RAISE NOTICE 'storage.objects is not here: no storage policy changed';
        RETURN;
    END IF;

    SELECT bool_or(column_name = 'owner'), bool_or(column_name = 'owner_id')
      INTO v_has_owner, v_has_owner_id
      FROM information_schema.columns
     WHERE table_schema = 'storage' AND table_name = 'objects'
       AND column_name IN ('owner', 'owner_id');
    v_owner := CASE
        WHEN v_has_owner_id AND v_has_owner THEN 'COALESCE(owner_id::text, owner::text)'
        WHEN v_has_owner_id THEN 'owner_id::text'
        WHEN v_has_owner THEN 'owner::text'
        ELSE 'NULL::text'
    END;

    FOREACH v_old IN ARRAY ARRAY[
        'household_evidence_isolation', 'household_evidence_shared_staff',
        'payout_qr_read', 'payout_qr_own_insert', 'payout_qr_own_update', 'payout_qr_own_delete'
    ] LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', v_old);
    END LOOP;

    FOREACH v_op IN ARRAY ARRAY['select', 'insert', 'update', 'delete'] LOOP
        v_suffix := CASE v_op WHEN 'select' THEN 'read' ELSE v_op END;
        v_rule := format('public.household_evidence_access(%L, name, %s)', v_op, v_owner);

        EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', 'household_evidence_' || v_suffix);
        v_cmd := format('CREATE POLICY %I ON storage.objects AS PERMISSIVE FOR %s TO authenticated',
                        'household_evidence_' || v_suffix, v_op);
        EXECUTE v_cmd || CASE v_op
            WHEN 'insert' THEN format(' WITH CHECK (bucket_id = %L AND %s)', 'household-evidence', v_rule)
            WHEN 'update' THEN format(' USING (bucket_id = %L AND %s) WITH CHECK (bucket_id = %L AND %s)',
                                      'household-evidence', v_rule, 'household-evidence', v_rule)
            ELSE format(' USING (bucket_id = %L AND %s)', 'household-evidence', v_rule)
        END;

        EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', 'household_evidence_cap_' || v_suffix);
        v_cmd := format('CREATE POLICY %I ON storage.objects AS RESTRICTIVE FOR %s TO authenticated',
                        'household_evidence_cap_' || v_suffix, v_op);
        EXECUTE v_cmd || CASE v_op
            WHEN 'insert' THEN format(' WITH CHECK (bucket_id <> %L OR %s)', 'household-evidence', v_rule)
            WHEN 'update' THEN format(' USING (bucket_id <> %L OR %s) WITH CHECK (bucket_id <> %L OR %s)',
                                      'household-evidence', v_rule, 'household-evidence', v_rule)
            ELSE format(' USING (bucket_id <> %L OR %s)', 'household-evidence', v_rule)
        END;
    END LOOP;
END;
$$;

COMMIT;

-- --------------------------------------------------------------------------
-- REVERSE (do not run unless undoing this file; it re-opens audit S3).
--
-- BEGIN;
-- DO $$ DECLARE v TEXT; BEGIN
--   FOREACH v IN ARRAY ARRAY['read', 'insert', 'update', 'delete'] LOOP
--     EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', 'household_evidence_' || v);
--     EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', 'household_evidence_cap_' || v);
--   END LOOP;
-- END $$;
-- DROP FUNCTION IF EXISTS public.household_evidence_access(TEXT, TEXT, TEXT);
-- COMMIT;
-- Then run LINARA_MOBILE/supabase/storage-policies.sql (step 3), the
-- storage block at the end of section 5 of add-shared-staff-and-places.sql,
-- and section 2 of add-direct-gcash-pay.sql.
-- --------------------------------------------------------------------------
