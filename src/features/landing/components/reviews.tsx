import { useT } from "@/lib/i18n/locale-context";
import { fade, fromRight } from "@/lib/motion/public-motion";
import { cn } from "@/lib/utils";

import { PLACEHOLDERS, REVIEWS } from "../landing.constants";
import { Band, Eyebrow, Title } from "./landing-ui";

/** Figures and reviews. Nothing at all until there is a real review. */
export function Reviews() {
  const t = useT();
  if (!REVIEWS.length) return null;
  const { rating, households, tasksDone } = PLACEHOLDERS;
  const figures = [
    [rating === null ? null : `${rating}★`, t("landing.hero.rating")],
    [households, t("landing.hero.households")],
    [tasksDone, t("landing.proof.tasksDone")],
  ].filter(([figure]) => figure !== null);
  return (
    <Band>
      <div {...fade()} className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex max-w-[640px] flex-col gap-4">
          <Eyebrow>{t("landing.proof.eyebrow")}</Eyebrow>
          <Title text={t("landing.proof.title")} />
        </div>
        <dl className="flex flex-wrap gap-[18px] lg:flex-nowrap lg:gap-8">
          {figures.map(([figure, label]) => (
            <div key={label} className="flex flex-col-reverse justify-end">
              <dt className="text-[14px] text-ln-muted">{label}</dt>
              <dd className="text-[22px] font-extrabold whitespace-nowrap text-ln-green lg:text-[clamp(28px,2.5vw,36px)]">
                {figure}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="mt-9 grid gap-4 lg:mt-12 lg:grid-cols-3 lg:gap-5">
        {REVIEWS.map((review, i) => (
          <figure
            key={i}
            {...fromRight(i * 2 + 1)}
            className="ln-card flex flex-col gap-[18px] rounded-[24px] border border-ln-line bg-white p-7"
          >
            <blockquote className="text-[17px] leading-[1.55] text-ln-soft">
              {`"${review.words}"`}
            </blockquote>
            <figcaption className="flex items-center gap-2.5">
              <span className={cn("size-9 rounded-full", i === 1 ? "bg-ln-cream" : "bg-ln-mint")} />
              <span className="flex flex-col">
                <span className="text-[14px] font-bold">{review.name}</span>
                <span className="text-[13px] text-ln-muted">
                  {review.city} · {t(`landing.proof.${review.role}`)}
                </span>
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
    </Band>
  );
}
