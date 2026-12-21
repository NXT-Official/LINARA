import { describe, expect, it } from "vitest";

import { keyModeProblem } from "./key-mode";

const TEST_KEY = "xnd_development_abc";
const LIVE_KEY = "xnd_production_abc";

describe("a live Xendit key charges nobody until XENDIT_LIVE says so", () => {
  it.each([undefined, "", "false", "TRUE", "1", "yes", " true"])(
    "live key with XENDIT_LIVE=%j is refused",
    (flag) => {
      expect(keyModeProblem(LIVE_KEY, flag)).toMatch(/XENDIT_LIVE/);
    },
  );

  it("live key with XENDIT_LIVE=true is allowed", () => {
    expect(keyModeProblem(LIVE_KEY, "true")).toBeNull();
  });

  it("test key without the switch is allowed (dev and staging)", () => {
    expect(keyModeProblem(TEST_KEY, undefined)).toBeNull();
  });

  it("test key while XENDIT_LIVE=true is refused: plans would be handed out unpaid", () => {
    expect(keyModeProblem(TEST_KEY, "true")).toMatch(/test key/);
  });

  it("a key it can't recognise counts as live", () => {
    expect(keyModeProblem("something_else", undefined)).toMatch(/XENDIT_LIVE/);
  });

  it("never repeats the key in the message", () => {
    expect(keyModeProblem(LIVE_KEY, undefined)).not.toContain("xnd_production_abc");
    expect(keyModeProblem(TEST_KEY, "true")).not.toContain("xnd_development_abc");
  });
});
