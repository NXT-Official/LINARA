import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { useT } from "@/lib/i18n/locale-context";
import { fade, fromBelow } from "@/lib/motion/public-motion";
import { cn } from "@/lib/utils";

import { ADDON_PRICES, PRICES } from "../landing.constants";
import { peso, yearlyDeal } from "../landing.logic";
import { Band, Eyebrow, Icon, Marked, Title } from "./landing-ui";

const card =
  "ln-card relative flex flex-col gap-5 rounded-[24px] p-6 lg:rounded-[28px] lg:p-[clamp(22px,2.23vw,32px)]";
const plainCard = cn(card, "border border-ln-line bg-ln-page");
const button = "ln-btn flex items-center justify-center rounded-[14px] text-center";

function Price({ amount, note, per }: { amount: number; note: string; per?: string }) {
  return (
    <>
      <p className="flex items-baseline gap-1.5">
        <span className="text-[38px] font-extrabold tracking-[-0.02em] lg:text-[44px]">
          {peso(amount)}
        </span>
        {per && <span className="text-[15px] text-ln-muted">{per}</span>}
      </p>
      <p className="-mt-3 text-[13px] text-ln-muted">{note}</p>
    </>
  );
}

function Included({
  heading,
  items,
  tick = "text-ln-green",
}: {
  heading?: string;
  items: string[];
  tick?: string;
}) {
  return (
    <div className="flex flex-col gap-3 text-[15px] text-ln-soft">
      {heading && <p className="font-bold text-ln-ink">{heading}</p>}
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item} className="flex gap-2.5">
            <Icon name="check" stroke={2.4} className={cn("mt-0.5", tick)} />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PlanName({ name, body }: { name: string; body: ReactNode }) {
  return (
    <>
      <h3 className="text-[20px] font-extrabold tracking-normal">{name}</h3>
      <p className="min-h-11 text-[15px] text-ln-muted">{body}</p>
    </>
  );
}

/** Free, Pro and Premium, by the month or by the year. */
export function Pricing() {
  const t = useT();
  const [yearly, setYearly] = useState(true);
  const pro = yearlyDeal(PRICES.pro);
  const premium = yearlyDeal(PRICES.premium);
  const tab = (on: boolean) =>
    cn(
      "min-h-[41px] rounded-full px-[22px] text-[15px]",
      on
        ? "bg-white font-bold text-ln-ink shadow-[0_4px_12px_-6px_rgb(0_0_0/.25)]"
        : "font-semibold text-ln-body",
    );
  return (
    <Band id="pricing" className="bg-white py-14 lg:py-[72px]">
      <div className="flex flex-col items-center gap-9">
        <div {...fade()} className="flex flex-col items-center gap-4 text-center">
          <Eyebrow>{t("landing.pricing.eyebrow")}</Eyebrow>
          <Title text={t("landing.pricing.title")} />
          <p className="text-[18px] text-ln-body">
            <Marked text={t("landing.pricing.body")} />
          </p>
        </div>
        <div
          {...fade(1)}
          role="group"
          aria-label={t("landing.pricing.period")}
          className="flex gap-1 rounded-full bg-ln-hair p-1"
        >
          <button
            type="button"
            aria-pressed={!yearly}
            onClick={() => setYearly(false)}
            className={tab(!yearly)}
          >
            {t("landing.pricing.monthly")}
          </button>
          <button
            type="button"
            aria-pressed={yearly}
            onClick={() => setYearly(true)}
            className={tab(yearly)}
          >
            {t("landing.pricing.yearly")}{" "}
            <span className="text-[12px] font-extrabold text-ln-rust-ink">
              {t("landing.pricing.saveUpTo", {
                percent: Math.max(pro.percent, premium.percent),
              })}
            </span>
          </button>
        </div>

        <div className="grid w-full gap-7 lg:grid-cols-3 lg:gap-5">
          <div {...fade(3)} className={plainCard}>
            <PlanName
              name={t("landing.pricing.free")}
              body={<Marked text={t("landing.pricing.freeBody")} bold="font-bold" />}
            />
            <Price amount={0} note={t("landing.pricing.freeNote")} />
            <Link
              to="/signup"
              search={{ step: "household" }}
              className={cn(
                button,
                "border-[1.5px] border-ln-green bg-white p-3.5 text-[15px] font-bold text-ln-green",
              )}
            >
              {t("landing.pricing.freeButton")}
            </Link>
            <Included
              items={[
                t("landing.pricing.free1"),
                t("landing.pricing.free2"),
                t("landing.pricing.free3"),
                t("landing.pricing.free4"),
                t("landing.pricing.free5"),
                t("landing.pricing.free6"),
              ]}
            />
          </div>

          <div
            {...fromBelow(1)}
            className={cn(
              card,
              "border-2 border-ln-apricot bg-white shadow-[0_30px_60px_-30px_rgb(160_80_30/.45)]!",
            )}
          >
            <span className="absolute -top-5 left-7 rounded-full border-[3px] border-white bg-ln-green px-[18px] py-2.5 text-[15px] font-extrabold tracking-[.02em] text-white shadow-[0_10px_24px_-8px_rgb(34_48_42/.55)]">
              {t("landing.pricing.popular")}
            </span>
            <PlanName name={t("landing.pricing.pro")} body={t("landing.pricing.proBody")} />
            <Price
              amount={yearly ? pro.perMonth : PRICES.pro.monthly}
              per={t("landing.pricing.perMonth")}
              note={
                yearly
                  ? t("landing.pricing.proYearly", {
                      price: peso(PRICES.pro.yearly),
                      percent: pro.percent,
                    })
                  : t("landing.pricing.billedMonthly")
              }
            />
            <Link
              to="/signup"
              search={{ step: "household" }}
              className={cn(
                button,
                "bg-ln-rust p-[18px] text-[18px] font-extrabold text-white shadow-[0_12px_26px_-10px_rgb(168_90_38/.6)]",
              )}
            >
              {t("landing.pricing.proButton")}
            </Link>
            <Included
              heading={t("landing.pricing.proPlus")}
              tick="text-ln-rust"
              items={[
                t("landing.pricing.pro5"),
                t("landing.pricing.pro6"),
                t("landing.pricing.pro1"),
                t("landing.pricing.pro2"),
                t("landing.pricing.pro3"),
                t("landing.pricing.pro7"),
              ]}
            />
          </div>

          <div {...fade(4)} className={plainCard}>
            <PlanName name={t("landing.pricing.premium")} body={t("landing.pricing.premiumBody")} />
            <Price
              amount={yearly ? premium.perMonth : PRICES.premium.monthly}
              per={t("landing.pricing.perMonth")}
              note={
                yearly
                  ? t("landing.pricing.premiumYearly", {
                      price: peso(PRICES.premium.yearly),
                      percent: premium.percent,
                      daily: peso(premium.perDay),
                    })
                  : t("landing.pricing.billedMonthly")
              }
            />
            <Link
              to="/signup"
              search={{ step: "household" }}
              className={cn(button, "bg-ln-green p-3.5 text-[15px] font-bold text-white")}
            >
              {t("landing.pricing.premiumButton")}
            </Link>
            <Included
              heading={t("landing.pricing.premiumPlus")}
              items={[
                t("landing.pricing.premium1"),
                t("landing.pricing.premium2"),
                t("landing.pricing.premium4"),
                t("plan.feat.teams_labels.name"),
              ]}
            />
          </div>
        </div>
        <p {...fade(5)} className="text-center text-[16px] text-ln-body">
          <Marked
            text={t("landing.pricing.addons", {
              member: peso(ADDON_PRICES.member),
              household: peso(ADDON_PRICES.household),
            })}
            bold="font-bold"
          />
        </p>
      </div>
    </Band>
  );
}
