/**
 * The one email-format rule for the signed-out forms: something, an @,
 * something, a dot, something, no spaces and one @. A typo check so a
 * malformed address is told so at once instead of after a round trip (and a
 * raw "Invalid login credentials"); it is not proof the address exists.
 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmailFormat(address: string): boolean {
  return EMAIL_PATTERN.test(address.trim());
}
