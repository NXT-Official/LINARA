import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  /** A lucide icon element, for example `<UserPlus />`. Sized by the holder. */
  icon: ReactNode;
  /** "sage" (default, green icon) or "apricot" (hm-05, hm-31). */
  tone?: "sage" | "apricot";
  /**
   * Heading, Bold 15px. A node so one word can be the accent:
   * `richText(t(...), { word: <span className="text-accent-word">members</span> })`.
   */
  heading: ReactNode;
  /** Muted text under the heading; bold phrases allowed (`<strong>`). */
  body?: ReactNode;
  /** The action, normally one green `<Button>` with a "+" icon. */
  action?: ReactNode;
  /** Heading level: "h3" (default, inside a screen) or "h2". */
  as?: "h2" | "h3";
  className?: string;
}

/**
 * An empty list or section (hm-12, hm-18, hm-20, hm-24, hm-34): a card with a
 * 1px dashed `neutral-tint` border and centred content: a 56px icon holder,
 * a heading with one accent word, a muted line, and at most one button.
 *
 *   <EmptyState icon={<UserPlus />} heading={richText(t("people.noMembers"), { word: accent })}
 *     body={t("people.inviteFirst")} action={<Button>...</Button>} />
 */
export function EmptyState({
  icon,
  tone = "sage",
  heading,
  body,
  action,
  as: Heading = "h3",
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center rounded-card border border-dashed border-neutral-tint bg-card px-4 py-5 text-center lg:border-ring-track lg:px-8 lg:py-14",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid h-14 w-14 shrink-0 place-items-center rounded-[14px] lg:h-16 lg:w-16 lg:rounded-[18px] [&>svg]:h-6 [&>svg]:w-6 lg:[&>svg]:h-7 lg:[&>svg]:w-7",
          tone === "apricot"
            ? "bg-apricot-tint text-accent-word"
            : "bg-sage-tint text-header-green",
        )}
      >
        {icon}
      </span>
      <Heading className="mt-3 max-w-full text-[0.9375rem] font-bold leading-[1.2] tracking-[-0.02em] text-foreground lg:mt-5 lg:text-[1.1875rem] [overflow-wrap:anywhere]">
        {heading}
      </Heading>
      {body ? (
        <div className="mt-1 max-w-full text-body text-muted-ink lg:mt-2 lg:max-w-[26rem] lg:text-item lg:leading-[1.55] [overflow-wrap:anywhere] [&_b]:font-bold [&_strong]:font-bold">
          {body}
        </div>
      ) : null}
      {action ? <div className="mt-4 flex max-w-full justify-center lg:mt-5">{action}</div> : null}
    </div>
  );
}
