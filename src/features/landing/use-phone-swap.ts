import { useRef, useState } from "react";

import { slide } from "@/lib/motion/public-motion";
import { swapView } from "@/lib/motion/view-transitions";

/** How far above its place a phone starts: less on a small screen, where it would cover the buttons over it. */
export const PHONE_DROP = "clamp(80px, 15vw, 220px)";

/**
 * What a phone on the page shows. Picking something else sends the phone up
 * and away while the next one comes down. `slot` goes on the element that
 * stays, `phone` on the one inside it that is replaced.
 */
export function usePhoneSwap<T extends string>(first: T) {
  const slot = useRef<HTMLDivElement>(null);
  const [{ shown, moved }, setState] = useState({ shown: first, moved: false });
  const show = (next: T) => {
    if (next === shown) return;
    swapView(() => setState({ shown: next, moved: true }), { kind: "slide", panel: slot.current });
  };
  return {
    shown,
    show,
    slot: { ref: slot },
    // The first phone arrives with the page; only the ones after it arrive by themselves.
    phone: moved ? { ...slide(0, PHONE_DROP), "data-seen": "in" } : {},
    moved,
  };
}
