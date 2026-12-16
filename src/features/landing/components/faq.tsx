import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { fade, grow, plain } from "@/lib/motion/public-motion";
import { cn } from "@/lib/utils";

import { Eyebrow, Icon, Marked, Title } from "./landing-ui";
import { PlayButton } from "./play-button";

/** The green "Free to start" panel under the prices. */
export function FinalCall() {
  const t = useT();
  return (
    <section className="px-5 pb-14 lg:px-12 lg:pb-[104px]">
      <div
        {...grow()}
        className="relative mx-auto flex max-w-[720px] flex-col gap-10 overflow-hidden rounded-[28px] bg-ln-green px-6 py-10 text-white lg:max-w-[1344px] lg:flex-row lg:items-center lg:justify-between lg:rounded-[40px] lg:px-16 lg:py-20"
      >
        <div
          aria-hidden="true"
          className="absolute -bottom-[200px] -left-[120px] size-[460px] rounded-full bg-white/6"
        />
        <div
          aria-hidden="true"
          className="absolute -top-[110px] -right-[90px] size-[200px] rounded-full bg-ln-apricot opacity-90 lg:-top-[120px] lg:-right-[60px] lg:size-[300px]"
        />
        <div className="relative flex flex-col gap-4">
          <h2 className="text-[32px] leading-[1.1] font-extrabold lg:text-[clamp(38px,3.62vw,52px)] lg:leading-[1.05]">
            <Marked text={t("landing.cta.title")} accent="text-ln-apricot" />
          </h2>
          <p className="max-w-[560px] text-[15px] leading-[1.55] text-ln-mint-line lg:text-[19px]">
            <Marked text={t("landing.cta.body")} bold="font-bold text-white" />
          </p>
        </div>
        <PlayButton
          className="relative self-start bg-white px-[22px] py-3.5 whitespace-nowrap text-ln-ink lg:mr-[clamp(0px,calc((100vw-1024px)*.29),120px)] lg:self-center"
          smallClass="text-ln-body"
        />
      </div>
    </section>
  );
}

const QUESTIONS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export function Faq() {
  const t = useT();
  const [open, setOpen] = useState<number | null>(1);
  return (
    <section id="faq" className="px-5 pt-2 pb-14 lg:px-12 lg:pt-6 lg:pb-[104px]">
      <div className="mx-auto flex max-w-[720px] flex-col gap-8 lg:max-w-[1240px] lg:flex-row lg:gap-16">
        <div {...fade()} className="flex flex-col gap-4 lg:flex-[418]">
          <Eyebrow>{t("landing.faq.eyebrow")}</Eyebrow>
          <Title text={t("landing.faq.title")} className="lg:text-[clamp(34px,3.06vw,44px)]" />
        </div>
        <div className="flex min-w-0 flex-col gap-2.5 lg:flex-[757]">
          {QUESTIONS.map((n) => {
            const on = open === n;
            return (
              <div
                key={n}
                {...plain()}
                className={cn(
                  "rounded-[18px] border-[1.5px] bg-white transition-colors duration-200",
                  on ? "border-ln-green" : "border-ln-line hover:border-ln-box",
                )}
              >
                <h3 className="tracking-normal">
                  <button
                    type="button"
                    aria-expanded={on}
                    aria-controls={`faq-${n}`}
                    onClick={() => setOpen(on ? null : n)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-[18px] text-left text-[16px] font-bold lg:gap-4 lg:px-6 lg:py-[22px] lg:text-[18px]"
                  >
                    {t(`landing.faq.q${n}`)}
                    <span
                      className={cn(
                        "flex size-[34px] shrink-0 items-center justify-center rounded-full transition-transform duration-200 ease-out",
                        on ? "rotate-180 bg-ln-green text-white" : "bg-ln-grey text-ln-green",
                      )}
                    >
                      <Icon name="chevronDown" size={20} stroke={2.2} />
                    </span>
                  </button>
                </h3>
                <div id={`faq-${n}`} hidden={!on}>
                  <p
                    className={cn(
                      "px-4 pb-[18px] text-[15px] leading-[1.6] text-ln-body lg:px-6 lg:pb-[22px] lg:text-[16px]",
                      on && "ln-fade",
                    )}
                  >
                    {richText(t(`landing.faq.a${n}`), {
                      privacy: (
                        <Link
                          to="/privacy"
                          className="font-bold text-ln-green underline underline-offset-2 hover:text-ln-ink"
                        >
                          {t("landing.faq.a8Link")}
                        </Link>
                      ),
                    })}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
