# Applying the 2026-12-02 security SQL files

Three files for the three findings of the 2026-12-02 security review. Each is
one transaction (`BEGIN` … `COMMIT`), safe to run twice, and written so the web
app, the Business Console and the Android builds already installed keep
working after it. Each has a PGlite test in `supabase/tests/` (in
`npm run test:sql`). The headers of the files say what each changes and why;
this sheet is the run order, the checks and the hand tests.

**Where the installed Android builds point:** the `preview` and `production`
APKs on testers' phones use the **live** database (linara-staging), not linara
dev. A rehearsal on dev therefore needs either a development build pointed at
linara dev (check `EXPO_PUBLIC_SUPABASE_URL` in the build before trusting a
result) or the `curl` replays below, which send exactly what the installed app
sends. The installed APKs themselves can only be checked right after a file
runs on live (section 2, step 7).

## 1. On the development database (linara dev, `tueckh…`)

Open the Supabase SQL editor on **linara dev**, check the project name at the
top, and run each file whole, in this order. Wait for "Success" before the next.

| # | File | What it does |
|---|---|---|
| 1 | `fix-member-writes-appointments-utos.sql` | A member's own login can no longer insert, change or delete appointments, house standards (SOPs) or quick requests; she can still mark a request sent to her seen or done. Managers unchanged. |
| 2 | `fix-payout-result-trust.sql` | `record_payout_attempt_result`: refused while pay & HR is off, a remote manager only for the payout they just sent, legal moves only, one final result; every result logged in `payout_result_log`; `payout_attempts` read-only through the API. |
| 3 | `fix-invite-code-guessing.sql` | Member invite codes: 10 failed codes per address or account per 15 minutes, 20 per minute / 200 per hour for everyone; a refused call looks like an unknown code; the lookup no longer returns `id` / `household_id`; at most 10 flags per invite. |

The files don't depend on each other. File 3 touches the member sign-up path,
so run it last and only after step 1.2.

### 1.2 Before file 3: see which address header reaches the database

The guess limit keys on the caller's address from the request headers
(`cf-connecting-ip`, else the first `x-forwarded-for` entry, else `x-real-ip`).
Which of these Supabase passes, and whether a client can forge it, decides how
much the per-address limit is worth. Check it on dev, then remove the probe:

```sql
-- linara dev only. Strips the keys and cookies before returning anything.
CREATE FUNCTION public.zz_probe_headers() RETURNS jsonb LANGUAGE sql AS $$
  SELECT current_setting('request.headers', true)::jsonb
         - 'authorization' - 'apikey' - 'cookie' - 'x-client-info'
$$;
GRANT EXECUTE ON FUNCTION public.zz_probe_headers() TO anon;
```

```bash
# Use the dev project URL and the dev anon key. Run each from a phone hotspot
# (mobile carrier) and from a home/office connection.
curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/rpc/zz_probe_headers" \
  -H "apikey: <dev anon key>" -H "Content-Type: application/json" -d '{}'
# The same with forged headers:
curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/rpc/zz_probe_headers" \
  -H "apikey: <dev anon key>" -H "Content-Type: application/json" \
  -H "X-Forwarded-For: 6.6.6.6" -H "CF-Connecting-IP: 7.7.7.7" -d '{}'
```

```sql
DROP FUNCTION public.zz_probe_headers();
```

Read the answers against your real public address (any "what is my IP" page):

| What you see | Meaning | What to do |
|---|---|---|
| `cf-connecting-ip` is your real address, also in the forged call | Not forgeable. Best case. | Nothing; run file 3. |
| no `cf-connecting-ip`; first `x-forwarded-for` entry is your address, and `6.6.6.6` in the forged call | A client can choose its own key, so the per-address limit can be dodged. The account limit and the 20/min, 200/h breaker still hold. | Decide: accept it, or change `invite_guard.client_address()` to read the entry Supabase's proxy adds (the one that stays your real address in the forged call), then re-run the test. |
| no address header at all | Every caller would share the key `none`: 10 failures in 15 minutes would lock out everyone. | **Don't run file 3.** Report back. |

### 1.3 Check each one took effect

