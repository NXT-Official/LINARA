import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Eye, EyeOff, Languages } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { textParts } from "@/lib/i18n/instance";
import { useLocale, useT } from "@/lib/i18n/locale-context";
import { LOCALES, parseLocale } from "@/lib/i18n/locales";
import { richText } from "@/lib/i18n/rich-text";
import { inMobileApp } from "@/lib/mobile-app";
import { cn } from "@/lib/utils";

import { AuthPreview } from "./auth-preview";

/** Shared focus ring: 2px header green, 2px offset. */
const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";
/** Transform and opacity only, 200 ms, the app's easing. */
const motion =
  "transition-[transform,opacity,background-color,border-color,color] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none";

/**
 * The language chip: translate icon and the language's two-letter tag on a
 * translucent pill. A native select is laid invisibly over it (as in
 * LanguageMenu), so phones show their own picker and the open list keeps the
 * full names. The label is the 44px hit area; the pill inside is smaller.
 */
export function LanguageChip() {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const current = LOCALES.find((l) => l.code === locale) ?? LOCALES[0];
  return (
    <label
      className={cn(
        "pointer-events-auto group relative inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-full focus-within:ring-2 focus-within:ring-white focus-within:ring-offset-2 focus-within:ring-offset-header-green",
      )}
    >
      <span
        className={cn(
          "inline-flex h-[31px] items-center gap-1.5 rounded-full bg-white/15 px-2.5 text-body font-semibold text-white group-hover:bg-white/25 group-active:scale-95 motion-reduce:group-active:scale-100",
          motion,
        )}
      >
        <Languages className="size-4 shrink-0" aria-hidden />
        <span data-testid="language-tag" aria-hidden className="tabular-nums">
          {current.short}
        </span>
      </span>
      <select
        value={locale}
        aria-label={`${t("common.language.label")}: ${current.label}`}
        onChange={(e) => setLocale(parseLocale(e.target.value))}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0 outline-none"
      >
        {LOCALES.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The Linara mark on the deep header green, in an outlined tile (hm-02). */
export function LogoTile() {
  return (
    <svg viewBox="0 0 512 512" className="size-[49px] shrink-0" aria-hidden>
      <rect
        x="5"
        y="5"
        width="502"
        height="502"
        rx="140"
        className="fill-header-green-deep"
        stroke="white"
        strokeOpacity="0.25"
        strokeWidth="10"
      />
      <polyline
        points="157,143 199,181 257,117 348,208"
        fill="none"
        stroke="var(--apricot)"
        strokeWidth="42"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="221" y="262" width="69" height="164" rx="34.5" fill="var(--cream)" />
    </svg>
  );
}

/**
 * "By continuing, you agree to our Terms and Privacy Policy." The two links
 * sit wherever the language puts them.
 */
function LegalLine() {
  const t = useT();
  return (
    <p className="px-4 pb-8 pt-8 text-center text-small text-muted-ink [text-wrap:balance] lg:z-10 lg:col-start-1 lg:row-start-6 lg:mx-12 lg:p-0 lg:text-left lg:text-body lg:text-white/80 lg:[text-wrap:pretty]">
      {textParts(t("people.authLegal")).map((part, i) =>
        typeof part === "string" ? (
          part
        ) : (
          <Link
            key={i}
            to={part.name === "terms" ? "/terms" : "/privacy"}
            className={cn(
              "rounded-sm font-semibold text-foreground underline-offset-4 hover:underline lg:text-white",
              focusRing,
              "lg:focus-visible:ring-white lg:focus-visible:ring-offset-header-green",
            )}
          >
            {part.name === "terms" ? t("people.authTermsLink") : t("people.authPrivacyLink")}
          </Link>
        ),
      )}
    </p>
  );
}

/**
 * Desktop header band for the reading pages (privacy, terms): the brand
 * green, logo and wordmark linking home on the left, the language chooser and
 * a Sign in link on the right. Not rendered visibly below `lg`.
 */
function DesktopBand() {
  const t = useT();
  return (
    <div className="relative z-30 hidden overflow-hidden bg-header-green text-white lg:sticky lg:top-0 lg:block">
      <span
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-28 size-[14rem] rounded-full border border-white/30 bg-white/[0.08]"
      />
      <div className="relative mx-auto flex h-[4.5rem] max-w-[75rem] items-center justify-between px-8">
        <Link
          to="/"
          className="flex items-center gap-3 rounded-button focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green"
        >
          <LogoTile />
          <span className="text-date-line font-bold leading-[1.1] tracking-[-0.02em] text-white">
            {
              // The product name: the same in every language.
              // eslint-disable-next-line i18next/no-literal-string
              "Linara"
            }
          </span>
        </Link>
        <div className="flex items-center gap-3">
          <LanguageChip />
          <Link
            to="/login"
            className={cn(
              "inline-flex min-h-11 items-center rounded-button bg-white/15 px-4 text-body font-semibold text-white hover:bg-white/25 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green",
              motion,
            )}
          >
            {t("people.authSignIn")}
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * The frame every "getting in" screen shares (Presko Haven, page 5): a green
 * top with the back button, language chip and logo line, a white card that
 * overlaps it, and optionally the legal line pinned to the bottom. One
 * centred column on wide screens.
 *
 * `title` is a translated template with a `{word}` slot and `accent` the
 * word that goes there in the accent colour, so each language picks which
 * word is accented. A title without the slot is shown plain.
 */
export function AuthFrame({
  title,
  accent,
  hint,
  icon,
  accentOnNewLine = false,
  legal = false,
  wide = false,
  aside,
  children,
}: {
  title: string;
  accent?: string;
  hint?: ReactNode;
  /** An icon holder shown at the top of the card, above the title (hm-05). */
  icon?: ReactNode;
  /** Put the accent word on its own line, as drawn in hm-05. */
  accentOnNewLine?: boolean;
  legal?: boolean;
  /** Desktop only: a reading column of 44rem instead of 30rem (privacy, terms). */
  wide?: boolean;
  /** Desktop only, wide pages: a sticky left column (the contents list). */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  // Below `lg` every page is the phone column. At `lg`, a page is either the
  // two-panel layout (green brand panel left, the form right) or, when
  // `wide`, a header band over a reading column with a contents list.
  const split = !wide;
  const column = cn("mx-auto w-full max-w-[30rem]", wide && "lg:max-w-[64rem]");
  // On the web the back button leads to the home page; in the app there's no
  // home page to go to, only the app's own screens.
  const onWeb = !inMobileApp();
  return (
    <div
      className={cn(
        "relative min-h-dvh bg-background",
        split &&
          "lg:grid lg:grid-cols-[clamp(26rem,41.667vw,34rem)_minmax(0,1fr)] lg:grid-rows-[auto_auto_auto_auto_1fr_auto_auto]",
      )}
    >
      {split ? (
        /* Desktop brand panel: the same soft circles as the phone header, on the full-height green. */
        <span
          aria-hidden
          className="relative z-0 hidden overflow-hidden bg-header-green lg:col-start-1 lg:row-span-7 lg:row-start-1 lg:block"
        >
          <span className="absolute -right-24 -top-28 size-[22rem] rounded-full border border-white/30 bg-white/[0.08]" />
          <span className="absolute -left-20 bottom-44 size-[13rem] rounded-full bg-white/[0.08]" />
        </span>
      ) : (
        <DesktopBand />
      )}
      {/* The green top is a full-width band (like the app's header); its
          content, the card and the legal line sit in the phone-width column.
          At lg its pieces become cells of the brand panel (`contents`). */}
      <header
        className={cn(
          "overflow-hidden rounded-b-[24px] bg-header-green text-white",
          split ? "lg:contents" : "lg:hidden",
        )}
      >
        <div className={cn(column, "relative px-4 pb-[102px] pt-[11px]", split && "lg:contents")}>
          {/* Drawn artwork (hm-02): one large circle with a thin outline top right, a smaller one bottom left. */}
          <span
            aria-hidden
            className="pointer-events-none absolute -right-[83px] -top-[104px] size-[266px] rounded-full border border-white/30 bg-white/[0.08] lg:hidden"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute -left-[51px] top-[123px] size-[146px] rounded-full bg-white/[0.08] lg:hidden"
          />
          <div
            className={cn(
              "relative flex h-11 items-center justify-between",
              split && "lg:z-10 lg:col-start-1 lg:row-start-1 lg:mx-12 lg:mt-10",
            )}
          >
            {onWeb ? (
              <Link
                to="/"
                aria-label={t("people.backToHome")}
                className={cn(
                  "group -ml-[3px] grid size-11 place-items-center rounded-button focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green",
                )}
              >
                <span
                  className={cn(
                    "grid size-[38px] place-items-center rounded-[12px] bg-white/15 group-hover:bg-white/25 group-active:scale-95 motion-reduce:group-active:scale-100",
                    motion,
                  )}
                >
                  <ChevronLeft className="size-[18px]" strokeWidth={2.5} aria-hidden />
                </span>
              </Link>
            ) : (
              <span />
            )}
          </div>
          <div
            className={cn(
              "relative mt-[29px] flex items-start gap-3",
              split && "lg:z-10 lg:col-start-1 lg:row-start-2 lg:mx-12 lg:mt-8",
            )}
          >
            <LogoTile />
            <div className="flex min-w-0 flex-col pt-1.5">
              <span className="text-date-line font-bold leading-[1.1] tracking-[-0.02em] text-white">
                {
                  // The product name: the same in every language.
                  // eslint-disable-next-line i18next/no-literal-string
                  "Linara"
                }
              </span>
              <span className="truncate text-small leading-4 text-white/70">
                {t("people.authTagline")}
              </span>
            </div>
          </div>
        </div>
      </header>

      <div
        className={cn(
          column,
          "flex min-h-[calc(100dvh-235px)] flex-col bg-background lg:min-h-0",
          split && "lg:contents",
        )}
      >
        <main
          // Sign-up steps slide (lib/motion/view-transitions): the card on the phone, the form side at lg.
          data-vt-name="page"
          data-vt-scope="phone"
          className={cn(
            "relative -mt-[71px] px-4",
            split ? "lg:contents" : "lg:mt-0 lg:px-8 lg:pb-16 lg:pt-12",
          )}
        >
          <div
            className={cn(
              "rounded-[20px] bg-card px-[22px] pb-3 pt-[26px] shadow-soft",
              split
                ? "lg:contents"
                : "lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-x-12 lg:rounded-none lg:bg-transparent lg:p-0 lg:shadow-none",
            )}
          >
            {/* Before the text in the DOM, so Tab reaches the contents list first, as it reads. */}
            {aside && (
              <div className="hidden lg:sticky lg:top-24 lg:col-start-1 lg:row-span-3 lg:row-start-1 lg:block lg:max-h-[calc(100dvh-8rem)] lg:self-start lg:overflow-y-auto">
                {aside}
              </div>
            )}
            {/* The decorative phone icon has no place on the brand panel. */}
            {icon && <div className="lg:hidden">{icon}</div>}
            <h1
              className={cn(
                "text-[1.5rem] font-bold leading-[1.1] tracking-[-0.02em] text-foreground",
                icon && "mt-3.5",
                split
                  ? "lg:z-10 lg:col-start-1 lg:row-start-3 lg:mx-12 lg:mt-14 lg:text-[clamp(3rem,4.2vw,4.25rem)] lg:leading-[1.02] lg:text-white"
                  : "lg:col-start-2 lg:text-[2rem]",
              )}
            >
              {richText(title, {
                word: accent ? (
                  <span
                    className={cn(
                      "text-accent-word",
                      split && "lg:text-apricot",
                      accentOnNewLine && "block",
                    )}
                  >
                    {accent}
                  </span>
                ) : (
                  ""
                ),
              })}
            </h1>
            {hint && (
              <p
                className={cn(
                  "mt-2 text-body text-muted-ink",
                  split
                    ? "lg:z-10 lg:col-start-1 lg:row-start-4 lg:mx-12 lg:mt-5 lg:max-w-[26rem] lg:text-[1.0625rem] lg:leading-[1.5] lg:text-white/85"
                    : "lg:col-start-2",
                )}
              >
                {hint}
              </p>
            )}
            {/* Desktop brand panel, middle row: the one supporting sentence, then
                (tall windows only) a picture of the Today page. Above the circles. */}
            {split && (
              <div className="hidden lg:relative lg:z-10 lg:col-start-1 lg:row-start-5 lg:mx-12 lg:mt-6 lg:flex lg:flex-col lg:justify-start lg:gap-8">
                <p className="max-w-[26rem] text-[1rem] leading-[1.5] text-white/80">
                  {t("people.authSupport")}
                </p>
                <AuthPreview />
              </div>
            )}
            {/* The form side. One structure: a plain block on the phone, the
                right-hand panel at lg (centred when it fits, scrolling when not). */}
            <div
              data-vt-name="page"
              data-vt-scope="desktop"
              className={cn(
                split
                  ? "lg:col-start-2 lg:row-span-7 lg:row-start-1 lg:flex lg:flex-col lg:justify-center lg:px-12 lg:py-12"
                  : "lg:col-start-2",
              )}
            >
              <div className={cn(split && "lg:mx-auto lg:w-full lg:max-w-[27rem]")}>{children}</div>
            </div>
          </div>
        </main>

        <div className="flex-1 lg:hidden" />
        {legal && <LegalLine />}
      </div>

      {/* The language chooser. Last in the DOM so Tab reaches the form first;
          drawn top right on the phone (as before) and bottom left of the
          brand panel at lg. */}
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 top-[11px] z-10 mx-auto flex h-11 w-full max-w-[30rem] items-center justify-end px-4",
          split
            ? "lg:pointer-events-auto lg:static lg:z-10 lg:col-start-1 lg:row-start-7 lg:mx-12 lg:mb-10 lg:mt-4 lg:w-auto lg:max-w-none lg:justify-start lg:px-0"
            : "lg:hidden",
        )}
      >
        <LanguageChip />
      </div>
    </div>
  );
}

/**
 * A labelled form control for the auth card: SemiBold green label above,
 * an optional `trailing` piece on the right of the label row ("Forgot?"),
 * the control, then the error (announced). `children` gets the id to use.
 */
export function AuthField({
  label,
  trailing,
  error,
  children,
}: {
  label: string;
  trailing?: ReactNode;
  error?: string | null;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="mt-[18px] grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2">
      <label
        htmlFor={id}
        className="col-start-1 row-start-1 mb-2 text-body font-medium text-foreground"
      >
        {label}
      </label>
      <div className="col-span-2 row-start-2">{children(id)}</div>
      {/* After the control in the DOM (so Tab goes field, then "Forgot?"),
          drawn at the right end of the label row by the grid. */}
      {trailing && <div className="col-start-2 row-start-1 mb-2 flex items-center">{trailing}</div>}
      {error && (
        <span
          role="alert"
          className="col-span-2 row-start-3 mt-1 block text-small font-semibold text-rose-ink"
        >
          {error}
        </span>
      )}
    </div>
  );
}

/**
 * Field styling from the drawing: 49px tall, filled and quiet (page
 * background, light border) until it has focus, then white with a dark green
 * 1.5px border and a soft 4px outer ring.
 */
export const authInputClass =
  "h-[49px] rounded-[12px] bg-background px-4 border-neutral-tint focus-visible:bg-white focus-visible:border-header-green focus-visible:ring-4 focus-visible:ring-neutral-tint focus-visible:ring-offset-0";

export function AuthInput({ className, ...props }: React.ComponentProps<typeof Input>) {
  return <Input className={cn(authInputClass, className)} {...props} />;
}

/** A password input with the eye button that shows or hides what's typed. */
export function PasswordField({
  label,
  trailing,
  value,
  onChange,
  disabled,
  placeholder,
  autoComplete,
}: {
  label: string;
  trailing?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  autoComplete?: string;
}) {
  const t = useT();
  const [shown, setShown] = useState(false);
  return (
    <AuthField label={label} trailing={trailing}>
      {(id) => (
        <div className="relative">
          <AuthInput
            id={id}
            type={shown ? "text" : "password"}
            value={value}
            disabled={disabled}
            placeholder={placeholder}
            autoComplete={autoComplete}
            onChange={(e) => onChange(e.target.value)}
            className="pr-11"
          />
          <button
            type="button"
            aria-pressed={shown}
            aria-label={t("people.authShowPassword")}
            disabled={disabled}
            onClick={() => setShown((s) => !s)}
            className={cn(
              "absolute right-0 top-0 grid h-[49px] w-11 place-items-center rounded-field text-muted-ink hover:text-foreground active:scale-90 disabled:opacity-50",
              motion,
              focusRing,
            )}
          >
            {shown ? (
              <EyeOff className="size-[18px]" aria-hidden />
            ) : (
              <Eye className="size-[18px]" aria-hidden />
            )}
          </button>
        </div>
      )}
    </AuthField>
  );
}

/** The one main button: full width, header green, white SemiBold. */
export function AuthButton({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <Button
      className={cn("mt-5 min-h-[49px] w-full text-card-title font-semibold", className)}
      {...props}
    />
  );
}

/** "Grey question + green Bold link", centred under the button. */
export function SwitchRow({
  question,
  action,
  to,
  onClick,
  disabled,
}: {
  question?: string;
  action: string;
  to?: "/login";
  onClick?: () => void;
  disabled?: boolean;
}) {
  const cls = cn(
    "mt-1 flex min-h-11 w-full items-center justify-center gap-1 rounded-button text-center text-body text-muted-ink disabled:opacity-60",
    motion,
    focusRing,
  );
  const inner = (
    <span>
      {question && <>{question} </>}
      <span className="font-bold text-header-green">{action}</span>
    </span>
  );
  if (to) {
    return (
      <Link to={to} className={cls}>
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={cls}>
      {inner}
    </button>
  );
}

/** A bordered white option row: tinted icon holder, title, hint, chevron. */
export function ChoiceRow({
  icon,
  tone,
  title,
  body,
  onClick,
}: {
  icon: ReactNode;
  tone: "sage" | "apricot";
  title: string;
  body: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3.5 rounded-card border-[1.5px] border-neutral-tint bg-white py-5 pl-4 pr-3 text-left hover:border-header-green press-row",
        motion,
        focusRing,
      )}
    >
      <span
        className={cn(
          "grid size-[46px] shrink-0 place-items-center rounded-[14px]",
          tone === "sage" ? "bg-sage-tint text-header-green" : "bg-apricot-tint text-apricot-deep",
        )}
        aria-hidden
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-card-title font-bold text-foreground">{title}</span>
        <span className="block text-body leading-[1.45] text-muted-ink">{body}</span>
      </span>
      <ChevronRight className="-ml-1 size-4 shrink-0 text-muted-ink" aria-hidden />
    </button>
  );
}

/** A notice inside the card (confirmation sent, account exists). */
export function AuthNotice({
  tone = "info",
  role,
  children,
}: {
  tone?: "info" | "error";
  role?: "alert" | "status";
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      className={cn(
        "mt-3.5 rounded-button px-3 py-2.5 text-body",
        tone === "error" ? "bg-rose-chip text-rose-ink" : "bg-sage-tint text-foreground",
      )}
    >
      {children}
    </div>
  );
}
