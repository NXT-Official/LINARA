import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Where a Grocery list part's main actions (Start shopping, New run, Add
 * repeating item) sit on desktop: under the budget card in the left column,
 * not pinned to the bottom edge as on the phone. Empty on the phone and when
 * the open part has no actions, so it takes no space.
 */
export function useActionsSlot() {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const element = (
    <div ref={setSlot} className={cn("hidden min-w-0 flex-col gap-2 lg:flex lg:empty:hidden")} />
  );
  return { slot, element };
}
