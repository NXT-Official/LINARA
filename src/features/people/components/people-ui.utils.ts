import type { useT } from "@/lib/i18n/locale-context";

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
