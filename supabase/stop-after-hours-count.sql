-- Stop counting after-hours work (the client's decision, 2026-12-28).
--
-- HR is hidden in both client apps (HR_SECTION_ENABLED in lib/hr-section.ts),
-- rest days and rest owed included. This trigger (add-ticket-ledger.sql) still
-- wrote a ledger entry for every task finished off shift or on a rest day,
-- from any app version. It is switched off, not dropped: entries already saved
-- are kept, and tasks themselves save as before.
--
-- Safe to run more than once. To count again:
--   ALTER TABLE public.tickets ENABLE TRIGGER tickets_ledger_sync;

BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.tickets DISABLE TRIGGER tickets_ledger_sync;
COMMIT;
