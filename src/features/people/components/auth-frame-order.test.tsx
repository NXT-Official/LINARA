// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n/locale-context";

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
  it("reaches the form before the brand panel's legal links and language chooser", () => {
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
    expect(follows(back, email)).toBe(true);
    expect(follows(email, terms)).toBe(true);
    expect(follows(email, language)).toBe(true);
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
  });
});
