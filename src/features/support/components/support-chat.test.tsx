// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetChatPanelForTests } from "@/lib/support-chat/chat-panel";
import { resetChatForTests, type TawkWindow } from "@/lib/support-chat/tawk";

import { SupportChat } from "./support-chat";

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
const pageScripts = () => document.head.querySelectorAll("script[data-linara-chat]");

/** Stands in for what Tawk adds to Tawk_API once its script has started. */
function startTawk() {
  const api = (window as TawkWindow).Tawk_API!;
  const calls: string[] = [];
  api.showWidget = () => calls.push("show");
  api.hideWidget = () => calls.push("hide");
  api.maximize = () => calls.push("maximize");
  api.onLoad?.();
  return { api, calls };
}

beforeEach(() => {
  vi.stubEnv("VITE_TAWK_PROPERTY_ID", "6745a1b2c3d4e5f6a7b8c9d0");
  vi.stubEnv("VITE_TAWK_WIDGET_ID", "1ie2abcd3");
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetChatForTests();
  resetChatPanelForTests();
  toastError.mockClear();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  delete (window as TawkWindow).Tawk_API;
});

describe("SupportChat on the landing page", () => {
  it("on a desktop, loads nothing from Tawk until the button is clicked", async () => {
    // Tawk opens its greeting by itself once loaded, over the prices and the footer links.
    render(<SupportChat />);
    const button = await screen.findByRole("button", { name: "Chat with support" });
    expect(pageScripts()).toHaveLength(0);
    expect((window as TawkWindow).Tawk_API).toBeUndefined();

    fireEvent.click(button);
    expect(pageScripts()).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull(); // Tawk's own small window, not the phone one
    const { calls } = startTawk();
    expect(calls).toEqual(["show", "maximize"]);
  });

  it("on a desktop, closing the chat puts Tawk away, and the button opens it again", async () => {
    render(<SupportChat />);
    const button = await screen.findByRole("button", { name: "Chat with support" });
    fireEvent.click(button);
    const { api, calls } = startTawk();
    api.onChatMinimized?.();
    expect(calls.at(-1)).toBe("hide");
    calls.length = 0;
    fireEvent.click(button);
    expect(calls).toEqual(["show", "maximize"]);
    expect(pageScripts()).toHaveLength(1);
  });

  it("on a desktop, a double click opens one chat", async () => {
    render(<SupportChat />);
    const button = await screen.findByRole("button", { name: "Chat with support" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(pageScripts()).toHaveLength(1);
    expect(startTawk().calls).toEqual(["show", "maximize"]);
  });

  it("on a desktop, says so when the chat is blocked, and can be tried again", async () => {
    render(<SupportChat />);
    const button = await screen.findByRole("button", { name: "Chat with support" });
    fireEvent.click(button);
    fireEvent.error(pageScripts()[0]);
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(pageScripts()).toHaveLength(0);
    fireEvent.click(button);
    expect(pageScripts()).toHaveLength(1);
  });

  it("on a phone, shows Linara's chat button and keeps Tawk off the page", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ANDROID);
    render(<SupportChat />);
    const button = await screen.findByRole("button", { name: "Chat with support" });
    expect(pageScripts()).toHaveLength(0);
    fireEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: "Chat with support" });
    expect(dialog.querySelector("iframe")).not.toBeNull();
    expect(pageScripts()).toHaveLength(0);
    expect((window as TawkWindow).Tawk_API).toBeUndefined();
  });

  it("shows nothing at all when the build has no Tawk ids", () => {
    vi.stubEnv("VITE_TAWK_WIDGET_ID", "");
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ANDROID);
    render(<SupportChat />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(pageScripts()).toHaveLength(0);
  });
});
