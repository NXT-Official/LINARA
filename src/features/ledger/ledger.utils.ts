import { currentT } from "@/lib/i18n/current-t";
import { fromHouseholdClock } from "@/lib/time";
import type { LedgerEntry, LedgerReason, LedgerResolution } from "./ledger.types";

/**
 * Wire value <-> display value for a resolution. These live HERE, in the pure
 * module, rather than in ledger.actions.ts: people.utils.ts needs them to map
 * helper_profiles.effective_resolution (Session E / E2), and importing them
 * from the actions module dragged `createAuthedClient` -- and therefore a
 * Supabase client constructed at import time -- into every consumer, which
 * broke net-pay.test.ts with "supabaseUrl is required".
 */
export const RESOLUTION_TO_RESOLUTION_TYPE: Record<LedgerResolution, "rest_owed" | "premium_pay"> =
  {
    rest: "rest_owed",
    premium: "premium_pay",
  };

export const RESOLUTION_TYPE_TO_RESOLUTION: Record<string, LedgerResolution> = {
  rest_owed: "rest",
  premium_pay: "premium",
};

export function ledgerEntryMinutes(e: LedgerEntry) {
  return Math.max(0, e.autoMinutes + e.adjustMinutes);
}

export function reasonLabel(r: LedgerReason) {
  if (r === "available")
    return {
      label: currentT()("ledger.reasonAvailable"),
      cls: "bg-apricot-tint text-apricot-deep",
    };
  if (r === "emergency")
    return {
      label: currentT()("ledger.reasonEmergency"),
      cls: "bg-rose-chip text-rose-ink",
    };
  if (r === "rest_day")
    return {
      label: currentT()("ledger.reasonRestDay"),
      cls: "bg-rose-chip text-rose-ink",
    };
  if (r === "rest_break")
    return {
      label: currentT()("ledger.reasonRestBreak"),
      cls: "bg-apricot-tint text-apricot-deep",
    };
  return { label: currentT()("ledger.reasonAfterShift"), cls: "bg-grey-chip text-muted-ink" };
}

export function fmtHoursMinutes(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/**
 * The instants a calendar month (`month0` is 0-11) starts and ends on the
 * HOUSEHOLD's clock: [start, end). Never the device's zone.
 */
export function householdMonthRange(year: number, month0: number) {
  return {
    start: fromHouseholdClock(year, month0 + 1, 1).getTime(),
    end: fromHouseholdClock(year, month0 + 2, 1).getTime(),
  };
}

/**
 * One calendar month on the household's clock, through monthSummary unchanged:
 * the entries are cut to [start, end) first, and monthSummary is given the
 * month's first instant (its own lower bound, the device's start of that
 * month, can never be later than that).
 */
export function monthSummaryFor(entries: LedgerEntry[], year: number, month0: number) {
  const { start, end } = householdMonthRange(year, month0);
  return monthSummary(
    entries.filter((e) => e.doneTs >= start && e.doneTs < end),
    new Date(start),
  );
}

/** This month's entries (by doneTs, newest first) and their totals. */
export function monthSummary(entries: LedgerEntry[], now: Date = new Date()) {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const monthEntries = entries
    .filter((e) => e.doneTs >= monthStart)
    .sort((a, b) => b.doneTs - a.doneTs);
  const totalMin = monthEntries.reduce((s, e) => s + ledgerEntryMinutes(e), 0);
  const premiumMin = monthEntries
    .filter((e) => e.resolution === "premium")
    .reduce((s, e) => s + ledgerEntryMinutes(e), 0);
  return { monthEntries, totalMin, premiumMin, restMin: totalMin - premiumMin };
}
