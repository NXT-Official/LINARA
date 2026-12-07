import { useState } from "react";

import { useT } from "@/lib/i18n/locale-context";
import { fade, fromRight, slide } from "@/lib/motion/public-motion";
import { cn } from "@/lib/utils";

import { Band, Eyebrow, Icon, IconTile, Marked, Title } from "./landing-ui";

const STEPS = ["step1", "step2", "step3", "step4"] as const;

/** A task card the reader can tick, with what the manager would see beside it. */
export function TaskDemo() {
  const t = useT();
  const [ticked, setTicked] = useState([true, false, false, false]);
  const done = ticked.filter(Boolean).length;
  const status =
    done === STEPS.length
      ? t("landing.task.allDone")
      : done === 0
        ? t("landing.task.notStarted")
        : t("landing.task.onStep", { step: done + 1 });

  return (
    <Band>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,538fr)_minmax(0,638fr)] lg:items-center lg:gap-[clamp(32px,4.4vw,64px)]">
        <div {...fade()} className="flex min-w-0 flex-col gap-[18px] text-center lg:text-left">
          <Eyebrow>{t("landing.task.eyebrow")}</Eyebrow>
          <Title text={t("landing.task.title")} className="lg:text-[clamp(36px,3.2vw,46px)]" />
          <div className="text-[16px] leading-[1.6] text-ln-body lg:text-[18px]">
            <p>
              <Marked text={t("landing.task.body")} />
            </p>
            <p className="mt-[1.6em]">
              <Marked text={t("landing.task.live")} />
            </p>
          </div>
          <div className="flex flex-col items-center gap-2.5 text-[15px] text-ln-soft lg:flex-row lg:gap-3.5 lg:text-[19px] lg:font-bold">
            <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-ln-rust px-[18px] py-2.5 text-[18px] font-extrabold tracking-[.02em] text-white shadow-[0_10px_22px_-10px_rgb(168_90_38/.6)]">
              <Icon name="arrowDown" stroke={2.4} className="lg:hidden" />
              <Icon name="eye" stroke={2.4} className="hidden lg:block" />
              {t("landing.task.tryIt")}
            </span>
            <span className="lg:hidden">{t("landing.task.tryHintBelow")}</span>
            <span className="hidden lg:block">{t("landing.task.tryHint")}</span>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-5 lg:flex-row lg:items-start">
          <div
            {...slide(1, 80)}
            className="ln-card flex min-w-0 flex-col gap-4 rounded-[26px] bg-white p-[26px] shadow-[0_30px_60px_-40px_rgb(34_48_42/.5)]! lg:flex-1"
          >
            <span className="self-start rounded-[8px] bg-ln-cream px-2.5 py-1.5 text-[12px] font-bold text-ln-brown">
              {t("landing.task.when")}
            </span>
            <h3 className="text-[28px] font-extrabold tracking-normal text-ln-rust-ink">
              {t("landing.app.laundry")}
            </h3>
            <p className="text-[14px] text-ln-body">{t("landing.app.fromManager")}</p>
            <div className="flex flex-col gap-2">
              {STEPS.map((step, i) => (
                <button
                  key={step}
                  type="button"
                  role="checkbox"
                  aria-checked={ticked[i]}
                  onClick={() => setTicked(ticked.map((v, j) => (j === i ? !v : v)))}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-[12px] border px-3.5 py-3 text-left text-[15px] transition-colors duration-200",
                    ticked[i]
                      ? "border-ln-mint-line bg-ln-mint-pale"
                      : "border-ln-line bg-white hover:border-ln-box",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-[22px] shrink-0 items-center justify-center rounded-[7px] border-2 transition-colors duration-200",
                      ticked[i]
                        ? "border-ln-green bg-ln-green text-white"
                        : "border-ln-box text-transparent",
                    )}
                  >
                    <Icon name="check" size={14} stroke={3} />
                  </span>
                  <span className={cn("font-semibold", ticked[i] && "text-ln-muted line-through")}>
                    {t(`landing.app.${step}`)}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3 rounded-[14px] bg-ln-grey px-3.5 py-3">
              <IconTile name="page" tone="sage" size={18} className="size-9 rounded-[10px]" />
              <span className="flex flex-col">
                <span className="text-[14px] font-bold">{t("landing.task.standard")}</span>
                <span className="text-[12px] text-ln-muted">{t("landing.task.standardBody")}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-3.5 lg:w-[clamp(190px,16.7vw,240px)] lg:shrink-0">
            <div
              {...fromRight(3)}
              className="flex flex-col gap-3 rounded-[22px] bg-ln-green p-5 text-white"
            >
              <span className="text-[12px] font-bold tracking-[.06em] text-ln-mint-line">
                {t("landing.task.whatYouSee")}
              </span>
              <span className="text-[40px] leading-none font-extrabold">
                {done}{" "}
                <span className="-ml-1 text-[20px] text-ln-mint-line">
                  {t("landing.task.ofSteps")}
                </span>
              </span>
              <span className="h-2 overflow-hidden rounded-[4px] bg-white/18">
                <span
                  className="block h-full origin-left rounded-[4px] bg-ln-apricot transition-transform duration-300 ease-out"
                  style={{ transform: `scaleX(${done / STEPS.length})` }}
                />
              </span>
              <span role="status" className="text-[14px] font-semibold">
                {status}
              </span>
            </div>
            <div
              {...fromRight(5)}
              className="flex flex-col gap-1.5 rounded-[22px] bg-white p-[18px]"
            >
              <span className="text-[14px] font-bold">{t("landing.task.wrong")}</span>
              <span className="text-[13px] leading-[1.5] text-ln-muted">
                <Marked text={t("landing.task.wrongBody")} bold="font-bold" />
              </span>
            </div>
          </div>
        </div>
      </div>
    </Band>
  );
}
