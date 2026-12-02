import { describe, expect, it } from "vitest";

import { MAX_MONTHLY_WAGE, wageAmount, wageProblem } from "./wage-input";

describe("wageProblem", () => {
  it("lets an empty box be (the form just cannot be sent yet)", () => {
    expect(wageProblem("")).toBeNull();
    expect(wageProblem("   ")).toBeNull();
  });

  it("refuses a minus sign instead of rewriting -5 into 5", () => {
    expect(wageProblem("-5")).toBe("negative");
    expect(wageProblem("-0")).toBe("negative");
    expect(wageProblem("5-")).toBe("negative");
    expect(wageAmount("-5")).toBe(0);
  });

  it("refuses letters, decimals and symbols, which used to be stripped silently", () => {
    for (const v of ["abc", "5000.50", "5,000.50", "₱5000", "6e3", "1 000 000x", "٣٠٠٠"]) {
      expect(wageProblem(v), v).toBe("digits");
      expect(wageAmount(v), v).toBe(0);
    }
  });

  it("refuses zero, including 000", () => {
    expect(wageProblem("0")).toBe("zero");
    expect(wageProblem("000")).toBe("zero");
  });

  it("refuses a huge figure and accepts the limit", () => {
    expect(wageProblem(String(MAX_MONTHLY_WAGE + 1))).toBe("huge");
    expect(wageProblem("9".repeat(40))).toBe("huge");
    expect(wageProblem(String(MAX_MONTHLY_WAGE))).toBeNull();
  });

  it("accepts whole pesos, with thousands separators", () => {
    expect(wageProblem("6000")).toBeNull();
    expect(wageAmount("6000")).toBe(6000);
    expect(wageAmount("6,000")).toBe(6000);
    expect(wageAmount(" 6 000 ")).toBe(6000);
  });
});
