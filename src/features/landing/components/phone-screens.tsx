import type { ReactNode } from "react";

import { useT } from "@/lib/i18n/locale-context";
import { shownTime } from "@/lib/time";
import { cn } from "@/lib/utils";

import type { Swap } from "../use-phone-swap";
import { FadeSwap } from "./fade-swap";
import { Icon, type IconName, Mark, Marked } from "./landing-ui";

/*
 * The phones on the landing page: pictures of the app, drawn in markup so they
 * stay sharp and follow the reader's language. Nothing in them can be pressed.
 * People's names are the same in every language.
 */

const COOK = "Nena";
const BROWN_BOLD = "font-bold text-ln-brown";

/** The phone's body. It stays; the screen in it fades to the next one. */
function Phone<T extends string>({
  label,
  swap,
  children,
}: {
  label: string;
  swap: Swap<T>;
  children: (screen: T) => ReactNode;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className="relative z-2 h-[660px] w-full max-w-[320px] rounded-[50px] bg-ln-phone p-[11px] text-ln-ink shadow-[0_50px_90px_-40px_rgb(20_30_24/.75)] lg:w-[320px]"
    >
      <div
        aria-hidden="true"
        className="relative size-full overflow-hidden rounded-[40px] bg-ln-page"
      >
        <FadeSwap swap={swap} layer="absolute inset-0">
          {children}
        </FadeSwap>
      </div>
    </div>
  );
}

/** One screen: header, what is on it, and the bottom bar. Solid, so it covers the one it replaces. */
function Screen({
  role,
  initials,
  header,
  nav,
  children,
}: {
  role: string;
  initials: string;
  header: ReactNode;
  nav: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div className="flex size-full flex-col bg-ln-page">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-col gap-3 rounded-b-[26px] bg-ln-green px-4 pt-[34px] pb-[18px] text-white">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 rounded-[12px] bg-white/12 py-1.5 pr-2.5 pl-1.5">
              <Mark className="size-7" />
              <span className="flex flex-col leading-[1.1]">
                <span className="text-[11px] font-bold">{t("landing.app.household")}</span>
                <span className="text-[9px] opacity-75">{role}</span>
              </span>
            </span>
            <span className="flex size-[30px] items-center justify-center rounded-full bg-ln-cream text-[10px] font-extrabold text-ln-green">
              {initials}
            </span>
          </div>
          {header}
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden p-3 *:shrink-0">
          {children}
        </div>
      </div>
      <div className="flex justify-around border-t border-ln-line bg-white px-2.5 pt-2 pb-4">
        {nav}
      </div>
    </div>
  );
}

function NavItem({ icon, label, active }: { icon: IconName; label: string; active: boolean }) {
  return (
    <span
      className={cn(
        "flex flex-col items-center gap-1 text-[9px]",
        active ? "font-extrabold text-ln-ink" : "font-medium text-ln-faint",
      )}
    >
      <span
        className={cn(
          "flex h-6 w-10 items-center justify-center rounded-[12px]",
          active && "bg-[#dce7de] text-ln-green",
        )}
      >
        <Icon name={icon} size={16} />
      </span>
      {label}
    </span>
  );
}

function ManagerNav({ active }: { active: "today" | "schedule" | "pantry" | "people" }) {
  const t = useT();
  return (
    <>
      <NavItem icon="navToday" label={t("landing.app.today")} active={active === "today"} />
      <NavItem
        icon="navSchedule"
        label={t("landing.app.schedule")}
        active={active === "schedule"}
      />
      <NavItem icon="navPantry" label={t("landing.app.pantry")} active={active === "pantry"} />
      <NavItem icon="navPeople" label={t("landing.app.people")} active={active === "people"} />
    </>
  );
}

function MemberNav({ active }: { active: "today" | "week" }) {
  const t = useT();
  return (
    <>
      <NavItem icon="navTodayMember" label={t("landing.app.today")} active={active === "today"} />
      <NavItem icon="navSchedule" label={t("landing.app.myWeek")} active={active === "week"} />
      <NavItem icon="navPantry" label={t("landing.app.pantry")} active={false} />
      <NavItem icon="navRecord" label={t("landing.app.myRecord")} active={false} />
    </>
  );
}

