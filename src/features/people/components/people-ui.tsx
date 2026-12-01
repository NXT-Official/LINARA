import { Check, Copy, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { HelpTip } from "@/components/shared/help-tip";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { CardTitle } from "@/components/ui/card";
import { useT } from "@/lib/i18n/locale-context";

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
