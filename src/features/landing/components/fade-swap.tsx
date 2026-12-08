import type { ReactNode } from "react";

import type { Swap } from "../use-phone-swap";

/** Fades from one item to the next, in place (styles.css, "data-swap"). */
export function FadeSwap<T extends string>({
  swap: { shown, was, settle },
  layer,
  children,
}: {
  swap: Swap<T>;
  /** Puts the items on top of each other. */
  layer: string;
  children: (item: T) => ReactNode;
}) {
  return (was === null ? [shown] : [was, shown]).map((item) => {
    const going = item !== shown;
    return (
      <div
        key={item}
        data-swap={was === null ? undefined : going ? "out" : "in"}
        aria-hidden={going || undefined}
        onAnimationEnd={(e) => {
          if (!going && e.target === e.currentTarget) settle();
        }}
        className={layer}
      >
        {children(item)}
      </div>
    );
  });
}
