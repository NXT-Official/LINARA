import type { useT } from "@/lib/i18n/locale-context";
import { toHouseholdClock } from "@/lib/time";

import { stationHex } from "../people.constants";

/** Station dot colours as drawn (hm-36, hm-47); other stations keep their own colour. */
const STATION_DOT: Record<string, { solid: string; soft: string }> = {
  Yaya: { solid: "#7FA98C", soft: "rgba(127,169,140,0.18)" },
  Driver: { solid: "#E09F67", soft: "rgba(224,159,103,0.16)" },
  Cook: { solid: "#C9787E", soft: "rgba(201,120,126,0.14)" },
  Laundry: { solid: "#8098B4", soft: "rgba(128,152,180,0.20)" },
};

export function stationDot(station: string): { solid: string; soft: string } {
  return STATION_DOT[station] ?? stationHex(station);
}

/**
 * The term a member flagged, in words. The app sends one of four field names;
 * anything else is shown as sent, so a new field is never hidden.
 */
export function flagFieldLabel(field: string, t: ReturnType<typeof useT>): string {
  switch (field) {
    case "wage":
      return t("people.flagFieldWage");
    case "shift":
      return t("people.flagFieldShift");
    case "restDay":
      return t("people.flagFieldRestDay");
    case "station":
      return t("people.flagFieldStation");
    default:
      return field;
  }
}

export type InviteExpiry =
  { kind: "expired" } | { kind: "today" } | { kind: "days"; count: number };

/**
 * Where an unclaimed code stands, counted on the household's clock (the same
 * calendar-day count as the Pass's "tomorrow" and "yesterday"): gone once the instant has
 * passed (the database stops accepting it at that instant), "today" on its last day,
 * otherwise the calendar days left. null: no expiry known (NULL, a missing column, or a
 * date that does not parse), so nothing is said.
 */
export function inviteExpiry(
  expiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): InviteExpiry | null {
  if (!expiresAt) return null;
  const at = new Date(expiresAt).getTime();
  if (Number.isNaN(at)) return null;
  if (at <= nowMs) return { kind: "expired" };
  const end = toHouseholdClock(at);
  const now = toHouseholdClock(nowMs);
  const count = Math.round(
    (Date.UTC(end.getFullYear(), end.getMonth(), end.getDate()) -
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) /
      86_400_000,
  );
  return count <= 0 ? { kind: "today" } : { kind: "days", count };
}

/** "expires in 5 days", "expires today" or "Expired". */
export function inviteExpiryText(expiry: InviteExpiry, t: ReturnType<typeof useT>): string {
  if (expiry.kind === "expired") return t("people.inviteExpired");
  if (expiry.kind === "today") return t("people.expiresToday");
  return t("people.expiresInDays", { count: expiry.count });
}
