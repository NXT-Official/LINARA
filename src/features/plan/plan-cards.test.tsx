// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { tFor } from "@/lib/i18n/instance";
import { LocaleProvider } from "@/lib/i18n/locale-context";
import { writeLocale } from "@/lib/i18n/locale-cookie";
import { LOCALES, type Locale } from "@/lib/i18n/locales";

import { PlanCards } from "./components/plan-cards";
import { planLines } from "./plan-lines";
import { CATALOG, SAMPLE_SUBSCRIPTION, setCatalog } from "./plan.sample";
import type { MySubscription } from "./plan.types";

afterEach(() => {
  cleanup();
  setCatalog(null);
  document.cookie = "linara_locale=; Max-Age=0; Path=/";
});

const onFree: MySubscription = { ...SAMPLE_SUBSCRIPTION, planId: "free", periodEnd: null };

function show(
  over: Partial<{
    sub: MySubscription;
    canBuy: boolean;
    owner: boolean;
    confirming: boolean;
    onChoose: (id: string) => void;
    locale: Locale;
  }> = {},
) {
  const locale = over.locale ?? "en";
  writeLocale(locale);
  return render(
    <LocaleProvider initial={locale}>
      <PlanCards
        sub={over.sub ?? onFree}
        canBuy={over.canBuy ?? true}
        owner={over.owner ?? true}
        confirming={over.confirming ?? false}
        onChoose={over.onChoose ?? (() => {})}
      />
    </LocaleProvider>,
  );
}

/** The card of the plan called `name`, found by the name in its title line. */
const card = (name: string) =>
  within(
    screen
      .getAllByRole("listitem")
      .filter((li) => li.querySelector(":scope > div"))
      .find((li) => li.querySelector(":scope > div > div > p")?.textContent === name)!,
  );
/** The limit and addition lines inside a card. */
const lines = (name: string) =>
  card(name)
    .getAllByRole("listitem")
    .map((li) => li.textContent);

