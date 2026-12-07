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

  it("rises in once, staggered, then stays (no looping timer)", () => {
    media({ desktop: true, reduced: false });
    frame();
    const preview = screen.getByTestId("auth-preview");
    const cards = Array.from(preview.querySelectorAll<HTMLElement>("[data-card]"));
    for (const c of cards) expect(c.className).toContain("opacity-0");
    expect(preview.getAttribute("data-state")).toBe("enter");
    act(() => void vi.advanceTimersByTime(20));
    for (const c of cards) {
      expect(c.className).toContain("opacity-100");
      expect(c.className).not.toContain("opacity-0");
    }
    expect(preview.getAttribute("data-state")).toBe("shown");
    const delays = cards.map((c) => parseInt(c.style.transitionDelay, 10));
    expect(delays[0]).toBe(0);
    expect(delays[1]).toBeGreaterThan(delays[0]);
    expect(delays[2]).toBeGreaterThan(delays[1]);
    // Nothing is left running after it has settled.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shows the cards at rest at once with reduced motion, with no delay and no timer", () => {
    media({ desktop: true, reduced: true });
    frame();
    const preview = screen.getByTestId("auth-preview");
    expect(preview.getAttribute("data-state")).toBe("shown");
    for (const c of Array.from(preview.querySelectorAll<HTMLElement>("[data-card]"))) {
      expect(c.className).toContain("opacity-100");
      expect(c.className).not.toContain("translate-y-4");
      expect(c.style.transitionDelay).toBe("");
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears its timer when it unmounts mid-animation", () => {
    media({ desktop: true, reduced: false });
    const { unmount } = frame();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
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
