// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  ScreenHeaderAction,
  ScreenHeaderDay,
  ScreenHeaderDetail,
  ScreenHeaderProvider,
  ScreenHeaderTabs,
  ScreenHeaderTitle,
  useScreenHeaderState,
  type HeaderTab,
} from "./screen-header";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

/** A minimal stand-in for the top bar: the slot plus a readout of the claimed state. */
function Bar() {
  const { setSlot, hasTitle, hasTabs, overlap } = useScreenHeaderState();
  return (
    <header>
      <div ref={setSlot} data-testid="slot" />
      <output data-testid="state">{JSON.stringify({ hasTitle, hasTabs, overlap })}</output>
    </header>
  );
}
const state = () => JSON.parse(screen.getByTestId("state").textContent!) as Record<string, boolean>;

function Host({ children }: { children?: React.ReactNode }) {
  return (
    <ScreenHeaderProvider>
      <Bar />
      {children}
    </ScreenHeaderProvider>
  );
}

const TABS: HeaderTab[] = [
  { key: "plan", label: "Plan" },
  { key: "events", label: "Events" },
  { key: "shifts", label: "Shifts" },
  { key: "routines", label: "Routines" },
];

function TabsPage({
  tabs = TABS,
  onChange = () => {},
}: {
  tabs?: HeaderTab[];
  onChange?: (k: string) => void;
}) {
  const [v, setV] = useState(tabs[0]?.key ?? "");
  return (
    <ScreenHeaderTabs
      tabs={tabs}
      value={v}
      onChange={(k) => {
        setV(k);
        onChange(k);
      }}
      label="Schedule sections"
    />
  );
}

