import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { fade, fromBelow, fromLeft, fromRight, grow, slide } from "@/lib/motion/public-motion";
import { cn } from "@/lib/utils";

import { PLACEHOLDERS } from "../landing.constants";
import { useCycle } from "../use-cycle";
import { PHONE_DROP, usePhoneSwap } from "../use-phone-swap";
import { Icon, type IconName, IconTile, Marked } from "./landing-ui";
import { ManagerTodayPhone, MemberTodayPhone } from "./phone-screens";
import { PlayButton } from "./play-button";

const ASKS = [
  "m1",
  "m2",
  "m3",
  "m4",
  "m5",
  "m6",
  "m7",
  "m8",
  "m9",
  "m10",
  "m11",
  "m12",
  "m13",
  "m14",
  "m15",
  "m16",
  "m17",
  "m18",
  "m19",
  "m20",
] as const;

/** The group chat that never stops: one message after another under the title. */
function AskingBubble() {
  const t = useT();
  const [ask] = useCycle(ASKS.length, 2600);
  const left = ask % 2 === 0;
  return (
    <div
      aria-hidden="true"
      className="flex min-h-[38px] flex-col justify-center overflow-hidden font-[-apple-system,'Segoe_UI',Helvetica,Arial,sans-serif] lg:overflow-visible"
    >
      <span
        key={ask}
        data-testid="asking-bubble"
        className={cn(
          "max-w-full rounded-[18px] bg-[#0070e0] px-2.5 py-1.5 text-[12px] leading-[1.3] text-white lg:self-start lg:rounded-br-[18px] lg:rounded-bl-[5px] lg:px-3.5 lg:py-2 lg:text-[15px]",
          left
            ? "ln-bubble-left self-start rounded-bl-[5px]"
            : "ln-bubble-right self-end rounded-br-[5px]",
        )}
      >
        {t(`landing.ask.${ASKS[ask]}`)}
      </span>
    </div>
  );
}

const STAR = "M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.8-6.2 3.8 1.6-7L2 9.2l7.1-.6z";

function Stars({ rating }: { rating: number }) {
  const t = useT();
  return (
    <span
      role="img"
      aria-label={t("landing.hero.ratingLabel", { rating })}
      className="flex items-center gap-px lg:gap-0.5"
    >
      {[0, 1, 2, 3, 4].map((i) => {
        const full = Math.min(1, Math.max(0, rating - i));
        return (
          <span key={i} className="relative block size-[9px] lg:size-4">
            <svg viewBox="0 0 24 24" className="absolute inset-0 size-full" fill="#D9DDD6">
              <path d={STAR} />
            </svg>
            <svg
              viewBox="0 0 24 24"
              className="absolute inset-0 size-full"
              fill="#F2B705"
              style={{ clipPath: `inset(0 ${(1 - full) * 100}% 0 0)` }}
            >
              <path d={STAR} />
            </svg>
          </span>
        );
      })}
    </span>
  );
}

const number = "text-[13px] font-extrabold text-ln-ink lg:text-[22px]";
const caption = "text-[11px] text-ln-muted lg:text-[13px]";
const stat = "flex items-center gap-[5px] whitespace-nowrap lg:flex-col lg:items-start lg:gap-0.5";
const divider = "w-px self-stretch bg-ln-field max-[389px]:hidden";

function Proof() {
  const t = useT();
  return (
    <div {...fade(6)} className="flex flex-col gap-3 pt-1 lg:pt-2">
      <div className="flex flex-wrap justify-evenly gap-3 lg:flex-nowrap lg:justify-start lg:gap-[clamp(14px,2vw,28px)]">
        <div className={stat}>
          <span className="flex items-center gap-1 lg:gap-2">
            <span className={number}>{PLACEHOLDERS.rating}</span>
            <Stars rating={PLACEHOLDERS.rating} />
          </span>
          <span className={caption}>{t("landing.hero.rating")}</span>
        </div>
        <div className={divider} />
        <div className={stat}>
          <span className={number}>{PLACEHOLDERS.households}</span>
          <span className={caption}>{t("landing.hero.households")}</span>
        </div>
        <div className={cn(divider, "hidden lg:block")} />
        <div className={cn(stat, "hidden lg:flex")}>
          <span className={number}>{t("landing.hero.free")}</span>
          <span className={caption}>{t("landing.hero.freeForMembers")}</span>
        </div>
      </div>
      <p className="text-center text-[12px] text-ln-muted lg:hidden">
        <Marked text={t("landing.hero.freeForMembersLine")} bold="font-extrabold text-ln-ink" />
      </p>
    </div>
  );
}

