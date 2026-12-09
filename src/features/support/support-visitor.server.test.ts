import { describe, expect, it } from "vitest";

import { signVisitorEmail } from "./support-visitor.server";

describe("signVisitorEmail", () => {
  it("is HMAC-SHA256 in hex (published test vector)", () => {
    expect(signVisitorEmail("The quick brown fox jumps over the lazy dog", "key")).toBe(
      "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8",
    );
  });

  it("signs the email, not the key", () => {
    expect(signVisitorEmail("a@example.com", "k1")).not.toBe(
      signVisitorEmail("b@example.com", "k1"),
    );
    expect(signVisitorEmail("a@example.com", "k1")).not.toBe(
      signVisitorEmail("a@example.com", "k2"),
    );
  });

  it.each([
    ["no key", "a@example.com", undefined],
    ["blank key", "a@example.com", "   "],
    ["no email", null, "k"],
    ["blank email", "  ", "k"],
  ])("gives no signature with %s", (_l, email, key) => {
    expect(signVisitorEmail(email, key)).toBeNull();
  });

  it("handles unicode and very long emails without throwing", () => {
    expect(signVisitorEmail(`ñ${"a".repeat(10_000)}@example.com`, "k")).toMatch(/^[0-9a-f]{64}$/);
  });
});
