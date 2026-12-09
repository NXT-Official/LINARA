import { describe, expect, it } from "vitest";

import {
  contentSecurityPolicy,
  cspDirectives,
  securityHeaders,
  withSecurityHeaders,
} from "./security-headers";

const SUPABASE = "https://abcd1234.supabase.co";
const prod = { nonce: "NONCE123", supabaseUrl: SUPABASE, dev: false } as const;

describe("withSecurityHeaders", () => {
  it("adds the headers and keeps the response as it was", async () => {
    const res = withSecurityHeaders(
      new Response("<p>hi</p>", { status: 201, headers: { "content-type": "text/html" } }),
      prod,
    );
    expect(res.status).toBe(201);
    expect(await res.text()).toBe("<p>hi</p>");
    for (const [name, value] of Object.entries(securityHeaders(prod))) {
      expect(res.headers.get(name)).toBe(value);
    }
  });

  it("leaves a header the response already set", () => {
    const res = withSecurityHeaders(
      new Response(null, { headers: { "referrer-policy": "no-referrer" } }),
    );
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("keeps a redirect a redirect", () => {
    const res = withSecurityHeaders(
      new Response(null, { status: 307, headers: { location: "/login" } }),
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/login");
  });
});

describe("the policy", () => {
  const csp = contentSecurityPolicy(prod);
  const d = cspDirectives(prod);

  it("has the required directives", () => {
    expect(d["default-src"]).toEqual(["'self'"]);
    expect(d["frame-ancestors"]).toEqual(["'none'"]);
    expect(d["base-uri"]).toEqual(["'self'"]);
    expect(d["form-action"]).toEqual(["'self'"]);
    expect(d["object-src"]).toEqual(["'none'"]);
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("allows scripts from itself and this response's nonce only, never inline or eval", () => {
    expect(d["script-src"]).toEqual(["'self'", "'nonce-NONCE123'"]);
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
  });

  it("names the Supabase host from the environment, https and wss", () => {
    expect(d["connect-src"]).toEqual(
      expect.arrayContaining(["'self'", SUPABASE, "wss://abcd1234.supabase.co"]),
    );
    expect(d["img-src"]).toEqual(expect.arrayContaining(["'self'", "data:", "blob:", SUPABASE]));
  });

  it("allows Google Fonts and nothing else third-party", () => {
    expect(d["style-src"]).toContain("https://fonts.googleapis.com");
    expect(d["font-src"]).toContain("https://fonts.gstatic.com");
    expect(csp).not.toMatch(/xendit/i);
  });

  it("parses: every directive is `name sources`, separated by semicolons", () => {
    for (const part of csp.split("; ")) expect(part).toMatch(/^[a-z-]+( .+)?$/);
  });

  it("another host in the environment gives another policy", () => {
    const other = cspDirectives({ ...prod, supabaseUrl: "https://zzzz.supabase.co" });
    expect(other["connect-src"]).toContain("wss://zzzz.supabase.co");
    expect(other["connect-src"]).not.toContain(SUPABASE);
  });

  it("development allows the Vite sockets and no https upgrade; production does not allow them", () => {
    const dev = cspDirectives({ ...prod, dev: true });
    expect(dev["connect-src"]).toContain("ws://localhost:*");
    expect(dev).not.toHaveProperty("upgrade-insecure-requests");
    expect(d["connect-src"]).not.toContain("ws://localhost:*");
  });

  it("report-only mode reports the strict script-src and enforces one that lets the page run", () => {
    const h = securityHeaders({ ...prod, scriptMode: "report-only" });
    const enforced = h["Content-Security-Policy"].split("; ");
    // Replaces (not removes) script-src: without it scripts fall back to
    // default-src 'self', which blocks the framework's inline scripts.
    expect(enforced).toContain("script-src 'self' 'unsafe-inline'");
    // No nonce in it: a nonce makes the browser ignore 'unsafe-inline'.
    expect(h["Content-Security-Policy"]).not.toContain("nonce-");
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(h["Content-Security-Policy-Report-Only"]).toBe("script-src 'self' 'nonce-NONCE123'");
  });

  it("sends the other headers", () => {
    const h = securityHeaders(prod);
    expect(h["Permissions-Policy"]).toContain("camera=()");
    expect(h["Permissions-Policy"]).not.toContain("clipboard");
    expect(h["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(h["Cross-Origin-Resource-Policy"]).toBe("same-origin");
    expect(h["X-Frame-Options"]).toBe("DENY");
  });
});

describe("support chat (Tawk.to)", () => {
  const off = cspDirectives(prod);
  const on = cspDirectives({ ...prod, supportChat: true });
  const report = securityHeaders({ ...prod, supportChat: true, scriptMode: "report-only" });

  it("allows no Tawk host while the chat is not set up", () => {
    expect(JSON.stringify(off)).not.toContain("tawk.to");
    expect(off["frame-src"]).toEqual(["'none'"]);
  });

  it("allows Tawk's script, sockets, frames, images, styles, fonts and sounds when set up", () => {
    expect(on["script-src"]).toContain("https://*.tawk.to");
    expect(on["script-src"]).toContain("'nonce-NONCE123'");
    expect(on["connect-src"]).toEqual(
      expect.arrayContaining(["https://*.tawk.to", "wss://*.tawk.to"]),
    );
    expect(on["frame-src"]).toEqual(["https://*.tawk.to"]);
    for (const d of ["img-src", "style-src", "font-src", "media-src"]) {
      expect(on[d]).toContain("https://*.tawk.to");
    }
  });

  it("allows Tawk's emoji library from its CDN folder only, not the whole CDN", () => {
    const EMOJI = "https://cdn.jsdelivr.net/emojione/";
    expect(on["script-src"]).toContain(EMOJI);
    expect(on["img-src"]).toContain(EMOJI);
    expect(JSON.stringify(on)).not.toContain('"https://cdn.jsdelivr.net"');
    expect(JSON.stringify(on)).not.toContain('"https://cdn.jsdelivr.net/"');
    expect(JSON.stringify(off)).not.toContain("jsdelivr");
    expect(report["Content-Security-Policy"]).toContain(EMOJI);
  });

  it("keeps everything else as strict as before", () => {
    expect(on["frame-ancestors"]).toEqual(["'none'"]);
    expect(on["default-src"]).toEqual(["'self'"]);
    expect(on["object-src"]).toEqual(["'none'"]);
    expect(on["script-src"]).not.toContain("'unsafe-inline'");
    expect(on["script-src"]).not.toContain("'unsafe-eval'");
  });

  it("still lets the widget load when scripts are only reported", () => {
    expect(report["Content-Security-Policy-Report-Only"]).toContain("https://*.tawk.to");
    // The enforced fallback script-src must not block the widget either.
    expect(report["Content-Security-Policy"]).toContain(
      "script-src 'self' 'unsafe-inline' https://*.tawk.to",
    );
  });
});
