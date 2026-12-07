import { Check, ChevronDown, Copy, Loader2, RefreshCw, X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { toast } from "sonner";

import { HelpTip } from "@/components/shared/help-tip";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { useT } from "@/lib/i18n/locale-context";

import { COPY_BUTTON } from "@/features/pay/learn-more-tight";
import { cn } from "@/lib/utils";

/** A native select drawn like `Input`: 44px tall, 1.5px border, green when focused. */
export const SELECT_CLASS =
  "h-11 w-full rounded-field border-[1.5px] border-neutral-tint bg-white px-3 text-item text-foreground transition-[border-color] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none focus-visible:border-header-green focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60";

/** Quiet text actions under a row: 44px tall, small text. */
export const ROW_ACTION = "min-h-11 px-3 text-small";

/** A card's title with its "?" tip right after it and an optional count on the right. */
export function SectionTitle({
  title,
  tip,
  count,
}: {
  title: string;
  /** One or two plain lines, shown in the "?" bubble. */
  tip?: string;
  count?: number;
}) {
  const t = useT();
  return (
    <CardTitle className="mb-1 flex items-center gap-2">
      <h2>{title}</h2>
      {tip ? (
        <HelpTip title={title} body={tip} label={t("people.aboutSection", { title })} />
      ) : null}
      {count !== undefined ? (
        <span className="ml-auto tabular-nums">
          <StatusChip status="todo">{count}</StatusChip>
        </span>
      ) : null}
    </CardTitle>
  );
}

/** Title of a modal sheet, with its close button. */
export function SheetHeader({
  title,
  intro,
  onClose,
}: {
  title: ReactNode;
  intro?: ReactNode;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <div className="flex shrink-0 items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 className="text-date-line font-bold text-foreground">{title}</h3>
        {intro ? <p className="mt-1 text-small text-muted-ink">{intro}</p> : null}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onClose}
        aria-label={t("people.close")}
        className="-mr-2 -mt-2 shrink-0"
      >
        <X />
      </Button>
    </div>
  );
}

/**
 * The invite code, large and easy to read out or copy. The copy button is the
 * apricot quick action: it is how the code is sent on.
 */
export function InviteCodeBlock({ code }: { code: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard refused: the code is on screen to read out.
    }
  };

  return (
    <div className="mt-4 flex flex-col items-center gap-3 rounded-field bg-background px-3 py-5 text-center">
      <div
        data-testid="invite-code"
        className="max-w-full break-all text-screen-title font-bold tabular-nums tracking-[0.15em] text-header-green"
      >
        {code}
      </div>
      <Button type="button" variant="apricot" onClick={copy} aria-live="polite">
        {copied ? <Check /> : <Copy />}
        {copied ? t("people.copied") : t("people.copyCode")}
      </Button>
    </div>
  );
}

/**
 * The drawn section heading on People (hm-47): Bold title, a muted line under
 * it, and one action on the right. Sits on the page background, not in a card.
 */
export function SectionHeading({
  title,
  sub,
  action,
  className,
  small,
  reserveSub,
}: {
  /** The smaller 13.5px title ("Unused invite codes"); default is the 15.5px section title. */
  small?: boolean;
  title: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  className?: string;
  /**
   * Desktop only: keep two lines of room for the description, so two columns of sections
   * start their first card at the same height whether the text wraps to one line or two.
   */
  reserveSub?: boolean;
}) {
  // Desktop type rule (marketing feedback 2026-12-03): the heading is 20px bold and the
  // description 13px, so a heading is never the size of, or smaller than, its text.
  return (
    <div
      className={cn("flex items-start justify-between gap-3 px-1 pb-[3px] pt-[6.5px]", className)}
    >
      <div className="min-w-0">
        <h2
          className={cn(
            small ? "text-[13.5px]" : "text-[15.5px]",
            "font-bold leading-[1.1] tracking-[-0.02em] text-foreground [overflow-wrap:anywhere] lg:text-[1.25rem] lg:leading-[1.2]",
          )}
        >
          {title}
        </h2>
        {sub ? (
          <p
            className={cn(
              "mt-[3px] text-[11.5px] leading-[1.55] text-muted-ink lg:text-[0.8125rem]",
              reserveSub && "lg:min-h-[3.1em]",
            )}
          >
            {sub}
          </p>
        ) : null}
      </div>
      {action ? <div className="mt-1.5 shrink-0">{action}</div> : null}
    </div>
  );
}