/** Three screens side by side, on a phone only. */
function PhoneFan() {
  const body =
    "absolute bg-ln-phone rounded-[25px] p-1.5 [&>img]:size-full [&>img]:rounded-[19px] [&>img]:bg-ln-green [&>img]:object-cover [&>img]:object-top";
  const side = "top-[6.2%] h-[87.6%] w-[37.9%] shadow-[0_20px_36px_-22px_rgb(20_30_24/.55)]";
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto mt-2.5 aspect-[338/306] w-full max-w-[338px] lg:hidden"
    >
      <div {...fromLeft(5)} className={cn(body, side, "left-0")}>
        <img src="/landing/phone-schedule.webp" alt="" loading="lazy" />
      </div>
      <div {...fromRight(6)} className={cn(body, side, "right-0")}>
        <img src="/landing/phone-pantry.webp" alt="" loading="lazy" />
      </div>
      <div
        {...slide(4, 110)}
        className={cn(
          body,
          "left-[28.4%] z-1 h-full w-[43.2%] rounded-[28px] shadow-[0_30px_50px_-20px_rgb(20_30_24/.65)] [&>img]:rounded-[22px]",
        )}
      >
        <img src="/landing/phone-today.webp" alt="" loading="lazy" />
      </div>
    </div>
  );
}

/** A card floating over the edge of the phone, on a computer only. */
function FloatingCard({
  side,
  icon,
  tone,
  title,
  body,
  moved,
}: {
  side: "left" | "right";
  icon: IconName;
  tone: "sage" | "cream";
  title: string;
  body: string;
  /** The reader switched phones: the card comes with the new one, not with the page. */
  moved: boolean;
}) {
  const turn = (side === "left" ? 2 : 4) + (moved ? 0 : 5);
  return (
    <div
      {...(side === "left" ? fromLeft(turn) : fromRight(turn))}
      data-seen={moved ? "in" : undefined}
      className={cn(
        "absolute z-3 hidden items-start gap-3 rounded-[18px] bg-white px-4 py-3.5 shadow-[0_24px_50px_-20px_rgb(34_48_42/.45)] lg:flex",
        side === "left"
          ? "top-[120px] left-[clamp(-150px,calc((1024px-100vw)*.35-40px),-40px)] w-[252px]"
          : "right-[clamp(-120px,calc((1024px-100vw)*.4-10px),-10px)] bottom-[120px] w-[242px]",
      )}
    >
      <IconTile name={icon} tone={tone} size={18} className="size-[34px] rounded-[10px]" />
      <span className="flex flex-col gap-0.5">
        <span className="text-[13px] font-bold">{title}</span>
        <span className="text-[12px] text-ln-muted">{body}</span>
      </span>
    </div>
  );
}

