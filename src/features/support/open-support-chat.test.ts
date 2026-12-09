// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetChatForTests, type TawkWindow } from "@/lib/support-chat/tawk";

const getVisitor = vi.fn();
vi.mock("./support-visitor.actions", () => ({ getSupportVisitorFn: getVisitor }));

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
  resetChatForTests();
  document.head.innerHTML = "";
  delete (window as TawkWindow).Tawk_API;
});

describe("openManagerSupportChat", () => {
  it("asks the server who is signed in, with the session token, and names them", async () => {
    getVisitor.mockResolvedValue({ name: "Jo", email: "jo@example.com", hash: "a".repeat(64) });
    await openManagerSupportChat("tok");
    expect(getVisitor).toHaveBeenCalledWith({ data: { token: "tok" } });
    expect(api()?.visitor).toEqual({ name: "Jo", email: "jo@example.com", hash: "a".repeat(64) });
    expect(scripts()).toHaveLength(1);
  });

  it("still opens the chat, anonymous, when the server lookup fails", async () => {
    getVisitor.mockRejectedValue(new Error("offline"));
    await openManagerSupportChat("tok");
    expect(scripts()).toHaveLength(1);
    expect(api()?.visitor).toBeUndefined();
  });

  it("still opens it when the server says no one is signed in", async () => {
    getVisitor.mockResolvedValue(null);
    await openManagerSupportChat("expired");
    expect(scripts()).toHaveLength(1);
    expect(api()?.visitor).toBeUndefined();
  });

  it("does not call the server without a token", async () => {
    await openManagerSupportChat(null);
    expect(getVisitor).not.toHaveBeenCalled();
    expect(scripts()).toHaveLength(1);
  });

  it("does nothing, and offers nothing, when the build has no Tawk ids", async () => {
    vi.stubEnv("VITE_TAWK_WIDGET_ID", "");
    expect(supportChatAvailable()).toBe(false);
    await openManagerSupportChat("tok");
    expect(getVisitor).not.toHaveBeenCalled();
    expect(scripts()).toHaveLength(0);
  });
});
