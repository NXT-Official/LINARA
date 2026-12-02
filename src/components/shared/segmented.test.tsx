// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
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
  it("draws the 40px pill and 44px track only for size lg, and still reports taps", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Segmented label="Layout" options={OPTIONS} value="a" onChange={onChange} />,
    );
    const md = screen.getByRole("radio", { name: "チーム" });
    expect(md.className).not.toContain("min-h-10");
    rerender(
      <Segmented label="Layout" options={OPTIONS} value="a" onChange={onChange} size="lg" />,
    );
    const lg = screen.getByRole("radio", { name: "チーム" });
    expect(lg.className).toContain("min-h-10");
    expect(screen.getByRole("radiogroup", { name: "Layout" }).className).toContain("border");
    fireEvent.click(lg);
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("exposes the chosen option with aria-checked and reports a tap", () => {
    const onChange = vi.fn();
    render(<Segmented label="Layout" options={OPTIONS} value="a" onChange={onChange} />);
    expect(screen.getByRole("radio", { name: "Every team" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getByRole("radio", { name: "チーム" }).getAttribute("aria-checked")).toBe(
      "false",
    );
    fireEvent.click(screen.getByRole("radio", { name: "チーム" }));
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("reports every tap, including a double tap, and names the group", () => {
    const onChange = vi.fn();
    render(<Segmented label="Layout" options={OPTIONS} value="a" onChange={onChange} />);
    const btn = screen.getByRole("radio", { name: "チーム" });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("radiogroup", { name: "Layout" })).toBeTruthy();
  });

  it("renders an empty option list without crashing", () => {
    render(<Segmented label="Layout" options={[]} value={"a" as never} onChange={() => {}} />);
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
  });

  it("chosen option is a white pill with Bold ink words, others are muted, on a grey track", () => {
    render(<Segmented label="Layout" options={OPTIONS} value="a" onChange={() => {}} />);
    const on = screen.getByRole("radio", { name: "Every team" });
    const off = screen.getByRole("radio", { name: "チーム" });
    expect(on.className).toContain("bg-white");
    expect(on.className).toContain("font-bold");
    expect(off.className).toContain("text-muted-ink");
    expect(off.className).not.toContain("bg-white");
    expect(screen.getByRole("radiogroup", { name: "Layout" }).className).toContain("bg-grey-chip");
  });

  it("fills the track with equal-width options by default, natural widths with equal={false}", () => {
    const { rerender } = render(
      <Segmented label="Layout" options={OPTIONS} value="a" onChange={() => {}} />,
    );
    for (const b of screen.getAllByRole("radio")) expect(b.className).toContain("flex-1");
    rerender(
      <Segmented label="Layout" options={OPTIONS} value="a" onChange={() => {}} equal={false} />,
    );
    for (const b of screen.getAllByRole("radio")) expect(b.className).not.toContain("flex-1");
  });

  it("truncates a very long label instead of overflowing the track", () => {
    render(<Segmented label="Layout" options={OPTIONS} value="c" onChange={() => {}} />);
    const long = screen.getByText("x".repeat(120));
    expect(long.className).toContain("truncate");
    expect(long.closest("button")!.className).toContain("min-w-0");
  });

  it("is one Tab stop: only the chosen option is tabbable", () => {
    render(<Segmented label="Layout" options={OPTIONS} value="b" onChange={() => {}} />);
    expect(screen.getAllByRole("radio").map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
  });

  it("falls back to the first option as the tab stop when the value is not an option", () => {
    render(
      <Segmented label="Layout" options={OPTIONS} value={"zzz" as never} onChange={() => {}} />,
    );
    expect(screen.getAllByRole("radio").map((r) => r.tabIndex)).toEqual([0, -1, -1]);
  });

  it("moves with the arrow keys, wrapping, and Home and End, choosing as it goes", () => {
    const onChange = vi.fn();
    render(<Segmented label="Layout" options={OPTIONS} value="a" onChange={onChange} />);
    const key = (k: string, from: string) =>
      fireEvent.keyDown(screen.getByRole("radio", { name: from }), { key: k });
    key("ArrowRight", "Every team");
    expect(onChange).toHaveBeenLastCalledWith("b");
    key("ArrowLeft", "Every team");
    expect(onChange).toHaveBeenLastCalledWith("c");
    key("ArrowDown", "Every team");
    expect(onChange).toHaveBeenLastCalledWith("b");
    key("ArrowUp", "Every team");
    expect(onChange).toHaveBeenLastCalledWith("c");
    key("End", "Every team");
    expect(onChange).toHaveBeenLastCalledWith("c");
    key("Home", "Every team");
    expect(onChange).toHaveBeenLastCalledWith("a");
    // Other keys do nothing.
    onChange.mockClear();
    key("a", "Every team");
    key("Tab", "Every team");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("moves focus to the option it chose", () => {
    const Harness = () => {
      const [v, setV] = useState<"a" | "b" | "c">("a");
      return <Segmented label="Layout" options={OPTIONS} value={v} onChange={setV} />;
    };
    render(<Harness />);
    const first = screen.getByRole("radio", { name: "Every team" });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    const next = screen.getByRole("radio", { name: "チーム" });
    expect(document.activeElement).toBe(next);
    expect(next.getAttribute("aria-checked")).toBe("true");
    expect(next.tabIndex).toBe(0);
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
