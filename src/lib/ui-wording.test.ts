import { describe, expect, it } from "vitest";

/** One word per thing, in every language the manager app speaks. */
const FILES = import.meta.glob<{ default: Record<string, unknown> }>("../locales/*/*.json", {
  eager: true,
});
const LANGS = ["en", "fil", "es", "zh-CN", "ja"];
function strings(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  return Object.entries(node as object).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
}
const copy = (lang: string, files: string[]) =>
  files.flatMap((f) => strings(FILES[`../locales/${lang}/${f}.json`]!.default));
const text = (lang: string, file: string, key: string) =>
  new Map(copy(lang, [file])).get(key) as string;

describe.each(LANGS)("wording in %s", (lang) => {
  it("calls a fixed event an event, never an appointment", () => {
    const app = copy(lang, ["appointments", "dashboard", "tasks", "plan", "people"]);
    expect(app.length).toBeGreaterThan(500);
    // {appointment} is a placeholder for the event's own title, never shown.
    const old = app.filter(([, s]) =>
      /appointment|\bcitas?\b|预约/i.test(s.replace(/\{\w+\}/g, "")),
    );
    expect(old).toEqual([]);
  });

  it("uses one name for making an invite code", () => {
    const make = text(lang, "people", "people.makeACode").replace("{value}", "").trim();
    expect(make).toBe(text(lang, "people", "people.generateInviteCode"));
  });

  it("has a submit label for a task that is not for today", () => {
    const today = text(lang, "tasks", "tasks.addToBoard");
    const later = text(lang, "tasks", "tasks.addToSchedule");
    expect(later).toBeTruthy();
    expect(later).not.toBe(today);
  });
});

it("writes Learn more, member counts and team names in sentence case, without &", () => {
  const all = Object.keys(FILES)
    .filter((f) => f.includes("/en/") && !f.includes("legal"))
    .flatMap((f) => strings(FILES[f]!.default));
  expect(all.filter(([, s]) => /Learn More|\} Members?\b|Teams &/.test(s))).toEqual([]);
});
