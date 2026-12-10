import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { useSlidingIndicator } from "@/lib/motion/sliding-indicator";
import { announceSwap } from "@/lib/motion/view-transitions";
import { cn } from "@/lib/utils";

import { HelpTip } from "./help-tip";

/**
 * Screen header pieces. The green header (TopBar) keeps the household pill and
 * the account button; each screen decides what goes under them by rendering
 * one of these pieces. They are portalled into a slot element the top bar
 * provides, so a page keeps its own state and handlers. If there is no slot
 * (no provider, a page rendered on its own in a test) they render nothing.
 *
 *   <ScreenHeaderTitle title="Pantry" help={...} />   title + "?" (hm-24)
 *   <ScreenHeaderTabs ... />                          sub-tabs (hm-13, hm-26)
 *   <ScreenHeaderDay ... />                           Today (hm-09)
 *   <ScreenHeaderDetail ... />                        member detail (hm-33)
 *   <ScreenHeaderRouteTitle />                        the route title, said on purpose
 *
 * Title, Day and Detail each stand in for the title row; render at most one of
 * them. Tabs go under a Title. A page that renders none gets the route title
 * from `nav.constants.ts`.
 */

type Claim = { title: boolean; tabs: boolean; overlap?: boolean };

type Ctx = {
  slot: HTMLElement | null;
  /** Desktop only: where page-level actions (the `Fab`) render. The page's own `PageActions` wins over the header's row 2. */
  actionsSlot: HTMLElement | null;
  /** The slot above is in the page (on the light background), not on the green header. */
  actionsInPage: boolean;
  setPageActions: (el: HTMLElement | null) => void;
  claim: (id: string, claim: Claim) => () => void;
};

const NOOP_CTX: Ctx = {
  slot: null,
  actionsSlot: null,
  actionsInPage: false,
  setPageActions: () => {},
  claim: () => () => {},
};
const HeaderCtx = createContext<Ctx>(NOOP_CTX);

type State = {
  /** Set by the top bar on its slot element. */
  setSlot: (el: HTMLElement | null) => void;
  /** Set by the top bar on the page-actions element (desktop row 2, right end). */
  setActionsSlot: (el: HTMLElement | null) => void;
  hasTitle: boolean;
  hasTabs: boolean;
  /** Does the first card of the content well overlap the header on the phone? */
  overlap: boolean;
  /** The route's header shape while its page has claimed nothing yet (else null). */
  shape?: "day" | "tabs" | "title" | null;
};
const StateCtx = createContext<State>({
  setSlot: () => {},
  setActionsSlot: () => {},
  hasTitle: false,
  hasTabs: false,
  overlap: true,
  shape: null,
});

/** Layout effect where there is a DOM, plain effect on the server. */
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** Wraps the top bar and the content well (AppShell). */
/** The header a route will have, used until its page has claimed one (see nav.constants). */
export type HeaderFallback = { shape: "day" | "tabs" | "title"; overlap?: boolean } | null;

