/**
 * Everything HR in the client app is hidden (the client's decision,
 * 2026-12-28: it needs proper legal documents first): wages, the minimum wage
 * check, payday, contributions, leave and time off requests, rest owed and
 * final pay. Records already saved are kept; nothing is deleted. Shifts and
 * the weekly rest day are scheduling and stay. Pay (lib/pay-hr.ts) and Money
 * (lib/money-section.ts) have their own switches and are off too.
 * Same switch as ../LINARA_MOBILE/lib/hr-section.ts: change both together.
 */
export const HR_SECTION_ENABLED: boolean = false;

/** Flags on a member's record that are about their wage. */
const WAGE_FLAGS = new Set(["wage", "wage_below_minimum"]);

/** Whether a flag on a member's record is shown to the manager. */
export function flagIsShown(field: string, hrEnabled: boolean = HR_SECTION_ENABLED): boolean {
  return hrEnabled || !WAGE_FLAGS.has(field);
}