function Segments({ labels, active = 0 }: { labels: string[]; active?: number }) {
  return (
    <div className="flex rounded-[10px] bg-ln-tabs p-[3px] text-[10px] font-bold">
      {labels.map((label, i) => (
        <span
          key={label}
          className={cn(
            "min-w-0 flex-1 truncate rounded-[8px] p-1.5 text-center",
            i === active ? "bg-white" : "text-ln-muted",
          )}
        >
          {label}
        </span>
      ))}
    </div>
  );
}

function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("flex flex-col rounded-[14px] bg-white", className)}>{children}</div>;
}

function Initial({ letter, className }: { letter: string; className: string }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-extrabold",
        className,
      )}
    >
      {letter}
    </span>
  );
}

function Tag({
  className = "bg-ln-cream text-ln-brown",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("shrink-0 rounded-[6px] px-1.5 py-[3px] text-[8px] font-bold", className)}>
      {children}
    </span>
  );
}

function Time({ at }: { at: string }) {
  return <span className="w-13 shrink-0 whitespace-nowrap text-ln-muted">{shownTime(at)}</span>;
}

function Rule() {
  return <div className="h-px bg-ln-hair" />;
}

function SmallHeading({ text }: { text: string }) {
  return <span className="text-[9px] font-extrabold tracking-[.08em] text-ln-muted">{text}</span>;
}

function PersonProgress({
  name,
  job,
  count,
  bar,
}: {
  name: string;
  job: string;
  count: string;
  bar: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <Initial letter={name.charAt(0)} className="size-6 bg-ln-mint text-[10px] text-ln-green" />
      <span className="flex-1 text-[11px] font-extrabold">
        {name} · <span className="font-medium text-ln-muted">{job}</span>
      </span>
      <span className="text-[9px] font-bold">{count}</span>
      <span className="flex h-1 w-[30px] rounded-[2px] bg-[#e6e9e3]">
        <span className={cn("rounded-[2px] bg-ln-green", bar)} />
      </span>
    </div>
  );
}

function ManagerToday() {
  const t = useT();
  return (
    <Screen
      role={t("landing.app.mainManager")}
      initials="HR"
      nav={<ManagerNav active="today" />}
      header={
        <div className="mt-0.5 flex items-end justify-between">
          <span className="flex flex-col">
            <span className="text-[10px] opacity-75">{t("landing.app.today")}</span>
            <span className="text-[19px] font-extrabold">{t("landing.app.date")}</span>
          </span>
          <span className="rounded-[9px] bg-white px-2.5 py-1.5 text-[10px] font-bold text-ln-green">
            {t("landing.app.planAhead")}
          </span>
        </div>
      }
    >
      <Card className="gap-2.5 rounded-[16px] p-3">
        <div className="flex items-center gap-2.5">
          <svg width="44" height="44" viewBox="0 0 44 44" className="shrink-0">
            <circle cx="22" cy="22" r="18" fill="none" stroke="#E6E9E3" strokeWidth="5" />
            <circle
              cx="22"
              cy="22"
              r="18"
              fill="none"
              stroke="#3D5A45"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray="42.4 113.1"
              transform="rotate(-90 22 22)"
            />
            <text x="22" y="26" textAnchor="middle" fontSize="11" fontWeight="800" fill="#22302A">
              {"3/8"}
            </text>
          </svg>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-[12px] font-extrabold">{t("landing.app.doneCount")}</span>
            <span className="text-[10px] text-ln-muted">{t("landing.app.doneDetail")}</span>
          </span>
          <span className="shrink-0 rounded-[8px] border border-ln-field px-2 py-[5px] text-[9px] font-bold">
            {t("landing.app.endDay")}
          </span>
        </div>
        <div className="flex flex-col rounded-[10px] bg-ln-cream px-2.5 py-2 text-ln-brown">
          <span className="text-[10px] font-extrabold">{t("landing.app.needsYou")}</span>
          <span className="text-[9px]">{t("landing.app.onHold")}</span>
        </div>
      </Card>
      <Card className="gap-2 rounded-[16px] p-3">
        <span className="flex items-center gap-1.5 text-[11px] font-extrabold">
          <Icon name="bolt" size={12} stroke={2.4} className="text-ln-apricot" />
          {t("landing.app.quickRequest")}
        </span>
        <div className="flex flex-wrap gap-[5px] text-[9px] font-semibold *:rounded-[8px] *:px-2 *:py-[5px]">
          <span className="bg-ln-grey">{t("landing.app.moreRice")}</span>
          <span className="bg-ln-grey">{t("landing.app.water")}</span>
          <span className="bg-ln-grey">{t("landing.app.kitchen")}</span>
          <span className="bg-ln-green text-white">{t("landing.app.door")}</span>
        </div>
      </Card>
      <Card className="gap-[9px] rounded-[16px] p-3 text-[10px]">
        <PersonProgress name="Lorna" job={t("landing.app.yaya")} count="1/4" bar="w-1/4" />
        <div className="flex items-center gap-2">
          <Time at="9:00 AM" />
          <span className="flex-1 font-semibold">{t("landing.app.laundry")}</span>
          <Tag>{t("landing.app.inProgress")}</Tag>
        </div>
        <div className="flex items-center gap-2">
          <Time at="11:00 AM" />
          <span className="flex-1 font-semibold">{t("landing.app.waterPlants")}</span>
        </div>
        <Rule />
        <PersonProgress name="Ben" job={t("landing.app.driver")} count="2/4" bar="w-1/2" />
        <div className="flex items-center gap-2">
          <Time at="3:30 PM" />
          <span className="flex-1 font-semibold">{t("landing.app.schoolPickUp")}</span>
          <span className="text-[8px] font-bold text-ln-muted">{t("landing.app.next")}</span>
        </div>
        <Rule />
        <div className="flex items-center gap-2">
          <Initial letter="N" className="size-6 bg-ln-grey text-[10px] text-ln-muted" />
          <span className="flex-1 text-[11px] font-extrabold">
            {COOK} · <span className="font-medium text-ln-muted">{t("landing.app.cook")}</span>
          </span>
          <Tag className="bg-ln-grey text-ln-body">{t("landing.app.restDay")}</Tag>
        </div>
      </Card>
    </Screen>
  );
}

