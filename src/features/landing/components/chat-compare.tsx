import { useState } from "react";

import { useT } from "@/lib/i18n/locale-context";
import { fade, fromLeft, fromRight } from "@/lib/motion/public-motion";
import { shownTime } from "@/lib/time";
import { cn } from "@/lib/utils";

import { Band, Eyebrow, Icon, type IconName, Mark, Marked, Title } from "./landing-ui";

type Topic = "laundry" | "detergent" | "pedia" | "rest" | "rice";

/** The sample chat. `topic` is where the message lives in Linara; chit-chat has none. */
const MESSAGES = [
  { text: "laundry", who: null, time: "7:02 AM", topic: "laundry" },
  {
    text: "blessed",
    who: "Tita Baby",
    initial: "B",
    tint: "bg-[#c9b6f0] text-[#3a2470]",
    time: "7:05 AM",
    topic: null,
  },
  {
    text: "detergent",
    who: "Lorna",
    initial: "L",
    tint: "bg-[#8bc3a0] text-[#1e4a2e]",
    time: "9:12 AM",
    topic: "detergent",
  },
  {
    text: "video",
    who: "Kuya Jun",
    initial: "J",
    tint: "bg-[#9cc7f2] text-[#0d3a66]",
    time: "9:30 AM",
    topic: null,
  },
  { text: "pedia", who: null, time: "10:41 AM", topic: "pedia" },
  {
    text: "rest",
    who: "Nena",
    initial: "N",
    tint: "bg-[#f2a9a0] text-[#6b1f16]",
    time: "11:31 AM",
    topic: "rest",
  },
  { text: "rice", who: null, time: "11:40 AM", topic: "rice" },
] as const;

const ITEMS: { topic: Topic; icon: IconName }[] = [
  { topic: "laundry", icon: "check" },
  { topic: "detergent", icon: "box" },
  { topic: "pedia", icon: "calendar" },
  { topic: "rest", icon: "clock" },
  { topic: "rice", icon: "box" },
];

/** What an empty message box says in any language. */
const COMPOSER = "Aa";

/** Solid icons from the sample chat's bars. */
const CHAT_ICONS = {
  call: "M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.6 3.6a1 1 0 0 1-.25 1z",
  video:
    "M5 6h8a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3zM17 10.5l5-3v9l-5-3z",
  info: "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zm1 15h-2v-6h2zm0-8h-2V7h2z",
  plus: "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zm1 15h-2v-4H7v-2h4V7h2v4h4v2h-4z",
  picture:
    "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1 12h14l-4.5-6-3.5 4.5-2.5-3z",
  like: "M2 10h4v11H2zM8 21h9.5a2 2 0 0 0 2-1.6l1.4-7A2 2 0 0 0 19 10h-5l.8-4.2A1.8 1.8 0 0 0 13 3.6L8 9.5z",
};

function ChatIcon({ name }: { name: keyof typeof CHAT_ICONS }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d={CHAT_ICONS[name]} />
    </svg>
  );
}

function SideLabel({
  badge,
  where,
  className,
  dot,
}: {
  badge: string;
  where: string;
  className: string;
  dot: string;
}) {
  return (
    <div className="flex items-center gap-3.5">
      <span
        className={cn(
          "inline-flex items-center gap-2.5 rounded-full px-3.5 py-2 text-[14px] font-extrabold tracking-[.1em] lg:px-5 lg:py-2.5 lg:text-[18px]",
          className,
        )}
      >
        <span className={cn("size-2.5 rounded-full", dot)} />
        {badge}
      </span>
      <span className="text-[15px] font-bold text-ln-soft lg:text-[17px]">{where}</span>
    </div>
  );
}

function Points({ points, dot, className }: { points: string[]; dot: string; className: string }) {
  return (
    <ul className={cn("flex flex-col gap-2 text-[14px]", className)}>
      {points.map((point) => (
        <li key={point} className="flex items-center gap-2.5">
          <span className={cn("size-1.5 shrink-0 rounded-full", dot)} />
          {point}
        </li>
      ))}
    </ul>
  );
}

