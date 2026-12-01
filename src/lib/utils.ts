import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The app's own type sizes and radii (styles.css). Without this, tailwind-merge
// reads `text-item` as a text colour and drops it next to `text-white`.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        "screen-title",
        "date-line",
        "card-title",
        "switcher",
        "item",
        "body",
        "small",
        "chip",
      ],
      radius: ["card", "button", "field"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
