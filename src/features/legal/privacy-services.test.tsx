// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { LOCALES } from "@/lib/i18n/locales";
import { LocaleProvider } from "@/lib/i18n/locale-context";

import { PrivacyPolicy } from "./privacy-policy";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/mobile-app", () => ({ inMobileApp: () => false }));
afterEach(cleanup);

it("the privacy page names the support chat service in every language", () => {
  for (const l of LOCALES) {
    const { container, unmount } = render(
      <LocaleProvider initial={l.code}>
        <PrivacyPolicy />
      </LocaleProvider>,
    );
    const named = [...container.querySelectorAll("li strong")].map((e) => e.textContent);
    expect([l.code, named.includes("tawk.to")]).toEqual([l.code, true]);
    unmount();
  }
});
