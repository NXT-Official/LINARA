import { describe, expect, it } from "vitest";

import { translate, type MessageKey } from "@/lib/i18n/instance";

import { planDescription } from "./plan-description";
import { CATALOG } from "./plan.sample";

const t = (k: MessageKey) => translate("fil", k);

describe("a plan's description in the reader's language", () => {
  it("translates each description Linara ships", () => {
    for (const p of CATALOG) expect(planDescription(p.description, t)).not.toBe(p.description);
    expect(planDescription("Everything in Pro, plus the advanced features.", t)).toMatch(
      /^Lahat ng nasa Pro/,
    );
    // Live's wording for Pro since 2026-12-16.
    expect(planDescription("All the essentials for a household and its members.", t)).toMatch(
      /^Lahat ng mahalaga/,
    );
  });

  it("shows wording the console has since changed exactly as written", () => {
    for (const d of ["Everything in Pro, and priority support.", "toString", ""]) {
      expect(planDescription(d, t)).toBe(d);
    }
  });
});