function MemberToday() {
  const t = useT();
  const steps = [
    t("landing.app.step1"),
    t("landing.app.step2"),
    t("landing.app.step3"),
    t("landing.app.step4"),
  ];
  return (
    <Screen
      role={t("landing.app.memberRole")}
      initials="CA"
      nav={<MemberNav active="today" />}
      header={
        <>
          <span className="text-[19px] font-extrabold">{t("landing.app.greeting")}</span>
          <div className="flex gap-1.5 text-[9px] font-semibold *:rounded-[8px] *:bg-white/14 *:px-2 *:py-[5px]">
            <span>{t("landing.app.shiftHours")}</span>
            <span>{t("landing.app.restDaySunday")}</span>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-[10px] bg-white/10 px-2.5 py-2">
            <span className="flex flex-col">
              <span className="text-[10px] font-bold">{t("landing.app.available")}</span>
              <span className="text-[8px] opacity-80">{t("landing.app.availableBody")}</span>
            </span>
            <span className="flex h-[17px] w-[30px] shrink-0 justify-end rounded-[9px] bg-ln-apricot p-0.5">
              <span className="size-[13px] rounded-full bg-white" />
            </span>
          </div>
        </>
      }
    >
      <Segments labels={[t("landing.app.focus"), t("landing.app.list"), t("landing.app.hours")]} />
      <Card className="gap-2.5 rounded-[16px] p-3 text-[10px]">
        <span className="text-[9px] font-bold tracking-[.06em] text-ln-muted">
          {t("landing.app.now")}
        </span>
        <span className="text-[15px] font-extrabold">{t("landing.app.laundry")}</span>
        <span className="rounded-[8px] bg-ln-cream px-2 py-1.5 text-ln-brown">
          {t("landing.app.fromManager")}
        </span>
        <div className="flex flex-col gap-[7px]">
          {steps.map((step, i) => (
            <span key={step} className="flex items-center gap-2">
              {i === 0 ? (
                <span className="flex size-3.5 shrink-0 items-center justify-center rounded-[4px] bg-ln-green text-white">
                  <Icon name="check" size={10} stroke={3} />
                </span>
              ) : (
                <span className="size-3.5 shrink-0 rounded-[4px] border-[1.5px] border-ln-box" />
              )}
              <span className={i === 0 ? "text-ln-muted line-through" : undefined}>{step}</span>
            </span>
          ))}
        </div>
        <span className="rounded-[9px] bg-ln-green p-2 text-center font-bold text-white">
          {t("landing.app.markDone")}
        </span>
      </Card>
      <Card className="gap-2 rounded-[16px] p-3 text-[10px]">
        <span className="text-[9px] font-bold tracking-[.06em] text-ln-muted">
          {t("landing.app.laterToday")}
        </span>
        <span className="flex gap-2">
          <Time at="2:00 PM" />
          <span className="font-semibold">{t("landing.app.foldClothes")}</span>
        </span>
        <span className="flex items-center gap-2">
          <Time at="3:00 PM" />
          <span className="flex-1 font-semibold">{t("landing.app.packBag")}</span>
          <Tag>{t("landing.app.eventPrep")}</Tag>
        </span>
      </Card>
    </Screen>
  );
}

