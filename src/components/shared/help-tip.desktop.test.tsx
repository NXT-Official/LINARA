// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { HelpTip, LearnMore } from "./help-tip";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const realWidth = window.innerWidth;
const at = (width: number) =>
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
afterEach(() => {
  cleanup();
  at(realWidth);
});

const BODY = "Tasks that repeat.";
const bubble = () => screen.getByText(BODY).closest("[data-side]") as HTMLElement;
const tip = (label = "About Routines") => <HelpTip title="Routines" body={BODY} label={label} />;

/** Placement: the bubble must not sit on the row of controls under its trigger on a desktop. */
describe("help bubble placement", () => {
  const open = async (ui: React.ReactElement, name: string) => {
    render(ui);
    fireEvent.pointerDown(screen.getByRole("button", { name }));
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() => expect(screen.getByText(BODY)).toBeTruthy());
  };

  it("HelpTip opens to the right of its icon on a desktop window, not below it", async () => {
    at(1440);
    await open(tip(), "About Routines");
    expect(bubble().getAttribute("data-side")).toBe("right");
  });

  it("LearnMore opens to the right on a desktop window too", async () => {
    at(1440);
    await open(<LearnMore linkLabel="Learn more" body={BODY} />, "Learn more");
    expect(bubble().getAttribute("data-side")).toBe("right");
  });

  it("a phone window keeps the bubble below its trigger, as before", async () => {
    at(375);
    await open(tip(), "About Routines");
    expect(bubble().getAttribute("data-side")).toBe("bottom");
  });

  it("1023px is still the phone placement; 1024px is the desktop one", async () => {
    at(1023);
    await open(tip("About R"), "About R");
    expect(bubble().getAttribute("data-side")).toBe("bottom");
    cleanup();
    at(1024);
    await open(tip("About R"), "About R");
    expect(bubble().getAttribute("data-side")).toBe("right");
  });

  it("still closes with Escape on a desktop window", async () => {
    at(1440);
    await open(tip(), "About Routines");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByText(BODY)).toBeNull());
  });
});