describe("header slot contract", () => {
  it("renders nothing, and does not crash, when there is no slot (no provider)", () => {
    const { container } = render(
      <>
        <ScreenHeaderTitle title="Pantry" />
        <ScreenHeaderTabs tabs={TABS} value="plan" onChange={() => {}} label="x" />
        <ScreenHeaderDay
          label="Today"
          date="Mon"
          onPrev={() => {}}
          onNext={() => {}}
          prevLabel="p"
          nextLabel="n"
        />
        <ScreenHeaderDetail onBack={() => {}} backLabel="Back" title="Lourdes" />
      </>,
    );
    expect(container.textContent).toBe("");
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("renders nothing when the provider has no slot element yet", () => {
    render(
      <ScreenHeaderProvider>
        <ScreenHeaderTitle title="Pantry" />
      </ScreenHeaderProvider>,
    );
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("puts the title in the slot and tells the bar a title is claimed", () => {
    render(
      <Host>
        <ScreenHeaderTitle title="Pantry" />
      </Host>,
    );
    const h1 = screen.getByRole("heading", { level: 1, name: "Pantry" });
    expect(screen.getByTestId("slot").contains(h1)).toBe(true);
    expect(state()).toEqual({ hasTitle: true, hasTabs: false, overlap: true });
  });

  it("releases the claim when the page unmounts", () => {
    const { rerender } = render(
      <Host>
        <ScreenHeaderTitle title="Pantry" />
      </Host>,
    );
    expect(state().hasTitle).toBe(true);
    rerender(<Host />);
    expect(state().hasTitle).toBe(false);
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("defaults to no overlap when tabs are present, and honours an explicit overlap", () => {
    const { rerender } = render(
      <Host>
        <ScreenHeaderTitle title="Schedule" />
        <TabsPage />
      </Host>,
    );
    expect(state()).toEqual({ hasTitle: true, hasTabs: true, overlap: false });
    rerender(
      <Host>
        <ScreenHeaderTitle title="Money" overlap={false} />
      </Host>,
    );
    expect(state()).toEqual({ hasTitle: true, hasTabs: false, overlap: false });
    rerender(
      <Host>
        <ScreenHeaderTitle title="Money" overlap />
        <TabsPage />
      </Host>,
    );
    expect(state().overlap).toBe(true);
  });

  it("keeps the title above the tabs whatever order the page renders them in", () => {
    render(
      <Host>
        <TabsPage />
        <ScreenHeaderTitle title="Schedule" />
      </Host>,
    );
    const slot = screen.getByTestId("slot");
    const orders = Array.from(slot.querySelectorAll<HTMLElement>("[data-header-piece]")).map((e) =>
      e.className.includes("order-1") ? 1 : 2,
    );
    expect(orders.sort()).toEqual([1, 2]);
    expect(
      screen.getByRole("heading", { level: 1 }).closest("[data-header-piece]")!.className,
    ).toContain("order-1");
    expect(screen.getByRole("tablist").closest("[data-header-piece]")!.className).toContain(
      "order-2",
    );
  });

  it("title with help opens a white bubble; without help there is no ? button", () => {
    const { rerender } = render(
      <Host>
        <ScreenHeaderTitle
          title="Pantry"
          help={{ title: "Pantry", body: "Stock list.", label: "About Pantry" }}
        />
      </Host>,
    );
    fireEvent.click(screen.getByRole("button", { name: "About Pantry" }));
    expect(screen.getByText("Stock list.")).toBeTruthy();
    rerender(
      <Host>
        <ScreenHeaderTitle title="Pantry" />
      </Host>,
    );
    expect(screen.queryByRole("button", { name: "About Pantry" })).toBeNull();
  });

  it("survives a very long and a CJK title by truncating, not widening", () => {
    render(
      <Host>
        <ScreenHeaderTitle title={"長い".repeat(200)} />
      </Host>,
    );
    expect(screen.getByRole("heading", { level: 1 }).className).toContain("truncate");
  });
});

describe("ScreenHeaderTabs", () => {
  it("is a tablist of tabs with the chosen one selected and roving tab stops", () => {
    render(
      <Host>
        <TabsPage />
      </Host>,
    );
    expect(screen.getByRole("tablist", { name: "Schedule sections" })).toBeTruthy();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual([
      "true",
      "false",
      "false",
      "false",
    ]);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1, -1]);
  });

  it("moves with the arrow keys, wrapping at both ends, and Home/End jump", () => {
    const onChange = vi.fn();
    render(
      <Host>
        <TabsPage onChange={onChange} />
      </Host>,
    );
    const list = screen.getByRole("tablist");
    const sel = () => screen.getByRole("tab", { selected: true }).textContent;
    screen.getAllByRole("tab")[0].focus();
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(sel()).toBe("Events");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Events" }));
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    expect(sel()).toBe("Routines");
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(sel()).toBe("Plan");
    fireEvent.keyDown(list, { key: "End" });
    expect(sel()).toBe("Routines");
    fireEvent.keyDown(list, { key: "Home" });
    expect(sel()).toBe("Plan");
    fireEvent.keyDown(list, { key: "a" });
    expect(sel()).toBe("Plan");
    expect(onChange).toHaveBeenCalledTimes(6);
  });

  it("reports every tap, including a double tap, and taps do not need the keyboard", () => {
    const onChange = vi.fn();
    render(
      <Host>
        <TabsPage onChange={onChange} />
      </Host>,
    );
    const shifts = screen.getByRole("tab", { name: "Shifts" });
    fireEvent.click(shifts);
    fireEvent.click(shifts);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith("shifts");
  });

  it("shows a count badge: hidden at 0, plain below 100, capped at 99+, ignored when negative or NaN", () => {
    const tabs: HeaderTab[] = [
      { key: "a", label: "Pantry", count: 0 },
      { key: "b", label: "Grocery list", count: 5 },
      { key: "c", label: "Big", count: 100000 },
      { key: "d", label: "Neg", count: -3 },
      { key: "e", label: "Nan", count: Number.NaN },
    ];
    render(
      <Host>
        <TabsPage tabs={tabs} />
      </Host>,
    );
    expect(screen.getByRole("tab", { name: "Pantry" }).textContent).toBe("Pantry");
    expect(screen.getByRole("tab", { name: "Grocery list 5" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Big 99+" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Neg" }).textContent).toBe("Neg");
    expect(screen.getByRole("tab", { name: "Nan" }).textContent).toBe("Nan");
  });

  it("gives every tab a 44px target and scrolls sideways instead of wrapping", () => {
    render(
      <Host>
        <TabsPage tabs={[...TABS, { key: "x", label: "Extraordinarily long CJK 長いラベル" }]} />
      </Host>,
    );
    for (const t of screen.getAllByRole("tab")) {
      expect(t.className).toContain("h-11");
      expect(t.className).toContain("shrink-0");
    }
    expect(screen.getByRole("tablist").className).toContain("overflow-x-auto");
  });

  it("copes with no tabs, and with a value that is not in the list", () => {
    const { rerender } = render(
      <Host>
        <ScreenHeaderTabs tabs={[]} value="x" onChange={() => {}} label="none" />
      </Host>,
    );
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight" });
    rerender(
      <Host>
        <ScreenHeaderTabs tabs={TABS} value="gone" onChange={() => {}} label="x" />
      </Host>,
    );
    expect(screen.getAllByRole("tab")[0].tabIndex).toBe(0);
  });
});

describe("ScreenHeaderDay", () => {
  const day = (over = {}) => {
    const p = { onPrev: vi.fn(), onNext: vi.fn() };
    render(
      <Host>
        <ScreenHeaderDay
          label="Today"
          date="Mon, Oct 26"
          prevLabel="Previous day"
          nextLabel="Next day"
          action={
            <ScreenHeaderAction icon={<i />} onClick={() => p.onNext()}>
              Plan ahead
            </ScreenHeaderAction>
          }
          {...p}
          {...over}
        />
      </Host>,
    );
    return p;
  };

  it("shows the label, the date as the page heading, both arrows and the action", () => {
    const p = day();
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Mon, Oct 26");
    fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
    expect(p.onPrev).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    expect(p.onNext).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Plan ahead" })).toBeTruthy();
    expect(state()).toEqual({ hasTitle: true, hasTabs: false, overlap: true });
  });

  it("while the date is not settled it shows a placeholder, not the date, and holds the arrows", () => {
    const p = day({ loading: true });
    const h1 = screen.getByRole("heading", { level: 1 });
    // A skeleton bar the date's width, not a "…" or the date itself: no text at all.
    expect(h1.textContent).toBe("");
    expect(h1.querySelector("[data-skeleton-bar]")).not.toBeNull();
    expect(h1.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText("Mon, Oct 26")).toBeNull();
    const prev = screen.getByRole("button", { name: "Previous day" }) as HTMLButtonElement;
    const next = screen.getByRole("button", { name: "Next day" }) as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(true);
    fireEvent.click(prev);
    fireEvent.click(next);
    expect(p.onPrev).not.toHaveBeenCalled();
    // "Plan ahead" is unaffected: it is not about the date.
    expect(screen.getByRole("button", { name: "Plan ahead" })).toBeTruthy();
  });

  it("passes a double tap on an arrow through twice, and works without an action", () => {
    const p = day({ action: undefined });
    const next = screen.getByRole("button", { name: "Next day" });
    fireEvent.click(next);
    fireEvent.click(next);
    expect(p.onNext).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Plan ahead" })).toBeNull();
  });

  it("a disabled action does not fire", () => {
    const onClick = vi.fn();
    render(
      <Host>
        <ScreenHeaderAction onClick={onClick} disabled>
          Plan ahead
        </ScreenHeaderAction>
      </Host>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Plan ahead" }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("truncates a long localised date", () => {
    day({ date: "2026年12月1日火曜日".repeat(10) });
    expect(screen.getByRole("heading", { level: 1 }).className).toContain("truncate");
  });
});

describe("ScreenHeaderDetail", () => {
  it("shows back, avatar, name and subtitle, and claims no overlap by default", () => {
    const onBack = vi.fn();
    render(
      <Host>
        <ScreenHeaderDetail
          onBack={onBack}
          backLabel="Back"
          avatar={<b data-testid="av">L</b>}
          title="Lourdes"
          subtitle="Yaya, Money"
        />
      </Host>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Lourdes");
    expect(screen.getByTestId("av")).toBeTruthy();
    expect(screen.getByText("Yaya, Money")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(state().overlap).toBe(false);
  });

  it("works without avatar or subtitle, and with a very long name", () => {
    render(
      <Host>
        <ScreenHeaderDetail onBack={() => {}} backLabel="Back" title={"Maria ".repeat(80)} />
      </Host>,
    );
    expect(screen.getByRole("heading", { level: 1 }).className).toContain("truncate");
  });
});
