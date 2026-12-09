// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import {
  hideChatBubble,
  isPhoneBrowser,
  loadTawk,
  openSupportChat,
  readTawkConfig,
  resetChatForTests,
  showChatBubble,
  type TawkWindow,
} from "./tawk";

const P = "6745a1b2c3d4e5f6a7b8c9d0";
const W = "1ie2abcd3";

afterEach(() => {
  resetChatForTests();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  delete (window as TawkWindow).Tawk_API;
  delete (window as TawkWindow).Tawk_LoadStart;
});

describe("readTawkConfig", () => {
  it("builds the embed URL from the two ids", () => {
    expect(readTawkConfig(P, W)).toEqual({
      propertyId: P,
      widgetId: W,
      embedUrl: `https://embed.tawk.to/${P}/${W}`,
    });
  });

  it("trims what was pasted", () => {
    expect(readTawkConfig(`  ${P}\n`, ` ${W} `)?.embedUrl).toBe(`https://embed.tawk.to/${P}/${W}`);
  });

  it.each([
    ["missing property", undefined, W],
    ["missing widget", P, undefined],
    ["empty", "", ""],
    ["blank", "   ", W],
    ["a path in the id", `${P}/../evil`, W],
    ["a URL instead of an id", `https://evil.example/${P}`, W],
    ["quotes", `${P}"`, W],
    ["unicode", `${P}é`, W],
    ["far too long", "a".repeat(200), W],
    ["too short", "abc", W],
    ["widget with a slash", P, "a/b"],
  ])("refuses %s", (_label, p, w) => {
    expect(readTawkConfig(p, w)).toBeNull();
  });
});

describe("loadTawk", () => {
  const config = readTawkConfig(P, W)!;
  const scripts = () => Array.from(document.querySelectorAll("script[data-linara-chat]"));

  it("adds one async script from the embed URL", () => {
    expect(loadTawk(window, document, config)).toBe(true);
    const [s] = scripts() as HTMLScriptElement[];
    expect(scripts()).toHaveLength(1);
    expect(s.src).toBe(config.embedUrl);
    expect(s.async).toBe(true);
    expect((window as TawkWindow).Tawk_API).toBeDefined();
  });

  it("adds it only once, however often it is called", () => {
    loadTawk(window, document, config);
    loadTawk(window, document, config);
    loadTawk(window, document, config, { name: "Ana", email: "ana@example.com", hash: "h" });
    expect(scripts()).toHaveLength(1);
  });

  it("sets the visitor before the script is added, so Tawk can read it", () => {
    loadTawk(window, document, config, { name: "Ana Cruz", email: "ana@example.com", hash: "abc" });
    expect((window as TawkWindow).Tawk_API?.visitor).toEqual({
      name: "Ana Cruz",
      email: "ana@example.com",
      hash: "abc",
    });
  });

  it("sends no visitor when signed out", () => {
    loadTawk(window, document, config);
    expect((window as TawkWindow).Tawk_API?.visitor).toBeUndefined();
  });

  it("drops an email it has no signature for", () => {
    loadTawk(window, document, config, { name: "Ana", email: "ana@example.com", hash: null });
    expect((window as TawkWindow).Tawk_API?.visitor).toEqual({ name: "Ana" });
  });

  it("gives the script the page's nonce", () => {
    const n = document.createElement("script");
    n.setAttribute("nonce", "N0NCE");
    (n as HTMLScriptElement).nonce = "N0NCE";
    document.head.appendChild(n);
    loadTawk(window, document, config);
    expect((scripts()[0] as HTMLScriptElement).nonce).toBe("N0NCE");
  });

  it("names a manager who signs in after the widget loaded, through the live widget", () => {
    loadTawk(window, document, config);
    const calls: unknown[] = [];
    (window as TawkWindow).Tawk_API!.setAttributes = (a) => calls.push(a);
    loadTawk(window, document, config, { name: "Ana", email: "ana@example.com", hash: "h1" });
    expect(calls).toEqual([{ name: "Ana", email: "ana@example.com", hash: "h1" }]);
    expect(scripts()).toHaveLength(1);
  });

  it("does not send an unsigned email to the live widget", () => {
    loadTawk(window, document, config);
    const calls: unknown[] = [];
    (window as TawkWindow).Tawk_API!.setAttributes = (a) => calls.push(a);
    loadTawk(window, document, config, { name: "Ana", email: "ana@example.com", hash: null });
    expect(calls).toEqual([]);
  });

  it("does nothing without a config", () => {
    expect(loadTawk(window, document, null)).toBe(false);
    expect(scripts()).toHaveLength(0);
  });
});

