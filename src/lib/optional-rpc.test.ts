// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import {
  clearMissing,
  isKnownMissing,
  isMissingFeatureError,
  isMissingFunctionError,
  markMissing,
  resetMissing,
} from "./optional-rpc";

afterEach(() => resetMissing());

describe("missing-feature errors", () => {
  it("recognises a missing function, whichever layer answered", () => {
    expect(isMissingFunctionError({ code: "PGRST202" })).toBe(true);
    expect(isMissingFunctionError({ code: "42883" })).toBe(true);
  });

  it("counts a missing column as missing too, on a read (42703) and on a write (PGRST204)", () => {
    expect(isMissingFeatureError({ code: "42703" })).toBe(true);
    expect(isMissingFeatureError({ code: "PGRST204" })).toBe(true);
    expect(isMissingFeatureError({ code: "PGRST202" })).toBe(true);
  });

  it("never mistakes a real refusal for a missing feature", () => {
    for (const code of ["P0001", "42501", "23505", "PGRST301", "PGRST116", "", undefined, null]) {
      expect(isMissingFeatureError({ code, message: "Forbidden: only managers" })).toBe(false);
    }
    expect(isMissingFeatureError(null)).toBe(false);
    expect(isMissingFeatureError(undefined)).toBe(false);
  });
});

describe("session memory", () => {
  it("remembers a key, across a module reload (sessionStorage), until it is cleared", () => {
    expect(isKnownMissing("k")).toBe(false);
    markMissing("k");
    expect(isKnownMissing("k")).toBe(true);
    expect(sessionStorage.getItem("linara:db-lacks:k")).toBe("1");
    clearMissing("k");
    expect(isKnownMissing("k")).toBe(false);
    expect(sessionStorage.getItem("linara:db-lacks:k")).toBeNull();
  });

  it("keeps keys apart", () => {
    markMissing("a");
    expect(isKnownMissing("b")).toBe(false);
  });

  it("still answers when storage refuses", () => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("quota");
    };
    try {
      markMissing("q");
      expect(isKnownMissing("q")).toBe(true);
    } finally {
      Storage.prototype.setItem = original;
    }
  });
});
