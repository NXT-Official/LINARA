# Applying the 2026-12-03 hardening SQL files

Five files closing the gaps left open by the 2026-12-02 security files. Each
is one transaction (`BEGIN` … `COMMIT`), safe to run twice, and written so the
web app (the build in this repo and the older one live may still serve), the
Business Console and the Android builds already installed keep working after
it. Each has a PGlite test in `supabase/tests/` (in `npm run test:sql`). The
headers of the files say what each changes, why, and how to undo it; this sheet
is the run order, the checks, the hand tests and the conditions for live.

| Gap | File | What it does |
|---|---|---|
| D | `fix-claim-invite-grant.sql` | `claim_helper_invite` no longer executable without signing in (PUBLIC and anon revoked; authenticated and service_role kept). |
| C | `fix-remote-manager-house-sops.sql` | A remote manager can read house standards but no longer add, change or delete them (three RESTRICTIVE policies, like appointments and invite flags). |
| B | `fix-invite-flags-writes.sql` | A member can add flags on her own invite and read as before, but no longer change or delete them; only managers resolve. `field` must be one the apps send, notes are cut to 2000 characters, an "other" flag with no words is refused. |
| A | `fix-quick-utos-household-check.sql` | A quick request is filed under the sender's current household (insert), and an UPDATE can only move one into the current household. |
| E | `add-household-changed-guard.sql` | Overloads with `p_household_id` of six functions that act on "the household the account is in now"; they refuse with `HOUSEHOLD_CHANGED` when the account switched. The originals are untouched. |

## 1. On the development database (linara dev, `tueckh…`)

Open the Supabase SQL editor on **linara dev**, check the project name at the
top, and run each file whole, in this order. Wait for "Success" before the next.

1. `fix-claim-invite-grant.sql` (grants only; nothing can break)
2. `fix-remote-manager-house-sops.sql`
3. `fix-invite-flags-writes.sql`
4. `fix-quick-utos-household-check.sql` (stops with "Run
   fix-member-writes-appointments-utos.sql first" if that file is not on the
   database: it is on dev since 2026-12-02)
5. `add-household-changed-guard.sql` (stops and names the missing function if
   a prerequisite is missing)

The files don't depend on each other, except that file 4 needs
`fix-member-writes-appointments-utos.sql` before it.

### 1.1 Check each one took effect

```sql
-- 1. Claim grant: expect false, true, true.
SELECT has_function_privilege('anon', 'public.claim_helper_invite(text)', 'EXECUTE') AS anon,
       has_function_privilege('authenticated', 'public.claim_helper_invite(text)', 'EXECUTE') AS signed_in,
       has_function_privilege('service_role', 'public.claim_helper_invite(text)', 'EXECUTE') AS service;
SELECT proacl FROM pg_proc WHERE oid = 'public.claim_helper_invite(text)'::regprocedure;
-- expect no entry starting with "=X/" (that is PUBLIC) and no "anon=X/".

-- 2. House standards: expect 3 rows, all RESTRICTIVE, INSERT / UPDATE / DELETE.
SELECT policyname, cmd, permissive FROM pg_policies
 WHERE tablename = 'house_sops' AND policyname LIKE 'house_sops_remote_admin_%' ORDER BY 1;

-- 3. Invite flags: expect invite_flags_insert (INSERT), invite_flags_isolation
--    (SELECT), invite_flags_manager_delete (DELETE), invite_flags_manager_update
--    (UPDATE), and the three RESTRICTIVE invite_flags_remote_admin_* unchanged.
SELECT policyname, cmd, permissive FROM pg_policies WHERE tablename = 'invite_flags' ORDER BY 1;
SELECT tgname FROM pg_trigger WHERE tgname = 'invite_flags_zz_validate';      -- 1 row
SELECT public.invite_flag_note_is_blank(E' ​ ') AS blank,        -- true
       public.invite_flag_note_is_blank('Walang day off') AS words;          -- false
-- For the record: flags already there with a field the trigger would now
-- refuse (they stay; only new values are checked).
SELECT field, count(*) FROM public.invite_flags
 WHERE field NOT IN ('wage','shift','restDay','station','employment','other','wage_below_minimum')
 GROUP BY field;

-- 4. Quick requests: expect true, and 1 row for the trigger.
SELECT with_check LIKE '%household_id = current_household_id()%' AS household_checked
  FROM pg_policies WHERE policyname = 'quick_utos_manager_insert';
SELECT tgname FROM pg_trigger WHERE tgname = 'quick_utos_zz_guard_household_move';
-- For the record: requests filed under a household other than the one their
-- sender could write (rows the gap may have let in).
SELECT q.id, q.household_id, hp.household_id AS recipient_home
  FROM public.quick_utos q JOIN public.helper_profiles hp ON hp.id = q.recipient_id
 WHERE q.household_id IS NOT NULL AND q.household_id <> hp.household_id
   AND NOT EXISTS (SELECT 1 FROM public.helper_households hh
                    WHERE hh.helper_id = q.recipient_id AND hh.household_id = q.household_id);

-- 5. Household-changed guard: expect 6 new signatures, each SECURITY DEFINER,
--    anon false, authenticated true; and the six originals still there.
SELECT p.oid::regprocedure AS fn, p.prosecdef,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS signed_in
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN ('create_appointment_with_preps', 'create_manager_invite', 'remove_manager',
                     'set_manager_role', 'leave_household', 'spawn_routine_tasks')
 ORDER BY 1;
-- expect 12 rows: each name twice, the new one ending in ", uuid)" (or "(uuid)").
SELECT has_function_privilege('authenticated', 'public.assert_household_unchanged(uuid)', 'EXECUTE');
-- expect false
```

