// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { translate } from "@/lib/i18n/instance";
import { LOCALES } from "@/lib/i18n/locales";
import { mockMatchMedia } from "@/test/match-media";

import { ADDONS, CATALOG } from "@/features/plan/plan.sample";
import { Marked } from "./components/landing-ui";
import { LandingPage } from "./components/landing-page";
import { ADDON_PRICES, PLACEHOLDERS, PRICES } from "./landing.constants";
import { contactErrors, contactMailto, peso, yearlyDeal } from "./landing.logic";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
    ...rest
  }: {
    to: string;
    search?: Record<string, string>;
    children: ReactNode;
  }) => (
    <a href={search ? `${to}?${new URLSearchParams(search)}` : to} {...rest}>
      {children}
    </a>
  ),
}));

// Outside a page there is no cookie to read; times follow it, text follows the provider.
const cookie = vi.hoisted(() => ({ locale: "en" }));
vi.mock("@/lib/i18n/locale-cookie", async (original) => ({
  ...(await original<typeof import("@/lib/i18n/locale-cookie")>()),
  readLocale: () => cookie.locale,
}));

const EMAIL = "hi@example.com";
const unconfirmed = { ...PLACEHOLDERS };

const realLocation = window.location;
const assign = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  mockMatchMedia(false);
  assign.mockReset();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...realLocation, assign },
  });
});

afterEach(() => {
  cleanup();
  Object.assign(PLACEHOLDERS, unconfirmed);
  cookie.locale = "en";
  vi.useRealTimers();
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
});

const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const section = (id: string) => document.getElementById(id) as HTMLElement;

describe("HR is hidden", () => {
  it("offers no pay, leave or work record anywhere on the page", () => {
    const { container } = render(<LandingPage />);
    expect(container.textContent).not.toMatch(
      /rest days?|off today|day off|Lourdes off|payslip|payroll|wage|payday|leave request|on leave|rest owed|after-hours|work record|my record|my pay/i,
    );
  });
});

describe("hours and shifts are hidden", () => {
  it("says nothing about shifts or hours of work on the page, in any feature", () => {
    const { container } = render(<LandingPage />);
    expect(container.textContent).toContain("Routines");
    const none = /shifts?\b|work hours|off-hours|on duty|off duty/i;
    expect(container.textContent).not.toMatch(none);
    const list = screen.getByRole("group", { name: translate("en", "landing.feat.listLabel") });
    for (const tab of within(list).getAllByRole("button")) {
      fireEvent.click(tab);
      expect(container.textContent, tab.textContent!).not.toMatch(none);
    }
  });
});

