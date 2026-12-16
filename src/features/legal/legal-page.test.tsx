// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n/locale-context";

import { LegalPage } from "./legal-page";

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

describe("LegalPage contents list", () => {
  it("links every section heading, giving ids to those without one", async () => {
    render(
      <LocaleProvider initial="en">
        <LegalPage title="Privacy policy">
          <h2>First part</h2>
          <p>text</p>
          <h2 id="delete">Deleting</h2>
          <h2>Third part</h2>
        </LegalPage>
      </LocaleProvider>,
    );
    const toc = await waitFor(() => screen.getByRole("navigation", { name: "Privacy policy" }));
    const links = within(toc).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(["First part", "Deleting", "Third part"]);
    for (const a of links) {
      const id = a.getAttribute("href")!.slice(1);
      const target = document.getElementById(id);
      expect(target?.tagName).toBe("H2");
      expect(target?.textContent).toBe(a.textContent);
    }
    expect(links[1].getAttribute("href")).toBe("#delete");
    expect(new Set(links.map((a) => a.getAttribute("href"))).size).toBe(3);
  });

  it("shows no contents list for a page without section headings", () => {
    render(
      <LocaleProvider initial="en">
        <LegalPage title="Short">
          <p>only text</p>
        </LegalPage>
      </LocaleProvider>,
    );
    expect(screen.queryByRole("navigation", { name: "Short" })).toBeNull();
  });

  it("puts the contents list before the text in Tab order", async () => {
    render(
      <LocaleProvider initial="en">
        <LegalPage title="Terms of service">
          <h2>One</h2>
        </LegalPage>
      </LocaleProvider>,
    );
    const toc = await waitFor(() => screen.getByRole("navigation", { name: "Terms of service" }));
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(Boolean(toc.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });
});
