import { useCachedQuery } from "@/lib/data-cache";
import { countOpenTasksBetweenFn } from "@/features/tasks/task.actions";

import { leaveRangeIso } from "../leave.utils";

const NO_COUNTS: Record<string, number> = {};

type Span = { key: string; helperId: string; startDate: string; endDate: string };

/**
 * How many unfinished tasks each span (a helper and some days) would leave
 * without anyone, keyed by `key`. Refetches when the spans change; a span
 * still loading has no entry.
 */
export function useOpenTaskCounts(token: string | null, spans: Span[]): Record<string, number> {
  // Spans arrive as a fresh array every render; this string is what changes.
  const signature = spans
    .map((s) => `${s.key}|${s.helperId}|${s.startDate}|${s.endDate}`)
    .join(",");
  // Stale-while-revalidate (lib/data-cache.ts).
  const query = useCachedQuery<Record<string, number>>(
    token && signature ? `openTaskCounts|${signature}` : null,
    async () => {
      const list = signature.split(",").map((part) => {
        const [key, helperId, startDate, endDate] = part.split("|");
        return { key, helperId, startDate, endDate };
      });
      const entries = await Promise.all(
        list.map(async (s) => {
          const range = leaveRangeIso(s.startDate, s.endDate);
          const n = await countOpenTasksBetweenFn({
            data: { token: token!, helperId: s.helperId, ...range },
          });
          return [s.key, n] as const;
        }),
      );
      return Object.fromEntries(entries);
    },
    { deps: [token] },
  );
  const counts = (token && signature && query.data) || NO_COUNTS;

  return counts;
}