describe("links", () => {
  it("every #link on the page has somewhere to land", () => {
    const { container } = render(<LandingPage />);
    press("Open menu");
    const targets = [...container.querySelectorAll('a[href^="#"]')].map((a) =>
      a.getAttribute("href")!.slice(1),
    );
    expect(targets.length).toBeGreaterThan(10);
    expect(targets.filter((id) => !document.getElementById(id))).toEqual([]);
  });

  it("has no dead links, and no two parts share an id", () => {
    const { container } = render(<LandingPage />);
    for (const a of container.querySelectorAll("a"))
      expect(a.getAttribute("href")).toMatch(/^(#\w+|\/\w+.*|mailto:.+)$/);
    const ids = [...container.querySelectorAll("[id]")].map((e) => e.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it("sends each plan to household sign-up, and log in to /login", () => {
    render(<LandingPage />);
    const pricing = within(section("pricing"));
    for (const name of ["Try it free", "Try Pro free", "Get Premium"])
      expect(pricing.getByRole("link", { name }).getAttribute("href")).toBe(
        "/signup?step=household",
      );
    expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe("/login");
  });
});

describe("the phone menu", () => {
  it("opens, closes on Escape and gives the focus back", () => {
    render(<LandingPage />);
    const button = screen.getByRole("button", { name: "Open menu" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("landing-menu")).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.getElementById("landing-menu")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("closes when a section is picked", () => {
    render(<LandingPage />);
    press("Open menu");
    const menu = within(document.getElementById("landing-menu")!);
    fireEvent.click(menu.getByRole("link", { name: "Pricing" }));
    expect(document.getElementById("landing-menu")).toBeNull();
  });
});

describe("the hero", () => {
  it("shows one message after another and starts over after the twentieth", () => {
    render(<LandingPage />);
    const bubble = () => screen.getByTestId("asking-bubble").textContent;
    const first = bubble();
    const seen = new Set([first]);
    for (let i = 1; i < 20; i++) {
      pass(2600);
      seen.add(bubble());
    }
    expect(seen.size).toBe(20);
    pass(2600);
    expect(bubble()).toBe(first);
  });

  it("switches the phone between the manager's and the member's day", () => {
    render(<LandingPage />);
    const hero = within(section("top"));
    expect(hero.getByText("Quick request sent")).toBeTruthy();
    press("For your members");
    expect(hero.queryByText("Quick request sent")).toBeNull();
    expect(
      screen.getByRole("button", { name: "For your members" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "For you, the manager" }).getAttribute("aria-pressed"),
    ).toBe("false");
  });
});

describe("other companies' logos", () => {
  it("Google Play's is in its four colours, in every store button", () => {
    render(<LandingPage />);
    const buttons = screen.getAllByRole("link", { name: /Google Play/ });
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      const fills = [...button.querySelectorAll("path")].map((p) => p.getAttribute("fill"));
      expect(fills.sort()).toEqual(["#34a853", "#4285f4", "#ea4335", "#fbbc04"]);
    }
  });

  it("the social ones are solid shapes, each its own, not line drawings", () => {
    const { container } = render(<LandingPage />);
    const logos = [...container.querySelectorAll("[data-social] svg")];
    expect(logos).toHaveLength(4);
    for (const logo of logos) {
      expect(logo.getAttribute("fill")).toBe("currentColor");
      expect(logo.getAttribute("stroke")).toBeNull();
    }
    expect(new Set(logos.map((l) => l.querySelector("path")!.getAttribute("d"))).size).toBe(4);
  });
});

describe("motion", () => {
  it("stands still when the visitor asked for less motion, but still answers a tap", () => {
    mockMatchMedia(true);
    render(<LandingPage />);
    const bubble = screen.getByTestId("asking-bubble").textContent;
    const card = screen.getByTestId("walk-card").textContent;
    pass(60_000);
    expect(screen.getByTestId("asking-bubble").textContent).toBe(bubble);
    expect(screen.getByTestId("walk-card").textContent).toBe(card);
    press(/Lorna hits a snag/);
    expect(screen.getByTestId("walk-card").textContent).not.toBe(card);
  });

  it("mixes ways to arrive, and no section comes in all one way", () => {
    render(<LandingPage />);
    const kinds = (el: ParentNode) =>
      new Set([...el.querySelectorAll<HTMLElement>("[data-slide]")].map((p) => p.dataset.slide));
    expect([...kinds(document)].sort()).toEqual([
      "",
      "fade",
      "grow",
      "left",
      "plain",
      "right",
      "up",
    ]);
    for (const section of document.querySelectorAll("main > section"))
      if (section.querySelectorAll("[data-slide]").length > 1)
        expect(kinds(section).size).toBeGreaterThan(1);
  });

  it("uncovers the footer as one piece: nothing inside it moves by itself", () => {
    render(<LandingPage />);
    const footer = document.querySelector("footer")!;
    expect(footer.className).toContain("ln-uncover");
    expect(footer.children).toHaveLength(1);
    expect(footer.dataset.slide).toBe("plain");
    expect(footer.querySelector("[data-slide]")).toBeNull();
  });

  it("leaves no timer running after the page is left", () => {
    const { unmount } = render(<LandingPage />);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the walkthrough", () => {
  const pressed = () =>
    within(section("how"))
      .getAllByRole("button")
      .findIndex((b) => b.getAttribute("aria-pressed") === "true");

  it("plays by itself, round and round", () => {
    render(<LandingPage />);
    const order = [pressed()];
    for (let i = 0; i < 4; i++) {
      pass(4500);
      order.push(pressed());
    }
    expect(order).toEqual([0, 1, 2, 3, 0]);
  });

  it("stays on the moment the reader picked", () => {
    render(<LandingPage />);
    press(/The pedia check-up moves/);
    pass(60_000);
    expect(pressed()).toBe(2);
  });
});

describe("the group chat", () => {
  const lit = () => [...document.querySelectorAll("li[aria-current]")].map((li) => li.textContent);

  it("lights up only the item a message became", () => {
    render(<LandingPage />);
    expect(lit()).toEqual([expect.stringContaining("Pedia check-up")]);
    press(/wala na po detergent/);
    expect(lit()).toEqual([expect.stringContaining("Detergent")]);
  });

  it("says where chit-chat belongs, and drops the note on the next pick", () => {
    render(<LandingPage />);
    const note = translate("en", "landing.chat.noise");
    expect(screen.queryByText(note)).toBeNull();
    press(/blessed Monday/);
    expect(lit()).toEqual([]);
    expect(screen.getByText(note)).toBeTruthy();
    press(/buying rice/);
    expect(screen.queryByText(note)).toBeNull();
  });
});

describe("the task card", () => {
  it("counts ticks in any order, and unticking too", () => {
    render(<LandingPage />);
    const steps = screen.getAllByRole("checkbox");
    const status = (key: "allDone" | "notStarted") =>
      screen.queryByText(translate("en", `landing.task.${key}`));
    expect(steps.map((s) => s.getAttribute("aria-checked"))).toEqual([
      "true",
      "false",
      "false",
      "false",
    ]);
    expect(screen.getByText("Lorna is on step 2 of 4")).toBeTruthy();
    fireEvent.click(steps[3]);
    expect(screen.getByText("Lorna is on step 3 of 4")).toBeTruthy();
    fireEvent.click(steps[1]);
    fireEvent.click(steps[2]);
    expect(status("allDone")).toBeTruthy();
    for (const s of steps) fireEvent.click(s);
    expect(status("allDone")).toBeNull();
    expect(status("notStarted")).toBeTruthy();
  });
});

describe("features", () => {
  it("opens one feature at a time with its own screen", () => {
    render(<LandingPage />);
    const tabs = within(
      screen.getByRole("group", { name: translate("en", "landing.feat.listLabel") }),
    ).getAllByRole("button");
    expect(tabs).toHaveLength(5);
    const screens = new Set<string>();
    for (const tab of tabs) {
      fireEvent.click(tab);
      expect(tabs.filter((b) => b.getAttribute("aria-pressed") === "true")).toEqual([tab]);
      screens.add(tab.parentElement!.nextElementSibling!.textContent!);
    }
    expect(screens.size).toBe(5);
  });
});

describe("pricing", () => {
  it("works out the yearly deal from the prices", () => {
    expect(yearlyDeal(PRICES.pro)).toEqual({ perMonth: 125, perDay: 4, percent: 37 });
    expect(yearlyDeal(PRICES.premium)).toEqual({ perMonth: 208, perDay: 7, percent: 40 });
    expect(peso(1499)).toBe("₱1,499");
  });

  it("starts on yearly and switches both paid plans to monthly", () => {
    render(<LandingPage />);
    const pricing = within(section("pricing"));
    expect(pricing.getByText("₱125")).toBeTruthy();
    expect(pricing.getByText("₱208")).toBeTruthy();
    expect(pricing.getByText(/₱1,499 billed yearly/)).toBeTruthy();
    press("Monthly");
    expect(pricing.getByText("₱199")).toBeTruthy();
    expect(pricing.getByText("₱349")).toBeTruthy();
    expect(pricing.queryByText(/billed yearly/)).toBeNull();
    expect(pricing.getByText("₱0")).toBeTruthy();
  });
});

describe("questions", () => {
  it("opens one at a time, and closes the open one", () => {
    render(<LandingPage />);
    const questions = within(section("faq")).getAllByRole("button");
    const open = () => questions.filter((q) => q.getAttribute("aria-expanded") === "true");
    const shown = () => [...document.querySelectorAll('[id^="faq-"]:not([hidden])')].length;
    expect(open()).toEqual([questions[0]]);
    fireEvent.click(questions[7]);
    expect(open()).toEqual([questions[7]]);
    expect(shown()).toBe(1);
    fireEvent.click(questions[7]);
    expect(open()).toEqual([]);
    expect(shown()).toBe(0);
  });
});

describe("what marketing hasn't confirmed", () => {
  it.each(LOCALES.map((l) => l.code))("never reaches a visitor (%s)", async (code) => {
    const { LocaleProvider } = await import("@/lib/i18n/locale-context");
    const { container } = render(
      <LocaleProvider initial={code}>
        <LandingPage />
      </LocaleProvider>,
    );
    // The one bracketed line that belongs: the sample group chat's video.
    const text = container.textContent!.replaceAll(translate(code, "landing.chat.video"), "");
    expect(text).not.toMatch(/[[\]]|PLACEHOLDER|4\.5|null|undefined/);
    expect(container.innerHTML).not.toContain("linara.app");
    expect(text).not.toContain(translate(code, "landing.hero.rating"));
    expect(text).not.toContain(translate(code, "landing.proof.eyebrow"));
  });

  it("leaves no contact form or link while there is no address to reach", () => {
    const { container } = render(<LandingPage />);
    expect(screen.queryByRole("button", { name: "Send message" })).toBeNull();
    expect(screen.queryByLabelText("Message")).toBeNull();
    expect(container.querySelector('a[href^="mailto:"], a[href="#contact"]')).toBeNull();
    expect(section("contact")).toBeTruthy();
  });

  it("the plan cards say what the plans on sale really allow", () => {
    render(<LandingPage />);
    const pricing = within(section("pricing"));
    for (const line of [
      "1 household, 1 member",
      "Up to 3 members and 1 co-manager",
      "5 photos on each task, kept 7 days",
      "Up to 3 households, with members you can share",
      "Up to 12 members, up to 3 co-managers",
      "15 photos on each task, kept 30 days",
      "a member for ₱49",
      "a household for ₱149",
    ])
      expect(pricing.getByText(line)).toBeTruthy();
    expect(pricing.queryByText(/unlimited|remote manager/i)).toBeNull();
    // The words repeat the plan data: when one changes, the other must.
    const [free, pro, premium] = CATALOG;
    expect([free, pro, premium].map((p) => [p.limits.households, p.limits.kasambahay])).toEqual([
      [1, 1],
      [1, 3],
      [3, 12],
    ]);
    expect(pro.photos).toEqual({ perTask: 5, keepDays: 7 });
    expect(premium.photos).toEqual({ perTask: 15, keepDays: 30 });
    expect(ADDONS.map((a) => a.monthlyPrice)).toEqual([
      ADDON_PRICES.household * 100,
      ADDON_PRICES.member * 100,
    ]);
    expect(pricing.getByText("Teams and labels")).toBeTruthy();
  });

  it("comes back once the real ones are filled in", () => {
    Object.assign(PLACEHOLDERS, { rating: 4.2, households: "1,200+", contactEmail: EMAIL });
    const { container } = render(<LandingPage />);
    expect(container.textContent).toContain("4.2");
    expect(container.textContent).toContain("1,200+");
    expect(container.querySelector(`a[href="mailto:${EMAIL}"]`)?.textContent).toBe(EMAIL);
    expect(container.querySelectorAll('a[href="#contact"]').length).toBeGreaterThan(0);
  });
});

describe("the contact form", () => {
  beforeEach(() => void Object.assign(PLACEHOLDERS, { contactEmail: EMAIL }));

  const fill = (name: string, email: string, message: string) => {
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: name } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: message } });
  };

  it("opens nothing while a field is missing, and goes to the first one", () => {
    render(<LandingPage />);
    press("Send message");
    expect(assign).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(3);
    fill("Aira", "not-an-email", "   ");
    press("Send message");
    expect(assign).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText("Email"));
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(2);
  });

  it("opens the visitor's email app with the message", () => {
    render(<LandingPage />);
    fill("Aira & co", "a@b.ph", "Hi?\nSecond line #2 100%");
    press("Send message");
    expect(assign).toHaveBeenCalledTimes(1);
    const url = new URL(assign.mock.calls[0][0]);
    expect(url.protocol + url.pathname).toBe(`mailto:${PLACEHOLDERS.contactEmail}`);
    expect([...url.searchParams.keys()]).toEqual(["subject", "body"]);
    expect(url.searchParams.get("subject")).toContain("Aira & co");
    expect(url.searchParams.get("body")).toBe("Hi?\nSecond line #2 100%\n\nAira & co\na@b.ph");
    expect(screen.getByText(translate("en", "landing.contact.sent"))).toBeTruthy();
  });

  it("can't be used to add recipients, headers or a second subject", () => {
    const link = contactMailto("x@linara.app", "From A\r\nBcc: evil@x.com&cc=evil@x.com", {
      name: "A",
      email: "a@b.ph",
      message: "m&bcc=evil@x.com",
    });
    expect(link.split("?")[1].split("&")).toHaveLength(2);
    expect(new URL(link).searchParams.get("subject")).not.toMatch(/[\r\n]/);
  });

  it("survives an emoji cut in half by the length limit", () => {
    const form = { name: "A", email: "a@b.ph", message: "Salamat 😀 😀".slice(0, -1) };
    expect(new URL(contactMailto("x@linara.app", "Hi", form)).searchParams.get("body")).toBe(
      "Salamat 😀 \n\nA\na@b.ph",
    );
    expect(() => contactMailto("x@linara.app", "Hi \ud83d", form)).not.toThrow();
  });

  it.each(["", " ", "a", "a@b", "@b.ph", "a b@c.ph", "a@b.ph, c@d.ph"])(
    "does not take %j as an email",
    (email) => {
      expect(contactErrors({ name: "A", email, message: "m" })).toEqual(["email"]);
    },
  );
});

describe("marked text", () => {
  it("turns marks into emphasis and leaves stray ones alone", () => {
    const { container } = render(<Marked text={"a **b** ==c== __d__\ne 2 * 3 ** 4 <i>x</i>"} />);
    expect(container.querySelector("strong")?.textContent).toBe("b");
    expect(container.querySelector("em")?.textContent).toBe("d");
    expect(container.querySelectorAll("br")).toHaveLength(1);
    expect(container.querySelector("i")).toBeNull();
    expect(container.textContent).toBe("a b c de 2 * 3 ** 4 <i>x</i>");
  });
});

describe("every language", () => {
  it.each(LOCALES.map((l) => l.code))(
    "%s leaves no marks or placeholders showing",
    async (code) => {
      const { LocaleProvider } = await import("@/lib/i18n/locale-context");
      const { container } = render(
        <LocaleProvider initial={code}>
          <LandingPage />
        </LocaleProvider>,
      );
      expect(container.textContent).toContain(translate(code, "landing.faq.q1"));
      for (const b of container.querySelectorAll<HTMLElement>("button[aria-expanded]"))
        if (b.getAttribute("aria-expanded") === "false") fireEvent.click(b);
      expect(container.textContent).not.toMatch(/\*\*|==|__|\{\w+\}|landing\.\w+/);
    },
  );
});

describe("times", () => {
  it.each(["es", "zh-CN", "ja"] as const)("no English time anywhere: %s", async (locale) => {
    const { LocaleProvider } = await import("@/lib/i18n/locale-context");
    cookie.locale = locale;
    const { container } = render(
      <LocaleProvider initial={locale}>
        <LandingPage />
      </LocaleProvider>,
    );
    const found = new Set<string>();
    const look = () => {
      for (const e of container.querySelectorAll("*")) {
        const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent);
        for (const text of [own.join(""), e.getAttribute("aria-label") ?? ""])
          if (/\d ?[AP]M\b/i.test(text)) found.add(text);
      }
    };
    look();
    // Every phone screen, walkthrough step and message, not just the ones showing first.
    const count = container.querySelectorAll("button").length;
    expect(count).toBeGreaterThan(15);
    for (let i = 0; i < count; i++) {
      const button = container.querySelectorAll("button")[i];
      if (button && button.type !== "submit") fireEvent.click(button);
      look();
    }
    expect([...found]).toEqual([]);
  });
});
