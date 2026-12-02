import { describe, expect, it } from "vitest";

import { flagFieldLabel } from "./people-ui.utils";

// A stand-in for the translator: returns the key, so the mapping itself is what is tested.
const t = ((key: string) => key) as unknown as Parameters<typeof flagFieldLabel>[1];

describe("flagFieldLabel", () => {
  it.each([
    ["wage", "people.flagFieldWage"],
    ["shift", "people.flagFieldShift"],
    ["restDay", "people.flagFieldRestDay"],
    ["station", "people.flagFieldStation"],
  ])("names the flagged term %s in words, never the raw field name", (field, key) => {
    expect(flagFieldLabel(field, t)).toBe(key);
  });

  it.each(["", "leave", "RESTDAY", "wage ", "<b>x</b>", "工资"])(
    "shows an unknown field %j as sent, so a new field is never hidden",
    (field) => {
      expect(flagFieldLabel(field, t)).toBe(field);
    },
  );
});
