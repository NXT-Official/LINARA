import { useT } from "@/lib/i18n/locale-context";
import { fade, fromBelow } from "@/lib/motion/public-motion";
import { cn } from "@/lib/utils";

import { Band, Eyebrow, Icon, Marked, Title } from "./landing-ui";

function Side({
  badge,
  title,
  points,
  look,
  badgeLook,
  pointsLook,
  tick,
  bold,
  order,
}: {
  badge: string;
  title: string;
  points: string[];
  look: string;
  badgeLook: string;
  pointsLook: string;
  tick: string;
  bold: string;
  order: number;
}) {
  return (
    <div
      {...fromBelow(order)}
      className={cn(
        "ln-card flex flex-col gap-[18px] rounded-[24px] p-6 lg:gap-[22px] lg:rounded-[32px] lg:p-10",
        look,
      )}
    >
      <span
        className={cn("self-start rounded-full px-3 py-[7px] text-[13px] font-bold", badgeLook)}
      >
        {badge}
      </span>
      <h3 className="text-[24px] leading-[1.2] font-extrabold tracking-[-0.02em] lg:text-[clamp(26px,2.23vw,32px)] lg:leading-[1.15]">
        {title}
      </h3>
      <ul className={cn("flex flex-col gap-3.5 text-[16px]", pointsLook)}>
        {points.map((point) => (
          <li key={point} className="flex items-start gap-3">
            <Icon name="check" size={20} stroke={2.4} className={cn("mt-0.5", tick)} />
            <span>
              <Marked text={point} bold={bold} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What the manager gets, and what the members get. */
export function TwoSides() {
  const t = useT();
  return (
    <Band id="members" className="bg-white">
      <div {...fade()} className="flex flex-col items-center gap-4 text-center">
        <Eyebrow>{t("landing.sides.eyebrow")}</Eyebrow>
        <Title text={t("landing.sides.title")} className="max-w-[820px]" />
      </div>
      <div className="mt-9 grid gap-4 lg:mt-14 lg:grid-cols-2 lg:gap-6">
        <Side
          order={1}
          badge={t("landing.sides.managers")}
          title={t("landing.sides.managersTitle")}
          points={[
            t("landing.sides.m1"),
            t("landing.sides.m2"),
            t("landing.sides.m3"),
            t("landing.sides.m4"),
          ]}
          look="bg-ln-green text-white"
          badgeLook="bg-white/14"
          pointsLook="text-ln-mint"
          tick="text-ln-apricot"
          bold="font-extrabold text-white"
        />
        <Side
          order={2}
          badge={t("landing.sides.members")}
          title={t("landing.sides.membersTitle")}
          points={[
            t("landing.sides.h1"),
            t("landing.sides.h2"),
            t("landing.sides.h3"),
            t("landing.sides.h4"),
          ]}
          look="bg-ln-cream"
          badgeLook="bg-white text-ln-brown"
          pointsLook="text-ln-soft"
          tick="text-ln-green"
          bold="font-extrabold text-ln-ink"
        />
      </div>
    </Band>
  );
}
