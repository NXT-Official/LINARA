// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetChatPanelForTests } from "@/lib/support-chat/chat-panel";
import { resetChatForTests, type TawkWindow } from "@/lib/support-chat/tawk";

const getVisitor = vi.fn();
vi.mock("./support-visitor.actions", () => ({ getSupportVisitorFn: getVisitor }));

const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { openManagerSupportChat, supportChatAvailable } from "./open-support-chat";

const scripts = () => document.querySelectorAll("script[data-linara-chat]");
const api = () => (window as TawkWindow).Tawk_API;

beforeEach(() => {
  vi.stubEnv("VITE_TAWK_PROPERTY_ID", "6745a1b2c3d4e5f6a7b8c9d0");
  vi.stubEnv("VITE_TAWK_WIDGET_ID", "1ie2abcd3");
});

afterEach(() => {
  vi.unstubAllEnvs();
  getVisitor.mockReset();
  toast.error.mockReset();
  vi.useRealTimers();
  resetChatForTests();
  resetChatPanelForTests();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
  delete (window as TawkWindow).Tawk_API;
});

describe("openManagerSupportChat", () => {
  it("asks the server who is signed in, with the session token, and names them", async () => {
    getVisitor.mockResolvedValue({ name: "Jo", email: "jo@example.com", hash: "a".repeat(64) });
    await openManagerSupportChat("tok", "Chat with support");
    expect(getVisitor).toHaveBeenCalledWith({ data: { token: "tok" } });
    expect(api()?.visitor).toEqual({ name: "Jo", email: "jo@example.com", hash: "a".repeat(64) });
    expect(scripts()).toHaveLength(1);
  });

  it("still opens the chat, anonymous, when the server lookup fails", async () => {
    getVisitor.mockRejectedValue(new Error("offline"));
    await openManagerSupportChat("tok", "Chat with support");
    expect(scripts()).toHaveLength(1);
    expect(api()?.visitor).toBeUndefined();
  });

  it("still opens it when the server says no one is signed in", async () => {
    getVisitor.mockResolvedValue(null);
    await openManagerSupportChat("expired", "Chat with support");
    expect(scripts()).toHaveLength(1);
    expect(api()?.visitor).toBeUndefined();
  });

  it("does not call the server without a token", async () => {
    await openManagerSupportChat(null, "Chat with support");
    expect(getVisitor).not.toHaveBeenCalled();
    expect(scripts()).toHaveLength(1);
  });

  it("on a phone, opens Linara's chat window with Tawk inside it, not on the page", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36",
    );
    getVisitor.mockResolvedValue({ name: "Jo", email: "jo@example.com", hash: "a".repeat(64) });
    await openManagerSupportChat("tok", "Chat with support");
    expect(scripts()).toHaveLength(0);
    expect(api()).toBeUndefined();
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.getAttribute("aria-label")).toBe("Chat with support");
    const frame = dialog.querySelector("iframe")!;
    expect(frame.contentDocument!.querySelectorAll("script[data-linara-chat]")).toHaveLength(1);
    expect((frame.contentWindow as TawkWindow).Tawk_API?.visitor?.email).toBe("jo@example.com");
  });

  it("does nothing, and offers nothing, when the build has no Tawk ids", async () => {
    vi.stubEnv("VITE_TAWK_WIDGET_ID", "");
    expect(supportChatAvailable()).toBe(false);
    await openManagerSupportChat("tok", "Chat with support");
    expect(getVisitor).not.toHaveBeenCalled();
    expect(scripts()).toHaveLength(0);
  });
});

// QA 2026-12-14 (E7): an ad blocker or a dropped connection left "Chat with
// support" doing nothing at all, and every later try did nothing either.
describe("when the chat can't load", () => {
  const blocked = () => scripts()[0]!.dispatchEvent(new Event("error"));
  const MESSAGE = /chat couldn't open/i;

  it("says so when the script is blocked", async () => {
    await openManagerSupportChat(null, "Chat with support");
    blocked();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error.mock.calls[0]![0]).toMatch(MESSAGE);
  });

  it("tries again on the next tap, and opens once it loads", async () => {
    await openManagerSupportChat(null, "Chat with support");
    blocked();
    expect(scripts()).toHaveLength(0);
    await openManagerSupportChat(null, "Chat with support");
    expect(scripts()).toHaveLength(1);
    const a = api()!;
    Object.assign(a, { showWidget: vi.fn(), hideWidget: vi.fn(), maximize: vi.fn() });
    a.onLoad!();
    expect(a.maximize).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("says so when the script loads but the chat never starts", async () => {
    vi.useFakeTimers();
    await openManagerSupportChat(null, "Chat with support");
    vi.advanceTimersByTime(14_000);
    expect(toast.error).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when the chat opened in time", async () => {
    vi.useFakeTimers();
    await openManagerSupportChat(null, "Chat with support");
    const a = api()!;
    Object.assign(a, { showWidget: vi.fn(), hideWidget: vi.fn(), maximize: vi.fn() });
    a.onLoad!();
    vi.advanceTimersByTime(60_000);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("the landing page's bubble failing to load says nothing: nobody asked for the chat", async () => {
    vi.useFakeTimers();
    const { buildTawkConfig, showChatBubble } = await import("@/lib/support-chat/tawk");
    showChatBubble(window, document, buildTawkConfig());
    blocked();
    vi.advanceTimersByTime(60_000);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("on a phone, closes the empty chat window and says so", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14)");
    await openManagerSupportChat(null, "Chat with support");
    const panel = document.querySelector<HTMLElement>("[data-linara-chat-panel]")!;
    const inner = panel.querySelector("iframe")!.contentDocument!;
    inner.querySelector("script[data-linara-chat]")!.dispatchEvent(new Event("error"));
    expect(panel.dataset.state).toBe("closed");
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});