### 1.2 Test by hand on dev

Use the web development link (Vercel Preview, linara dev), a development
build of the Android app on linara dev (check `EXPO_PUBLIC_SUPABASE_URL`), or
the `curl` replays. Replace `<dev-ref>`, `<dev anon key>`, the tokens and ids.

**After file 1 (claim grant)**

1. Phone, signed out: a new member invite code, terms screen, claim with a new
   email. She lands on Ngayon.
2. The attack: a signed-out claim must be refused before the function runs.
   ```bash
   curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/rpc/claim_helper_invite" \
     -H "apikey: <dev anon key>" -H "Content-Type: application/json" \
     -d '{"p_invite_code":"ZZZZZZ"}'
   # expect code 42501, "permission denied for function claim_helper_invite"
   # (before the file: "Not authenticated")
   ```

**After file 2 (house standards)**

1. Web, as the main manager and as a co-manager: Routines, new routine,
   generate a standard, Save to library. Works.
2. Web, as a remote manager: Save to library still shows the "managers only"
   message (the web refused before too).
3. The attack, with a remote manager's token:
   ```bash
   curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/house_sops" \
     -H "apikey: <dev anon key>" -H "Authorization: Bearer <remote manager token>" \
     -H "Content-Type: application/json" \
     -d '{"household_id":"<her household>","title":"x","description":"x"}'
   # expect 42501, row-level security policy "house_sops_remote_admin_insert"
   ```
4. Phone, as a member: a task with a standard still shows its steps.

**After file 3 (invite flags)**

1. Phone, signed out: terms screen, "May mali?", pick Sahod, send. Works. Then
   send with no option chosen and only spaces: the app stops it itself.
2. Phone, signed in, Record ko, "May mali? Sabihin sa manager": each option
   with a note, then "Iba pa" (other) with a note. Each goes in.
3. Web, Needs You: the flags show; Mark resolved removes one.
4. Web: invite a member below the minimum wage; the minimum-wage flag shows.
5. The attacks, with the member's token (from the dev build's session):
   ```bash
   # change or delete a flag on her own invite: expect [] (nothing changed)
   curl -s -X PATCH "https://<dev-ref>.supabase.co/rest/v1/invite_flags?id=eq.<flag id>" \
     -H "apikey: <dev anon key>" -H "Authorization: Bearer <member token>" \
     -H "Content-Type: application/json" -H "Prefer: return=representation" -d '{"note":"x"}'
   curl -s -X DELETE "https://<dev-ref>.supabase.co/rest/v1/invite_flags?id=eq.<flag id>" \
     -H "apikey: <dev anon key>" -H "Authorization: Bearer <member token>" -H "Prefer: return=representation"
   # an unknown field: expect 23514 "Unknown flag field: bogus"
   curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/invite_flags" \
     -H "apikey: <dev anon key>" -H "Authorization: Bearer <member token>" \
     -H "Content-Type: application/json" -d '{"invite_id":"<her helper id>","field":"bogus","note":"x"}'
   # an empty "other" (a zero-width space): expect 23514 "A notice needs a reason"
   curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/invite_flags" \
     -H "apikey: <dev anon key>" -H "Authorization: Bearer <member token>" \
     -H "Content-Type: application/json" -d '{"invite_id":"<her helper id>","field":"other","note":"​"}'
   ```

