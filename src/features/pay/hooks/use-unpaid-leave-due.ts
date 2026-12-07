import { useCallback } from "react";

import { useCachedQuery } from "@/lib/data-cache";

import { getUnpaidLeaveDueFn, type UnpaidLeaveDue } from "../pay.actions";

type Span = { helperId: string; cutoffEnd: string; final?: boolean };

const key = (helperId: string, cutoffEnd: string) => `${helperId}|${cutoffEnd}`;
const NONE: UnpaidLeaveDue = { days: 0, deduction: 0 };
const NO_DUE: Record<string, UnpaidLeaveDue> = {};

/**
 * The unpaid leave each cutoff's payslip would take, asked of Postgres
 * (getUnpaidLeaveDueFn), for estimates that must match what the payout
 * deducts. `version` is a value whose identity changes when leave or payslips do, so
 * an approval or a payment refetches. Returns a lookup; a span still loading
 * reads as none.
 */
export function useUnpaidLeaveDue(token: string | null, spans: Span[], version?: unknown) {
  // Spans arrive as a fresh array every render; this string is what changes.
  const signature = spans.map((s) => `${s.helperId}|${s.cutoffEnd}|${s.final ? 1 : 0}`).join(",");
  // Stale-while-revalidate (lib/data-cache.ts).
  const query = useCachedQuery<Record<string, UnpaidLeaveDue>>(
    token && signature ? `unpaidLeave|${signature}` : null,
    async () => {
      const items = signature.split(",").map((part) => {
        const [helperId, cutoffEnd, final] = part.split("|");
        return { helperId, cutoffEnd, final: final === "1" };
      });
      const rows = await getUnpaidLeaveDueFn({ data: { token: token!, items } });
      return Object.fromEntries(
        items.map((item, i) => [key(item.helperId, item.cutoffEnd), rows[i]]),
      );
    },
    { deps: [token, version] },
  );
  const due = (token && signature && query.data) || NO_DUE;

  return useCallback(
    (helperId: string, cutoffEnd: string | undefined): UnpaidLeaveDue =>
      (cutoffEnd ? due[key(helperId, cutoffEnd)] : undefined) ?? NONE,
    [due],
  );
}
