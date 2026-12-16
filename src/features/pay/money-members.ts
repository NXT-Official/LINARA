/**
 * Pure helpers for the Money member list and a member's money page. Display
 * only: nothing here decides what is owed or payable.
 */

export type MemberStatus = "request" | "noAccount" | "allSet";

/**
 * The one pill a member row carries. A pending time-off request wins over a
 * missing pay account: the request is waiting on the manager right now, while
 * a missing account waits on the member. Both still count in "Waiting on you"
 * and both show on the member's own page, so nothing is hidden.
 */
export function memberStatus(pendingRequests: number, noAccount: boolean): MemberStatus {
  if (pendingRequests > 0) return "request";
  if (noAccount) return "noAccount";
  return "allSet";
}

const fold = (text: string) => text.normalize("NFKC").trim().toLocaleLowerCase();

/** Members whose name, short name or role contains the query. Empty query: everyone. */
export function searchMembers<T extends { name: string; short: string; station: string }>(
  members: readonly T[],
  query: string,
): T[] {
  const q = fold(query);
  if (!q) return [...members];
  return members.filter((m) =>
    [m.name, m.short, m.station].some((field) => fold(field).includes(q)),
  );
}

/**
 * "09171234567" -> "0917 •••• 567": enough to recognise the account, not the
 * whole number. The Copy button still copies the full number. Anything of
 * seven characters or fewer is shown whole (nothing worth hiding).
 */
export function maskAccountNumber(number: string): string {
  const compact = number.replace(/\s+/g, "");
  const chars = Array.from(compact);
  if (chars.length <= 7) return compact;
  return `${chars.slice(0, 4).join("")} •••• ${chars.slice(-3).join("")}`;
}

/** "2026-11-21" -> "Sat, Nov 21" in the manager's language; the raw text if it is not a date. */
export function formatRequestDate(iso: string, locale: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(d);
}
