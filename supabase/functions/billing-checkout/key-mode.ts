/**
 * Why this Xendit key must not be used now, or null when it may be.
 *
 * Test and live keys call the same address, so pasting a live key into the
 * secrets would start charging people at once. A live key works only with the
 * secret XENDIT_LIVE set to exactly "true". The other way round is refused
 * too: with XENDIT_LIVE on, a test key would hand out paid plans for nothing.
 * Any key without Xendit's test prefix counts as live. For the log only: it
 * never contains the key.
 */
export function keyModeProblem(key: string, liveFlag: string | undefined): string | null {
  const testKey = key.startsWith("xnd_development_");
  const live = liveFlag === "true";
  if (!testKey && !live) return "a live Xendit key is set but XENDIT_LIVE isn't true";
  if (testKey && live) return "XENDIT_LIVE is true but the Xendit key is a test key";
  return null;
}
