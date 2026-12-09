// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { loadTawk, readTawkConfig, type TawkWindow } from "./tawk";

const P = "6745a1b2c3d4e5f6a7b8c9d0";
const W = "1ie2abcd3";

afterEach(() => {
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
