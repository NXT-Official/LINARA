import { useT } from "@/lib/i18n/locale-context";
import { fade, fromRight } from "@/lib/motion/public-motion";
import { shownTime } from "@/lib/time";
import { cn } from "@/lib/utils";

import { useCycle } from "../use-cycle";
import { Band, Eyebrow, IconTile, Title } from "./landing-ui";

const STEPS = [
  { key: "s1", time: "6:30 AM", icon: "repeat" },
  { key: "s2", time: "9:12 AM", icon: "bolt" },
  { key: "s3", time: "10:41 AM", icon: "calendar" },
  { key: "s4", time: "7:00 PM", icon: "check" },
] as const;

/** One day in four moments. It plays by itself until the reader picks one. */
export function DayWalkthrough() {
  const t = useT();
  const [at, pick] = useCycle(STEPS.length, 4500);
  const now = STEPS[at];
  return (
    <Band id="how">
      <div {...fade()} className="flex max-w-[760px] flex-col gap-4">
        <Eyebrow>{t("landing.walk.eyebrow")}</Eyebrow>
        <Title text={t("landing.walk.title")} />
      </div>
      <div className="mt-9 grid gap-7 lg:mt-14 lg:grid-cols-[minmax(0,609fr)_minmax(0,590fr)] lg:gap-10">
        <div className="flex min-w-0 flex-col gap-3">
          {STEPS.map((step, i) => {
            const on = i === at;
            return (
              <button
                key={step.key}
                {...fade(i + 1)}
                type="button"
                aria-pressed={on}
                onClick={() => pick(i)}
                className={cn(
                  "flex w-full items-start gap-[18px] rounded-[22px] border-[1.5px] px-6 py-[22px] text-left transition-[background-color,border-color,box-shadow] duration-[250ms]",
                  on
                    ? "border-ln-apricot bg-white shadow-[0_24px_50px_-32px_rgb(34_48_42/.5)]"
                    : "border-[#e4e7e1] hover:border-ln-box",
                )}
              >
                <span
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-full text-[16px] font-extrabold transition-colors duration-[250ms]",
                    on ? "bg-ln-green text-white" : "bg-ln-tabs text-ln-body",
                  )}
                >
                  {i + 1}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="text-[13px] font-bold text-ln-rust-ink">
                    {shownTime(step.time)}
                  </span>
                  <span className="text-[20px] font-extrabold">
                    {t(`landing.walk.${step.key}Title`)}
                  </span>
                  <span className="text-[15px] leading-[1.55] text-ln-body">
                    {t(`landing.walk.${step.key}Body`)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div
          {...fromRight(2)}
          className="relative flex min-w-0 flex-col justify-center gap-4 overflow-hidden rounded-[24px] bg-ln-green p-6 lg:gap-5 lg:rounded-[32px] lg:p-10"
        >
          <div
            aria-hidden="true"
            className="absolute -top-20 -right-20 size-[260px] rounded-full bg-white/6"
          />
          <span className="relative text-[13px] font-bold tracking-[.08em] text-ln-mint-line">
            {t("landing.walk.everyoneSees", { time: shownTime(now.time) })}
          </span>
          <div
            key={now.key}
            data-testid="walk-card"
            className="ln-next relative flex flex-col gap-3.5 rounded-[22px] bg-white p-[22px] shadow-[0_30px_60px_-30px_rgb(0_0_0/.5)]"
          >
            <div className="flex items-center gap-3">
              <IconTile name={now.icon} tone="cream" className="size-[42px] rounded-[12px]" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[17px] font-extrabold">
                  {t(`landing.walk.${now.key}Card`)}
                </span>
                <span className="text-[13px] text-ln-muted">{t(`landing.walk.${now.key}Sub`)}</span>
              </span>
              <span className="shrink-0 rounded-[8px] bg-ln-mint px-[9px] py-[5px] text-[11px] font-bold text-[#2f4636]">
                {t(`landing.walk.${now.key}Tag`)}
              </span>
            </div>
            <div className="h-px bg-ln-hair" />
            <p className="text-[14px] leading-[1.55] text-ln-body">
              {t(`landing.walk.${now.key}Detail`)}
            </p>
          </div>
          <div aria-hidden="true" className="relative flex gap-2">
            {STEPS.map((step, i) => (
              <span
                key={step.key}
                className={cn(
                  "h-1.5 rounded-[3px] transition-all duration-[250ms]",
                  i === at ? "w-8 bg-ln-apricot" : "w-3 bg-white/30",
                )}
              />
            ))}
          </div>
          <span className="relative text-[18px] leading-[1.4] font-bold text-white">
            {t("landing.walk.keepsUp")}
          </span>
        </div>
      </div>
    </Band>
  );
}