**After file 4 (quick requests)**

Needs a manager who runs two households (H1, H2) and a member employed by H2
and shared into H1.

1. Web, in H2: send her a quick request. Works. Switch to H1: send her one.
   Works (H1 shares her). Start new day in H2 clears H2's and the old ones,
   not H1's.
2. Phone, as her: Sige, then Tapos na, on both requests. No error.
3. Web, as a remote manager: an emergency request to an on-shift member
   still goes; an ordinary one is still refused.
4. The attack, with the token of a co-manager of H2 only:
   ```bash
   curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/quick_utos" \
     -H "apikey: <dev anon key>" -H "Authorization: Bearer <H2 co-manager token>" \
     -H "Content-Type: application/json" \
     -d '{"household_id":"<H1>","recipient_id":"<her helper id>","sender_name":"x","content":"x"}'
   # expect 42501 row-level security (before the file: 201, filed under H1)
   curl -s -X PATCH "https://<dev-ref>.supabase.co/rest/v1/quick_utos?id=eq.<an H2 request>" \
     -H "apikey: <dev anon key>" -H "Authorization: Bearer <H2 co-manager token>" \
     -H "Content-Type: application/json" -d '{"household_id":"<H1>"}'
   # expect 42501 "A quick request can only be moved into the household you are in"
   ```

**After file 5 (household-changed guard)**

The web in this repo doesn't send `p_household_id` yet (see section 4), so
nothing changes in the app. Check the new shapes with a primary manager of two
households (H1, H2) whose account is in H2:

```bash
# remove a co-manager of both, naming H1 while the account is in H2:
curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/rpc/remove_manager" \
  -H "apikey: <dev anon key>" -H "Authorization: Bearer <primary token>" \
  -H "Content-Type: application/json" -d '{"p_user_id":"<co-manager>","p_household_id":"<H1>"}'
# expect {"code":"P0001","message":"HOUSEHOLD_CHANGED","details":"<H2>","hint":"household_changed"}
# and the co-manager still in both (People, Managers, in each house).
# The old shape still works as before:
curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/rpc/create_manager_invite" \
  -H "apikey: <dev anon key>" -H "Authorization: Bearer <primary token>" \
  -H "Content-Type: application/json" -d '{"p_role":"co_manager"}'
# expect one row (id, code, role, expires_at); revoke it from People afterwards.
```

Then in the web: Schedule, add an event; People, make and cancel a manager
code, change a role, remove a manager; a co-manager leaves a household;
Routines load (spawn). All as before.

### 1.3 Record it

Add a line to `KNOWN_GAPS.md` for each file, as for earlier files: the date,
"applied on linara dev (by the owner)", and what the check queries showed
(including the two "for the record" queries of files 3 and 4).

## 2. Before any of them is run on the live database (linara-staging, `yipleb…`)

All of these must be true:

1. The file ran on linara dev, every check in 1.1 gave the expected result,
   and the hand tests in 1.2 passed.
2. `npm run test:sql` passes on the commit being promoted (51 scripts with
   these five; see the note in `APPLY-2026-12-02.md` on `pay-periods.test.mjs`
   in December).
3. What each file needs on live first (the live database lags the repo; the
   staging-migration dump of 2026-11-05 shows what was there then):
   * file 1 (`fix-claim-invite-grant.sql`): `claim_helper_invite(text)`
     (`fix-claim-flow-rls-gaps.sql`, in the dump). Nothing else.
   * file 2 (`fix-remote-manager-house-sops.sql`): `add-household-managers.sql`
     (`is_remote_admin()`, in the dump). Works with or without
     `fix-member-writes-appointments-utos.sql`.
   * file 3 (`fix-invite-flags-writes.sql`): `fix-claim-flow-rls-gaps.sql` and
     `add-household-managers.sql` (both in the dump). Independent of
     `fix-invite-code-guessing.sql`.
   * file 4 (`fix-quick-utos-household-check.sql`):
     **`fix-member-writes-appointments-utos.sql` must be applied on live
     first** (APPLY-2026-12-02-security.md, file 1); the file stops otherwise.
     Also `add-shared-staff-and-places.sql` and `add-household-managers.sql`
     (in the dump).
   * file 5 (`add-household-changed-guard.sql`): `add-household-managers.sql`,
     `add-appointment-atomic-writes.sql`, `add-repeating-tasks.sql` (all six
     base functions are in the dump). Either version of
     `create_manager_invite` (with or without `fix-billing-wording.sql`).
