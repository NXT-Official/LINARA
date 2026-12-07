import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * One alert per card: a tinted strip with a "!" dot. `tone="rose"` is for
 * errors. The text comes from children.
 */
export function AlertStrip({
  children,
  tone = "apricot",
  className,
}: {
  children?: ReactNode;
  tone?: "apricot" | "rose";
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2 rounded-button px-3 py-2.5 text-body text-foreground",
        tone === "rose" ? "bg-rose-chip" : "bg-apricot-tint",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-5 shrink-0 items-center justify-center rounded-full text-chip font-bold text-white",
          tone === "rose" ? "bg-rose-ink" : "bg-apricot",
        )}
      >
        {"!"}
      </span>
      <div className="min-w-0 flex-1 break-words pt-px">{children}</div>
    </div>
  );
}
