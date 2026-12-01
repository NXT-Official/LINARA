const WORD_MARK = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;

/** The first user-perceived character (an emoji or a CJK character counts as one). */
function firstGrapheme(word: string): string {
  const seg = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter() : null;
  if (seg) {
    for (const { segment } of seg.segment(word)) return segment;
    return "";
  }
  return Array.from(word)[0] ?? "";
}

/**
 * Letters for the account circle: the first character of up to two words of
 * the name ("Hal Rosa" -> "HR", "Hal" -> "H", "李小龍" -> "李"). No usable
 * name falls back to the email's first character; nothing at all gives "?".
 */
export function accountInitials(name: string | null | undefined, email?: string | null): string {
  const words = (name ?? "")
    .trim()
    .split(/\s+/)
    .filter((w) => WORD_MARK.test(firstGrapheme(w)));
  if (words.length) {
    return words
      .slice(0, 2)
      .map((w) => firstGrapheme(w).toLocaleUpperCase())
      .join("");
  }
  const letter = Array.from((email ?? "").trim()).find((c) => WORD_MARK.test(c));
  return letter ? letter.toLocaleUpperCase() : "?";
}

/**
 * The email in a Supabase access token (its `email` claim). The session
 * keeps the token but not the address, and this only reads it for display.
 */
export function emailFromToken(token: string | null | undefined): string | null {
  try {
    const part = token?.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = new TextDecoder().decode(
      Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "=")), (c) => c.charCodeAt(0)),
    );
    const { email } = JSON.parse(json) as { email?: unknown };
    return typeof email === "string" && email.trim() ? email.trim() : null;
  } catch {
    return null;
  }
}

/** "Monday, 1 December": English reads day before month; other languages use their own order. */
export function dateLine(date: Date, intlTag: string): string {
  const opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" };
  if (!intlTag.startsWith("en")) return new Intl.DateTimeFormat(intlTag, opts).format(date);
  const parts = new Intl.DateTimeFormat("en-GB", opts).formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${pick("weekday")}, ${pick("day")} ${pick("month")}`;
}
