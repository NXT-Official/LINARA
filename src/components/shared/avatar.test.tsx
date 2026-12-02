// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Avatar } from "./avatar";
import { avatarTint } from "./avatar.utils";

afterEach(cleanup);

describe("avatarTint", () => {
  it("gives the same tint for the same key across 1,000 calls", () => {
    const first = avatarTint("person-42");
    for (let i = 0; i < 1000; i++) expect(avatarTint("person-42")).toBe(first);
  });

  it("uses all four tints over 200 random keys", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(avatarTint(crypto.randomUUID()));
    expect([...seen].sort()).toEqual(["apricot", "blue", "grey", "sage"]);
  });

  it("survives empty, emoji and CJK keys", () => {
    for (const k of ["", "👩🏽‍🦰", "田中", "\u0000"]) {
      expect(["sage", "apricot", "blue", "grey"]).toContain(avatarTint(k));
      expect(avatarTint(k)).toBe(avatarTint(k));
    }
  });
});

describe("Avatar", () => {
  it("keeps the legacy call working and hides from assistive tech", () => {
    const { container } = render(<Avatar initials="LM" />);
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    expect(container.textContent).toBe("LM");
  });

  it("shows at most two characters, counting emoji and CJK as one", () => {
    const { container } = render(<Avatar initials="ABCD" />);
    expect(container.textContent).toBe("AB");
    cleanup();
    const r2 = render(<Avatar initials="田中太郎" />);
    expect(r2.container.textContent).toBe("田中");
    cleanup();
    const r3 = render(<Avatar initials="🙂🙃🙂" />);
    expect(r3.container.textContent).toBe("🙂🙃");
  });

  it("shows one initial with `single`, counting emoji and CJK as one", () => {
    for (const [given, want] of [
      ["LM", "L"],
      ["田中", "田"],
      ["🙂🙃", "🙂"],
      ["", ""],
    ] as const) {
      const { container } = render(<Avatar single initials={given} />);
      expect(container.textContent).toBe(want);
      cleanup();
    }
  });

  it("renders empty initials without crashing", () => {
    const { container } = render(<Avatar initials="" />);
    expect(container.textContent).toBe("");
  });

  it("exposes a name when label is given", () => {
    render(<Avatar initials="LM" label="Lorna M." />);
    expect(screen.getByRole("img", { name: "Lorna M." })).toBeTruthy();
  });

  it("same colorKey gives the same look regardless of initials", () => {
    const a = render(<Avatar initials="AA" colorKey="p-1" />).container.innerHTML;
    cleanup();
    const b = render(<Avatar initials="ZZ" colorKey="p-1" />).container.firstElementChild!
      .className;
    expect(a).toContain(b);
  });

  it("sizes 28, 32, 40", () => {
    const get = (size: "sm" | "md" | "lg") => {
      const c = render(<Avatar initials="A" size={size} />).container.firstElementChild!.className;
      cleanup();
      return c;
    };
    expect(get("sm")).toContain("h-7");
    expect(get("md")).toContain("h-8");
    expect(get("lg")).toContain("h-10");
  });
});
