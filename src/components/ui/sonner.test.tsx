// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, describe, expect, it } from "vitest";

import { Toaster } from "./sonner";

/**
 * Audit HEAD-01: with sonner's rich colours, error and info toasts came out in
 * its stock red and blue (#E60000 on #FFF0F0 and #0973DC on #F0F8FF, 4.35:1,
 * under AA) and in its own system font. Sonner's injected CSS outranks the
 * app's classes, so the wrapper has to keep rich colours off and set the font
 * itself: every toast is the dark bubble (white on the foreground colour), in
 * the app's typeface. Sonner itself is real here; only its CSS does not run.
 */

afterEach(() => {
  act(() => {
    toast.dismiss();
  });
  cleanup();
});

/** A caller that still asks for rich colours, as the root layout did. */
const askingForRichColors = { richColors: true } as object;

async function shown(message: string): Promise<HTMLElement> {
  const text = await screen.findByText(message);
  const item = text.closest("[data-sonner-toast]");
  expect(item, `"${message}" is not inside a toast`).not.toBeNull();
  return item as HTMLElement;
}

describe("Toaster", () => {
  it.each([
    ["error", "Fill in the email and password first."],
    ["info", "A new day started while you were away. Quick requests were cleared."],
    ["success", "Saved."],
    ["warning", "Check the time."],
  ] as const)(
    "draws a %s toast as the dark bubble even when a caller asks for rich colours",
    async (type, message) => {
      render(<Toaster {...askingForRichColors} />);
      act(() => {
        toast[type](message);
      });
      const item = await shown(message);
      expect(item.getAttribute("data-type")).toBe(type);
      expect(item.getAttribute("data-rich-colors")).toBe("false");
    },
  );

  it("sets the app's body font on the toaster, over sonner's system font stack", async () => {
    render(<Toaster />);
    act(() => {
      toast.error("Fill in the email and password first.");
    });
    await shown("Fill in the email and password first.");
    const toaster = document.querySelector<HTMLElement>("[data-sonner-toaster]");
    expect(toaster).not.toBeNull();
    expect(toaster!.getAttribute("style") ?? "").toContain("font-family: var(--app-font-sans)");
  });

  it("gives the close button a white cross on the dark bubble, not sonner's near-black", async () => {
    // Found on the dev link: rgb(23,23,23) on rgb(30,43,32), invisible. Sonner
    // draws the cross in --gray12 and its hover in --gray2, set on the toaster.
    render(<Toaster closeButton />);
    act(() => {
      toast.error("Fill in the email and password first.");
    });
    await shown("Fill in the email and password first.");
    const style = document.querySelector("[data-sonner-toaster]")!.getAttribute("style") ?? "";
    expect(style).toContain("--gray12: #ffffff");
    expect(style).toMatch(/--gray2: #[0-9a-f]{6}/i);
  });
});