/**
 * The heading of a People card on desktop (hm-47, hm-36): the title with its "?" (the
 * description moves into the bubble) and one action on the right, inside the card.
 */
export function CardHeading({
  title,
  tip,
  action,
}: {
  title: string;
  /** The section's description, shown in the "?" bubble. */
  tip?: string;
  action?: ReactNode;
}) {
  const t = useT();
  return (
    <div className="flex min-h-[34px] items-center justify-between gap-3">
      <h2 className="flex min-w-0 items-center gap-2 text-[1.125rem] font-bold leading-[1.2] tracking-[-0.02em] text-foreground">
        <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
        {tip ? (
          <HelpTip title={title} body={tip} label={t("people.aboutSection", { title })} />
        ) : null}
      </h2>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/**
 * A titled block of People. Phone: the drawn heading on the page background above its
 * content, exactly as before. Desktop: one card (20px padding) with the heading inside it
 * and the content under it, so the content must not bring a card of its own. One tree at a
 * time; the switch is the window width.
 */
export function SectionShell({
  title,
  sub,
  action,
  small,
  reserveSub,
  className,
  headingClassName,
  children,
}: {
  title: string;
  sub?: string;
  action?: ReactNode;
  small?: boolean;
  reserveSub?: boolean;
  className?: string;
  headingClassName?: string;
  children?: ReactNode;
}) {
  const desktop = useIsDesktop();
  if (desktop) {
    return (
      <Card className={cn("flex min-w-0 flex-col gap-2.5 p-5", className)}>
        <CardHeading title={title} tip={sub} action={action} />
        {children}
      </Card>
    );
  }
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <SectionHeading
        title={title}
        sub={sub}
        action={action}
        small={small}
        reserveSub={reserveSub}
        className={headingClassName}
      />
      {children}
    </div>
  );
}

/**
 * The list under a SectionShell heading: its own card on a phone, the bare list inside the
 * shell's card on desktop.
 */
export function SectionBody({
  className,
  desktopClassName,
  children,
}: {
  /** Phone: the card's classes. */
  className?: string;
  /** Desktop: the plain wrapper's classes. */
  desktopClassName?: string;
  children?: ReactNode;
}) {
  const desktop = useIsDesktop();
  if (desktop) return <div className={desktopClassName}>{children}</div>;
  return <Card className={className}>{children}</Card>;
}

const PILL_TONE = {
  grey: "bg-grey-chip text-muted-ink",
  sage: "bg-sage-tint text-header-green",
  apricot: "bg-apricot-tint text-apricot-deep",
  rose: "bg-rose-chip text-rose-ink",
} as const;

/** A small rounded label next to a name ("You", "Has not accepted yet"). */
export function Pill({
  tone = "grey",
  children,
}: {
  tone?: keyof typeof PILL_TONE;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center rounded-full px-2.5 py-0.5 text-chip font-semibold",
        PILL_TONE[tone],
      )}
    >
      {children}
    </span>
  );
}

/** The class for a drawn button in apricot-deep with white words (Invite a manager). */
/**
 * The drawn invite buttons of a People heading (hm-47): 34px tall, 12.5px Bold
 * words, radius 10. The 44px tap target is an invisible hit area around it.
 */
export const HEADING_BUTTON =
  "relative h-[34px] min-h-0 gap-[7px] rounded-field px-[11px] text-[12.5px] font-bold [&_svg]:size-3.5 after:absolute after:inset-x-0 after:-inset-y-[5px] after:content-['']";

