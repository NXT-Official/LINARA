/**
 * The manager's Money section is hidden for now: the client asked for it to
 * be left out (2026-12-03), and may ask for it back. Nothing is deleted. Off
 * means no Money tab in the bar or the side menu, /manager/money sends her to
 * Today, and links that used to open Money open People instead. Set to true
 * to bring it all back. The member app's "My pay" tab is separate
 * (../LINARA_MOBILE) and is not affected.
 */
export const MONEY_SECTION_ENABLED = false;

/** Where a link about one member's money goes: Money on her when it is on, People when it is not. */
export function memberMoneyLink(
  helperId: string,
  enabled: boolean = MONEY_SECTION_ENABLED,
): { to: "/manager/money"; search: { helper: string } } | { to: "/manager/people" } {
  return enabled
    ? { to: "/manager/money", search: { helper: helperId } }
    : { to: "/manager/people" };
}
