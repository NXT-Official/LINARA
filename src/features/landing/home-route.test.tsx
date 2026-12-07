// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options }),
  Link: () => null,
}));

import { Route } from "@/routes/index";

const Home = (Route as unknown as { options: { component: ComponentType } }).options.component;
const realLocation = window.location;
const replace = vi.fn();
const at = (hash: string) =>
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...realLocation, hash, replace },
  });

beforeEach(() => replace.mockReset());
afterEach(() => {
  cleanup();
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
});

// Password-reset emails can land on the home page (Supabase's Site URL).
describe("the home page and password-reset links", () => {
  it.each([
    "#access_token=abc&type=recovery",
    "#error=access_denied&error_code=otp_expired&error_description=x",
  ])("hands %s to the reset page untouched", (hash) => {
    at(hash);
    render(<Home />);
    expect(replace.mock.calls).toEqual([[`/reset-password${hash}`]]);
  });

  it.each(["", "#pricing", "#top", "#access_token=abc&type=signup"])("stays put on %j", (hash) => {
    at(hash);
    render(<Home />);
    expect(replace).not.toHaveBeenCalled();
  });
});
