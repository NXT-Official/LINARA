import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * A landing string with marketing's emphasis in it: **bold**, ==accent==,
 * __italic__ and line breaks, so each language puts the emphasis where its
 * own sentence needs it.
 */
export function Marked({
  text,
  bold = "font-bold text-ln-ink",
  accent = "text-ln-accent",
}: {
  text: string;
  bold?: string;
  accent?: string;
}) {
  return text.split(/(\*\*.+?\*\*|==.+?==|__.+?__|\n)/).map((part, i) => {
    const inner = part.slice(2, -2);
    if (part === "\n") return <br key={i} />;
    if (/^\*\*.+\*\*$/.test(part))
      return (
        <strong key={i} className={bold}>
          {inner}
        </strong>
      );
    if (/^==.+==$/.test(part))
      return (
        <span key={i} className={accent}>
          {inner}
        </span>
      );
    if (/^__.+__$/.test(part)) return <em key={i}>{inner}</em>;
    return part;
  });
}

/** Icon outlines from the landing document, drawn on a 24px grid. */
const ICONS = {
  check: "M5 12.5l4.5 4.5L19 7.5",
  bolt: "M13 2.5 4.5 13.5H12l-1 8 8.5-11H12z",
  calendar:
    "M6 5h12a2.5 2.5 0 0 1 2.5 2.5V18a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 18V7.5A2.5 2.5 0 0 1 6 5zM3.5 10h17M8 3v4M16 3v4",
  clock: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 7.5V12l3 2",
  box: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8",
  repeat: "M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5",
  users:
    "M9 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c1.8.6 3 2.4 3.5 5.2",
  phone: "M6 2.5h12v19H6zM10.5 18.5h3",
  page: "M6 3.5h9l4 4v13H6zM9 11h7M9 15h5",
  home: "M3 10.5 12 3l9 7.5M5.5 9.5V21h13V9.5",
  key: "M8 11a4 4 0 1 0 0 8a4 4 0 1 0 0-8M11 12l9-9M17 6l2 2",
  market: "M3 12l9-8 9 8M12 4v16M6 20h12",
  globe:
    "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M3.5 12h17M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z",
  download: "M12 4v11M7 10.5l5 5 5-5M5 20h14",
  play: "M5 3.5v17l14-8.5z",
  arrowRight: "M5 12h14M13 6l6 6-6 6",
  arrowDown: "M12 5v14M6 13l6 6 6-6",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6",
  chevronDown: "M6 9l6 6 6-6",
  chevronLeft: "M15 5l-7 7 7 7",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6L6 18",
  mail: "M5.5 5h13A2.5 2.5 0 0 1 21 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5v-9A2.5 2.5 0 0 1 5.5 5zM3.5 6.5l8.5 6.5 8.5-6.5",
  pin: "M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11zM12 7.7a2.3 2.3 0 1 0 0 4.6a2.3 2.3 0 1 0 0-4.6",
  Facebook: "M15 3.5h-2.5A3.5 3.5 0 0 0 9 7v3H6.5v3.5H9v7h3.5v-7H15l.5-3.5h-3V7.5c0-.6.4-1 1-1H15z",
  Instagram:
    "M8.5 3.5h7a5 5 0 0 1 5 5v7a5 5 0 0 1-5 5h-7a5 5 0 0 1-5-5v-7a5 5 0 0 1 5-5zM12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M17.2 6.8v.01",
  LinkedIn:
    "M6.5 3.5h11a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3zM8 10.5V16M8 7.8v.1M11.5 16v-5.5M11.5 13c0-1.6 1-2.6 2.3-2.6s2.2.9 2.2 2.6V16",
  TikTok: "M14 3.5v11a3.5 3.5 0 1 1-3.5-3.5M14 3.5c.5 2.5 2.3 4 5 4.2",
  // The phone mock-ups' bottom bar.
  navToday:
    "M8 3.5h8a2.5 2.5 0 0 1 2.5 2.5v12a2.5 2.5 0 0 1-2.5 2.5H8A2.5 2.5 0 0 1 5.5 18V6A2.5 2.5 0 0 1 8 3.5zM9.5 10.5h5M9.5 14h3.5",
  navTodayMember: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M8.5 12.2l2.4 2.4 4.6-4.8",
  navSchedule:
    "M5.5 5.5h13a1.5 1.5 0 0 1 1.5 1.5v11.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5V7a1.5 1.5 0 0 1 1.5-1.5zM4 10h16M8.5 3.5v4M15.5 3.5v4",
  navPantry: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
  navPeople:
    "M9 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16.5 5a3 3 0 1 1 0 6M18 14.5c2 .6 3.2 2.5 3.5 5.5",
  navRecord:
    "M7 3.5h6.5l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-9.5A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5zM9 13h6",
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 18,
  stroke = 2,
  className,
}: {
  name: IconName;
  size?: number;
  stroke?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** A rounded square with an icon, in the document's sage or cream. */
export function IconTile({
  name,
  tone,
  size = 20,
  className = "size-10 rounded-[12px]",
}: {
  name: IconName;
  tone: "sage" | "cream";
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center",
        tone === "sage" ? "bg-ln-mint text-ln-green" : "bg-ln-cream text-ln-rust-ink",
        className,
      )}
    >
      <Icon name={name} size={size} />
    </span>
  );
}

/** The wordmark: a name, the same in every language. */
export const BRAND = "Linara";

/** The logo tile as drawn in the landing document. */
export function Mark({ className }: { className: string }) {
  return <img src="/landing/linara-mark.svg" alt="" className={cn("block shrink-0", className)} />;
}

/** One band of the page: its background runs edge to edge, its content doesn't. */
export function Band({
  id,
  className,
  children,
}: {
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={cn("px-5 py-16 lg:px-12 lg:py-[104px]", className)}>
      <div className="mx-auto max-w-[720px] lg:max-w-[1240px]">{children}</div>
    </section>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-[14px] font-extrabold tracking-[.08em] text-ln-rust-ink">{children}</p>;
}

export function Title({ text, className }: { text: string; className?: string }) {
  return (
    <h2
      className={cn(
        "text-[31px] leading-[1.08] font-extrabold text-ln-ink lg:text-[clamp(38px,3.34vw,48px)]",
        className,
      )}
    >
      <Marked text={text} />
    </h2>
  );
}
