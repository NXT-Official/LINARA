import type { ReactNode } from "react";

export function QuickChip({
  sent = false,
  disabled = false,
  onSend,
  children,
}: {
  sent?: boolean;
  disabled?: boolean;
  onSend: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={sent}
      disabled={disabled}
      onClick={() => {
        if (sent || disabled) return;
        onSend();
      }}
      className="group inline-flex min-h-11 cursor-pointer items-center rounded-full py-[7px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        className={`inline-flex min-h-[30px] items-center whitespace-nowrap rounded-full px-3.5 text-body font-medium transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
          sent
            ? "bg-header-green text-white"
            : "border border-neutral-tint bg-background text-foreground group-hover:border-header-green group-hover:bg-white"
        }`}
      >
        {children}
      </span>
    </button>
  );
}
