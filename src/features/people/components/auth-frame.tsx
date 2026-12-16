import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronLeft, ChevronRight, Eye, EyeOff, Languages, Lock } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { textParts } from "@/lib/i18n/instance";
import { useLocale, useT } from "@/lib/i18n/locale-context";
import { LOCALES, parseLocale } from "@/lib/i18n/locales";
import { richText } from "@/lib/i18n/rich-text";
import { inMobileApp } from "@/lib/mobile-app";
import { fade, slide, usePublicMotion } from "@/lib/motion/public-motion";
import { cn } from "@/lib/utils";

import { AuthPreview } from "./auth-preview";

/** Shared focus ring: 2px header green, 2px offset. */
const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";
/** Transform and opacity only, 200 ms, the app's easing. */
const motion =
  "transition-[transform,opacity,background-color,border-color,color] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none";

/** The green panel comes down whole; the form card has its own turn (lib/motion/public-motion). */
const panel = slide(0, undefined, "panel");
const formCard = slide(2, 64, "card");

/**
 * The language chip: translate icon and the language's two-letter tag on a
 * translucent pill. A native select is laid invisibly over it (as in
 * LanguageMenu), so phones show their own picker and the open list keeps the
 * full names. The label is the 44px hit area; the pill inside is smaller.
 */
