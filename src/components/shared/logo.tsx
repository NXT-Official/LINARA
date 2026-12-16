/**
 * The Linara logomark: the "i" whose dot lifts into a check that becomes a
 * roofline -- done, and home (brand doc, "Logomark"). Drawn to match the PWA
 * icons in public/ so the tab, the home screen and the app header agree.
 *
 * Presko Haven colours: roof zigzag in Apricot, bar in Cream, on Header green.
 * - `onHeader` draws the tile in Header green deep, for the green header.
 * - `look="landing"` keeps the earlier palette (pine, terracotta, card), which
 *   the landing page pins on `.landing`; the new tokens are not pinned there.
 */
export type LogoLook = "app" | "landing";

export function LogoMark({
  className = "h-9 w-9",
  onHeader = false,
  look = "app",
}: {
  className?: string;
  onHeader?: boolean;
  look?: LogoLook;
}) {
  const landing = look === "landing";
  // The header tile reads --logo-tile first. The fallback is `--pine`, which
  // is Header green at the root, so callers that still pin `--pine` to the deep
  // green (the household switcher) keep drawing the deep tile.
  const tile = landing
    ? "var(--pine)"
    : onHeader
      ? "var(--header-green-deep)"
      : "var(--logo-tile, var(--pine, var(--header-green)))";
  return (
    <svg viewBox="0 0 512 512" className={className} role="img" aria-label="Linara">
      <rect width="512" height="512" rx="112" fill={tile} />
      <polyline
        points="157,143 199,181 257,117 348,208"
        fill="none"
        stroke={landing ? "var(--terracotta)" : "var(--apricot)"}
        strokeWidth="42"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="221"
        y="262"
        width="69"
        height="164"
        rx="34.5"
        fill={landing ? "var(--card)" : "var(--cream)"}
      />
    </svg>
  );
}

/** Mark + wordmark, the lockup used in app chrome. */
export function Logo({
  className = "",
  onHeader = false,
  look = "app",
}: {
  className?: string;
  onHeader?: boolean;
  look?: LogoLook;
}) {
  const landing = look === "landing";
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark className="h-9 w-9 shrink-0" onHeader={onHeader} look={look} />
      {/* The wordmark: a name, the same in every language. */}
      <span
        aria-hidden="true"
        className={
          landing
            ? "font-wordmark text-2xl font-semibold leading-none tracking-tight text-primary"
            : "font-sans text-2xl font-bold leading-none tracking-tight text-foreground"
        }
      >
        {
          // eslint-disable-next-line i18next/no-literal-string
          landing ? "linara" : "Linara"
        }
      </span>
    </span>
  );
}
