import { avatarTint, type AvatarTint } from "./avatar.utils";

export type AvatarSize = "sm" | "md" | "lg" | "row";

const IMG = "img";

const TINT_CLASS: Record<AvatarTint, string> = {
  sage: "bg-sage-tint text-header-green",
  apricot: "bg-apricot-tint text-apricot-deep",
  blue: "bg-soft-blue text-foreground",
  grey: "bg-grey-chip text-muted-ink",
};

const SIZE_CLASS: Record<AvatarSize, string> = {
  sm: "h-7 w-7 text-chip",
  md: "h-8 w-8 text-small",
  lg: "h-10 w-10 text-small",
  // The list-row avatar as drawn (hm-47): 36px, Bold initial.
  row: "h-9 w-9 text-[11px] font-semibold",
};

export function Avatar({
  initials,
  colorKey,
  size = "sm",
  label,
  single = false,
}: {
  initials: string;
  colorKey?: string;
  size?: AvatarSize;
  label?: string;
  /** One initial, as the drawn member rows show (hm-47: "L", "I", "M"). The header account button keeps two. */
  single?: boolean;
}) {
  const shown = Array.from(initials.trim())
    .slice(0, single ? 1 : 2)
    .join("");
  const tint = avatarTint(colorKey ?? initials);
  const cls = `grid shrink-0 select-none place-items-center rounded-full font-semibold ${SIZE_CLASS[size]} ${TINT_CLASS[tint]}`;
  if (label) {
    return (
      <div className={cls} role={IMG} aria-label={label}>
        <span aria-hidden="true">{shown}</span>
      </div>
    );
  }
  return (
    <div className={cls} aria-hidden="true">
      {shown}
    </div>
  );
}
