import type { ReactNode } from "react";

export type ChipStatus = "todo" | "onit" | "done" | "onhold";

const STATUS_CLASS: Record<ChipStatus, string> = {
  todo: "bg-grey-chip text-muted-ink",
  onit: "bg-apricot-tint text-apricot-deep",
  done: "bg-sage-tint text-header-green",
  onhold: "bg-rose-chip text-rose-ink",
};

export function StatusChip({ status, children }: { status: ChipStatus; children: ReactNode }) {
  return (
    <span
      data-status={status}
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-chip font-semibold ${STATUS_CLASS[status]}`}
    >
      {children}
    </span>
  );
}
