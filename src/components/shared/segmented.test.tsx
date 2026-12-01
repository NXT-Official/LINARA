// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocaleProvider } from "@/lib/i18n/locale-context";

import { ListFilter } from "./list-filter";
import { Segmented } from "./segmented";

afterEach(cleanup);

const OPTIONS = [
  { key: "a", label: "Every team" },
  { key: "b", label: "チーム" },
  { key: "c", label: "x".repeat(120) },
] as const;

describe("Segmented", () => {
  it("exposes the chosen option with aria-pressed and reports a tap", () => {
    const onChange = vi.fn();
    render(<Segmented label="Layout" options={OPTIONS} value="a" onChange={onChange} />);
    expect(screen.getByRole("button", { name: "Every team" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(screen.getByRole("button", { name: "チーム" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
    fireEvent.click(screen.getByRole("button", { name: "チーム" }));
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("reports every tap, including a double tap, and names the group", () => {
    const onChange = vi.fn();
    render(<Segmented label="Layout" options={OPTIONS} value="a" onChange={onChange} />);
    const btn = screen.getByRole("button", { name: "チーム" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("group", { name: "Layout" })).toBeTruthy();
  });

  it("renders an empty option list without crashing", () => {
    render(<Segmented label="Layout" options={[]} value={"a" as never} onChange={() => {}} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("selected is green with white words, others are plain with a border", () => {
    render(<Segmented label="Layout" options={OPTIONS} value="a" onChange={() => {}} />);
    const on = screen.getByRole("button", { name: "Every team" }).firstElementChild!;
    const off = screen.getByRole("button", { name: "チーム" }).firstElementChild!;
    expect(on.className).toContain("bg-header-green");
    expect(on.className).toContain("text-white");
    expect(off.className).toContain("border-neutral-tint");
    expect(off.className).toContain("bg-background");
  });
});

describe("ListFilter", () => {
  const chips = [
    { key: "all", label: "All" },
    { key: "low", label: "Running low" },
  ];
  const show = (over: Partial<Parameters<typeof ListFilter>[0]> = {}) => {
    const props = {
      query: "",
      onQuery: vi.fn(),
      chips,
      active: "all",
      onChip: vi.fn(),
      label: "Search pantry",
      ...over,
    };
    render(
      <LocaleProvider initial="en">
        <ListFilter {...props} />
      </LocaleProvider>,
    );
    return props;
  };

  it("marks the active chip and passes a tap on another", () => {
    const p = show();
    expect(screen.getByRole("button", { name: "All" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Running low" }));
    expect(p.onChip).toHaveBeenCalledWith("low");
  });

  it("types into the search and clears it from the clear button", () => {
    const p = show({ query: "rice" });
    fireEvent.change(screen.getByLabelText("Search pantry"), { target: { value: "米" } });
    expect(p.onQuery).toHaveBeenCalledWith("米");
    fireEvent.click(screen.getByRole("button", { name: /clear/i }));
    expect(p.onQuery).toHaveBeenCalledWith("");
  });

  it("offers no clear button for an empty query", () => {
    show();
    expect(screen.queryByRole("button", { name: /clear/i })).toBeNull();
  });
});
