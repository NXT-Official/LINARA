import type { ReactNode } from "react";

export type ChipStatus = "todo" | "onit" | "done" | "onhold";

const STATUS_CLASS: Record<ChipStatus, string> = {
  todo: "bg-grey-chip text-muted-ink",
  onit: "bg-apricot-tint text-apricot-deep",
  done: "bg-sage-tint text-header-green",
  onhold: "bg-rose-chip text-rose-ink",
};

/**
 * `size="lg"` is the Today chip (hm-09: 22px tall, 11px text); the default is
 * the smaller one the other screens draw.
 */
export function StatusChip({
  status,
  size = "md",
  children,
}: {
  status: ChipStatus;
  size?: "md" | "lg";
  children: ReactNode;
}) {
  return (
    <span
      data-status={status}
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 font-semibold ${
        size === "lg" ? "py-1 text-[11px] leading-[14px]" : "py-1 text-chip"
      } ${STATUS_CLASS[status]}`}
    >
      {children}
    </span>
  );
}