export function LanguageChip({ lightFromLg = false }: { lightFromLg?: boolean }) {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const current = LOCALES.find((l) => l.code === locale) ?? LOCALES[0];
  return (
    <label
      className={cn(
        "pointer-events-auto group relative inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-full focus-within:ring-2 focus-within:ring-white focus-within:ring-offset-2 focus-within:ring-offset-header-green",
        lightFromLg &&
          "lg:min-h-0 lg:focus-within:ring-header-green lg:focus-within:ring-offset-background",
      )}
    >
      <span
        className={cn(
          "inline-flex h-[31px] items-center gap-1.5 rounded-full bg-white/15 px-2.5 text-body font-semibold text-white group-hover:bg-white/25 group-active:scale-95 motion-reduce:group-active:scale-100",
          // From lg the chip sits on the light page: white, outlined, with a chevron.
          lightFromLg &&
            "lg:h-[34px] lg:border lg:border-neutral-tint lg:bg-white lg:px-3 lg:text-foreground lg:group-hover:bg-sage-tint",
          motion,
        )}
      >
        <Languages className="size-4 shrink-0" aria-hidden />
        <span data-testid="language-tag" aria-hidden className="tabular-nums">
          {current.short}
        </span>
        {lightFromLg && <ChevronDown className="hidden size-3.5 shrink-0 lg:block" aria-hidden />}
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
    <p
      {...slide(4)}
      className="px-4 pb-8 pt-8 text-center text-small text-muted-ink [text-wrap:balance] lg:px-0 lg:pb-8 lg:pt-4"
    >
      {textParts(t("people.authLegal")).map((part, i) =>
        typeof part === "string" ? (
          part
        ) : (
          <Link
            key={i}
            to={part.name === "terms" ? "/terms" : "/privacy"}
            className={cn(
              "rounded-sm font-semibold text-foreground underline-offset-4 hover:underline lg:font-bold lg:text-header-green",
              focusRing,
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
    <div
      {...panel}
      className="relative z-30 hidden overflow-hidden bg-header-green text-white lg:sticky lg:top-0 lg:block"
    >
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
 * The frame every "getting in" screen shares. On the phone: a green top with
 * the back button, language chip and logo line, and a white card that overlaps
 * it. From `lg`: a sticky brand panel on the left (logo, the pitch, sample
 * cards) and, on the right, the back button and language chip along the top,
 * the white card centred, and the legal line at the foot of the page.
 *
 * `title` is a translated template with a `{word}` slot and `accent` the
 * word that goes there in the accent colour, so each language picks which
 * word is accented. A title without the slot is shown plain.
 */
export function AuthFrame({
  title,
  accent,
  hint,
  desktopHint,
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
  /** A sub line drawn from `lg` only (the phone page has none). */
  desktopHint?: ReactNode;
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
  const motionRoot = usePublicMotion(split ? "auth" : "reading");
  return (
    <div
      {...motionRoot}
      className={cn(
        "relative min-h-dvh bg-background",
        split && "lg:grid lg:grid-cols-[44.444%_minmax(0,1fr)]",
      )}
    >
      {!split && <DesktopBand />}

      {/* Back and language: first in the DOM, so Tab reaches them before the
          form. Drawn over the green top on the phone; along the top of the
          right-hand side at lg. */}
      <div
        {...slide(3)}
        className={cn(
          "pointer-events-none absolute inset-x-0 top-[11px] z-20 mx-auto flex h-11 w-full max-w-[30rem] items-center justify-between px-4",
          split
            ? "lg:inset-x-auto lg:left-[44.444%] lg:right-0 lg:top-8 lg:mx-0 lg:h-auto lg:w-auto lg:max-w-none lg:px-10"
            : "lg:hidden",
        )}
      >
        {onWeb ? (
          <Link
            to="/"
            aria-label={t("people.backToHome")}
            className={cn(
              "pointer-events-auto group -ml-[3px] grid size-11 place-items-center rounded-button focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green",
              "lg:ml-0 lg:size-auto lg:focus-visible:ring-header-green lg:focus-visible:ring-offset-background",
            )}
          >
            <span
              className={cn(
                "grid size-[38px] place-items-center rounded-[12px] bg-white/15 text-white group-hover:bg-white/25 group-active:scale-95 motion-reduce:group-active:scale-100",
                "lg:inline-flex lg:h-[38px] lg:w-auto lg:gap-1.5 lg:rounded-[11px] lg:border lg:border-neutral-tint lg:bg-white lg:py-0 lg:pl-2.5 lg:pr-3.5 lg:text-body lg:font-semibold lg:text-header-green lg:group-hover:bg-sage-tint",
                motion,
              )}
            >
              <ChevronLeft className="size-[18px] lg:size-4" strokeWidth={2.5} aria-hidden />
              <span className="hidden lg:inline">{t("common.auth.back")}</span>
            </span>
          </Link>
        ) : (
          <span />
        )}
        <LanguageChip lightFromLg />
      </div>

      {/* The green top is a full-width band (like the app's header); its
          content, the card and the legal line sit in the phone-width column.
          At lg it is the brand panel: sticky, full height, logo then the pitch
          then the sample cards at the foot. */}
      <header
        {...panel}
        data-green={split ? "" : undefined}
        className={cn(
          "overflow-hidden rounded-b-[24px] bg-header-green text-white",
          split
            ? "lg:sticky lg:top-0 lg:col-start-1 lg:row-start-1 lg:h-dvh lg:self-start lg:rounded-none"
            : "lg:hidden",
        )}
      >
        <div
          className={cn(
            column,
            "relative px-4 pb-[102px] pt-[11px]",
            split &&
              "lg:flex lg:h-full lg:max-w-none lg:flex-col lg:px-[clamp(2rem,4.17vw,3.75rem)] lg:pb-12 lg:pt-12",
          )}
        >
          {/* Drawn artwork (hm-02): one large circle with a thin outline top right, a smaller one bottom left. */}
          <span
            {...fade(2)}
            aria-hidden
            className="pointer-events-none absolute -right-[83px] -top-[104px] size-[266px] rounded-full border border-white/30 bg-white/[0.08] lg:hidden"
          />
          <span
            {...fade(2)}
            aria-hidden
            className="pointer-events-none absolute -left-[51px] top-[123px] size-[146px] rounded-full bg-white/[0.08] lg:hidden"
          />
          {split && (
            <>
              <span
                {...fade(2)}
                aria-hidden
                className="pointer-events-none absolute -top-[180px] right-[-34.4%] hidden aspect-square w-[87.5%] rounded-full bg-white/[0.08] lg:block"
              />
              <span
                {...fade(2)}
                aria-hidden
                className="pointer-events-none absolute -bottom-[140px] left-[-18.75%] hidden aspect-square w-[46.9%] rounded-full bg-white/[0.08] lg:block"
              />
            </>
          )}
          {/* The row the back button and chip are drawn over on the phone. */}
          <div aria-hidden className="h-11 lg:hidden" />
          <div
            {...slide(1)}
            className="relative mt-[29px] flex items-start gap-3 lg:mt-0 lg:items-center lg:pl-1.5"
          >
            <LogoTile />
            <div className="flex min-w-0 flex-col pt-1.5 lg:pt-0">
              <span className="text-date-line font-bold leading-[1.1] tracking-[-0.02em] text-white lg:text-[1.625rem]">
                {
                  // The product name: the same in every language.
                  // eslint-disable-next-line i18next/no-literal-string
                  "Linara"
                }
              </span>
              <span className="truncate text-small leading-4 text-white/70 lg:text-[0.8125rem]">
                {t("people.authTagline")}
              </span>
            </div>
          </div>
          {split && (
            <div {...slide(2)} className="relative mt-[clamp(3.5rem,9.8vh,5.5rem)] hidden lg:block">
              <p className="text-[clamp(2rem,2.92vw,2.625rem)] font-bold leading-[1.1] tracking-[-0.02em]">
                {t("common.auth.pitchLine1")}
                <span className="block text-apricot">{t("common.auth.pitchLine2")}</span>
              </p>
              <p className="mt-3.5 max-w-[26rem] text-[1.0625rem] leading-[1.5] text-white/85">
                {t("common.auth.pitchBody")}
              </p>
            </div>
          )}
          {split && <AuthPreview />}
        </div>
      </header>

      <div
        className={cn(
          column,
          "flex min-h-[calc(100dvh-235px)] flex-col lg:min-h-0",
          split && "lg:col-start-2 lg:row-start-1 lg:min-h-dvh lg:max-w-none lg:px-10",
        )}
      >
        <main
          // Sign-up steps slide (lib/motion/view-transitions): the card on the phone, the card at lg too.
          data-vt-name="page"
          data-vt-scope="phone"
          className={cn(
            "relative -mt-[71px] px-4",
            split
              ? "lg:mt-0 lg:flex lg:flex-1 lg:items-center lg:justify-center lg:px-0 lg:pb-8 lg:pt-24"
              : "lg:mt-0 lg:px-8 lg:pb-16 lg:pt-12",
          )}
        >
          <div
            {...formCard}
            data-vt-name={split ? "page" : undefined}
            data-vt-scope={split ? "desktop" : undefined}
            className={cn(
              "rounded-[20px] bg-card px-[22px] pb-3 pt-[26px] shadow-soft",
              split
                ? "lg:w-full lg:max-w-[470px] lg:rounded-[28px] lg:p-11 lg:shadow-lift"
                : "lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-x-12 lg:rounded-none lg:bg-transparent lg:p-0 lg:shadow-none",
            )}
          >
            {/* Before the text in the DOM, so Tab reaches the contents list first, as it reads. */}
            {aside && (
              <div className="hidden lg:sticky lg:top-24 lg:col-start-1 lg:row-span-3 lg:row-start-1 lg:block lg:max-h-[calc(100dvh-8rem)] lg:self-start lg:overflow-y-auto">
                {aside}
              </div>
            )}
            {icon && (
              <div className="lg:[&>span]:size-[60px] lg:[&>span]:rounded-[16px]">{icon}</div>
            )}
            <h1
              className={cn(
                "text-[1.5rem] font-bold leading-[1.1] tracking-[-0.02em] text-foreground",
                icon && "mt-3.5",
                split ? "lg:text-[1.875rem] lg:leading-[1.25]" : "lg:col-start-2 lg:text-[2rem]",
                split && icon && "lg:mt-[18px]",
              )}
            >
              {richText(title, {
                word: accent ? (
                  <span className={cn("text-accent-word", accentOnNewLine && "block")}>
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
                  split ? "lg:mb-1 lg:mt-1.5 lg:text-[0.875rem]" : "lg:col-start-2",
                )}
              >
                {hint}
              </p>
            )}
            {split && desktopHint && (
              <p className="mb-1 mt-1.5 hidden text-[0.875rem] text-muted-ink lg:block">
                {desktopHint}
              </p>
            )}
            <div
              data-vt-name={split ? undefined : "page"}
              data-vt-scope={split ? undefined : "desktop"}
              className={cn(!split && "lg:col-start-2")}
            >
              {children}
            </div>
          </div>
        </main>

        <div className="flex-1 lg:hidden" />
        {legal && <LegalLine />}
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
        className="col-start-1 row-start-1 mb-2 text-body font-medium text-foreground lg:font-semibold"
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
          className="col-span-2 row-start-3 mt-1 block text-small font-semibold text-rose-ink lg:break-words"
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
  "h-[49px] rounded-[12px] bg-background px-4 border-neutral-tint lg:h-[50px] lg:border focus-visible:bg-white focus-visible:border-header-green focus-visible:ring-4 focus-visible:ring-neutral-tint focus-visible:ring-offset-0";

/**
 * An auth field. With `icon`, a leading icon is drawn from lg (the phone
 * field has none); it turns green with the field's focus.
 */
export function AuthInput({
  className,
  icon,
  ...props
}: React.ComponentProps<typeof Input> & { icon?: ReactNode }) {
  if (!icon) return <Input className={cn(authInputClass, className)} {...props} />;
  return (
    <div className="group/field relative">
      <span
        aria-hidden
        className="pointer-events-none absolute left-4 top-0 hidden h-full items-center text-muted-ink group-focus-within/field:text-header-green lg:flex [&>svg]:size-[18px]"
      >
        {icon}
      </span>
      <Input className={cn(authInputClass, "lg:pl-11", className)} {...props} />
    </div>
  );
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
            icon={<Lock />}
            className="pr-11"
          />
          <button
            type="button"
            aria-pressed={shown}
            aria-label={t("people.authShowPassword")}
            disabled={disabled}
            onClick={() => setShown((s) => !s)}
            className={cn(
              "absolute right-0 top-0 grid h-[49px] w-11 lg:h-[50px] place-items-center rounded-field text-muted-ink hover:text-foreground active:scale-90 disabled:opacity-50",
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
      className={cn(
        "mt-5 min-h-[49px] w-full text-card-title font-semibold lg:mt-8 lg:min-h-[53px]",
        className,
      )}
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
    "mt-1 flex min-h-11 w-full items-center justify-center gap-1 rounded-button text-center text-body text-muted-ink disabled:opacity-60 lg:mt-2.5 lg:min-h-8",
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
        "flex w-full items-center gap-3.5 rounded-card border-[1.5px] border-neutral-tint bg-white py-5 pl-4 pr-3 text-left hover:border-header-green press-row lg:gap-4 lg:rounded-[16px] lg:border lg:p-[18px]",
        motion,
        focusRing,
      )}
    >
      <span
        className={cn(
          "grid size-[46px] shrink-0 place-items-center rounded-[14px] lg:size-[50px] lg:rounded-[13px]",
          tone === "sage" ? "bg-sage-tint text-header-green" : "bg-apricot-tint text-apricot-deep",
        )}
        aria-hidden
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-card-title font-bold text-foreground lg:text-[0.9375rem]">
          {title}
        </span>
        <span className="block text-body leading-[1.45] text-muted-ink lg:mt-0.5">{body}</span>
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
        "mt-3.5 rounded-button px-3 py-2.5 text-body lg:break-words",
        tone === "error" ? "bg-rose-chip text-rose-ink" : "bg-sage-tint text-foreground",
      )}
    >
      {children}
    </div>
  );
}
