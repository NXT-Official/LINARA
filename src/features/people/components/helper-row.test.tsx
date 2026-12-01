// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Invite } from "../people.types";
import { HelperRow } from "./helper-row";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(cleanup);

const invite = (over: Partial<Invite> = {}): Invite => ({
  id: "h-1",
  code: "K7PQ2MXA",
  name: "Rosa Dela Cruz",
  station: "Cook",
  employment: "live-in",
  shiftStart: "06:00",
  shiftEnd: "19:00",
  shift: "6:00 AM – 7:00 PM",
  restDay: "Sunday",
  wagePHP: 12000,
  phone: "",
  createdAt: 0,
  createdBy: "Ben",
  status: "active",
  flags: [],
  ...over,
});

const baseProps = {
  canInvite: true,
  compact: false,
  teamName: null,
  labels: [],
  selectable: false,
  selected: false,
  onSelect: vi.fn(),
  onShowCode: vi.fn(),
  onCancelInvite: vi.fn(),
  onEditWage: vi.fn(),
  onEnd: vi.fn(),
  onSetPantryRole: vi.fn(async () => {}),
};

const avatarOf = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[aria-hidden="true"].rounded-full');

describe("HelperRow", () => {
  it("shows an active member as a row with a done chip and the small line", () => {
    const { container } = render(<HelperRow {...baseProps} inv={invite()} />);
    expect(screen.getByText("Rosa Dela Cruz")).toBeTruthy();
    expect(screen.getByText("Active").closest("[data-status]")?.getAttribute("data-status")).toBe(
      "done",
    );
    expect(screen.getByText(/Cook · Live-in · 6:00 AM – 7:00 PM · Rest: Sunday/)).toBeTruthy();
    expect(avatarOf(container)?.textContent).toBe("RD");
    // Nothing to send or cancel for someone already in.
    expect(screen.queryByRole("button", { name: "Show code" })).toBeNull();
  });

  it("shows a pending invite as on it, with its code and the two invite actions", () => {
    const onShowCode = vi.fn();
    const onCancelInvite = vi.fn();
    render(
      <HelperRow
        {...baseProps}
        inv={invite({ status: "pending" })}
        onShowCode={onShowCode}
        onCancelInvite={onCancelInvite}
      />,
    );
    expect(
      screen.getByText("Invited, pending").closest("[data-status]")?.getAttribute("data-status"),
    ).toBe("onit");
    expect(screen.getByText("K7PQ2MXA")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onShowCode).toHaveBeenCalledTimes(1);
    expect(onCancelInvite).toHaveBeenCalledTimes(1);
  });

  it("keeps a person's colour the same whatever name is shown, and gives others their own", () => {
    const a = render(<HelperRow {...baseProps} inv={invite({ id: "same", name: "Ana" })} />);
    const first = avatarOf(a.container)?.className;
    a.unmount();
    const b = render(
      <HelperRow {...baseProps} inv={invite({ id: "same", name: "Zed", claimedName: "Zed Q" })} />,
    );
    expect(avatarOf(b.container)?.className).toBe(first);
    b.unmount();
    // Across many ids the palette is used, not a single colour.
    const classes = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const r = render(<HelperRow {...baseProps} inv={invite({ id: `person-${i}` })} />);
      classes.add(avatarOf(r.container)?.className ?? "");
      r.unmount();
    }
    expect(classes.size).toBeGreaterThan(1);
  });

  it("hides every action from someone who cannot manage members", () => {
    render(<HelperRow {...baseProps} canInvite={false} inv={invite({ status: "pending" })} />);
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(screen.queryByRole("button", { name: /End employment/ })).toBeNull();
    // Reading the code is still allowed.
    expect(screen.getByRole("button", { name: "Show code" })).toBeTruthy();
  });

  it("ends employment through its handler only when asked, once per tap", () => {
    const onEnd = vi.fn();
    render(<HelperRow {...baseProps} onEnd={onEnd} inv={invite()} />);
    expect(onEnd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /End employment/ }));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("in a large household opens and closes the details with the chevron", () => {
    render(<HelperRow {...baseProps} compact inv={invite()} />);
    expect(screen.queryByRole("button", { name: /End employment/ })).toBeNull();
    const more = screen.getByRole("button", { name: "More about Rosa Dela Cruz" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(screen.getByRole("button", { name: /End employment/ })).toBeTruthy();
    const less = screen.getByRole("button", { name: "Less about Rosa Dela Cruz" });
    expect(less.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(less);
    expect(screen.queryByRole("button", { name: /End employment/ })).toBeNull();
  });

  it("flags a wage under the regional minimum as on hold, in a compact row too", () => {
    render(<HelperRow {...baseProps} compact inv={invite({ wagePHP: 3000 })} />);
    const chip = screen.getByText("Below minimum").closest("[data-status]");
    expect(chip?.getAttribute("data-status")).toBe("onhold");
  });

  it("copes with a very long CJK name and a selectable checkbox", () => {
    const long = "王小明".repeat(60);
    const onSelect = vi.fn();
    render(
      <HelperRow {...baseProps} selectable onSelect={onSelect} inv={invite({ name: long })} />,
    );
    expect(screen.getByText(long).className).toContain("truncate");
    const box = screen.getByRole("checkbox", { name: `Select ${long}` });
    fireEvent.click(box);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("uses the name they claimed in place of the invited one", () => {
    render(<HelperRow {...baseProps} inv={invite({ name: "Ro", claimedName: "Rosario Lim" })} />);
    expect(screen.getByText("Rosario Lim")).toBeTruthy();
    expect(screen.queryByText("Ro")).toBeNull();
  });
});
