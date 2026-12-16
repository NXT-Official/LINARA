import { getRestOwedBalancesFn, listRestOffRequestsFn } from "@/features/ledger/rest-off.actions";
import { useCachedQuery } from "@/lib/data-cache";
import { mapLimit } from "@/lib/map-limit";

import { getPayoutAccountFn } from "../payout-account.actions";

export type MoneyOverview = {
  /** First read has finished (each part may still have failed: see `failed`). */
  loaded: boolean;
  /** Something could not be read: the list says so rather than guessing. */
  failed: boolean;
  /** Pending time-off requests per member id. */
  pending: Record<string, number>;
  /** Members with no GCash or Maya on file and no number from the invite. */
  noAccount: ReadonlySet<string>;
  /** Rest owed in minutes per member id (rest_owed_balance_minutes), null if unread. */
  balances: Record<string, number> | null;
};

const EMPTY: MoneyOverview = {
  loaded: false,
  failed: false,
  pending: {},
  noAccount: new Set(),
  balances: null,
};

/**
 * What the Money list needs about every member, from the same reads the
 * member's own page uses: the household's rest-off requests, the rest owed
 * balances and each member's payout account. A read that fails leaves that
 * fact unknown (no pill, "…" for the balance) instead of showing a wrong one.
 */
export function useMoneyOverview({
  token,
  ready,
  helperIds,
}: {
  token: string | null;
  ready: boolean;
  helperIds: string[];
}): MoneyOverview {
  const key = helperIds.join(",");
  // Stale-while-revalidate (lib/data-cache.ts): a return to Money shows the
  // last overview at once while it is read again.
  const query = useCachedQuery<MoneyOverview>(
    ready && token && key ? `moneyOverview|${key}` : null,
    async () => {
      const ids = key.split(",");
      const idSet = new Set(ids);
      const [requests, balances, accounts] = await Promise.all([
        listRestOffRequestsFn({ data: { token: token! } }).then(
          (rows) => ({ ok: true as const, rows }),
          (err) => {
            console.error("[MoneyOverview] Failed to load requests:", err);
            return { ok: false as const, rows: [] };
          },
        ),
        getRestOwedBalancesFn({ data: { token: token!, helperIds: ids } }).then(
          (b) => ({ ok: true as const, b }),
          (err) => {
            console.error("[MoneyOverview] Failed to load rest owed:", err);
            return { ok: false as const, b: null };
          },
        ),
        mapLimit(ids, 6, (helperId) =>
          getPayoutAccountFn({ data: { token: token!, helperId } }).then(
            (a) => ({ helperId, ok: true as const, none: a.source === "none" }),
            (err) => {
              console.error("[MoneyOverview] Failed to load the payout account:", err);
              return { helperId, ok: false as const, none: false };
            },
          ),
        ),
      ]);
      const pending: Record<string, number> = {};
      for (const r of requests.rows) {
        if (r.status === "pending" && idSet.has(r.helper_id)) {
          pending[r.helper_id] = (pending[r.helper_id] ?? 0) + 1;
        }
      }
      return {
        loaded: true,
        failed: !requests.ok || !balances.ok || accounts.some((a) => !a.ok),
        pending,
        noAccount: new Set(accounts.filter((a) => a.none).map((a) => a.helperId)),
        balances: balances.b,
      };
    },
    { deps: [token] },
  );
  const shown = ready && token && key ? query.data : undefined;
  return shown ?? EMPTY;
}
