/**
 * Everything HR in the client app is hidden (the client's decision,
 * 2026-12-28: it needs proper legal documents first): wages, the minimum wage
 * check, payday, contributions, leave and time off requests, rest owed, final
 * pay, and since the client's follow-up the same day the weekly rest day and
 * after-hours time, which are not counted either. Records already saved are
 * kept; nothing is deleted. Hours and shifts have their own switch
 * (lib/shift-section.ts), off too. The database
 * side is supabase/stop-after-hours-count.sql. Pay (lib/pay-hr.ts) and Money
 * (lib/money-section.ts) have their own switches and are off too.
 * Same switch as ../LINARA_MOBILE/lib/hr-section.ts: change both together.
 */
export const HR_SECTION_ENABLED: boolean = false;

/** Flags on a member's record that are about their wage or rest day. */
const HR_FLAGS = new Set(["wage", "wage_below_minimum", "restDay"]);

/** Whether a flag on a member's record is shown to the manager. */
export function flagIsShown(field: string, hrEnabled: boolean = HR_SECTION_ENABLED): boolean {
  return hrEnabled || !HR_FLAGS.has(field);
}
