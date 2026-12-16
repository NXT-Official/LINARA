// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n/locale-context";
import { LOCALES, type Locale } from "@/lib/i18n/locales";

import { AuthFrame } from "./auth-frame";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    ...rest
  }: { to: string; children: ReactNode } & Record<string, unknown>) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/mobile-app", () => ({ inMobileApp: () => false }));

/** matchMedia that answers the desktop query and the reduced-motion query separately. */
function media({ desktop, reduced }: { desktop: boolean; reduced: boolean }) {
  window.matchMedia = ((q: string) => ({
    matches: q.includes("min-width") ? desktop : q.includes("reduced-motion") ? reduced : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

function frame(locale: Locale = "en") {
  return render(
    <LocaleProvider initial={locale}>
      <AuthFrame title="Let’s {word}" accent="sign in" legal>
        <p>body</p>
      </AuthFrame>
    </LocaleProvider>,
  );
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("auth preview (desktop brand panel)", () => {
  it("is not rendered below the desktop breakpoint", () => {
    media({ desktop: false, reduced: false });
    frame();
    act(() => void vi.advanceTimersByTime(2000));
    expect(screen.queryByTestId("auth-preview")).toBeNull();
  });

  it("is hidden from assistive tech, offers nothing focusable, and hides when there is no room", () => {
    media({ desktop: true, reduced: false });
    frame();
    const preview = screen.getByTestId("auth-preview");
    expect(preview.getAttribute("aria-hidden")).toBe("true");
    // Hidden by default; shown only in windows tall and wide enough for text plus cards.
    expect(preview.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(preview.className).toContain("min-height:820px");
    expect(preview.className).toContain("min-width:1280px");
    expect(
      preview.querySelectorAll("a, button, input, select, textarea, [tabindex], [role=button]"),
    ).toHaveLength(0);
  });

  it("shows the three sample cards once, with the sample content", () => {
    media({ desktop: true, reduced: false });
    frame();
    const preview = screen.getByTestId("auth-preview");
    expect(
      Array.from(preview.querySelectorAll("[data-card]")).map((c) => c.getAttribute("data-card")),
    ).toEqual(["progress", "request", "next"]);
    expect(preview.textContent).toContain("3 of 8 done");
    expect(preview.textContent).toContain("Lorna needs you:");
    expect(preview.textContent).toContain("Quick request");
    expect(preview.textContent).toContain("Next: School pick-up, 3:30 PM");
    expect(preview.textContent).not.toContain("common.auth");
  });

  it("slides the cards down one after another, with the page's own motion and no timer", () => {
    media({ desktop: true, reduced: false });
    frame();
    const cards = Array.from(
      screen.getByTestId("auth-preview").querySelectorAll<HTMLElement>("[data-card]"),
    );
    const turns = cards.map((c) => {
      expect(c.hasAttribute("data-slide")).toBe(true);
      // Far enough to be seen moving, not just fading.
      expect(parseInt(c.style.getPropertyValue("--slide-y"), 10)).toBeGreaterThanOrEqual(64);
      return Number(c.style.getPropertyValue("--slide-i"));
    });
    expect(turns[1]).toBeGreaterThan(turns[0]);
    expect(turns[2]).toBeGreaterThan(turns[1]);
    // Inside the page that slides, so they leave with it.
    expect(cards[0].closest("[data-public]")?.getAttribute("data-public")).toBe("auth");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never hides a card by class: without the animation they are simply there", () => {
    media({ desktop: true, reduced: true });
    frame();
    for (const c of screen.getByTestId("auth-preview").querySelectorAll("[data-card]")) {
      expect(c.className).not.toMatch(/opacity-0|translate-y/);
    }
  });
});

describe("auth pitch and preview copy", () => {
  it("is translated in every locale, and differs from English outside English", () => {
    media({ desktop: false, reduced: false });
    const seen = new Set<string>();
    for (const { code } of LOCALES) {
      const { unmount } = frame(code);
      const el = document.querySelector("p.max-w-\\[26rem\\]");
      const text = el?.textContent ?? "";
      expect(text.length).toBeGreaterThan(10);
      expect(text).not.toContain("common.auth");
      seen.add(text);
      unmount();
    }
    expect(seen.size).toBe(LOCALES.length);
  });

  it("uses no em dash and shows no missing key in any language's pitch or preview", () => {
    media({ desktop: true, reduced: true });
    for (const { code } of LOCALES) {
      const { unmount } = frame(code);
      const all =
        (document.querySelector("p.max-w-\\[26rem\\]")?.textContent ?? "") +
        (screen.getByTestId("auth-preview").textContent ?? "");
      expect(all).not.toContain("—");
      expect(all).not.toContain("common.auth");
      unmount();
    }
  });
});
