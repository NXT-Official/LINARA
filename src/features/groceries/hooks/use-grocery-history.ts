import { useAppStores } from "@/features/dashboard/app-store-context";
import { useCachedQuery } from "@/lib/data-cache";

import { listGroceryHistoryFn } from "../grocery-runs.actions";
import type { GroceryHistory } from "../grocery.types";
import { monthBounds } from "../grocery.utils";

const EMPTY: GroceryHistory = { runs: [], outside: [], outsideReceipts: [] };

/**
 * One month of grocery history, fetched when that month is shown: runs
 * closed in it (with their lines and receipts) and what was bought straight
 * from the pool. A month at a time, so years of runs never load at once.
 *
 * Stale-while-revalidate (lib/data-cache.ts): a month seen before shows its
 * last answer at once ("ready") while it is read again; "loading" only when
 * there is nothing to show, "error" only when nothing could be read at all
 * (a failed re-read keeps what is shown).
 */
export function useGroceryHistory(month: Date) {
  const { session } = useAppStores();
  const token = session.token;
  const from = monthBounds(month).start.toISOString();
  const to = monthBounds(month).end.toISOString();
  const query = useCachedQuery<GroceryHistory>(
    token ? `groceryHistory|${from}|${to}` : null,
    () => listGroceryHistoryFn({ data: { token: token!, from, to } }),
    { deps: [token] },
  );
  const history = query.data ?? EMPTY;
  const state: "loading" | "ready" | "error" =
    query.data !== undefined ? "ready" : query.error ? "error" : "loading";
  return { history, state, refresh: query.refresh };
}