export const APRICOT_DEEP_BUTTON =
  "bg-apricot-deep text-white hover:bg-apricot-deep/90 lg:bg-apricot lg:text-apricot-ink lg:hover:bg-apricot/75 disabled:bg-neutral-tint disabled:text-faint disabled:opacity-100";

/** Copy a code to the clipboard: outlined button that says "Copied" for a moment. */
export function CopyCodeButton({ code, name }: { code: string; name?: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard refused: the code is on screen to read out.
    }
  };
  return (
    <Button
      type="button"
      variant="outline"
      className={cn("shrink-0", COPY_BUTTON, "text-[11.5px]")}
      onClick={copy}
      aria-live="polite"
      aria-label={name ? t("people.copyCodeFor", { name }) : undefined}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? t("people.copied") : t("people.copy")}
    </Button>
  );
}

/**
 * Renew an invite code: a new code and a fresh expiry. Fires once however many times it is
 * tapped while the request is out, is disabled meanwhile, and shows the database's own
 * message when it refuses. `onRenew` resolves when it is done and rejects with the reason.
 */
export function RenewCodeButton({
  onRenew,
  name,
  className,
  children,
}: {
  onRenew: () => Promise<unknown>;
  name?: string;
  className?: string;
  children?: ReactNode;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const run = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await onRenew();
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : t("common.couldntSaveThat"));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <Button
      type="button"
      variant="outline"
      className={cn("shrink-0", COPY_BUTTON, "text-[11.5px]", className)}
      onClick={() => void run()}
      disabled={busy}
      aria-label={name ? t("people.renewFor", { name }) : undefined}
    >
      {busy ? (
        <Loader2 className="animate-spin motion-reduce:animate-none" />
      ) : (
        <RefreshCw aria-hidden />
      )}
      {children ?? t("people.renew")}
    </Button>
  );
}

/** A drawn code: the code in a small grey monospaced pill. */
export function CodePill({ code }: { code: string }) {
  return (
    <span
      data-testid="code-pill"
      className="rounded-[6px] bg-grey-chip px-[7px] py-px font-mono text-[11px] font-semibold leading-4 tabular-nums tracking-wider text-foreground"
    >
      {code}
    </span>
  );
}

/** A labelled select drawn as in the Edit member sheet (hm-35): soft fill, chevron on the right. */
export function SheetSelect({
  label,
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = useId();
  return (
    <div className={cn("min-w-0 flex-1", className)}>
      <label htmlFor={id} className="mb-1.5 block text-item font-semibold text-foreground">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          {...props}
          className="h-11 w-full min-w-0 appearance-none truncate rounded-button border border-neutral-tint bg-background pl-3 pr-9 text-item text-foreground transition-[border-color] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] focus-visible:border-header-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-ink"
        />
      </div>
    </div>
  );
}

/**
 * One open invite code (hm-47, "Unused invite codes"): who or what it is for,
 * the code in a grey pill, when it runs out, and Copy on the right. `children`
 * is for a quiet extra action under the row (Cancel code).
 */
export function InviteCodeRow({
  title,
  code,
  expires,
  copyName,
  action,
  leading,
  children,
}: {
  /** Desktop (hm-47): the person's avatar before the name. */
  leading?: ReactNode;
  title: ReactNode;
  code: string;
  /** "expires in 5 days"; left out when the code carries no expiry. */
  expires?: ReactNode;
  copyName?: string;
  /** Replaces Copy (Renew, for a code that has run out). */
  action?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        {leading}
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-bold leading-[1.25] text-foreground [overflow-wrap:anywhere]">
            {title}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-ink">
            <span>{t("people.codeWord")}</span>
            <CodePill code={code} />
            {expires ? <span className="text-[10.5px]">{expires}</span> : null}
          </div>
        </div>
        {action ?? <CopyCodeButton code={code} name={copyName} />}
      </div>
      {children}
    </>
  );
}

/** One code in its own card (Managers). */
export function InviteCodeCard(props: Parameters<typeof InviteCodeRow>[0]) {
  return (
    <Card className="px-[14.5px] py-[13px]">
      <InviteCodeRow {...props} />
    </Card>
  );
}