export type Side = "manager" | "member";

/** The phone at the top of the page: the manager's day, or a member's. */
export function TodayPhone({ swap }: { swap: Swap<Side> }) {
  const t = useT();
  return (
    <Phone label={t(`landing.app.${swap.shown}Screen`)} swap={swap}>
      {(side) => (side === "manager" ? <ManagerToday /> : <MemberToday />)}
    </Phone>
  );
}

function ScheduleScreen() {
  const t = useT();
  const row = "flex items-center gap-2";
  const card = "gap-2 px-3 py-2.5 text-[10px]";
  const day = "text-[11px] font-extrabold";
  return (
    <>
      <Segments
        labels={[
          t("landing.app.week"),
          t("landing.app.members"),
          t("landing.app.list"),
          t("landing.app.month"),
        ]}
      />
      <Card className={card}>
        <span className={cn(day, "flex items-center gap-1.5")}>
          {t("landing.app.tue17")}
          <span className="rounded-[5px] bg-ln-green px-1.5 py-0.5 text-[8px] text-white">
            {t("landing.app.today")}
          </span>
        </span>
        <span className={row}>
          <Time at="7:00 AM" />
          <span className="flex-1 font-semibold">{t("landing.app.sweepMop")}</span>
          <Initial letter="L" className="size-[18px] bg-ln-mint text-[8px]" />
        </span>
        <span className={row}>
          <Time at="10:00 AM" />
          <span className="flex-1 font-semibold">{t("landing.app.marketRun")}</span>
          <Initial letter="M" className="size-[18px] bg-ln-cream text-[8px]" />
        </span>
        <span className={cn(row, "-mx-1.5 rounded-[8px] bg-[#fbf3ea] p-1.5")}>
          <Time at="3:00 PM" />
          <span className="flex flex-1 flex-col">
            <span className="font-bold">{t("landing.app.pedia")}</span>
            <span className="text-[8px] text-ln-brown">{t("landing.app.pediaPrep")}</span>
          </span>
          <Tag>{t("landing.app.event")}</Tag>
        </span>
      </Card>
      <Card className={card}>
        <span className={day}>{t("landing.app.wed18")}</span>
        <span className={row}>
          <Time at="7:00 AM" />
          <span className="flex-1 font-semibold">{t("landing.app.sweepMop")}</span>
          <Initial letter="L" className="size-[18px] bg-ln-mint text-[8px]" />
        </span>
        <span className={row}>
          <Time at="2:00 PM" />
          <span className="flex-1 font-semibold">{t("landing.app.fixFaucet")}</span>
          <span className="shrink-0 rounded-[5px] border border-dashed border-ln-box px-[5px] py-0.5 text-[8px] text-ln-muted">
            {t("landing.app.unassigned")}
          </span>
        </span>
      </Card>
      <Card className={cn(card, "flex-row justify-between")}>
        <span className={day}>{t("landing.app.thu19")}</span>
        <span className="text-ln-muted">{t("landing.app.nothingPlanned")}</span>
      </Card>
      <Card className={cn(card, "flex-row items-center")}>
        <span className={cn(day, "w-11")}>{t("landing.app.fri20")}</span>
        <Time at="9:00 AM" />
        <span className="flex-1 font-semibold">{t("landing.app.changeBedsheets")}</span>
      </Card>
      <Card className={cn(card, "flex-row items-center justify-between")}>
        <span className={day}>{t("landing.app.sun22")}</span>
        <Tag className="bg-ln-grey text-ln-ink">{t("landing.app.lourdesOff")}</Tag>
      </Card>
    </>
  );
}

