import { describe, expect, it } from "vitest";

import { cn } from "./utils";

const SIZES = [
  "text-screen-title",
  "text-date-line",
  "text-card-title",
  "text-switcher",
  "text-item",
  "text-body",
  "text-small",
  "text-chip",
];

describe("cn with the app type scale", () => {
  it.each(SIZES)("keeps %s next to a text colour", (size) => {
    expect(cn(size, "text-white").split(" ").sort()).toEqual([size, "text-white"].sort());
    expect(cn("text-header-green", size).split(" ").sort()).toEqual(
      [size, "text-header-green"].sort(),
    );
  });

  it("lets a later size replace an earlier one, and leaves the colour alone", () => {
    expect(cn("text-item text-white", "text-small")).toBe("text-white text-small");
    expect(cn("text-sm", "text-chip")).toBe("text-chip");
  });

  it("still lets a later colour replace an earlier colour", () => {
    expect(cn("text-white text-item", "text-muted-ink")).toBe("text-item text-muted-ink");
  });

  it("treats the app radii as radii, not as something else", () => {
    expect(cn("rounded-md", "rounded-card")).toBe("rounded-card");
    expect(cn("rounded-button", "rounded-full")).toBe("rounded-full");
  });
});