function HeroPhone() {
  const t = useT();
  const { shown, show, slot, phone, moved } = usePhoneSwap<"manager" | "member">("manager");
  const manager = shown === "manager";
  const tab = (active: boolean) =>
    cn(
      "min-h-10 rounded-full px-[13px] text-[13px] lg:min-h-[38px] lg:px-[18px] lg:text-[14px]",
      active
        ? "bg-white font-bold text-ln-green shadow-[0_4px_12px_-6px_rgb(0_0_0/.3)]"
        : "font-semibold text-white",
    );
  return (
    <div className="relative flex flex-col items-center gap-4 lg:shrink-0 lg:basis-[460px] lg:gap-5">
      <div
        {...fade(3)}
        role="group"
        aria-label={t("landing.hero.chooseView")}
        className="flex gap-1 rounded-full border border-white/22 bg-ln-green p-1 lg:bg-white/14"
      >
        <button
          type="button"
          aria-pressed={manager}
          onClick={() => show("manager")}
          className={tab(manager)}
        >
          {t("landing.hero.forManager")}
        </button>
        <button
          type="button"
          aria-pressed={!manager}
          onClick={() => show("member")}
          className={tab(!manager)}
        >
          {t("landing.hero.forMembers")}
        </button>
      </div>
      <div {...slide(3, PHONE_DROP)} className="w-full lg:w-auto">
        <div {...slot}>
          <div key={shown} {...phone} className="relative flex justify-center">
            {manager ? (
              <>
                <FloatingCard
                  moved={moved}
                  side="left"
                  icon="bolt"
                  tone="cream"
                  title={t("landing.hero.cardRequestTitle")}
                  body={t("landing.hero.cardRequestBody")}
                />
                <FloatingCard
                  moved={moved}
                  side="right"
                  icon="check"
                  tone="sage"
                  title={t("landing.hero.cardDoneTitle")}
                  body={t("landing.hero.cardDoneBody")}
                />
                <ManagerTodayPhone />
              </>
            ) : (
              <>
                <FloatingCard
                  moved={moved}
                  side="left"
                  icon="clock"
                  tone="sage"
                  title={t("landing.hero.cardRestTitle")}
                  body={t("landing.hero.cardRestBody")}
                />
                <FloatingCard
                  moved={moved}
                  side="right"
                  icon="page"
                  tone="cream"
                  title={t("landing.hero.cardStepsTitle")}
                  body={t("landing.hero.cardStepsBody")}
                />
                <MemberTodayPhone />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Hero() {
  const t = useT();
  return (
    <section id="top" className="relative px-5 pt-4 pb-14 lg:px-12 lg:pt-10 lg:pb-24">
      {/* The green circle the phone stands in front of. */}
      <div
        {...grow()}
        data-green=""
        aria-hidden="true"
        className="absolute -right-[200px] -bottom-10 size-[620px] rounded-full bg-ln-green lg:top-[-260px] lg:right-auto lg:bottom-auto lg:left-[calc(50%+clamp(20px,(100vw-1024px)*.24+20px,80px))] lg:size-[max(820px,50vw+100px)]"
      />
      <div
        {...fade(4)}
        aria-hidden="true"
        className="absolute top-[380px] left-[calc(50%+340px)] hidden size-[260px] rounded-full border-2 border-white/14 lg:block"
      />
      <div className="relative mx-auto flex max-w-[720px] flex-col gap-10 lg:max-w-[1240px] lg:flex-row lg:items-center lg:gap-14">
        <div className="flex min-w-0 flex-col gap-3.5 pt-1 lg:flex-1 lg:gap-7 lg:self-start lg:pt-[70px]">
          <h1
            {...fromLeft(1)}
            className="text-center text-[32px] leading-[1.05] font-extrabold tracking-[-0.035em] lg:text-left lg:text-[clamp(46px,4.73vw,68px)] lg:leading-[1.02]"
          >
            {t("landing.hero.titleTop")}
            <br />
            {richText(t("landing.hero.titleBottom"), {
              groupChat: (
                <span className="relative whitespace-nowrap text-ln-accent">
                  {t("landing.hero.groupChat")}
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 300 18"
                    preserveAspectRatio="none"
                    className="absolute -bottom-2.5 left-0 h-3.5 w-full"
                  >
                    <path
                      d="M2 12 C 80 2, 200 2, 298 10"
                      fill="none"
                      stroke="#3D5A45"
                      strokeWidth="5"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              ),
            })}
          </h1>
          <div {...fade(2)}>
            <AskingBubble />
          </div>
          <div
            {...fade(3)}
            className="-mt-3 text-center text-[14px] leading-[1.5] text-ln-body lg:mt-0 lg:max-w-[540px] lg:text-left lg:text-[20px] lg:leading-[1.55]"
          >
            <p className="lg:hidden">
              <Marked text={t("landing.hero.bodyShort")} />
            </p>
            <p className="hidden max-w-[498px] lg:block">
              <Marked text={t("landing.hero.body")} />
            </p>
            <p className="lg:mt-[31px]">
              <Marked text={t("landing.hero.less")} />
            </p>
          </div>
          <PhoneFan />
          <div
            id="download"
            {...fromBelow(4)}
            className="relative z-2 flex flex-wrap items-center justify-center gap-3 lg:justify-start"
          >
            <PlayButton
              className="hidden bg-ln-ink px-5 py-3 text-white lg:flex"
              smallClass="opacity-80"
            />
            <a
              href="#pricing"
              className="ln-btn inline-flex min-h-11 items-center gap-2 rounded-full bg-ln-rust px-[18px] text-[14px] font-extrabold whitespace-nowrap text-white shadow-[0_12px_28px_-10px_rgb(168_90_38/.55)] lg:min-h-[55px] lg:gap-2.5 lg:bg-ln-apricot lg:px-7 lg:text-[17px] lg:text-ln-apricot-ink"
            >
              {t("landing.hero.tryFree")}
              <Icon name="arrowRight" stroke={2.4} />
            </a>
          </div>
          <Proof />
        </div>
        <HeroPhone />
      </div>
    </section>
  );
}