/** Two-line rows with a hairline between them. */
function Rows({ rows }: { rows: [title: string, detail: string][] }) {
  return (
    <Card className="divide-y divide-ln-hair px-3 py-1 text-[11px]">
      {rows.map(([title, detail]) => (
        <span key={title} className="flex flex-col py-2">
          <span className="font-bold">{title}</span>
          <span className="text-[9px] text-ln-muted">{detail}</span>
        </span>
      ))}
    </Card>
  );
}

function RoutinesScreen() {
  const t = useT();
  return (
    <>
      <span className="text-[10px] leading-[1.5] text-ln-body">
        {t("landing.app.routinesIntro")}
      </span>
      <SmallHeading text={t("landing.app.daily")} />
      <Rows
        rows={[
          [t("landing.app.sweepMop"), t("landing.app.everyDay7")],
          [t("landing.app.cookDinner"), t("landing.app.everyDay5")],
          [t("landing.app.schoolDropOff"), t("landing.app.weekdays630")],
        ]}
      />
      <SmallHeading text={t("landing.app.weekly")} />
      <Rows
        rows={[
          [t("landing.app.changeBedsheets"), t("landing.app.fridays9")],
          [t("landing.app.washCar"), t("landing.app.saturdays8")],
        ]}
      />
      <span className="rounded-[10px] bg-ln-green p-[9px] text-center text-[10px] font-bold text-white">
        {t("landing.app.newRoutine")}
      </span>
    </>
  );
}

function ShiftCard({
  name,
  job,
  hours,
  workDays,
  tint,
}: {
  name: string;
  job: string;
  hours: string;
  workDays: number;
  tint: string;
}) {
  const t = useT();
  const days = [
    t("landing.app.mon"),
    t("landing.app.tue"),
    t("landing.app.wed"),
    t("landing.app.thu"),
    t("landing.app.fri"),
    t("landing.app.sat"),
    t("landing.app.sun"),
  ];
  return (
    <Card className="gap-2.5 p-3">
      <span className="flex items-center gap-2">
        <Initial letter={name.charAt(0)} className={cn("size-[26px] text-[10px]", tint)} />
        <span className="flex flex-1 flex-col">
          <span className="text-[11px] font-extrabold">{name}</span>
          <span className="text-[9px] text-ln-muted">{job}</span>
        </span>
        <span className="text-[10px] font-bold">{hours}</span>
      </span>
      <div className="flex gap-1">
        {days.map((day, i) => (
          <span
            key={i}
            className={cn(
              "flex-1 rounded-[7px] py-1.5 text-center text-[9px] font-bold",
              i < workDays ? "bg-ln-green text-white" : "bg-ln-cream text-ln-brown",
            )}
          >
            {day}
          </span>
        ))}
      </div>
    </Card>
  );
}

function ShiftsScreen() {
  const t = useT();
  return (
    <>
      <span className="text-[10px] leading-[1.5] text-ln-body">{t("landing.app.shiftsIntro")}</span>
      <ShiftCard
        name="Lourdes"
        job={t("landing.app.yayaStayOut")}
        hours={t("landing.app.shiftHours")}
        workDays={6}
        tint="bg-ln-mint"
      />
      <ShiftCard
        name="Mang Rudy"
        job={t("landing.app.driverStayOut")}
        hours={t("landing.app.rudyHours")}
        workDays={5}
        tint="bg-ln-cream"
      />
      <div className="flex gap-3.5 px-1 text-[9px] text-ln-body">
        <span className="flex items-center gap-[5px]">
          <span className="size-2.5 rounded-[3px] bg-ln-green" />
          {t("landing.app.working")}
        </span>
        <span className="flex items-center gap-[5px]">
          <span className="size-2.5 rounded-[3px] bg-ln-cream" />
          {t("landing.app.restDay")}
        </span>
      </div>
    </>
  );
}