/** Before and after: a messy group chat, and where each message lives in Linara. */
export function ChatCompare() {
  const t = useT();
  const [picked, setPicked] = useState(4);
  const topic = MESSAGES[picked].topic;

  return (
    // `relative` on wide screens: the hero's circle passes behind this band.
    <Band className="bg-white lg:relative">
      <div {...fade()} className="flex flex-col gap-4 text-center lg:max-w-[760px] lg:text-left">
        <Eyebrow>{t("landing.chat.eyebrow")}</Eyebrow>
        <Title text={t("landing.chat.title")} />
        <div className="text-[16px] leading-[1.6] text-ln-body lg:text-[19px]">
          <p className="lg:hidden">
            <Marked text={t("landing.chat.bodyShort")} />
          </p>
          <p className="hidden max-w-[560px] lg:block">{t("landing.chat.body")}</p>
          <p className="mt-[1.6em]">
            <Marked text={t("landing.chat.tap")} />
          </p>
        </div>
      </div>

      <div className="mt-9 grid gap-8 lg:mt-14 lg:grid-cols-2">
        <div {...fromLeft(1)} className="flex min-w-0 flex-col gap-4">
          <SideLabel
            badge={t("landing.chat.before")}
            where={t("landing.chat.beforeWhere")}
            className="bg-[#fce8e4] text-[#8a2e1e]"
            dot="bg-[#c0392b]"
          />
          <div className="flex flex-1 flex-col overflow-hidden rounded-[28px] border border-[#e4e6eb] bg-white font-[-apple-system,'Segoe_UI',Helvetica,Arial,sans-serif]">
            <div className="flex items-center gap-3 border-b border-[#e4e6eb] px-5 pt-[18px] pb-3.5">
              <Icon name="chevronLeft" size={22} stroke={2.4} className="text-[#0084ff]" />
              <span
                aria-hidden="true"
                className="relative h-10 w-11 shrink-0 text-[12px] font-bold"
              >
                <span className="absolute top-0 left-0 flex size-8 items-center justify-center rounded-full border-2 border-white bg-[#f5c26b] text-[#5a3a00]">
                  {"H"}
                </span>
                <span className="absolute right-0 bottom-0 flex size-8 items-center justify-center rounded-full border-2 border-white bg-[#8bc3a0] text-[#1e4a2e]">
                  {"L"}
                </span>
                <span className="absolute right-0 bottom-0 size-[15px] rounded-full border-2 border-white bg-[#31a24c]" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[16px] font-bold text-[#050505]">
                  {t("landing.chat.name")}
                </span>
                <span className="text-[13px] text-[#65676b]">{t("landing.chat.status")}</span>
              </span>
              <span className="flex gap-4 text-[#0084ff]">
                <ChatIcon name="call" />
                <ChatIcon name="video" />
                <ChatIcon name="info" />
              </span>
            </div>
            <div className="flex flex-col gap-1.5 px-3.5 pt-3.5 pb-2.5 lg:px-5 lg:pt-4 lg:pb-3">
              <span className="self-center pb-1.5 text-[12px] font-semibold text-[#65676b]">
                {t("landing.chat.day")}
              </span>
              {MESSAGES.map((m, i) => {
                const on = i === picked;
                const text = t(`landing.chat.${m.text}`);
                return (
                  <button
                    key={m.text}
                    type="button"
                    aria-pressed={on}
                    aria-label={t("landing.chat.label", {
                      who: m.who ?? t("landing.chat.you"),
                      time: shownTime(m.time),
                      text,
                    })}
                    onClick={() => setPicked(i)}
                    className={cn(
                      "flex w-full items-end gap-2 transition-transform duration-200 ease-out",
                      m.who ? "justify-start" : "justify-end",
                      on && (m.who ? "translate-x-1" : "-translate-x-1"),
                    )}
                  >
                    {m.who && (
                      <span
                        className={cn(
                          "flex size-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold",
                          m.tint,
                        )}
                      >
                        {m.initial}
                      </span>
                    )}
                    <span
                      className={cn(
                        "flex max-w-[78%] flex-col gap-0.5",
                        m.who ? "items-start" : "items-end",
                      )}
                    >
                      {m.who && <span className="px-3 text-[12px] text-[#65676b]">{m.who}</span>}
                      <span
                        className={cn(
                          "rounded-[18px] px-3 py-2 text-left text-[15px] leading-[1.35] transition-shadow duration-200",
                          m.who ? "bg-[#f0f0f0] text-[#050505]" : "bg-[#0084ff] text-white",
                          on && "shadow-[0_0_0_3px_#fff,0_0_0_6px_#e0985f]",
                        )}
                      >
                        {text}
                      </span>
                    </span>
                  </button>
                );
              })}
              <span
                aria-hidden="true"
                className="flex self-end pt-0.5 *:size-4 *:rounded-full *:border *:border-white"
              >
                <span className="bg-[#8bc3a0]" />
                <span className="-ml-1 bg-[#c9b6f0]" />
                <span className="-ml-1 bg-[#f5c26b]" />
              </span>
            </div>
            <div
              aria-hidden="true"
              className="flex items-center gap-3 px-4 pt-2.5 pb-4 text-[#0084ff]"
            >
              <ChatIcon name="plus" />
              <ChatIcon name="picture" />
              <span className="flex-1 rounded-full bg-[#f0f2f5] px-3.5 py-[9px] text-[15px] text-[#65676b]">
                {COMPOSER}
              </span>
              <ChatIcon name="like" />
            </div>
            <Points
              points={[t("landing.chat.bad1"), t("landing.chat.bad2"), t("landing.chat.bad3")]}
              dot="bg-[#b3543e]"
              className="border-t border-[#e4e6eb] px-6 pt-[18px] pb-6 font-sans text-ln-body"
            />
          </div>
        </div>

        <div {...fromRight(3)} className="flex min-w-0 flex-col gap-4">
          <SideLabel
            badge={t("landing.chat.after")}
            where={t("landing.chat.afterWhere")}
            className="bg-ln-green text-white"
            dot="bg-ln-apricot"
          />
          <div className="flex flex-1 flex-col gap-4 rounded-[28px] border border-ln-mint-line bg-[#e9f1eb] p-5 lg:gap-[18px] lg:p-7">
            <div className="flex items-center gap-2.5">
              <Mark className="size-[42px]" />
              <span className="flex flex-col">
                <span className="text-[16px] font-extrabold">{t("landing.chat.appName")}</span>
                <span className="text-[13px] text-ln-body">{t("landing.chat.appLine")}</span>
              </span>
            </div>
            <div role="status" className="empty:hidden">
              {topic === null && (
                <p className="ln-fade rounded-[16px] border border-dashed border-[#9db5a3] bg-white p-4 text-[15px] leading-[1.5] text-ln-soft">
                  {t("landing.chat.noise")}
                </p>
              )}
            </div>
            <ul className="flex flex-col gap-2.5">
              {ITEMS.map((item) => {
                const on = item.topic === topic;
                return (
                  <li
                    key={item.topic}
                    aria-current={on || undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-[16px] bg-white px-4 py-3.5 transition-[transform,opacity,box-shadow] duration-[250ms] ease-out",
                      on
                        ? "scale-[1.02] shadow-[0_0_0_2px_#e0985f,0_20px_40px_-22px_rgb(34_48_42/.45)]"
                        : "shadow-[0_1px_0_rgb(34_48_42/.06)]",
                      !on && topic !== null && "opacity-85",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-[10px]",
                        on ? "bg-ln-cream text-ln-rust-ink" : "bg-ln-mint text-ln-green",
                      )}
                    >
                      <Icon name={item.icon} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[15px] font-bold">
                        {t(`landing.chat.${item.topic}Title`)}
                      </span>
                      <span className="text-[13px] text-ln-muted">
                        {t(`landing.chat.${item.topic}Body`)}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-[8px] px-[9px] py-[5px] text-[11px] font-bold",
                        on ? "bg-ln-green text-white" : "bg-ln-grey text-ln-soft",
                      )}
                    >
                      {t(`landing.chat.${item.topic}Tag`)}
                    </span>
                  </li>
                );
              })}
            </ul>
            <Points
              points={[t("landing.chat.good1"), t("landing.chat.good2"), t("landing.chat.good3")]}
              dot="bg-ln-apricot"
              className="pt-1.5 text-ln-soft"
            />
          </div>
        </div>
      </div>
    </Band>
  );
}
