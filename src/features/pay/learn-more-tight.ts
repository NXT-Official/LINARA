/**
 * The "Learn More" link sits close under its title or figure, as drawn
 * (hm-46). The link itself is 18px tall; its 44px tap target is a pseudo
 * element around it (see LearnMore), so it never pushes the content apart.
 */
export const LEARN_MORE_TIGHT = "flex w-fit";

/** The drawn Copy button (hm-46): 32px tall, 12px Bold words, small icon, thin border; 44px tap target kept as an invisible hit area. */
export const COPY_BUTTON =
  "relative h-8 min-h-0 gap-1.5 rounded-field px-3 text-[12px] font-bold text-header-green [&_svg]:size-3 after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']";
