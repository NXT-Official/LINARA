import { Link } from "@tanstack/react-router";
import { type RefObject, useLayoutEffect, useRef } from "react";

import { LanguageMenu } from "@/components/shared/language-menu";
import { useT } from "@/lib/i18n/locale-context";
import { plain } from "@/lib/motion/public-motion";
import { cn } from "@/lib/utils";

import { PLACEHOLDERS, SOCIALS } from "../landing.constants";
import { SocialLogo } from "./brand-logos";
import { BRAND, Mark, Marked } from "./landing-ui";

const heading = "font-extrabold tracking-normal text-white";
const link = "hover:text-white";
const social = "flex size-10 items-center justify-center rounded-full bg-white/8 text-white";

/**
 * A phone shows what is behind the page when it is pulled past its end, and
 * under Safari's address bar. That is the footer's colour while the footer is
 * on screen (styles.css), and the page's own at the top.
 */
function useFooterBehind(footer: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!footer.current || typeof IntersectionObserver === "undefined") return;
    const html = document.documentElement;
    const observer = new IntersectionObserver((entries) => {
      html.toggleAttribute("data-footer", entries[entries.length - 1].isIntersecting);
    });
    observer.observe(footer.current);
    return () => {
      observer.disconnect();
      html.removeAttribute("data-footer");
    };
  }, [footer]);
}

export function SiteFooter() {
  const t = useT();
  const footer = useRef<HTMLElement>(null);
  useFooterBehind(footer);
  const terms = (
    <Link to="/terms" className={link}>
      {t("landing.footer.terms")}
    </Link>
  );
  const privacy = (
    <Link to="/privacy" className={link}>
      {t("landing.footer.privacy")}
    </Link>
  );
  const faqs = (
    <a href="#faq" className={link}>
      {t("landing.footer.faqs")}
    </a>
  );
  const contact = PLACEHOLDERS.contactEmail && (
    <a href="#contact" className={link}>
      {t("landing.footer.contact")}
    </a>
  );
  const column = "flex flex-col items-start gap-3";
  return (
    <footer ref={footer} {...plain()} className="ln-uncover">
      <div className="bg-ln-ink px-5 pt-12 pb-8 text-ln-mint-line lg:px-12 lg:pt-16 lg:pb-10">
        <div className="mx-auto flex max-w-[720px] flex-col gap-12 lg:max-w-[1240px]">
          <div className="flex flex-col gap-12 lg:flex-row lg:justify-between">
            <div className="flex max-w-[340px] flex-col gap-4">
              <span className="flex items-center gap-2.5 text-white">
                <Mark className="size-[38px]" />
                <span className="text-[20px] font-extrabold">{BRAND}</span>
              </span>
              <p className="text-[15px] leading-[1.55]">
                <Marked text={t("landing.footer.line")} bold="font-extrabold text-white" />
              </p>
              <div className="flex gap-2.5">
                {SOCIALS.map(({ site, url }) =>
                  url ? (
                    <a
                      key={site}
                      href={url}
                      aria-label={t("landing.footer.social", { site })}
                      className={cn(social, "hover:bg-white/16")}
                    >
                      <SocialLogo site={site} />
                    </a>
                  ) : (
                    <span key={site} data-social={site} className={social}>
                      <SocialLogo site={site} />
                    </span>
                  ),
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-7 text-[15px] lg:flex lg:gap-[72px]">
              <div className={column}>
                <h3 className={heading}>{t("landing.footer.product")}</h3>
                <a href="#features" className={link}>
                  {t("landing.nav.features")}
                </a>
                <a href="#pricing" className={link}>
                  {t("landing.nav.pricing")}
                </a>
                <a href="#members" className={link}>
                  {t("landing.nav.members")}
                </a>
                <a href="#download" className={link}>
                  {t("landing.nav.getApp")}
                </a>
              </div>
              <div className={column}>
                <h3 className={heading}>{t("landing.footer.support")}</h3>
                {faqs}
                {contact}
              </div>
              <div className={column}>
                <h3 className={heading}>{t("landing.footer.legal")}</h3>
                {terms}
                {privacy}
              </div>
            </div>
          </div>
          <div className="h-px bg-white/10" />
          <div className="flex flex-wrap items-center justify-between gap-4 text-[14px]">
            <span>{t("landing.footer.rights")}</span>
            <span className="flex flex-wrap items-center gap-x-6 gap-y-4">
              {terms}
              {privacy}
              {contact}
              {faqs}
              <LanguageMenu
                chevron
                className="-my-3 -mr-2 text-ln-mint-line hover:bg-white/8 hover:text-white active:bg-white/16 [&_svg]:text-current"
              />
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
