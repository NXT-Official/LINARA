/**
 * Everything about hours and shifts is hidden and not counted (the client's
 * decision, 2026-12-28): the Shifts tab, shift hours, who is on shift, the
 * "outside their hours" stop when sending, and off-shift warnings. A task or
 * quick request goes straight through at any hour. Saved shift hours are kept;
 * nothing is deleted. Same switch as ../LINARA_MOBILE/lib/shift-section.ts:
 * change both together.
 */
export const SHIFT_SECTION_ENABLED: boolean = false;
