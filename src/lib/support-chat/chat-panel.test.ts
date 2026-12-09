// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { closeChatPanel, openChatPanel, resetChatPanelForTests } from "./chat-panel";
import { readTawkConfig, type TawkWindow } from "./tawk";

const config = readTawkConfig("6745a1b2c3d4e5f6a7b8c9d0", "1ie2abcd3")!;
const LABEL = "Chat with support";

const panel = () => document.querySelector<HTMLElement>("[data-linara-chat-panel]");
const frames = () =>
  Array.from(document.querySelectorAll<HTMLIFrameElement>("[data-linara-chat-panel] iframe"));
const frameWin = () => frames()[0].contentWindow as TawkWindow;
const frameScripts = () =>
  frames()[0].contentDocument!.querySelectorAll("script[data-linara-chat]");

/** Stands in for Tawk finishing its start inside the frame. */
function finishLoading() {
  const api = frameWin().Tawk_API!;
  const calls: string[] = [];
  api.maximize = () => calls.push("maximize");
  api.showWidget = () => calls.push("show");
  api.hideWidget = () => calls.push("hide");
  api.setAttributes = () => calls.push("attrs");
  api.onLoad?.();
  return calls;
}

afterEach(() => {
  resetChatPanelForTests();
  vi.useRealTimers();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
  delete (window as TawkWindow).Tawk_API;
});

describe("openChatPanel", () => {
  it("opens a labelled window holding Tawk in its own frame", () => {
    openChatPanel(window, document, config, undefined, LABEL);
    const dialog = panel()!;
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-label")).toBe(LABEL);
    expect(dialog.dataset.state).toBe("open");
    expect(frames()).toHaveLength(1);
    expect(frames()[0].title).toBe(LABEL);
    expect((frameScripts()[0] as HTMLScriptElement).src).toBe(config.embedUrl);
  });

  it("never runs Tawk on the page itself, so it can't lock or resize the page", () => {
    openChatPanel(window, document, config, undefined, LABEL);
    expect(document.head.querySelectorAll("script[data-linara-chat]")).toHaveLength(0);
    expect((window as TawkWindow).Tawk_API).toBeUndefined();
    expect(document.body.getAttribute("style")).toBeNull();
  });

  it("names the manager to the support team inside the frame", () => {
    openChatPanel(
      window,
      document,
      config,
      { name: "Ana", email: "ana@example.com", hash: "h1" },
      LABEL,
    );
    expect(frameWin().Tawk_API?.visitor).toEqual({
      name: "Ana",
      email: "ana@example.com",
      hash: "h1",
    });
  });

  it("opens Tawk's chat as soon as Tawk has loaded", () => {
    openChatPanel(window, document, config, undefined, LABEL);
    expect(finishLoading()).toContain("maximize");
  });

  it("closes when the chat is closed inside Tawk, and gives focus back", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    openChatPanel(window, document, config, undefined, LABEL);
    finishLoading();
    frameWin().Tawk_API!.onChatMinimized?.();
    expect(panel()!.dataset.state).toBe("closed");
    expect(document.activeElement).toBe(opener);
  });

  it("closes on a tap outside the window", () => {
    openChatPanel(window, document, config, undefined, LABEL);
    document.querySelector<HTMLElement>("[data-linara-chat-scrim]")!.click();
    expect(panel()!.dataset.state).toBe("closed");
  });

  it("closes on Escape", () => {
    openChatPanel(window, document, config, undefined, LABEL);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(panel()!.dataset.state).toBe("closed");
  });

  it("hides the closed window once it has slid away, keeping the chat alive", () => {
    vi.useFakeTimers();
    openChatPanel(window, document, config, undefined, LABEL);
    closeChatPanel(document);
    expect(panel()!.hidden).toBe(false); // still animating out
    vi.advanceTimersByTime(400);
    expect(panel()!.hidden).toBe(true);
    expect(frames()).toHaveLength(1);
  });

  it("reopens the same chat, opening it again, without a second frame or script", () => {
    openChatPanel(window, document, config, undefined, LABEL);
    const calls = finishLoading();
    closeChatPanel(document);
    openChatPanel(window, document, config, undefined, LABEL);
    expect(panel()!.dataset.state).toBe("open");
    expect(panel()!.hidden).toBe(false);
    expect(frames()).toHaveLength(1);
    expect(frameScripts()).toHaveLength(1);
    expect(calls.filter((c) => c === "maximize")).toHaveLength(2);
  });

  it("does nothing without a config", () => {
    openChatPanel(window, document, null, undefined, LABEL);
    expect(panel()).toBeNull();
  });
});
