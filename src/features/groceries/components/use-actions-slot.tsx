import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Where Needed's actions (the "Ready for the palengke?" card with Start
 * shopping, and Add new) sit on desktop: under the budget card in the right
 * column, not pinned to the bottom edge as on the phone. Empty on the phone
 * and when the open part has no actions, so it takes no space.
 */
export function useActionsSlot() {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const element = (
    <div
      ref={setSlot}
      className={cn("hidden min-w-0 flex-col gap-2 lg:flex lg:gap-[18px] lg:empty:hidden")}
    />
  );
  return { slot, element };
}