describe("the plans stack", () => {
  it("lists the three plans in order, as Free, Pro, Premium", () => {
    show();
    expect(CATALOG.map((p) => p.name)).toEqual(["Free", "Pro", "Premium"]);
    for (const n of ["Free", "Pro", "Premium"]) expect(card(n)).toBeTruthy();
    expect(screen.queryByText(/Normal/)).toBeNull();
  });

  it("reads each plan's limits and additions from its data", () => {
    show();
    expect(lines("Free")).toEqual([
      "1 household",
      "1 member",
      "No co-managers",
      "No photos on tasks",
    ]);
    // Pro lists only what differs from Free, and what it adds.
    expect(lines("Pro")).toEqual([
      "3 members",
      "1 co-manager",
      "5 photos on each task, kept 7 days",
      "+ Pantry and groceries",
    ]);
    expect(lines("Premium")).toEqual([
      "3 households",
      "12 members",
      "3 co-managers",
      "15 photos on each task, kept 30 days",
      "+ Teams and labels",
    ]);
  });

  it("follows the data when a limit changes", () => {
    setCatalog({
      plans: CATALOG.map((p) =>
        p.id === "normal" ? { ...p, limits: { ...p.limits, kasambahay: 5, households: 2 } } : p,
      ),
      addons: [],
    });
    show();
    expect(lines("Pro")).toEqual([
      "2 households",
      "5 members",
      "1 co-manager",
      "5 photos on each task, kept 7 days",
      "+ Pantry and groceries",
    ]);
  });

  it("a zero limit reads as No co-managers, never 0, in every language", () => {
    for (const { code } of LOCALES) {
      cleanup();
      show({ locale: code });
      const text = card("Free").getAllByRole("listitem")[2].textContent ?? "";
      const t = tFor(code);
      expect(text).toBe(t("plan.noneOfLimit", { what: t("plan.limitName.co_managers") }));
      expect(text).not.toMatch(/(^|[^0-9])0([^0-9]|$)/);
    }
  });

  it("an unlimited value reads as Unlimited, never null or 0, in every language", () => {
    // Sold before Premium had a limit; whoever has it keeps it.
    setCatalog({
      plans: CATALOG.map((p) =>
        p.id === "premium" ? { ...p, limits: { ...p.limits, kasambahay: null } } : p,
      ),
      addons: [],
    });
    for (const { code } of LOCALES) {
      cleanup();
      show({ locale: code });
      const text = card("Premium").getAllByRole("listitem")[1].textContent ?? "";
      const t = tFor(code);
      expect(text).toBe(t("plan.unlimitedLimit", { what: t("plan.limitName.kasambahay") }));
      expect(text).not.toMatch(/null|undefined|NaN|\b0\b/);
      if (code !== "en") expect(text).not.toMatch(/Unlimited/);
    }
  });

  it("shows no price where the data has none, and invents none", () => {
    setCatalog({
      plans: CATALOG.map((p) =>
        p.id === "normal" ? { ...p, prices: { monthly: null, annual: null, one_time: null } } : p,
      ),
      addons: [],
    });
    show();
    expect(card("Pro").queryByText(/₱/)).toBeNull();
    expect(card("Pro").queryByText("a month")).toBeNull();
    expect(card("Premium").getByText("₱349")).toBeTruthy();
    expect(card("Free").getByText("₱0")).toBeTruthy();
  });

  it("shows no paid price while payments are closed, keeping Free's price of zero", () => {
    show({ canBuy: false });
    expect(screen.queryByText("₱199")).toBeNull();
    expect(screen.queryByText("₱349")).toBeNull();
    expect(screen.getByText("₱0")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("marks only the current plan, with a tick and words", () => {
    show();
    const marked = screen
      .getAllByRole("listitem")
      .filter((li) => li.querySelector("[aria-current]"));
    // The outer list item holds the marked card; the inner ones are lines.
    expect(marked).toHaveLength(1);
    expect(card("Free").getByText("Current plan")).toBeTruthy();
    expect(card("Pro").queryByText("Current plan")).toBeNull();
    expect(card("Premium").queryByText("Current plan")).toBeNull();
  });

  it("offers one green action to move up, and none on the current or a lower plan", () => {
    const onChoose = vi.fn();
    show({ onChoose });
    expect(card("Free").queryByRole("button")).toBeNull();
    const pro = card("Pro").getByRole("button", { name: "Choose Pro" });
    fireEvent.click(pro);
    expect(onChoose).toHaveBeenCalledWith("normal");
    expect(card("Premium").getAllByRole("button")).toHaveLength(1);
    cleanup();
    // On Premium with a paid period running, lower plans can't be picked here.
    show({
      sub: {
        ...SAMPLE_SUBSCRIPTION,
        periodStart: new Date(Date.now() - 864e5).toISOString(),
        periodEnd: new Date(Date.now() + 29 * 864e5).toISOString(),
      },
      onChoose,
    });
    expect(screen.queryByRole("button")).toBeNull();
    expect(card("Pro").getByText("Lower than your plan: cancel first.")).toBeTruthy();
  });

  it("offers nothing to a co-manager, and disables the action while a payment is confirmed", () => {
    show({ owner: false });
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    show({ confirming: true });
    const buttons = screen.getAllByRole("button") as HTMLButtonElement[];
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) expect(b.disabled).toBe(true);
  });

  it("says once what every plan includes", () => {
    show();
    expect(screen.getAllByText("Every plan includes:")).toHaveLength(1);
    expect(screen.getAllByText(/tasks, quick requests and routines\./)).toHaveLength(1);
    expect(screen.queryByText(/shift/i)).toBeNull();
  });

  it("puts the accent word of the heading in its own span", () => {
    show();
    const h = screen.getByRole("heading", { name: "Plans for every home" });
    expect(within(h).getByText("home").className).toContain("text-accent-word");
  });

  it("lets each language choose its accent word", () => {
    for (const { code } of LOCALES) {
      cleanup();
      show({ locale: code });
      const h = screen.getByRole("heading", { level: 2 });
      const accent = h.querySelector(".text-accent-word");
      expect(accent?.textContent).toBe(tFor(code)("plan.plansHeadingAccent"));
      expect(h.textContent).not.toMatch(/\{word\}/);
    }
  });

  it("keeps very long and CJK plan names whole", () => {
    const long = `${"Premium ".repeat(12).trim()} 高级版プラン`;
    setCatalog({
      plans: CATALOG.map((p) => (p.id === "premium" ? { ...p, name: long } : p)),
      addons: [],
    });
    show();
    expect(screen.getByText(long)).toBeTruthy();
  });

  it("a one-plan catalog still renders without crashing", () => {
    setCatalog({ plans: [CATALOG[0]], addons: [] });
    show();
    expect(lines("Free")).toHaveLength(4);
  });

  it("no language file shows the old name Normal", () => {
    for (const { code } of LOCALES) {
      const raw = readFileSync(`src/locales/${code}/plan.json`, "utf8");
      expect(raw).not.toMatch(/Normal/);
    }
  });
});

describe("planLines", () => {
  const t = tFor("en");
  it("lists every limit for the first plan and none of its features", () => {
    expect(planLines(CATALOG, 0, t)).toEqual({
      limits: ["1 household", "1 member", "No co-managers", "No photos on tasks"],
      adds: [],
    });
  });
  it("says nothing about photos while the database's plans don't", () => {
    const old = CATALOG.map(({ photos: _photos, ...p }) => p);
    expect(planLines(old, 0, t).limits).toEqual(["1 household", "1 member", "No co-managers"]);
    expect(planLines(old, 2, t).limits).toEqual(["3 households", "12 members", "3 co-managers"]);
  });
  it("returns nothing for an index outside the catalog", () => {
    expect(planLines(CATALOG, 9, t)).toEqual({ limits: [], adds: [] });
  });
});
