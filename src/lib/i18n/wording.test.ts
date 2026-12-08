import { describe, expect, it } from "vitest";

import { RESOURCES } from "./resources";

/**
 * The wording rules from the Presko Haven reference ("Roles and wording"):
 * manager and member (never admin, helper, kasambahay), Primary Manager
 * (never main manager: marketing, 2026-12-08), household (never family),
 * Free / Pro / Premium (never Normal), Today (never the Pass),
 * "Sign in" (never "Log in"), British spelling, English that is English (no
 * Filipino feature names), and no em dashes in UI copy.
 *
 * Only `en` is scanned: it is the reference the other four are translated from.
 * The landing page has its own copy document and the legal text is under legal
 * review, so `landing.*` and `legal.*` are out of scope here.
 */

function flatten(node: unknown, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[key] = v;
    else Object.assign(out, flatten(v, key));
  }
  return out;
}

const EN = flatten(RESOURCES.en.translation);
const SCANNED = Object.entries(EN).filter(([k]) => !/^(landing|legal)\./.test(k));

type Rule = { name: string; re: RegExp };

const BANNED: Rule[] = [
  { name: "helper", re: /\bhelpers?\b/i },
  { name: "kasambahay", re: /\bkasambahays?\b/i },
  { name: "staff", re: /\bstaff\b/i },
  { name: "worker", re: /\bworkers?\b/i },
  { name: "admin", re: /\badmins?\b|\badministrators?\b/i },
  { name: "organiser", re: /\borgani[sz]ers?\b/i },
  { name: "employer", re: /\bemployers?\b/i },
  { name: "family", re: /\bfamil(y|ies)\b/i },
  {
    name: "main manager",
    re: /\bmain managers?\b|\bprimary or co\b|\bmake primary\b(?! manager)/i,
  },
  { name: "Normal", re: /\bNormal\b/ },
  { name: "Pass", re: /\bPass\b/ },
  { name: "utos", re: /\butos\b/i },
  { name: "Log in", re: /\blog ?in\b/i },
  { name: "em dash", re: /—/ },
  // British English.
  { name: "color", re: /\bcolor/i },
  { name: "canceled", re: /\bcanceled\b/i },
  { name: "-ize", re: /\borgani[z]/i },
];

/**
 * Legitimate exceptions, by exact key. Each says which banned word may stay
 * and why. Everything else must be clean.
 */
const ALLOWED: Record<string, { words: string[]; why: string }> = {
  // A reason for taking leave (a relative is ill), not a word for the household.
  "leave.reasonFamily": { words: ["family"], why: "leave reason: a relative, not the household" },
};

function scrub(text: string): string {
  return text
    .replace(/{[^}]*}/g, "")
    .replace(/Batas Kasambahay/g, "")
    .replace(/RA 10361/g, "");
}

function offences(key: string, text: string): string[] {
  // Placeholders like {helperName} are code, and the name of the law stays wherever it appears.
  const scrubbed = scrub(text);
  const allowed = ALLOWED[key]?.words ?? [];
  return BANNED.filter((r) => r.re.test(scrubbed) && !allowed.includes(r.name)).map((r) => r.name);
}

describe("en wording rules", () => {
  it("scans a real catalogue, and skips only landing and legal", () => {
    expect(SCANNED.length).toBeGreaterThan(1500);
    expect(SCANNED.some(([k]) => k.startsWith("landing."))).toBe(false);
    expect(SCANNED.some(([k]) => k.startsWith("legal."))).toBe(false);
    expect(SCANNED.some(([k]) => k === "tasks.doing")).toBe(true);
  });

  it("no en value uses a banned word, spelling or an em dash", () => {
    const bad = SCANNED.map(([k, v]) => [k, offences(k, v), v] as const).filter(
      ([, o]) => o.length > 0,
    );
    expect(bad.map(([k, o, v]) => `${k} [${o.join(", ")}]: ${v}`)).toEqual([]);
  });

  it("the role is Primary Manager everywhere, the landing page and Filipino included", () => {
    expect(EN["people.roleLabelPrimary"]).toBe("Primary Manager");
    for (const locale of ["en", "fil"] as const) {
      const all = Object.entries(flatten(RESOURCES[locale].translation));
      expect(all.filter(([, v]) => /\bmain managers?\b/i.test(v))).toEqual([]);
    }
  });

  it("every allow-list entry still names a real key that still needs it", () => {
    for (const [key, { words, why }] of Object.entries(ALLOWED)) {
      expect([key, why.trim() === ""]).toEqual([key, false]);
      expect([key, key in EN]).toEqual([key, true]);
      const text = scrub(EN[key]);
      for (const w of words) {
        const rule = BANNED.find((r) => r.name === w);
        expect([key, w, rule?.re.test(text)]).toEqual([key, w, true]);
      }
    }
  });

  it("the law is still named Batas Kasambahay where it appears", () => {
    const withLaw = SCANNED.filter(([, v]) => /kasambahay/i.test(v.replace(/{[^}]*}/g, "")));
    for (const [k, v] of withLaw) expect([k, /Batas Kasambahay/.test(v)]).toEqual([k, true]);
  });

  it("the four status chips read exactly To do, In progress, Done, On hold", () => {
    expect([
      EN["tasks.chipOpen"],
      EN["tasks.doing"],
      EN["tasks.doneLabel"],
      EN["tasks.onHold"],
    ]).toEqual(["To do", "In progress", "Done", "On hold"]);
    // The other places the same states are named must agree.
    expect(EN["tasks.toneDoing"]).toBe("In progress");
    expect(EN["tasks.toneHeld"]).toBe("On hold");
    expect(EN["tasks.toneDone"]).toBe("Done");
    expect(EN["tasks.doingLabel"]).toBe("In progress");
    expect(EN["tasks.chipDone"]).toBe("Done");
  });
});
