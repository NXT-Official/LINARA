import type { ReactNode } from "react";

export function ListRows({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`divide-y divide-neutral-tint ${className}`}>{children}</div>;
}

export function ListRow({
  leading,
  title,
  meta,
  trailing,
  onClick,
  done,
}: {
  leading?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  done?: boolean;
}) {
  const body = (
    <>
      {leading ? <span className="flex shrink-0 items-center">{leading}</span> : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className={`block truncate text-item font-semibold ${
            done ? "text-faint line-through" : "text-foreground"
          }`}
        >
          {title}
        </span>
        {meta ? (
          <span className="line-clamp-2 break-words text-small text-muted-ink">{meta}</span>
        ) : null}
      </span>
      {trailing ? <span className="ml-auto flex shrink-0 items-center">{trailing}</span> : null}
    </>
  );
  const base = "flex min-h-11 w-full items-center gap-3 py-2 text-left";
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${base} -mx-1 w-[calc(100%+0.5rem)] cursor-pointer rounded-field px-1 transition-[transform,background-color] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-grey-chip active:scale-[0.99] active:bg-neutral-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:active:scale-100`}
      >
        {body}
      </button>
    );
  }
  return <div className={base}>{body}</div>;
}