```sql
-- 1. Member writes: expect, per table, the *_isolation policy as SELECT, three
--    *_manager_* policies (INSERT, UPDATE, DELETE), for quick_utos also
--    quick_utos_own_ack (UPDATE) and quick_utos_shared (ALL, unchanged), and the
--    RESTRICTIVE *_remote_admin_* policies unchanged (3 on appointments, 3 on quick_utos).
SELECT tablename, policyname, cmd, permissive FROM pg_policies
 WHERE tablename IN ('appointments', 'house_sops', 'quick_utos') ORDER BY 1, 2;
SELECT tgname FROM pg_trigger WHERE tgname = 'quick_utos_zz_guard_member_update';
-- expect 1 row

-- 2. Payout result: expect SELECT, true, false.
SELECT cmd FROM pg_policies WHERE policyname = 'payout_attempts_isolation';
SELECT prosrc LIKE '%pay_hr_enabled()%' AND prosrc LIKE '%payout_result_log%' AS updated
  FROM pg_proc WHERE proname = 'record_payout_attempt_result';
SELECT has_table_privilege('authenticated', 'public.payout_result_log', 'SELECT') AS api_can_read;
-- For the record (was it reachable?): attempts that are not final, and the switch.
SELECT status, count(*) FROM public.payout_attempts GROUP BY status;
SELECT key, enabled FROM public.app_switches;

-- 3. Invite guessing: expect 130; 4 rows with lookup_pending_invite 'v'; true, true; false, false.
SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'invite_guard' AND c.relkind = 'S';
SELECT proname, provolatile FROM pg_proc
 WHERE proname IN ('lookup_pending_invite', 'flag_invite', 'claim_helper_invite', 'join_household_with_invite')
   AND prosrc LIKE '%invite_guard.refused()%';
SELECT has_function_privilege('anon', 'public.lookup_pending_invite(text)', 'EXECUTE') AS anon_lookup,
       has_function_privilege('anon', 'public.flag_invite(text, text, text)', 'EXECUTE') AS anon_flag;
SELECT has_schema_privilege('anon', 'invite_guard', 'USAGE') AS anon,
       has_schema_privilege('authenticated', 'invite_guard', 'USAGE') AS signed_in;
-- The counters right now (0 unless someone mistyped a code in the last minute/hour):
SELECT invite_guard.window_count('invite_guard.global_minute', 60) AS failures_this_minute,
       invite_guard.window_count('invite_guard.global_hour', 3600) AS failures_this_hour;
```

### 1.4 Test by hand on dev

Use the web development link (Vercel Preview, linara dev) as a main manager,
and a development build of the Android app on linara dev (or the `curl`
replays). Replace `<dev-ref>`, `<dev anon key>`, `<CODE>`.

**After file 1 (member writes)**

1. Web, as the main manager: open Schedule, add an event, rename it, move it,
   set its location, delete it. Add a house standard. Send a quick request to
   a member. All work as before.
2. Phone, signed in as that member: Ngayon shows the request. Tap **Sige**: it
   stays with "Tapos na". Tap **Tapos na**: it goes. No error toast either time.
3. Web: the request shows as seen, then done.
4. Web, as a remote manager (if one exists on dev): sending an ordinary quick
   request is still refused; an emergency one to an on-shift member still goes.
5. The attack, with the member's access token (from the dev build's session,
   or sign in with `curl` on `/auth/v1/token?grant_type=password`):
   ```bash
   curl -s -X PATCH "https://<dev-ref>.supabase.co/rest/v1/appointments?id=eq.<event id>" \
     -H "apikey: <dev anon key>" -H "Authorization: Bearer <member token>" \
     -H "Content-Type: application/json" -H "Prefer: return=representation" -d '{"title":"x"}'
   ```
   must answer `[]` (nothing changed). A `PATCH` of `quick_utos` with
   `{"content":"x"}` on her own request must answer the error "From your app
   you can only mark a request seen or done".

**After file 2 (payout result)**

Pay & HR is off on dev, so the web hides payouts and nothing should look
different. With a primary manager's token, calling the function directly must
now fail with the switch's message:
```bash
curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/rpc/record_payout_attempt_result" \
  -H "apikey: <dev anon key>" -H "Authorization: Bearer <manager token>" \
  -H "Content-Type: application/json" \
  -d '{"p_attempt_id":"<any attempt id of that household>","p_status":"succeeded"}'
# expect: "Pay and HR features are temporarily disabled ..." (hint pay_hr_disabled)
```
Money and Pay screens on the web still load (they read `payout_attempts`).

**After file 3 (invite guessing)**

1. Web, as a main manager: invite a new member; note the code.
2. Phone (dev build, signed out): type one wrong code: "not found" message.
   Then the real code: the terms screen shows name, station, shift, rest day
   and wage. Flag the wage, then claim the account with a new email. She lands
   on Ngayon.
3. An ended member (signed in, no household): join a new household with a new
   code from My Record or the code screen. Works.