4. Decision 1 of the 2026-12-02 plan (who applies schema changes on live, and
   when) is made, Aira has given the go-ahead for live, and someone has a SQL
   editor session open on the right project.
5. Right after each file on live: repeat 1.1, then with an **installed**
   preview APK: (file 1) a member sign-up with a fresh code; (file 3) "May
   mali?" on the terms screen and on Record ko; (file 4) Sige and Tapos na on a
   quick request.

Run the same files in the same order, then the same checks, then record each
in `KNOWN_GAPS.md` with "applied on linara-staging (live)".

## 3. Reverse

Each file ends with a commented-out REVERSE section; copy it out, uncomment,
and run it whole. Undo in the opposite order (5, 4, 3, 2, 1).

| File | Reverse |
|---|---|
| 5 | Drop the six overloads and `assert_household_unchanged`. Safe once the web's calls fall back to the old shape on PGRST202 (section 4); a web build that sends `p_household_id` without the fallback would fail every such call. |
| 4 | Drop the trigger and its function; re-create `quick_utos_manager_insert` as `fix-member-writes-appointments-utos.sql` made it. The gap is open again. |
| 3 | Drop the trigger, its two functions and the three new policies; re-create `invite_flags_isolation` as FOR ALL (`fix-claim-flow-rls-gaps.sql`). |
| 2 | Drop the three RESTRICTIVE policies. |
| 1 | Grant EXECUTE to PUBLIC and anon again (the live grants of `06-permissions.sql`). |

## 4. What the web change for file 5 looks like

Not part of the files. Each of these server functions already calls
`requireShownHousehold`; it should keep the scope it returns and pass
`p_household_id: scope.householdId` (the household the screen showed, or for a
tab from before the stale-screen release, the account's household at check
time: both close the window between the check and the call). When the call
answers PGRST202 or 42883 (`isMissingFunctionError`, `src/lib/optional-rpc.ts`:
the database doesn't have the overload yet), repeat it once without
`p_household_id` (and remember it with `markMissing` so later calls go straight
to the old shape). When it answers `message === "HOUSEHOLD_CHANGED"` (code
P0001, hint `household_changed`), throw `HouseholdChangedError` with
`error.details` as the current household id (and its name, read as
`requireShownHousehold` does), so the screen shows the same "your household
changed" message it shows today.

| File | Server function | Call today | Add |
|---|---|---|---|
| `src/features/people/household.actions.ts` | `leaveHouseholdFn` | `rpc("leave_household")` | `{ p_household_id }` |
| same | `setManagerRoleFn` | `rpc("set_manager_role", { p_user_id, p_role })` | `p_household_id` |
| same | `removeManagerFn` | `rpc("remove_manager", { p_user_id })` | `p_household_id` |
| same | `createManagerInviteFn` | `rpc("create_manager_invite", { p_role })` | `p_household_id` |
| `src/features/appointments/appointment.actions.ts` | `createAppointmentFn` | `rpc("create_appointment_with_preps", { p_title, p_scheduled_time, p_recipe_type, p_preps })` | `p_household_id` |
| `src/features/tasks/task.actions.ts` | `spawnRoutineTasksFn` | `rpc("spawn_routine_tasks")` | `{ p_household_id }`; on PGRST202 retry the old shape BEFORE `isMissing(error)` returns null, or a database without the overload falls back to `insertRoutineTasksFn` |

Left as they are (already refuse a mismatch in the database):
`revokeManagerInviteFn`, `rescheduleAppointmentFn`, `deleteAppointmentFn`,
`setAppointmentLocationFn`, and the leave, rest-off, pay, wage, invite renewal
and end-employment functions. (`deleteAppointmentFn` and
`revokeManagerInviteFn` match nothing after a switch and return without an
error: the wrong household is never touched, but the screen believes it
worked until it refreshes.)
