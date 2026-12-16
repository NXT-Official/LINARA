import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-button text-item font-semibold cursor-pointer transition-[color,background-color,border-color,transform,opacity] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-header-green text-white hover:bg-header-green-deep",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/80",
        outline:
          "border border-neutral-tint bg-white text-header-green hover:border-header-green/40 hover:bg-grey-chip",
        secondary: "bg-grey-chip text-header-green hover:bg-neutral-tint",
        ghost: "bg-transparent text-header-green hover:bg-grey-chip",
        link: "text-header-green underline-offset-4 hover:underline",
        apricot: "rounded-full bg-apricot text-apricot-ink hover:bg-apricot/75",
      },
      size: {
        default: "min-h-11 px-5 py-2",
        sm: "min-h-9 rounded-button px-3 text-small",
        lg: "min-h-11 px-8",
        icon: "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