function GroceryRow({
  name,
  note,
  qty,
  low = false,
  bought = false,
}: {
  name: string;
  note: string;
  qty: string;
  low?: boolean;
  bought?: boolean;
}) {
  return (
    <span className="flex items-center gap-2.5 py-[9px]">
      <span
        className={cn(
          "size-3.5 shrink-0 rounded-[4px]",
          bought ? "bg-ln-green" : "border-[1.5px] border-ln-box",
        )}
      />
      <span className="flex flex-1 flex-col">
        <span className={cn("font-bold", bought && "text-ln-muted line-through")}>{name}</span>
        <span className={cn("text-[8px]", low ? "font-bold text-ln-rust-ink" : "text-ln-muted")}>
          {note}
        </span>
      </span>
      <span className={cn("font-bold", bought && "text-ln-muted")}>{qty}</span>
    </span>
  );
}

function PantryScreen() {
  const t = useT();
  const low = t("landing.app.runningLow");
  return (
    <>
      <Segments labels={[t("landing.app.pantry"), t("landing.app.groceryList")]} active={1} />
      <div className="rounded-[10px] bg-ln-cream px-2.5 py-2 text-[10px] text-ln-brown">
        <Marked text={t("landing.app.addedForYou")} bold={BROWN_BOLD} />
      </div>
      <Card className="divide-y divide-ln-hair px-3 py-1 text-[11px]">
        <GroceryRow name={t("landing.app.eggs")} note={low} qty={t("landing.app.tray")} low />
        <GroceryRow name={t("landing.app.rice")} note={low} qty={t("landing.app.kg5")} low />
        <GroceryRow
          name={t("landing.app.pechay")}
          note={t("landing.app.addedByLourdes")}
          qty={t("landing.app.bundles")}
        />
        <GroceryRow
          name={t("landing.app.garlic")}
          note={t("landing.app.addedByYou")}
          qty={t("landing.app.quarterKg")}
          bought
        />
        <GroceryRow
          name={t("landing.app.toothpaste")}
          note={t("landing.app.repeats2Weeks")}
          qty={t("landing.app.piece")}
        />
      </Card>
      <div className="flex gap-1.5 text-center text-[10px] font-bold *:flex-1 *:rounded-[10px] *:p-[9px]">
        <span className="bg-ln-green text-white">{t("landing.app.startShopping")}</span>
        <span className="bg-white">{t("landing.app.addNew")}</span>
      </div>
    </>
  );
}

function StationRow({
  name,
  note,
  dot,
  pending = false,
}: {
  name: string;
  note: string;
  dot: string;
  pending?: boolean;
}) {
  return (
    <span className="flex items-center gap-2.5 py-2">
      <span className={cn("size-2.5 rounded-full", dot)} />
      <span className="flex-1 font-bold">{name}</span>
      <span className={cn("text-[9px]", pending ? "font-bold text-ln-rust-ink" : "text-ln-muted")}>
        {note}
      </span>
    </span>
  );
}

function PeopleScreen() {
  const t = useT();
  return (
    <>
      <SmallHeading text={t("landing.app.stations")} />
      <Card className="divide-y divide-ln-hair px-3 py-1 text-[11px]">
        <StationRow
          name={t("landing.app.yaya")}
          note={t("landing.app.members2")}
          dot="bg-[#5e8a68]"
        />
        <StationRow
          name={t("landing.app.driver")}
          note={t("landing.app.member1")}
          dot="bg-ln-apricot"
        />
        <StationRow
          name={t("landing.app.cook")}
          note={t("landing.app.invitePending")}
          dot="bg-[#c76a6a]"
          pending
        />
        <StationRow
          name={t("landing.app.laundry")}
          note={t("landing.app.assignMember")}
          dot="bg-[#6f86b0]"
        />
      </Card>
      <SmallHeading text={t("landing.app.places")} />
      <Rows
        rows={[
          [t("landing.app.household"), t("landing.app.yourHouse")],
          ["St. Luke's BGC", "Taguig"],
          [t("landing.app.school"), "Quezon City"],
        ]}
      />
      <div className="flex items-center justify-between rounded-[12px] bg-ln-cream p-2.5 text-[10px] text-ln-brown">
        <span>
          <Marked text={t("landing.app.inviteCode")} bold={BROWN_BOLD} />
        </span>
        <span className="font-bold">{t("landing.app.copy")}</span>
      </div>
    </>
  );
}

