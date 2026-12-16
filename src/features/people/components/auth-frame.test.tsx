// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n/locale-context";
import type { Locale } from "@/lib/i18n/locales";

import { AuthField, AuthFrame, AuthInput, PasswordField, SwitchRow } from "./auth-frame";

const app = vi.hoisted(() => ({ inApp: false }));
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
vi.mock("@/lib/mobile-app", () => ({ inMobileApp: () => app.inApp }));

afterEach(() => {
  cleanup();
  app.inApp = false;
});

function frame(locale: Locale = "en", children: ReactNode = <p>body</p>, legal = true) {
  return render(
    <LocaleProvider initial={locale}>
      <AuthFrame
        title={locale === "fil" ? "Tara, {word}" : "Let’s {word}"}
        accent={locale === "fil" ? "mag-sign in" : "sign in"}
        hint="A hint"
        legal={legal}
      >
        {children}
      </AuthFrame>
    </LocaleProvider>,
  );
}

describe("AuthFrame", () => {
  it("shows the heading with exactly one accent word, and the hint", () => {
    frame();
    const h1 = screen.getByRole("heading", { level: 1, name: "Let’s sign in" });
    const accents = h1.querySelectorAll("span");
    expect(accents).toHaveLength(1);
    expect(accents[0].textContent).toBe("sign in");
    expect(screen.getByText("A hint")).toBeTruthy();
    expect(screen.getByText("Everyone on the same page")).toBeTruthy();
  });

  it("lets the translation choose where the accent word goes", () => {
    frame("fil");
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.textContent).toBe("Tara, mag-sign in");
    expect(h1.querySelector("span")?.textContent).toBe("mag-sign in");
    expect(screen.getByText("Lahat ay nasa iisang pahina")).toBeTruthy();
  });

  it("shows the legal line with working Terms and Privacy Policy links", () => {
    frame();
    const terms = screen.getByRole("link", { name: "Terms" });
    const privacy = screen.getByRole("link", { name: "Privacy Policy" });
    expect(terms.getAttribute("href")).toBe("/terms");
    expect(privacy.getAttribute("href")).toBe("/privacy");
    expect(terms.parentElement?.textContent).toBe(
      "By continuing, you agree to our Terms and Privacy Policy.",
    );
  });

  it("translates the legal line, keeping both links", () => {
    frame("fil");
    expect(screen.getByRole("link", { name: "Mga Tuntunin" }).getAttribute("href")).toBe("/terms");
    expect(screen.getByRole("link", { name: "Patakaran sa Privacy" }).getAttribute("href")).toBe(
      "/privacy",
    );
  });

  it("leaves the legal line out when the screen doesn't ask for it", () => {
    frame("en", <p>body</p>, false);
    expect(screen.queryByRole("link", { name: "Terms" })).toBeNull();
  });

  it("has a 44px-target back link to home on the web, and none inside the app", () => {
    const { unmount } = frame();
    expect(screen.getByRole("link", { name: "Back to home" }).getAttribute("href")).toBe("/");
    unmount();
    app.inApp = true;
    frame();
    expect(screen.queryByRole("link", { name: "Back to home" })).toBeNull();
  });

  it("shows the language tag and changes language from the chip", () => {
    frame();
    expect(screen.getByTestId("language-tag").textContent).toBe("EN");
    const select = screen.getByRole("combobox", { name: /Language/ });
    expect(within(select).getAllByRole("option")).toHaveLength(5);
    fireEvent.change(select, { target: { value: "fil" } });
    expect(screen.getByTestId("language-tag").textContent).toBe("TL");
  });

  it("keeps a very long, unicode title inside the column (wraps, never throws)", () => {
    const long = "安".repeat(300);
    render(
      <AuthFrame title={`${long} {word}`} accent="🏠 hogar">
        <p>x</p>
      </AuthFrame>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(`${long} 🏠 hogar`);
  });

  it("shows a missing accent as plain text (no stray {word})", () => {
    render(
      <AuthFrame title="Check your email">
        <p>x</p>
      </AuthFrame>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Check your email");
  });
});

describe("PasswordField", () => {
  function Harness({ disabled = false }: { disabled?: boolean }) {
    const [v, setV] = useState("");
    return <PasswordField label="Password" value={v} onChange={setV} disabled={disabled} />;
  }

  it("hides the password by default and the eye toggles type and pressed state", () => {
    render(<Harness />);
    const input = screen.getByLabelText("Password", { exact: true }) as HTMLInputElement;
    const eye = screen.getByRole("button", { name: "Show password" });
    expect(input.type).toBe("password");
    expect(eye.getAttribute("aria-pressed")).toBe("false");
    fireEvent.change(input, { target: { value: "hunter2 ✓" } });
    fireEvent.click(eye);
    expect(input.type).toBe("text");
    expect(input.value).toBe("hunter2 ✓");
    expect(eye.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(eye);
    expect(input.type).toBe("password");
    expect(eye.getAttribute("aria-pressed")).toBe("false");
  });

  it("disables the eye with the field", () => {
    render(<Harness disabled />);
    expect(
      (screen.getByRole("button", { name: "Show password" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("takes a huge paste without losing it", () => {
    render(<Harness />);
    const input = screen.getByLabelText("Password", { exact: true }) as HTMLInputElement;
    const huge = "ñ".repeat(10_000);
    fireEvent.change(input, { target: { value: huge } });
    expect(input.value.length).toBe(10_000);
  });
});

describe("SwitchRow", () => {
  it("reads as one button: grey question, then the action", () => {
    const onClick = vi.fn();
    render(<SwitchRow question="New here?" action="Create an account" onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "New here? Create an account" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("does nothing when disabled", () => {
    const onClick = vi.fn();
    render(<SwitchRow action="Sign in" onClick={onClick} disabled />);
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("AuthField trailing node", () => {
  it("tabs email, password, show-password, then the trailing link", () => {
    render(
      <LocaleProvider initial="en">
        <AuthField label="Email">{(id) => <input id={id} />}</AuthField>
        <PasswordField
          label="Password"
          value=""
          onChange={() => {}}
          trailing={<a href="/reset-password">Forgot?</a>}
        />
      </LocaleProvider>,
    );
    const order = Array.from(document.querySelectorAll<HTMLElement>("input, button, a[href]")).map(
      (el) => el.getAttribute("aria-label") ?? el.textContent ?? el.id,
    );
    expect(order).toHaveLength(4);
    expect(document.querySelectorAll("input")[0]).toBe(
      document.querySelector("input:not([type=password])"),
    );
    expect(order.slice(2)).toEqual(["Show password", "Forgot?"]);
  });

  it("still names the field by its label and keeps the error announced", () => {
    render(
      <AuthField label="Email" trailing={<a href="/x">Forgot?</a>} error="Bad email">
        {(id) => <input id={id} />}
      </AuthField>,
    );
    expect(screen.getByLabelText("Email")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Bad email");
  });
});

describe("AuthInput leading icon", () => {
  it("keeps the input named by its label and hides the decorative icon from assistive tech", () => {
    render(
      <AuthField label="Email">
        {(id) => <AuthInput id={id} icon={<svg data-testid="ico" />} autoComplete="username" />}
      </AuthField>,
    );
    const input = screen.getByLabelText("Email") as HTMLInputElement;
    expect(input.getAttribute("autocomplete")).toBe("username");
    expect(input.className).toContain("lg:pl-11");
    expect(screen.getByTestId("ico").closest("[aria-hidden=true]")).toBeTruthy();
    expect(screen.getAllByLabelText("Email")).toHaveLength(1);
  });

  it("adds no wrapper or padding when there is no icon", () => {
    render(<AuthField label="Name">{(id) => <AuthInput id={id} />}</AuthField>);
    const input = screen.getByLabelText("Name");
    expect(input.className).not.toContain("lg:pl-11");
    expect(input.parentElement?.className).not.toContain("group/field");
  });
});
