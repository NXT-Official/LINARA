import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Layout helpers for the content well on desktop (`lg`, 1024px and up). The
 * well (AppShell) already gives the centred 75rem container with 32px side
 * padding; these three place a screen's cards inside it so every screen lines
 * up the same way.
 *
 * Below `lg` all three are plain vertical stacks with the phone's 8px rhythm:
 * wrapping a screen's cards in them changes nothing on a phone.
 *
 *   <PageColumns>
 *     <Col span={5}>
 *       <SummaryCard />
 *       <ActionsCard />
 *     </Col>
 *     <Col span={7}>
 *       <ListCard />
 *     </Col>
 *   </PageColumns>
 *
 * The 12 columns share 1136px (1200 less padding) with 24px gaps, so `span`
 * 5 + 7 is the usual "narrow left, wide right" split. A list card should not
 * run wider than about 40rem unless it is a table-like grid: use a span that
 * keeps it there (7 is about 40rem) or put `lg:max-w-[40rem]` on the card.
 */

/** `lg:col-span-N`, written out so Tailwind sees every class. */
const SPAN = {
  1: "lg:col-span-1",
  2: "lg:col-span-2",
  3: "lg:col-span-3",
  4: "lg:col-span-4",
  5: "lg:col-span-5",
  6: "lg:col-span-6",
  7: "lg:col-span-7",
  8: "lg:col-span-8",
  9: "lg:col-span-9",
  10: "lg:col-span-10",
  11: "lg:col-span-11",
  12: "lg:col-span-12",
} as const;

const START = {
  1: "lg:col-start-1",
  2: "lg:col-start-2",
  3: "lg:col-start-3",
  4: "lg:col-start-4",
  5: "lg:col-start-5",
  6: "lg:col-start-6",
  7: "lg:col-start-7",
  8: "lg:col-start-8",
  9: "lg:col-start-9",
  10: "lg:col-start-10",
  11: "lg:col-start-11",
  12: "lg:col-start-12",
} as const;

export type ColumnCount = keyof typeof SPAN;

/**
 * Vertical stack of cards: 8px apart on the phone, 16px on desktop. Use it for
 * a run of cards that is not in a column pair, or inside a `Col` when you need
 * a different class on the wrapper.
 */
export function Stack({ children, className }: { children?: ReactNode; className?: string }) {
  return <div className={cn("flex min-w-0 flex-col gap-2 lg:gap-4", className)}>{children}</div>;
}

/**
 * The columns of a screen. Phone: one column, children 8px apart (exactly the
 * well today). `lg`: a 12-column grid with 24px gaps. Children are normally
 * `Col`s; a direct child that is not a `Col` takes one grid cell, so wrap it.
 *
 * `align="start"` (default) lets each column be as tall as its content;
 * `"stretch"` makes columns equal height (for cards that should fill a row).
 */
export function PageColumns({
  children,
  align = "start",
  className,
}: {
  children?: ReactNode;
  align?: "start" | "stretch";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-2 lg:grid lg:grid-cols-12 lg:gap-6",
        align === "start" ? "lg:items-start" : "lg:items-stretch",
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * One column. `span` is how many of the 12 columns it takes at `lg` (default
 * 12, the full width); `start` pins its first column (rarely needed). Its
 * children stack like `Stack`: 8px apart on the phone, 16px on desktop.
 */
export function Col({
  span = 12,
  start,
  sticky = false,
  children,
  className,
  ...rest
}: Omit<HTMLAttributes<HTMLDivElement>, "children" | "className"> & {
  span?: ColumnCount;
  start?: ColumnCount;
  /**
   * `lg` and up: a short column (a summary beside a long list) stays in view while
   * the list scrolls past, 24px under the top of the window. CSS only: the column
   * is never taller than the window (`max-h`), and scrolls inside itself if its
   * content is, so nothing in it can become unreachable. The 12px of padding (and
   * the matching negative margin, so the grid does not move) keeps the cards'
   * shadows and focus rings from being clipped by that scrolling. Phone: no effect.
   */
  sticky?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      {...rest}
      className={cn(
        "flex min-w-0 flex-col gap-2 lg:gap-4",
        SPAN[span],
        start !== undefined && START[start],
        sticky &&
          "lg:sticky lg:top-3 lg:-m-3 lg:max-h-[calc(100dvh-1.5rem)] lg:self-start lg:overflow-y-auto lg:overscroll-contain lg:p-3",
        className,
      )}
    >
      {children}
    </div>
  );
}
