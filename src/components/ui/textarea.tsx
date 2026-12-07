import * as React from "react";

import { cn } from "@/lib/utils";

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          "flex min-h-[60px] w-full rounded-field border-[1.5px] border-neutral-tint bg-white px-3 py-2.5 text-item font-normal text-foreground transition-[border-color,opacity] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none placeholder:text-faint focus-visible:border-header-green focus-visible:outline-none aria-[invalid=true]:border-destructive disabled:cursor-not-allowed disabled:bg-background disabled:opacity-60",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Textarea.displayName = "Textarea";

export { Textarea };
