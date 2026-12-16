import { createHmac } from "node:crypto";

/**
 * Tawk.to secure mode: HMAC-SHA256 of the visitor's email with the site's API
 * key (Tawk dashboard, Administration, Property Settings), as lowercase hex.
 * The key is server-only (TAWK_API_KEY); it never reaches the browser.
 * Null without a key or an email: the widget then sends no email at all.
 */
export function signVisitorEmail(
  email: string | null | undefined,
  apiKey: string | null | undefined,
): string | null {
  const e = email?.trim();
  const k = apiKey?.trim();
  if (!e || !k) return null;
  return createHmac("sha256", k).update(e).digest("hex");
}
