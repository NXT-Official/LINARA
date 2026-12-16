// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetChatPanelForTests } from "@/lib/support-chat/chat-panel";
import { resetChatForTests, type TawkWindow } from "@/lib/support-chat/tawk";

import { SupportChat } from "./support-chat";

const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
const pageScripts = () => document.head.querySelectorAll("script[data-linara-chat]");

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
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  delete (window as TawkWindow).Tawk_API;
});

describe("SupportChat on the landing page", () => {
  it("on a desktop, uses Tawk's own bubble and small window", () => {
    render(<SupportChat />);
    expect(pageScripts()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Chat with support" })).toBeNull();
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
