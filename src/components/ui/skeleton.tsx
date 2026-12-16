import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-[8px] bg-neutral-tint motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