4. The guess limit, from one machine (the same address as the phone only if
   you're on the same connection; use a laptop on another network):
   ```bash
   for i in $(seq 1 10); do
     curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/rpc/lookup_pending_invite" \
       -H "apikey: <dev anon key>" -H "Content-Type: application/json" \
       -d "{\"p_invite_code\":\"ZZZZ0$i\"}"; echo
   done
   # each prints []
   curl -s -X POST "https://<dev-ref>.supabase.co/rest/v1/rpc/lookup_pending_invite" \
     -H "apikey: <dev anon key>" -H "Content-Type: application/json" \
     -d '{"p_invite_code":"<a real open CODE>"}'
   # prints [] too (refused), while the phone on another network still gets the terms.
   ```
   Wait 15 minutes (or run, in the SQL editor,
   `SELECT setval(invite_guard.slot('addr:ip4:<that address>'), 0, false);`)
   and the real code works again from that machine.
5. Mind the breaker while testing: 20 failed codes in a minute from anyone
   refuse everyone until the minute turns over. `SELECT
   invite_guard.window_count('invite_guard.global_minute', 60);` shows the count.

### Record it

Add a line to `KNOWN_GAPS.md` for each file, as for earlier files: the date,
"applied on linara dev (by the owner)", and what the check queries showed,
including which address header step 1.2 found.

## 2. Before any of them is run on the live database (linara-staging, `yipleb…`)

All of these must be true:

1. The file ran on linara dev, every check in 1.3 gave the expected result,
   and the hand tests in 1.4 passed.
2. `npm run test:sql` passes on the commit being promoted (45 scripts with
   these three; see the note in `APPLY-2026-12-02.md` on `pay-periods.test.mjs`
   in December).
3. For file 3: step 1.2 was done on dev and its outcome accepted (the gateway
   is the same on both projects, but repeat the probe on live if in doubt; drop
   it straight after). `add-helper-invite-expiry.sql` is already applied on
   live (file 3 re-creates its four functions and reads `invite_expires_at`).
4. For file 2: `fix-payout-result-auth.sql`, `add-household-managers.sql`,
   `add-pay-hr-switch.sql` and `fix-helper-coworker-reads.sql` are applied on
   live (KNOWN_GAPS C-entry for `fix-payout-result-auth.sql` still asks whether
   it was run there: check `SELECT prosrc LIKE '%Forbidden: only a manager%'
   FROM pg_proc WHERE proname = 'record_payout_attempt_result';` gives true
   first).
5. For file 1: `fix-helper-coworker-reads.sql` and
   `add-shared-staff-and-places.sql` are applied on live (the staging-migration
   dump of 2026-11-05 shows both).
6. Decision 1 of the 2026-12-02 plan (who applies schema changes on live, and
   when) is made, Aira has given the go-ahead for live, and someone has a SQL
   editor session open on the right project.
7. Right after each file on live: repeat 1.3, then with an **installed**
   preview APK: (file 1) Sige and Tapos na on a quick request; (file 3) a
   member sign-up with a fresh invite code from start to finish, including one
   mistyped code first.

Run the same files in the same order, then the same checks, then record each in
`KNOWN_GAPS.md` with "applied on linara-staging (live)".

## 3. Reverse

Each file ends with a commented-out REVERSE section; copy it out, uncomment,
and run it whole. Undo in the opposite order (3, 2, 1).

| File | Reverse |
|---|---|
| 3 | Re-run the four function blocks from `add-helper-invite-expiry.sql` (section 4 only), then `DROP SCHEMA invite_guard CASCADE`. Guessing is unlimited again; the lookup returns `id` and `household_id` again. |
| 2 | Re-run the function block and its grants from `fix-payout-result-auth.sql`; re-create `payout_attempts_isolation` as `FOR ALL`; drop `payout_result_log` (loses the record of who set each result). |
| 1 | Drop the trigger, its function and the new policies; re-create the three `FOR ALL` policies as `fix-household-rls-recursion.sql` made them. Members can write the three tables again. |

## 4. What a later client change would close

These are not part of the files; they are the follow-ups the files' headers
point to.

* **Longer invite codes (finding 1).** The installed app accepts exactly 6
  characters (`LINARA_MOBILE/lib/invite-code.ts`: `INVITE_CODE_LENGTH = 6`,
  `isInviteCodeLength` requires `=== 6`, and the code field slices to 6 in
  `app/(auth)/welcome.tsx` and `app/(app)/record.tsx`). A build that accepts 6
  to 10 characters must reach every tester first; then the web's
  `generateInviteCode` (`src/features/people/people.actions.ts`) and
  `renew_helper_invite` can make 10-character codes (32^10, about 1.1e15),
  which makes guessing hopeless even without the limit.
* **Claim before account (finding 1).** `claimProfile` (handshake.ts) creates
  the auth account before `claim_helper_invite`; if the claim is then refused
  (code taken in between, or the guess limit tripped by someone on the same
  address) she has an account with no profile, and retrying lands in
  `join_household_with_invite`, which refuses an account with no profile.
  The app should retry `claim_helper_invite` when the account has no profile.
* **Server-side payout results (finding 3).** In `src/features/pay/pay.actions.ts`,
  `recordAttempt` should call `record_payout_attempt_result` with a
  service-role client created on the server (never sent to the browser), after
  the server's own Xendit call in `initiatePayoutFn` and `reconcilePayoutFn`,
  and the caller's role checked on the server first (primary or co-manager;
  a remote manager only for the payout they just sent). Once that build is
  live everywhere, the signed-in branch of the function can be removed (revoke
  it from `authenticated`), and a manager's token can no longer record any
  result.
