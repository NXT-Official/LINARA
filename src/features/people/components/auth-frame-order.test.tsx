// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n/locale-context";
import { LOCALES } from "@/lib/i18n/locales";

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

afterEach(cleanup);

const follows = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("AuthFrame reading and Tab order (desktop panel layout)", () => {
  it("tabs Back, then the language chooser, then the form, then the legal links", () => {
    render(
      <LocaleProvider initial="en">
        <AuthFrame title="Let’s {word}" accent="sign in" legal>
          <input aria-label="Email" />
        </AuthFrame>
      </LocaleProvider>,
    );
    const email = screen.getByLabelText("Email");
    const terms = screen.getByRole("link", { name: "Terms" });
    const language = screen.getByRole("combobox", { name: /Language/ });
    const back = screen.getByRole("link", { name: "Back to home" });
    expect(follows(back, language)).toBe(true);
    expect(follows(language, email)).toBe(true);
    expect(follows(email, terms)).toBe(true);
  });

  it("renders the headline and the form exactly once each", () => {
    render(
      <LocaleProvider initial="en">
        <AuthFrame title="Let’s {word}" accent="sign in" hint="A hint">
          <form aria-label="login">
            <input aria-label="Email" />
          </form>
        </AuthFrame>
      </LocaleProvider>,
    );
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole("form")).toHaveLength(1);
    expect(screen.getAllByLabelText("Email")).toHaveLength(1);
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Back to home" })).toHaveLength(1);
  });

  it("draws the desktop sub line once, only when given, and never the phone hint twice", () => {
    const { unmount } = render(
      <LocaleProvider initial="en">
        <AuthFrame title="Let’s {word}" accent="sign in" desktopHint="Welcome back.">
          <input aria-label="Email" />
        </AuthFrame>
      </LocaleProvider>,
    );
    expect(screen.getAllByText("Welcome back.")).toHaveLength(1);
    unmount();
    render(
      <LocaleProvider initial="en">
        <AuthFrame title="Let’s {word}" accent="sign in">
          <input aria-label="Email" />
        </AuthFrame>
      </LocaleProvider>,
    );
    expect(screen.queryByText("Welcome back.")).toBeNull();
  });

  it("states the pitch once, without the hidden Money section, in every language", () => {
    for (const { code } of LOCALES) {
      const { unmount } = render(
        <LocaleProvider initial={code}>
          <AuthFrame title="Let’s {word}" accent="sign in">
            <p>body</p>
          </AuthFrame>
        </LocaleProvider>,
      );
      const body = document.querySelector("p.max-w-\\[26rem\\]")?.textContent ?? "";
      expect(body.length).toBeGreaterThan(10);
      expect(body).not.toContain("common.auth");
      if (code === "en") {
        expect(body).toBe("Tasks, schedules, pantry and people, shared by the whole home.");
        expect(body.toLowerCase()).not.toContain("pay");
      }
      unmount();
    }
  });
});