function MyWeekScreen() {
  const t = useT();
  return (
    <>
      <Segments labels={[t("landing.app.week"), t("landing.app.month")]} />
      <Card className="gap-[9px] p-3 text-[10px]">
        <span className="flex items-center justify-between">
          <span className="text-[12px] font-extrabold">{t("landing.app.wednesday")}</span>
          <span className="text-[9px] text-ln-muted">{t("landing.app.tasks3")}</span>
        </span>
        <span className="text-[9px] text-ln-muted">{t("landing.app.shiftLine")}</span>
        <span className="flex gap-2">
          <Time at="7:00 AM" />
          <span className="flex flex-col">
            <span className="font-bold">{t("landing.app.sweepAndMop")}</span>
            <span className="text-[8px] text-ln-muted">{t("landing.app.everyDay")}</span>
          </span>
        </span>
        <span className="flex gap-2">
          <Time at="9:00 AM" />
          <span className="flex flex-col">
            <span className="font-bold">{t("landing.app.laundry")}</span>
            <span className="text-[8px] text-ln-muted">{t("landing.app.steps4")}</span>
          </span>
        </span>
        <span className="flex items-center gap-2">
          <Time at="3:00 PM" />
          <span className="flex flex-1 flex-col">
            <span className="font-bold">{t("landing.app.packBag")}</span>
            <span className="text-[8px] text-ln-muted">{t("landing.app.forPedia")}</span>
          </span>
          <Tag>{t("landing.app.eventPrep")}</Tag>
        </span>
      </Card>
      <Card className="gap-2 p-3 text-[10px]">
        <span className="flex flex-col">
          <span className="text-[11px] font-extrabold">{t("landing.app.privateNotes")}</span>
          <span className="text-[8px] text-ln-muted">{t("landing.app.onlyYou")}</span>
        </span>
        <span className="flex flex-col rounded-[8px] bg-ln-page px-2 py-[7px]">
          <span className="text-[8px] text-ln-muted">{t("landing.app.note1Date")}</span>
          <span>{t("landing.app.note1")}</span>
        </span>
        <span className="flex flex-col rounded-[8px] bg-ln-page px-2 py-[7px]">
          <span className="text-[8px] text-ln-muted">{t("landing.app.note2Date")}</span>
          <span>{t("landing.app.note2")}</span>
        </span>
      </Card>
    </>
  );
}

export type FeatureScreen = "schedule" | "routines" | "shifts" | "pantry" | "people" | "member";

const SCREENS: Record<FeatureScreen, () => ReactNode> = {
  schedule: ScheduleScreen,
  routines: RoutinesScreen,
  shifts: ShiftsScreen,
  pantry: PantryScreen,
  people: PeopleScreen,
  member: MyWeekScreen,
};

function FeatureView({ screen }: { screen: FeatureScreen }) {
  const t = useT();
  const member = screen === "member";
  const Content = SCREENS[screen];
  return (
    <Screen
      role={member ? t("landing.app.memberRole") : t("landing.app.mainManager")}
      initials={member ? "CA" : "HR"}
      nav={
        member ? (
          <MemberNav active="week" />
        ) : (
          <ManagerNav active={screen === "pantry" || screen === "people" ? screen : "schedule"} />
        )
      }
      header={
        <span className="text-[20px] font-extrabold">
          {t(`landing.app.${member ? "myWeek" : screen}`)}
        </span>
      }
    >
      <Content />
    </Screen>
  );
}

/** The phone beside the feature list: the picked feature's screen. */
export function FeaturePhone({ swap }: { swap: Swap<FeatureScreen> }) {
  const t = useT();
  const title = t(`landing.app.${swap.shown === "member" ? "myWeek" : swap.shown}`);
  return (
    <Phone label={t("landing.app.featureScreen", { screen: title })} swap={swap}>
      {(screen) => <FeatureView screen={screen} />}
    </Phone>
  );
}