/** Stands in for what Tawk adds to Tawk_API once its script has started. */
function finishLoading() {
  const api = (window as TawkWindow).Tawk_API!;
  const calls: string[] = [];
  api.showWidget = () => calls.push("show");
  api.hideWidget = () => calls.push("hide");
  api.maximize = () => calls.push("maximize");
  api.setAttributes = () => calls.push("attrs");
  api.onLoad?.();
  return calls;
}

describe("where the chat shows", () => {
  const config = readTawkConfig(P, W)!;
  const scripts = () => document.querySelectorAll("script[data-linara-chat]");

  it("shows the bubble on the landing page", () => {
    showChatBubble(window, document, config);
    expect(scripts()).toHaveLength(1);
    expect(finishLoading()).toEqual(["show"]);
  });

  it("hides a landing-page bubble once a manager screen opens", () => {
    showChatBubble(window, document, config);
    const calls = finishLoading();
    hideChatBubble(window);
    expect(calls.at(-1)).toBe("hide");
  });

  it("hides it even when the manager screen opens before Tawk finishes loading", () => {
    showChatBubble(window, document, config);
    hideChatBubble(window);
    expect(finishLoading()).toEqual(["hide"]);
  });

  it("shows it again on going back to the landing page", () => {
    showChatBubble(window, document, config);
    const calls = finishLoading();
    hideChatBubble(window);
    showChatBubble(window, document, config);
    expect(calls.at(-1)).toBe("show");
    expect(scripts()).toHaveLength(1);
  });

  it("adds nothing on a manager screen until the button is tapped", () => {
    hideChatBubble(window);
    expect(scripts()).toHaveLength(0);
  });

  it("opens the chat window from the button, naming the manager, before Tawk has loaded", () => {
    openSupportChat(window, document, config, {
      name: "Ana",
      email: "ana@example.com",
      hash: "h1",
    });
    expect((window as TawkWindow).Tawk_API?.visitor).toEqual({
      name: "Ana",
      email: "ana@example.com",
      hash: "h1",
    });
    expect(finishLoading()).toEqual(["show", "maximize"]);
  });

  it("opens it the same way when Tawk is already loaded", () => {
    showChatBubble(window, document, config);
    const calls = finishLoading();
    hideChatBubble(window);
    calls.length = 0;
    openSupportChat(window, document, config, {
      name: "Ana",
      email: "ana@example.com",
      hash: "h1",
    });
    expect(calls).toEqual(["attrs", "show", "maximize"]);
    expect(scripts()).toHaveLength(1);
  });

  it("hides the bubble again when the manager closes the chat window", () => {
    openSupportChat(window, document, config);
    const calls = finishLoading();
    (window as TawkWindow).Tawk_API!.onChatMinimized?.();
    expect(calls.at(-1)).toBe("hide");
  });

  it("leaves the landing bubble up when the chat window there is closed", () => {
    showChatBubble(window, document, config);
    const calls = finishLoading();
    (window as TawkWindow).Tawk_API!.onChatMinimized?.();
    expect(calls).toEqual(["show"]);
  });

  it("opens the window once, not again on a later load or a second tap", () => {
    openSupportChat(window, document, config);
    const calls = finishLoading();
    (window as TawkWindow).Tawk_API!.onLoad?.();
    expect(calls.filter((c) => c === "maximize")).toHaveLength(1);
    openSupportChat(window, document, config);
    expect(calls.filter((c) => c === "maximize")).toHaveLength(2);
    expect(scripts()).toHaveLength(1);
  });

  it("does nothing without a config", () => {
    showChatBubble(window, document, null);
    openSupportChat(window, document, null);
    expect(scripts()).toHaveLength(0);
  });
});

describe("isPhoneBrowser", () => {
  // Phones get Linara's own chat panel: Tawk on the page itself goes full screen there.
  it.each([
    [
      "Android Chrome",
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36",
    ],
    [
      "the Android app's web view",
      "Mozilla/5.0 (Linux; Android 13; SM-A135F; wv) AppleWebKit/537.36 Version/4.0 Chrome/120.0 Mobile Safari/537.36",
    ],
    [
      "iPhone Safari",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1",
    ],
    [
      "an older iPad",
      "Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
    ],
  ])("says yes for %s", (_name, ua) => {
    expect(isPhoneBrowser(ua)).toBe(true);
  });

  it.each([
    [
      "Windows Chrome",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
    ],
    [
      "Mac Safari",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15",
    ],
    ["nothing at all", ""],
  ])("says no for %s", (_name, ua) => {
    expect(isPhoneBrowser(ua)).toBe(false);
  });
});