export function ScreenHeaderProvider({
  children,
  fallback = null,
}: {
  children: ReactNode;
  fallback?: HeaderFallback;
}) {
  const [slot, setSlotState] = useState<HTMLElement | null>(null);
  const [actionsSlot, setActionsSlotState] = useState<HTMLElement | null>(null);
  const [pageActions, setPageActions] = useState<HTMLElement | null>(null);
  const [claims, setClaims] = useState<Record<string, Claim>>({});

  const claim = useCallback((id: string, c: Claim) => {
    setClaims((prev) => ({ ...prev, [id]: c }));
    return () =>
      setClaims((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
  }, []);

  const ctx = useMemo<Ctx>(
    () => ({
      slot,
      actionsSlot: pageActions ?? actionsSlot,
      actionsInPage: pageActions !== null,
      setPageActions,
      claim,
    }),
    [slot, actionsSlot, pageActions, claim],
  );

  const state = useMemo<State>(() => {
    const real = Object.values(claims);
    // Nothing claimed yet (the server's paint, a session being checked): the
    // route's known shape stands in, so the header does not grow later.
    const shape = real.length === 0 && fallback ? fallback.shape : null;
    const list: Claim[] =
      shape && fallback
        ? [
            {
              title: false,
              tabs: shape === "tabs",
              overlap: fallback.overlap,
            },
          ]
        : real;
    const hasTitle = list.some((c) => c.title);
    const hasTabs = list.some((c) => c.tabs);
    const explicit = list.map((c) => c.overlap).filter((v): v is boolean => v !== undefined);
    const overlap = explicit.length ? explicit[explicit.length - 1] : !hasTabs;
    return {
      setSlot: setSlotState,
      setActionsSlot: setActionsSlotState,
      hasTitle,
      hasTabs,
      overlap,
      shape,
    };
  }, [claims, fallback]);

  return (
    <StateCtx.Provider value={state}>
      <HeaderCtx.Provider value={ctx}>{children}</HeaderCtx.Provider>
    </StateCtx.Provider>
  );
}

/** For the top bar: the slot ref callback and what the page has claimed. */
// eslint-disable-next-line react-refresh/only-export-components
export function useScreenHeaderState(): State {
  return useContext(StateCtx);
}

/**
 * For `Fab`: the element on the desktop header where page actions render, or
 * null when there is none (no provider, a test, or the top bar not mounted).
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useHeaderActionsSlot(): HTMLElement | null {
  return useContext(HeaderCtx).actionsSlot;
}

/** For `Fab`: is that element in the page itself (`PageActions`) rather than on the green header? */
// eslint-disable-next-line react-refresh/only-export-components
export function useActionsInPage(): boolean {
  return useContext(HeaderCtx).actionsInPage;
}

/**
 * Desktop: where the page's `Fab` goes, normally the right end of its toolbar
 * or section heading row. Render at most one at a time. Nothing on the phone
 * (the button floats there).
 */
export function PageActions({ className }: { className?: string }) {
  const { setPageActions } = useContext(HeaderCtx);
  return (
    <div
      ref={setPageActions}
      data-page-actions=""
      className={cn("hidden shrink-0 items-center gap-2 lg:flex", className)}
    />
  );
}

/** Registers what this piece stands in for; released on unmount. */
function useClaim(claim: Claim) {
  const id = useId();
  const { claim: register } = useContext(HeaderCtx);
  const { title, tabs, overlap } = claim;
  useIsoLayoutEffect(
    () => register(id, { title, tabs, overlap }),
    [register, id, title, tabs, overlap],
  );
}

/**
 * For a page that, once settled, has no header piece of its own, such as a
 * plan's lock card in place of a screen with sub-tabs (hm-31). Renders
 * nothing; it ends the route's loading shape, so the header shows the route
 * title and its "?" instead of placeholders for tabs that never come (audit
 * PHC-01).
 */
export function ScreenHeaderRouteTitle({ overlap }: { overlap?: boolean }) {
  useClaim({ title: false, tabs: false, overlap });
  return null;
}

/**
 * Pieces stack: the title row, then the tabs under it. */
function Piece({ order, children }: { order: 1 | 2; children: ReactNode }) {
  const { slot } = useContext(HeaderCtx);
  if (!slot) return null;
  return createPortal(
    <div className={cn(order === 1 ? "order-1" : "order-2", "lg:min-w-0")} data-header-piece>
      {children}
    </div>,
    slot,
  );
}

/* ------------------------------------------------------------------ Title */

export interface ScreenHeaderTitleProps {
  /** Already-translated screen title: white Bold, the page's h1. */
  title: string;
  /** The "?" bubble after the title. Omit for a title alone (no "?"). */
  help?: { title: string; body: ReactNode; label: string };
  /** Does the first card overlap the header? Default: yes (no tabs on the page). */
  overlap?: boolean;
}

export function ScreenHeaderTitle({ title, help, overlap }: ScreenHeaderTitleProps) {
  useClaim({ title: true, tabs: false, overlap });
  return (
    <Piece order={1}>
      <div className="mt-6 flex items-center gap-2 pl-1 lg:mt-0 lg:pl-0">
        <h1 className="min-w-0 truncate text-screen-title font-bold leading-[1.1] tracking-[-0.02em] text-white">
          {title}
        </h1>
        {help && <HelpTip tone="onGreen" title={help.title} body={help.body} label={help.label} />}
      </div>
    </Piece>
  );
}

/* ------------------------------------------------------------------- Tabs */

export interface HeaderTab<K extends string = string> {
  key: K;
  label: string;
  /** Small apricot count badge. Hidden when 0 or missing; capped at "99+". */
  count?: number;
  /** id of the panel this tab controls (aria-controls). */
  controls?: string;
}

export interface ScreenHeaderTabsProps<K extends string = string> {
  tabs: readonly HeaderTab<K>[];
  value: K;
  onChange: (key: K) => void;
  /** What the tabs switch, for screen readers: "Schedule sections". */
  label: string;
  /** Default: no overlap (content starts below the header). */
  overlap?: boolean;
}

function countText(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 99 ? "99+" : String(Math.floor(n));
}

export function ScreenHeaderTabs<K extends string>({
  tabs,
  value,
  onChange,
  label,
  overlap,
}: ScreenHeaderTabsProps<K>) {
  useClaim({ title: false, tabs: true, overlap });
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const selected = tabs.some((t) => t.key === value) ? value : tabs[0]?.key;
  // One underline glides (and stretches) to the chosen tab.
  const listRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLSpanElement>(null);
  useSlidingIndicator({
    containerRef: listRef,
    indicatorRef: lineRef,
    selector: '[aria-selected="true"] [data-underline]',
    selected,
    layoutKey: tabs.map((t) => `${t.key}:${t.label}:${t.count ?? ""}`).join("|"),
  });

  // The page under the tabs slides a few pixels the way the tabs moved.
  const choose = (key: K) => {
    const from = tabs.findIndex((t) => t.key === selected);
    const to = tabs.findIndex((t) => t.key === key);
    if (from >= 0 && to >= 0 && from !== to) announceSwap(to > from ? 1 : -1);
    onChange(key);
  };

  const move = (to: number) => {
    const next = tabs[(to + tabs.length) % tabs.length];
    if (!next) return;
    choose(next.key);
    const el = refs.current[next.key];
    el?.focus();
    el?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.findIndex((t) => t.key === selected);
    if (e.key === "ArrowRight") move(at + 1);
    else if (e.key === "ArrowLeft") move(at - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(tabs.length - 1);
    else return;
    e.preventDefault();
  };

  return (
    <Piece order={2}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="relative -ml-1.5 mt-3 flex overflow-x-auto lg:-ml-2.5 lg:mt-2.5 lg:gap-2.5 overscroll-x-contain pr-4 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <span ref={lineRef} aria-hidden className="slide-indicator rounded-full bg-apricot" />
        {tabs.map((tab) => {
          const active = tab.key === selected;
          const badge = tab.count === undefined ? null : countText(tab.count);
          return (
            <button
              key={tab.key}
              ref={(el) => {
                refs.current[tab.key] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={tab.controls}
              tabIndex={active ? 0 : -1}
              onClick={() => choose(tab.key)}
              className={cn(
                "group relative flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 px-2.5 text-switcher text-white outline-none",
                "cursor-pointer lg:rounded-t-[10px] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white",
                active
                  ? "font-bold"
                  : "font-normal text-white/75 hover:text-white lg:hover:bg-white/10",
              )}
            >
              {/* The bold twin reserves the bold width, so switching tabs never shifts the row. */}
              <span
                data-text={tab.label}
                className="whitespace-nowrap after:invisible after:block after:h-0 after:overflow-hidden after:font-bold after:content-[attr(data-text)]"
              >
                {tab.label}
              </span>
              {badge && " "}
              {badge && (
                <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-apricot px-1 text-chip font-bold text-apricot-ink">
                  {badge}
                </span>
              )}
              {/* Where the underline goes; drawn here only until the gliding one is placed. */}
              <span
                aria-hidden
                data-underline=""
                data-indicator-fill={active ? "on" : undefined}
                className={cn(
                  "absolute inset-x-2.5 bottom-0 h-0.5 rounded-full lg:h-[3px]",
                  active && "bg-apricot",
                )}
              />
            </button>
          );
        })}
      </div>
    </Piece>
  );
}

/* -------------------------------------------------------------------- Day */

export interface ScreenHeaderDayProps {
  /** Small label above the date: "Today". */
  label: string;
  /** Already-formatted date: "Mon, Oct 26". Bold 18px. */
  date: string;
  onPrev: () => void;
  onNext: () => void;
  /** Accessible names of the arrows: "Previous day", "Next day". */
  prevLabel: string;
  nextLabel: string;
  /** Right-hand button, normally `<ScreenHeaderAction>`. */
  action?: ReactNode;
  /** Default: yes, the summary card overlaps the header. */
  overlap?: boolean;
  /**
   * The date is not settled yet (the board's stored day is still being read): show a
   * placeholder in its place and hold the arrows, instead of a date that then changes.
   */
  loading?: boolean;
  /** Desktop: the "?" after the label (a `HelpTip` with `tone="onGreen"`). */
  help?: ReactNode;
}

function ArrowButton({
  onClick,
  label,
  children,
  disabled,
}: {
  onClick: () => void;
  label: string;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="group -mx-2 grid h-11 w-11 shrink-0 lg:-mx-[5px] place-items-center rounded-button outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span
        aria-hidden
        className="grid h-7 w-7 place-items-center rounded-[8px] bg-white/15 text-white lg:h-[34px] lg:w-[34px] lg:rounded-[9px] transition-transform duration-small ease-spring group-hover:bg-white/25 group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100"
      >
        {children}
      </span>
    </button>
  );
}

export function ScreenHeaderDay({
  label,
  date,
  onPrev,
  onNext,
  prevLabel,
  nextLabel,
  action,
  help,
  overlap,
  loading = false,
}: ScreenHeaderDayProps) {
  useClaim({ title: true, tabs: false, overlap });
  return (
    <Piece order={1}>
      <div className="-mb-2 mt-[18px] pl-1 lg:mb-0 lg:mt-0 lg:pl-0">
        <div className="flex min-w-0 items-center lg:gap-4">
          <p className="min-h-4 min-w-0 truncate text-switcher text-white/75 lg:text-body">
            {label}
          </p>
          {help && <span className="hidden shrink-0 lg:flex">{help}</span>}
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <ArrowButton onClick={onPrev} label={prevLabel} disabled={loading}>
              <ChevronLeft className="h-4 w-4" />
            </ArrowButton>
            <h1
              aria-busy={loading || undefined}
              className="min-w-0 truncate text-date-line font-bold leading-[1.1] tracking-[-0.02em] text-white lg:text-screen-title lg:leading-[1.2]"
            >
              {loading ? (
                // A bar exactly as wide as the date it waits for (the date is held,
                // invisible, in CSS only: not read out, not in the text), so
                // nothing beside it moves when the date settles.
                <span
                  aria-hidden
                  data-skeleton-bar=""
                  data-text={date}
                  className="relative inline-block align-top after:invisible after:content-[attr(data-text)]"
                >
                  <span className="absolute inset-x-0 top-1/2 h-[0.75em] -translate-y-1/2 animate-pulse rounded-[6px] bg-white/20 motion-reduce:animate-none" />
                </span>
              ) : (
                date
              )}
            </h1>
            <ArrowButton onClick={onNext} label={nextLabel} disabled={loading}>
              <ChevronRight className="h-4 w-4" />
            </ArrowButton>
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      </div>
    </Piece>
  );
}

/** The translucent action button on the green header ("Plan ahead"). */
export function ScreenHeaderAction({
  icon,
  children,
  onClick,
  disabled,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="group grid min-h-11 place-items-center rounded-[10px] outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className="inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-[10px] bg-white/15 px-3 text-body font-medium text-white group-hover:bg-white/25 lg:h-11 lg:rounded-[11px] lg:border lg:border-white/30 lg:bg-white/10 lg:px-5 lg:text-item lg:font-semibold">
        {icon && (
          <span aria-hidden className="shrink-0 [&>svg]:h-4 [&>svg]:w-4">
            {icon}
          </span>
        )}
        {children}
      </span>
    </button>
  );
}

/* ----------------------------------------------------------------- Detail */

export interface ScreenHeaderDetailProps {
  onBack: () => void;
  /** Accessible name of the back button: "Back". */
  backLabel: string;
  /** A 40px avatar, for example `<Avatar size="lg" ... />`. */
  avatar?: ReactNode;
  /** The name: Bold about 20px, white. The page's h1. */
  title: string;
  /** Small line under the name, white at 75%. */
  subtitle?: ReactNode;
  /** Default: no overlap (the first card starts below the header, hm-33). */
  overlap?: boolean;
}

export function ScreenHeaderDetail({
  onBack,
  backLabel,
  avatar,
  title,
  subtitle,
  overlap = false,
}: ScreenHeaderDetailProps) {
  useClaim({ title: true, tabs: false, overlap });
  return (
    <Piece order={1}>
      <div className="mt-4 flex items-center gap-3 lg:mt-0">
        <button
          type="button"
          onClick={onBack}
          aria-label={backLabel}
          className="group -mx-1 grid h-11 w-11 shrink-0 place-items-center rounded-button outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <span
            aria-hidden
            className="grid h-9 w-9 place-items-center rounded-[10px] bg-white/15 text-white transition-transform duration-small ease-spring group-hover:bg-white/25 group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100"
          >
            <ArrowLeft className="h-4 w-4" />
          </span>
        </button>
        {avatar && <span className="shrink-0">{avatar}</span>}
        <div className="min-w-0">
          <h1 className="truncate text-[1.25rem] font-bold leading-[1.1] lg:text-[1.5rem] tracking-[-0.02em] text-white">
            {title}
          </h1>
          {subtitle && <p className="truncate text-small text-white/75">{subtitle}</p>}
        </div>
      </div>
    </Piece>
  );
}
