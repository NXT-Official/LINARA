import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { LanguageMenu } from "@/components/shared/language-menu";
import { useT } from "@/lib/i18n/locale-context";
import { slide } from "@/lib/motion/public-motion";

import { BRAND, Icon, Mark } from "./landing-ui";

const SECTIONS = ["features", "how", "members", "pricing", "faq"] as const;

function SectionLinks({ className, onPick }: { className: string; onPick?: () => void }) {
  const t = useT();
  return SECTIONS.map((id) => (
    <a key={id} href={`#${id}`} className={className} onClick={onPick}>
      {t(`landing.nav.${id}`)}
    </a>
  ));
}

/** Logo, the page's sections, log in and "Get the app". On a phone the sections fold into a menu. */
export function SiteNav() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      menuButton.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header {...slide()} className="relative z-5 px-5 py-3.5 lg:px-12 lg:py-5">
      <nav
        aria-label={t("landing.nav.label")}
        className="mx-auto flex max-w-[720px] items-center justify-between gap-2 lg:max-w-[1240px] lg:gap-4"
      >
        <a href="#top" className="flex items-center gap-2.5 max-[359px]:gap-1.5">
          <Mark className="size-[38px] lg:size-11" />
          <span className="text-[20px] font-extrabold tracking-[-0.02em] max-[359px]:text-[18px] lg:text-[22px]">
            {BRAND}
          </span>
        </a>
        <div className="mr-auto ml-[clamp(20px,calc((100vw-1024px)*.09+20px),56px)] hidden items-center gap-[clamp(18px,2.2vw,32px)] text-[15px] font-semibold text-ln-soft xl:flex">
          <SectionLinks className="whitespace-nowrap hover:text-ln-ink" />
        </div>
        <div className="flex items-center gap-2 lg:gap-3">
          <button
            ref={menuButton}
            type="button"
            aria-label={t(open ? "landing.nav.closeMenu" : "landing.nav.openMenu")}
            aria-expanded={open}
            aria-controls="landing-menu"
            onClick={() => setOpen(!open)}
            className="flex size-11 items-center justify-center rounded-[12px] bg-ln-tabs xl:hidden"
          >
            <Icon name={open ? "close" : "menu"} size={22} stroke={2.2} />
          </button>
          <Link
            to="/login"
            className="hidden px-4 py-3 text-[15px] font-bold whitespace-nowrap text-white lg:block"
          >
            {t("landing.nav.logIn")}
          </Link>
          <a
            href="#download"
            className="ln-btn inline-flex min-h-11 items-center gap-2 rounded-full bg-ln-apricot px-4 text-[14px] max-[359px]:px-3 max-[359px]:text-[13px] max-[359px]:[&>svg]:hidden font-extrabold whitespace-nowrap text-ln-apricot-ink shadow-[0_12px_28px_-10px_rgb(0_0_0/.45)] lg:min-h-[51px] lg:gap-2.5 lg:px-[26px] lg:text-[16px]"
          >
            <Icon name="download" stroke={2.4} />
            {t("landing.nav.getApp")}
          </a>
        </div>
      </nav>
      {open && (
        <div
          id="landing-menu"
          className="ln-fade absolute inset-x-5 top-full z-5 mx-auto flex max-w-[720px] flex-col rounded-[20px] border border-ln-line bg-white p-2 shadow-[0_24px_50px_-20px_rgb(34_48_42/.45)] lg:inset-x-12 lg:ml-auto lg:mr-0 lg:max-w-[360px] xl:hidden"
        >
          <SectionLinks
            onPick={() => setOpen(false)}
            className="flex min-h-12 items-center rounded-[12px] px-4 text-[16px] font-semibold active:bg-ln-grey"
          />
          <div className="mt-1 flex items-center justify-between border-t border-ln-line pt-1">
            <Link
              to="/login"
              className="flex min-h-12 flex-1 items-center rounded-[12px] px-4 text-[16px] font-bold text-ln-green active:bg-ln-grey"
            >
              {t("landing.nav.logIn")}
            </Link>
            <LanguageMenu className="mr-2" />
          </div>
        </div>
      )}
    </header>
  );
}
