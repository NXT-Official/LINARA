import type { CSSProperties, ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";

/**
 * Placeholders that stand exactly where content will land (the owner's rule,
 * 2 December 2026: past content first; a skeleton only when there is none; a
 * spinner only inside a button for its own action). Built from the one
 * Skeleton primitive: a flat neutral tint with a gentle opacity pulse that
 * stops for people who ask for less motion. No shimmer, no gradient.
 *
 * Every screen skeleton is one `SkeletonRegion`: announced once as busy, its
 * bars hidden from assistive technology.
 */
export function SkeletonRegion({
  children,
  className,
  style,
  label,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** What is loading; defaults to "Loading…". */
  label?: string;
}) {
  const t = useT();
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label ?? t("common.loadingScreen")}
      data-skeleton=""
      className={className}
      style={style}
    >
      {children}
    </div>
  );
}

/** One bar. `className` sets its size; it is invisible to screen readers. */
export function Bar({ className, style }: { className?: string; style?: CSSProperties }) {
  return <Skeleton aria-hidden className={cn("h-3", className)} style={style} />;
}

/**
 * A white card shaped like a list card: a title bar, then `rows` rows of
 * `rowHeight` px each (the real row height, so the content lands in place).
 */
export function SkeletonListCard({
  rows = 3,
  rowHeight = 56,
  title = true,
  className,
}: {
  rows?: number;
  rowHeight?: number;
  title?: boolean;
  className?: string;
}) {
  return (
    <div aria-hidden className={cn("rounded-card bg-card px-4 py-2 shadow-soft", className)}>
      {title && <Bar className="mb-1 mt-2 h-3.5 w-32" />}
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className={cn("flex items-center gap-3", i > 0 && "border-t border-neutral-tint")}
          style={{ minHeight: rowHeight }}
        >
          <Skeleton className="size-9 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Bar className="h-3 w-2/5" />
            <Bar className="h-2.5 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A small uppercase section label's bar (the `text-small` label above a list). */
export function SkeletonLabel({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("flex h-[16.5px] items-center px-1", className)}>
      <Bar className="h-2.5 w-24" />
    </div>
  );
}
