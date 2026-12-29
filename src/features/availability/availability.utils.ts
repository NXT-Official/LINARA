import { currentT } from "@/lib/i18n/current-t";
import type { ScheduleStore } from "@/features/shifts/hooks/use-schedules";
import { isMinuteInShift, isRestDay } from "@/features/shifts/shift.utils";
import { approvedTimeOffAt, type TimeOff } from "@/features/shifts/time-off";
import { SHIFT_SECTION_ENABLED } from "@/lib/shift-section";
import { toHouseholdClock, toISODate, weekdayOf } from "@/lib/time";

import { QUIET_END_HOUR, QUIET_START_HOUR } from "./availability.constants";
import type { ManualAvailability, RosaStatus } from "./availability.types";

/**
 * Schedule-derived status for any helper, layering a real manual opt-in on
 * top when one is given -- `helper_profiles.manual_status`/
 * `.manual_available_until`, set from the helper's own device
 * (LINARA_MOBILE) and readable for any helper once fetched, not just
 * `currentHelperId` (see MULTI_HELPER_HANDLING.md). `manualFromRow()` below
 * converts a raw fetched row into the shape this expects.
 *
 * Approved time off (`timeOff`, KNOWN_GAPS O19) is off even mid-shift: the
 * household gave that time to her. Her own currentT()("availability.statusAvailable") opt-in still wins,
 * because she set it.
 */
export function statusFor(
  helperId: string | null,
  schedules: ScheduleStore,
  nowTs: number,
  manual?: ManualAvailability | null,
  timeOff: TimeOff[] = [],
): RosaStatus {
  // While shifts are hidden nobody is off: everything reaches her, unmarked.
  if (!SHIFT_SECTION_ENABLED) {
    return { status: "on_shift", until: null, quiet: false, restDay: false };
  }
  // Her shift, rest day and quiet hours are the household's clock (O9).
  const d = toHouseholdClock(nowTs);
  const h = d.getHours();
  const weekday = weekdayOf(d);
  const schedule = helperId ? schedules.scheduleFor(helperId) : undefined;
  const restDayToday = schedule ? isRestDay(weekday, schedule) : false;
  const isQuiet = h >= QUIET_START_HOUR || h < QUIET_END_HOUR;
  const minutes = h * 60 + d.getMinutes();
  const onShift = !isQuiet && !!schedule && isMinuteInShift(minutes, weekday, schedule);
  if (isQuiet) return { status: "off", until: null, quiet: true, restDay: restDayToday };
  const optedIn = !!manual && manual.availableUntil > nowTs;
  const inTimeOff = !!helperId && !!approvedTimeOffAt(timeOff, helperId, toISODate(d), minutes);
  if (inTimeOff && !optedIn) {
    return { status: "off", until: null, quiet: false, restDay: restDayToday, timeOff: true };
  }
  // Opted in during her time off: reachable, but still her time, so not on shift.
  if (onShift && !inTimeOff)
    return { status: "on_shift", until: null, quiet: false, restDay: false };
  if (optedIn) {
    return {
      status: "available",
      until: manual.availableUntil,
      quiet: false,
      restDay: restDayToday,
    };
  }
  return { status: "off", until: null, quiet: false, restDay: restDayToday };
}

/** Converts a raw fetched `helper_profiles` row into `statusFor`'s manual
 * param -- `null` when there's no active override (matching both apps'
 * NULL/NULL "off" default). */
export function manualFromRow(
  row: { manual_status: string | null; manual_available_until: string | null } | undefined,
): ManualAvailability | null {
  if (!row || row.manual_status !== "available" || !row.manual_available_until) return null;
  return { availableUntil: new Date(row.manual_available_until).getTime() };
}

// Chip styling for each availability state — shared by the manager chip and Rosa's control.

export function statusMeta(s: RosaStatus["status"]) {
  if (s === "on_shift")
    return {
      label: currentT()("availability.statusOnShift"),
      dot: "bg-header-green",
      cls: "bg-sage-tint text-header-green",
    };
  if (s === "available")
    return {
      label: currentT()("availability.statusAvailable"),
      dot: "bg-apricot",
      cls: "bg-apricot-tint text-apricot-deep",
    };
  return {
    label: currentT()("availability.statusOff"),
    dot: "bg-faint",
    cls: "bg-grey-chip text-muted-ink",
  };
}
