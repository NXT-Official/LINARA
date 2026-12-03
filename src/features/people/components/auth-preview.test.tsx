// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n/locale-context";
import { LOCALES, type Locale } from "@/lib/i18n/locales";

import { AuthFrame } from "./auth-frame";
import { PREVIEW_DONE_DELAY_MS } from "./auth-preview";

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

  it("is hidden from assistive tech, offers nothing focusable, and hides in short windows", () => {
    media({ desktop: true, reduced: false });
    frame();
    const preview = screen.getByTestId("auth-preview");
    expect(preview.getAttribute("aria-hidden")).toBe("true");
    expect(preview.className).toContain("lg:[@media(min-height:860px)]:flex");
    expect(preview.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(
      preview.querySelectorAll("a, button, input, select, textarea, [tabindex], [role=button]"),
    ).toHaveLength(0);
  });

  it("shows three task rows, the first names only as sample content", () => {
    media({ desktop: true, reduced: false });
    frame();
    expect(screen.getByTestId("auth-preview").querySelectorAll("[data-row]")).toHaveLength(3);
  });

  it("moves in once, then turns the middle row Done after the delay", () => {
    media({ desktop: true, reduced: false });
    frame();
    const preview = screen.getByTestId("auth-preview");
    const card = preview.firstElementChild as HTMLElement;
    expect(card.className).toContain("opacity-0");
    expect(preview.getAttribute("data-state")).toBe("enter");
    act(() => void vi.advanceTimersByTime(20));
    expect(card.className).toContain("opacity-100");
    expect(preview.getAttribute("data-state")).toBe("enter");
    expect(screen.getByTestId("auth-preview-done-chip").className).toContain("opacity-0");
    act(() => void vi.advanceTimersByTime(PREVIEW_DONE_DELAY_MS));
    expect(preview.getAttribute("data-state")).toBe("done");
    expect(screen.getByTestId("auth-preview-done-chip").className).toContain("opacity-100");
  });

  it("shows the final state at once with reduced motion, and starts no timer", () => {
    media({ desktop: true, reduced: true });
    frame();
    const preview = screen.getByTestId("auth-preview");
    expect(preview.getAttribute("data-state")).toBe("done");
    expect((preview.firstElementChild as HTMLElement).className).toContain("opacity-100");
    expect((preview.firstElementChild as HTMLElement).className).not.toContain("translate-y-3");
    expect(screen.getByTestId("auth-preview-done-chip").className).toContain("opacity-100");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears its timers when it unmounts mid-animation", () => {
    media({ desktop: true, reduced: false });
    const { unmount } = frame();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("auth supporting sentence", () => {
  it("is translated in every locale, and differs from English outside English", () => {
    media({ desktop: false, reduced: false });
    const seen = new Set<string>();
    for (const { code } of LOCALES) {
      const { unmount } = frame(code);
      const el = document.querySelector("p.max-w-\\[26rem\\]");
      const text = el?.textContent ?? "";
      expect(text.length).toBeGreaterThan(10);
      expect(text).not.toContain("people.authSupport");
      seen.add(text);
      unmount();
    }
    expect(seen.size).toBe(LOCALES.length);
  });

  it("uses no em dash in any language's preview copy", () => {
    media({ desktop: true, reduced: true });
    for (const { code } of LOCALES) {
      const { unmount } = frame(code);
      const all =
        (document.querySelector("p.max-w-\\[26rem\\]")?.textContent ?? "") +
        (screen.getByTestId("auth-preview").textContent ?? "");
      expect(all).not.toContain("—");
      expect(all).not.toContain("people.authPreview");
      unmount();
    }
  });
});
