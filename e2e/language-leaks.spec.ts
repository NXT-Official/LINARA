import { existsSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { session } from "./deep/cleanup";
import { HAS_MANAGER, MONEY_SECTION_ENABLED } from "./helpers";

// Every manager screen, in the two languages that share no letters with English,
// must show no English UI text, on its own line or inside a translated one.
// Plan names and descriptions come from the database (marketing's words), so
// they are allowed. So is what the household typed itself, read from its rows.
const ROUTES = [
  "/manager/pass",
  "/manager/schedule",
  "/manager/pantry",
  ...(MONEY_SECTION_ENABLED ? ["/manager/money"] : []),
  "/manager/people",
  "/manager/plan",
];
const ALLOWED = [
  /\b(Linara|GCash|Maya|Xendit|PHP|QR Ph|SSS|SIL|PhilHealth|Pag-IBIG)\b/gi,
  /Everything in (Pro|Normal|Free).*/g,
  /\bRA \d+/g,
  // Language names are shown in their own language on purpose.
  /\b(English|Filipino|Español)(?![A-Za-z])/g,
  // Plan names and descriptions are the catalog's (marketing's words); the catalog may still carry the old
  // names (Normal, Extra kasambahay) until marketing updates it.
  /\b(Free|Pro|Normal|Premium|Extra household|Extra member|Extra kasambahay)\b/g,
  // The dev project's manager and other households, which the rows below don't name.
  /^(QA|Test) \S+( \S+)?$/g,
  // A payment's reference number.
  /\b[0-9a-f]{24}\b/g,
];

/** What people typed into this household: shown as typed in every language. Read only. */
const TYPED: [table: string, columns: string[]][] = [
  ["tickets", ["title"]],
  ["appointments", ["title", "location"]],
  ["pantry_items", ["name", "unit"]],
  ["grocery_items", ["name", "unit"]],
  ["helper_profiles", ["name", "station", "invite_code"]],
  ["household_stations", ["name"]],
  ["household_teams", ["name"]],
  ["household_labels", ["name"]],
  ["household_places", ["name", "detail"]],
];

async function typedByHousehold(): Promise<string[]> {
  if (!process.env.SUPABASE_URL && existsSync(".env")) process.loadEnvFile(".env");
  const { token, householdId } = session();
  const get = async (path: string) => {
    const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
      headers: { apikey: process.env.SUPABASE_ANON_KEY ?? "", Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`Reading ${path}: ${res.status} ${await res.text()}`);
    return (await res.json()) as Record<string, string | null>[];
  };
  const rows = await Promise.all([
    get("households?select=name"),
    ...TYPED.map(([table, columns]) =>
      get(`${table}?household_id=eq.${householdId}&select=${columns.join(",")}`),
    ),
  ]);
  const values = rows.flat().flatMap((row) => Object.values(row).filter((v) => !!v) as string[]);
  // "Lorna Yaya" is also shown as "Lorna"; one "pcs" as "1 pc".
  const short = rows[1 + TYPED.findIndex(([table]) => table === "helper_profiles")].flatMap((h) =>
    (h.name ?? "").split(/\s+/),
  );
  return [...new Set([...values, ...short, "pc"])]
    .filter((v) => /[A-Za-z]/.test(v))
    .sort((a, b) => b.length - a.length);
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The English left in a line once names, brands and typed text are taken out. */
function englishIn(line: string, typed: RegExp[]): boolean {
  let rest = line;
  for (const re of [...typed, ...ALLOWED]) rest = rest.replace(re, " ");
  return /[A-Za-z]{3,}|\b[AP]M\b/.test(rest);
}

test.skip(!HAS_MANAGER, "Set E2E_MANAGER_EMAIL and E2E_MANAGER_PASSWORD to run these.");

for (const loc of ["zh-CN", "ja"]) {
  test(`no English UI text in ${loc}`, async ({ page, context, baseURL }) => {
    test.setTimeout(180_000);
    const typed = (await typedByHousehold()).map(
      (v) => new RegExp(`(?<![A-Za-z])${escaped(v)}(?![A-Za-z])`, "g"),
    );
    await context.addCookies([{ name: "linara_locale", value: loc, url: baseURL! }]);
    const found = new Set<string>();
    for (const route of ROUTES) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("html")).toHaveAttribute("lang", loc);
      const tabs = page.getByRole("tab");
      const n = await tabs.count();
      for (let i = -1; i < n; i++) {
        if (i >= 0) {
          await tabs
            .nth(i)
            .click()
            .catch(() => {});
          await page.waitForTimeout(400);
        }
        const text = await page.evaluate(() => document.body.innerText);
        for (const line of text.split("\n")) {
          const l = line.trim();
          if (!englishIn(l, typed)) continue;
          found.add(`${route} | ${l.slice(0, 120)}`);
        }
      }
    }
    expect([...found]).toEqual([]);
  });
}
