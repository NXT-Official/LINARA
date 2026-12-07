import { Check, Zap } from "lucide-react";

import { StatusChip } from "@/components/shared/status-chip";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { useT } from "@/lib/i18n/locale-context";
import { slide } from "@/lib/motion/public-motion";
import { cn } from "@/lib/utils";

const card = "absolute rounded-card bg-white px-[18px] py-4 text-foreground shadow-lift";

/**
 * Three overlapping sample cards for the desktop brand panel (progress with an
 * alert, a quick request, the next task). Illustration only, with made-up
 * sample content: `aria-hidden`, nothing in it can take focus. They slide
 * down one after another with the page, stay, and slide up when it is left
 * (lib/motion/public-motion.ts). Rendered only at `lg`; the height gate is CSS, so a window too short for the panel's text
 * plus the cards (or too narrow for them) hides them instead of cutting them off.
 */
export function AuthPreview() {
  const desktop = useIsDesktop();
  return desktop ? <AuthPreviewBody /> : null;
}

function AuthPreviewBody() {
  const t = useT();
  return (
    <div
      aria-hidden
      data-testid="auth-preview"
      className="pointer-events-none relative mt-auto hidden h-[330px] w-full max-w-[32.5rem] shrink-0 select-none [@media(min-height:820px)_and_(min-width:1280px)]:block"
    >
      <div data-card="progress" {...slide(3, 110)} className={cn(card, "left-0 top-10 w-[71.2%]")}>
        <div className="flex items-center gap-3.5">
          <span className="relative grid size-[58px] shrink-0 place-items-center">
            <svg viewBox="0 0 58 58" className="absolute inset-0 size-full -rotate-90">
              <circle
                cx="29"
                cy="29"
                r="26"
                fill="none"
                strokeWidth="6"
                stroke="var(--neutral-tint)"
              />
              <circle
                cx="29"
                cy="29"
                r="26"
                fill="none"
                strokeWidth="6"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray="37.5 100"
                stroke="var(--header-green)"
              />
            </svg>
            <span className="relative text-small font-bold">{t("common.auth.previewRatio")}</span>
          </span>
          <span className="min-w-0">
            <span className="block text-card-title font-bold">{t("common.auth.previewDone")}</span>
            <span className="block text-small text-muted-ink">
              {t("common.auth.previewCounts")}
            </span>
          </span>
        </div>
        <div className="mt-3 flex items-center gap-2.5 rounded-[12px] bg-apricot-tint px-3 py-2.5 text-body">
          <svg viewBox="0 0 22 22" className="size-[22px] shrink-0">
            <circle cx="11" cy="11" r="11" className="fill-apricot" />
            <path d="M11 6v6" stroke="white" strokeWidth="2" strokeLinecap="round" />
            <circle cx="11" cy="15.5" r="1.2" fill="white" />
          </svg>
          <span className="min-w-0">
            <b className="font-semibold">{t("common.auth.previewNeeds")}</b>{" "}
            {t("common.auth.previewNeedsWhat")}
          </span>
        </div>
      </div>

      <div data-card="request" {...slide(5, 110)} className={cn(card, "right-0 top-0 w-[48.1%]")}>
        <span className="flex items-center gap-1.5 text-body font-semibold">
          <Zap className="size-3.5 shrink-0 text-apricot" aria-hidden />
          {t("common.auth.previewQuick")}
        </span>
        <span className="mt-2.5 flex flex-wrap gap-1.5 text-chip">
          <span className="inline-flex items-center gap-1 rounded-full border border-header-green bg-header-green px-3 py-1.5 font-medium text-white">
            <Check className="size-3" strokeWidth={3} aria-hidden />
            {t("common.auth.previewSent")}
          </span>
          <span className="inline-flex items-center rounded-full border border-neutral-tint px-3 py-1.5 font-medium">
            {t("common.auth.previewOther")}
          </span>
        </span>
      </div>

      <div
        data-card="next"
        {...slide(7, 110)}
        className={cn(card, "left-[28.8%] top-[232px] flex w-[71.2%] items-center gap-3")}
      >
        <span className="grid size-[34px] shrink-0 place-items-center rounded-full bg-apricot-tint text-body font-semibold text-apricot-deep">
          {t("common.auth.previewMember").slice(0, 1)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body">
            <b className="font-semibold">{t("common.auth.previewMember")}</b>{" "}
            <span className="text-muted-ink">{t("common.auth.previewRole")}</span>
          </span>
          <span className="block truncate text-small text-muted-ink">
            {t("common.auth.previewNext")}
          </span>
        </span>
        <StatusChip status="todo">{t("people.authPreviewTodo")}</StatusChip>
      </div>
    </div>
  );
}
