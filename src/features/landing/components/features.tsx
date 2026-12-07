import { useT } from "@/lib/i18n/locale-context";
import { fade, fromLeft, grow, slide } from "@/lib/motion/public-motion";
import { cn } from "@/lib/utils";

import { PLACEHOLDERS } from "../landing.constants";
import { PHONE_DROP, usePhoneSwap } from "../use-phone-swap";
import { Band, Eyebrow, Icon, type IconName, IconTile, Marked, Title } from "./landing-ui";
import { FeaturePhone, type FeatureScreen } from "./phone-screens";

const TABS: { screen: FeatureScreen; icon: IconName }[] = [
  { screen: "schedule", icon: "calendar" },
  { screen: "routines", icon: "repeat" },
  { screen: "shifts", icon: "clock" },
  { screen: "pantry", icon: "box" },
  { screen: "people", icon: "users" },
  { screen: "member", icon: "phone" },
];

const MORE = [
  { key: "quick", icon: "bolt", tone: "cream" },
  { key: "leave", icon: "calendar", tone: "sage" },
  { key: "standards", icon: "page", tone: "sage" },
  { key: "homes", icon: "home", tone: "cream" },
  { key: "coManagers", icon: "users", tone: "cream" },
  { key: "codes", icon: "key", tone: "sage" },
  { key: "runs", icon: "market", tone: "sage" },
  { key: "language", icon: "globe", tone: "cream" },
] as const;

/** Pick a feature, see its screen on the phone; the smaller features below. */
export function Features() {
  const t = useT();
  const { shown, show, slot, phone } = usePhoneSwap<FeatureScreen>("schedule");
  return (
    <Band id="features" className="bg-white">
      <div {...fade()} className="flex flex-col items-center gap-4 text-center">
        <Eyebrow>{t("landing.feat.eyebrow")}</Eyebrow>
        <Title text={t("landing.feat.title")} className="max-w-[820px]" />
        <p className="max-w-[640px] text-[16px] leading-[1.6] text-ln-body lg:text-[19px]">
          <Marked text={t("landing.feat.body")} />
        </p>
      </div>

      <div className="mt-9 flex flex-col gap-8 lg:mt-14 lg:flex-row lg:items-center lg:gap-14">
        <div
          {...fromLeft(1)}
          role="group"
          aria-label={t("landing.feat.listLabel")}
          className="flex min-w-0 flex-1 flex-col gap-2.5"
        >
          {TABS.map((tab) => {
            const on = tab.screen === shown;
            return (
              <button
                key={tab.screen}
                type="button"
                aria-pressed={on}
                onClick={() => show(tab.screen)}
                className={cn(
                  "flex w-full items-start gap-4 rounded-[20px] border-[1.5px] px-5 py-[18px] text-left transition-colors duration-200",
                  on
                    ? "border-ln-green bg-ln-mint-pale"
                    : "border-ln-line bg-white hover:border-ln-box",
                )}
              >
                <span
                  className={cn(
                    "flex size-11 shrink-0 items-center justify-center rounded-[13px] transition-colors duration-200",
                    on ? "bg-ln-green text-white" : "bg-ln-grey text-ln-green",
                  )}
                >
                  <Icon name={tab.icon} size={22} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="text-[19px] font-extrabold">
                    {t(`landing.feat.${tab.screen}`)}
                  </span>
                  {on && (
                    <span className="ln-fade text-[15px] leading-[1.55] text-ln-body">
                      <Marked text={t(`landing.feat.${tab.screen}Body`)} />
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <div className="relative flex min-h-[680px] items-center justify-center lg:min-h-[700px] lg:flex-1">
          <div
            {...grow(1)}
            aria-hidden="true"
            className="absolute size-[380px] rounded-full bg-ln-cream lg:size-[min(520px,40vw)]"
          />
          <div {...slide(2, PHONE_DROP)} className="relative z-2 w-full lg:w-auto">
            <div {...slot}>
              <div key={shown} {...phone} className="flex justify-center">
                <FeaturePhone screen={shown} />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-9 grid gap-3 sm:grid-cols-2 lg:mt-14 lg:grid-cols-4 lg:gap-4">
        {MORE.map(({ key, icon, tone }, i) => (
          <div
            key={key}
            {...fade(i % 4)}
            className="ln-card flex flex-col gap-2 rounded-[18px] border border-ln-line bg-ln-page p-[18px] lg:gap-2.5 lg:rounded-[20px] lg:p-[22px]"
          >
            <IconTile name={icon} tone={tone} />
            <h3 className="text-[17px] font-extrabold tracking-normal">
              {t(`landing.feat.${key}`)}
            </h3>
            <p className="text-[14px] leading-[1.5] text-ln-body">
              <Marked text={t(`landing.feat.${key}Body`, { languages: PLACEHOLDERS.languages })} />
            </p>
          </div>
        ))}
      </div>
    </Band>
  );
}
