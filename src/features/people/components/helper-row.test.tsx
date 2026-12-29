// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Invite } from "../people.types";
import { HelperRow } from "./helper-row";

const hr = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/hr-section", async (original) => ({
  ...(await original<typeof import("@/lib/hr-section")>()),
  get HR_SECTION_ENABLED() {
    return hr.on;
  },
}));

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (m: string) => toastError(m), success: vi.fn() } }));

afterEach(() => {
  cleanup();
  hr.on = false;
  vi.clearAllMocks();
});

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

const openSheet = () =>
  fireEvent.click(screen.getByRole("button", { name: /Account has been set-up|Invited/ }));
const sheet = () => within(screen.getByRole("dialog", { name: "Edit member" }));

describe("HelperRow", () => {
  it("shows an active member as a row with the set-up line and no sheet until tapped", () => {
    const { container } = render(<HelperRow {...baseProps} inv={invite()} />);
    expect(screen.getByText("Rosa Dela Cruz")).toBeTruthy();
    expect(screen.getByText("Account has been set-up")).toBeTruthy();
    expect(screen.queryByText("Has not accepted yet")).toBeNull();
    expect(avatarOf(container)?.textContent).toBe("R");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows a pending invite as Invited with the not-accepted pill", () => {
    render(<HelperRow {...baseProps} inv={invite({ status: "pending" })} />);
    expect(screen.getByText("Invited")).toBeTruthy();
    expect(screen.getByText("Has not accepted yet")).toBeTruthy();
    expect(screen.queryByText("Account has been set-up")).toBeNull();
  });

  it("opens the Edit member sheet with the station and the living arrangement", () => {
    render(
      <HelperRow
        {...baseProps}
        stations={["Cook", "Driver"]}
        onSetStation={vi.fn()}
        inv={invite()}
      />,
    );
    openSheet();
    expect((sheet().getByLabelText("Station") as HTMLSelectElement).value).toBe("Cook");
    const lives = sheet().getByLabelText("Lives") as HTMLSelectElement;
    expect(lives.value).toBe("live-in");
    // Nothing to save it with here (no handler), so it is shown, not editable.
    expect(lives.disabled).toBe(true);
  });

  it("saves a new station once, even on a double tap, and closes", async () => {
    let release: () => void = () => {};
    const onSetStation = vi.fn(() => new Promise<void>((r) => (release = r)));
    render(
      <HelperRow
        {...baseProps}
        stations={["Cook", "Driver"]}
        onSetStation={onSetStation}
        inv={invite()}
      />,
    );
    openSheet();
    const save = sheet().getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(sheet().getByLabelText("Station"), { target: { value: "Driver" } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    fireEvent.click(save);
    expect(onSetStation).toHaveBeenCalledTimes(1);
    expect(onSetStation).toHaveBeenCalledWith("Driver");
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the sheet open and shows the error when saving fails", async () => {
    const onSetStation = vi.fn(async () => {
      throw new Error("station gone");
    });
    render(
      <HelperRow
        {...baseProps}
        stations={["Cook", "Driver"]}
        onSetStation={onSetStation}
        inv={invite()}
      />,
    );
    openSheet();
    fireEvent.change(sheet().getByLabelText("Station"), { target: { value: "Driver" } });
    fireEvent.click(sheet().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("station gone"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("cannot change a station or remove anyone without manage rights", () => {
    render(
      <HelperRow
        {...baseProps}
        canInvite={false}
        stations={["Cook"]}
        onSetStation={vi.fn()}
        inv={invite()}
      />,
    );
    openSheet();
    expect((sheet().getByLabelText("Station") as HTMLSelectElement).disabled).toBe(true);
    expect(sheet().queryByRole("button", { name: /Remove from household/ })).toBeNull();
  });

  it("shows a pending invite's code in the sheet with Show code and Cancel invite", async () => {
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
    openSheet();
    expect(sheet().getByText("K7PQ2MXA")).toBeTruthy();
    fireEvent.click(sheet().getByRole("button", { name: "Show code" }));
    await waitFor(() => expect(onShowCode).toHaveBeenCalledTimes(1));
    openSheet();
    fireEvent.click(sheet().getByRole("button", { name: "Cancel invite" }));
    // Asked first: nothing is cancelled by the first tap.
    expect(onCancelInvite).not.toHaveBeenCalled();
    fireEvent.click(sheet().getByRole("button", { name: "Cancel invite" }));
    await waitFor(() => expect(onCancelInvite).toHaveBeenCalledTimes(1));
  });

  it("asks before cancelling an invite, and Keep leaves it alone", () => {
    const onCancelInvite = vi.fn();
    render(
      <HelperRow
        {...baseProps}
        inv={invite({ status: "pending" })}
        onCancelInvite={onCancelInvite}
      />,
    );
    openSheet();
    fireEvent.click(sheet().getByRole("button", { name: "Cancel invite" }));
    expect(sheet().getByRole("alert").textContent).toMatch(/invite\? Their code stops working/);
    fireEvent.click(sheet().getByRole("button", { name: "Keep" }));
    expect(onCancelInvite).not.toHaveBeenCalled();
    expect(sheet().queryByRole("alert")).toBeNull();
    expect(sheet().getByRole("button", { name: "Cancel invite" })).toBeTruthy();
  });

  it("cancels the invite once on a double tap of the confirm button", async () => {
    const onCancelInvite = vi.fn();
    render(
      <HelperRow
        {...baseProps}
        inv={invite({ status: "pending" })}
        onCancelInvite={onCancelInvite}
      />,
    );
    openSheet();
    fireEvent.click(sheet().getByRole("button", { name: "Cancel invite" }));
    const confirm = sheet().getByRole("button", { name: "Cancel invite" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(onCancelInvite).toHaveBeenCalledTimes(1));
  });

  it("hides cancel from someone who cannot manage members, but still shows the code", () => {
    render(<HelperRow {...baseProps} canInvite={false} inv={invite({ status: "pending" })} />);
    openSheet();
    expect(sheet().queryByRole("button", { name: "Cancel invite" })).toBeNull();
    expect(sheet().getByRole("button", { name: "Show code" })).toBeTruthy();
  });

  it("removes from household through the end-employment handler, once, after the sheet closes", async () => {
    const onEnd = vi.fn();
    render(<HelperRow {...baseProps} onEnd={onEnd} inv={invite()} />);
    openSheet();
    expect(onEnd).not.toHaveBeenCalled();
    const remove = sheet().getByRole("button", { name: /Remove from household/ });
    fireEvent.click(remove);
    fireEvent.click(remove);
    await waitFor(() => expect(onEnd).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says nothing about the wage or the minimum while HR is hidden", () => {
    render(<HelperRow {...baseProps} inv={invite({ wagePHP: 3000 })} />);
    expect(screen.queryByRole("img", { name: /minimum/i })).toBeNull();
    openSheet();
    expect(sheet().getByRole("button", { name: /Remove from household/ })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/₱|3,000|minimum|wage/i);
  });

  it("flags a wage below the regional minimum with a dot on the row, not a third line", () => {
    hr.on = true;
    render(<HelperRow {...baseProps} inv={invite({ wagePHP: 3000 })} />);
    expect(screen.getByRole("img", { name: "Below minimum" })).toBeTruthy();
    expect(screen.queryByText("Below minimum")).toBeNull();
  });

  it("keeps a notice of leaving and flags reachable: named on the dot, and the notice in the sheet", () => {
    render(
      <HelperRow
        {...baseProps}
        inv={invite({ noticeLastDay: "2026-12-20", flags: [{ id: "f1", field: "Phone", at: 0 }] })}
      />,
    );
    const dot = screen.getByRole("img", { name: /Leaving.*1 flag/ });
    expect(dot).toBeTruthy();
    // No "1 flag" pill under the status line.
    expect(screen.queryByText("1 flag")).toBeNull();
    openSheet();
    expect(sheet().getByText(/Leaving/)).toBeTruthy();
  });

  it("draws no dot when there is nothing to flag", () => {
    render(<HelperRow {...baseProps} inv={invite()} />);
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("puts the drawn part of the sheet before More, and the extra actions after it", () => {
    render(<HelperRow {...baseProps} inv={invite()} onEditTeam={vi.fn()} />);
    openSheet();
    const body = screen.getByRole("dialog", { name: "Edit member" });
    const remove = within(body).getByRole("button", { name: /Remove from household/ });
    const more = within(body).getByRole("separator");
    const teams = within(body).getByRole("button", { name: /Teams and houses/ });
    expect(remove.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(more.compareDocumentPosition(teams) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the Has not accepted yet pill on an invited row and Cancel invite, not Remove", () => {
    render(<HelperRow {...baseProps} inv={invite({ status: "pending" })} />);
    expect(screen.getByText("Has not accepted yet")).toBeTruthy();
    openSheet();
    expect(sheet().getByRole("button", { name: /Cancel invite/ })).toBeTruthy();
    expect(sheet().queryByRole("button", { name: /Remove from household/ })).toBeNull();
  });

  it("adds a station from the sheet and picks it for the member; double tap adds once", async () => {
    const onAddStation = vi.fn(async () => {});
    render(
      <HelperRow
        {...baseProps}
        inv={invite()}
        stations={["Cook", "Yaya"]}
        onSetStation={vi.fn(async () => {})}
        onAddStation={onAddStation}
      />,
    );
    openSheet();
    fireEvent.click(sheet().getByRole("button", { name: "Add station" }));
    fireEvent.change(sheet().getByLabelText("New station's name"), {
      target: { value: "  Guard " },
    });
    const add = sheet().getByRole("button", { name: "Add" });
    fireEvent.click(add);
    fireEvent.click(add);
    await waitFor(() => expect(onAddStation).toHaveBeenCalledTimes(1));
    expect(onAddStation).toHaveBeenCalledWith("Guard");
  });

  it("offers no Add station when stations cannot be edited", () => {
    render(<HelperRow {...baseProps} inv={invite()} stations={["Cook"]} />);
    openSheet();
    expect(sheet().queryByRole("button", { name: "Add station" })).toBeNull();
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
    const classes = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const r = render(<HelperRow {...baseProps} inv={invite({ id: `person-${i}` })} />);
      classes.add(avatarOf(r.container)?.className ?? "");
      r.unmount();
    }
    expect(classes.size).toBeGreaterThan(1);
  });

  it("copes with a very long CJK name and a selectable checkbox", () => {
    const long = "王小明".repeat(60);
    const onSelect = vi.fn();
    render(
      <HelperRow {...baseProps} selectable onSelect={onSelect} inv={invite({ name: long })} />,
    );
    expect(screen.getByText(long).className).toContain("truncate");
    fireEvent.click(screen.getByRole("checkbox", { name: `Select ${long}` }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("uses the name they claimed in place of the invited one", () => {
    render(<HelperRow {...baseProps} inv={invite({ name: "Ro", claimedName: "Rosario Lim" })} />);
    expect(screen.getByText("Rosario Lim")).toBeTruthy();
    expect(screen.queryByText("Ro")).toBeNull();
  });
});

describe("HelperRow: where a member lives", () => {
  const lives = () => sheet().getByLabelText("Lives") as HTMLSelectElement;
  const pick = (value: string) => fireEvent.change(lives(), { target: { value } });
  const save = () => sheet().getByRole("button", { name: "Save" }) as HTMLButtonElement;
  const open = (over: Partial<Invite>, props: Record<string, unknown> = {}) => {
    const onSetEmployment = vi.fn(async () => {});
    render(
      <HelperRow {...baseProps} onSetEmployment={onSetEmployment} inv={invite(over)} {...props} />,
    );
    openSheet();
    return onSetEmployment;
  };

  it("offers On-site and Stay-out, as stored live-in and live-out", () => {
    open({});
    const options = Array.from(lives().options).map((o) => [o.value, o.textContent]);
    expect(options).toEqual([
      ["live-in", "On-site"],
      ["live-out", "Stay-out"],
    ]);
  });

  it.each([
    ["a main or co-manager with the handler", { canInvite: true }, false],
    ["a manager without the handler", { canInvite: true, onSetEmployment: undefined }, true],
    ["a remote manager or read-only role (cannot manage)", { canInvite: false }, true],
  ])("is enabled or disabled for %s", (_who, props, disabled) => {
    open({}, props);
    expect(lives().disabled).toBe(disabled);
    if (disabled) expect(save().disabled).toBe(true);
  });

  it("asks before changing an accepted member's, and says she will see it in her app", () => {
    const onSet = open({});
    expect(save().disabled).toBe(true);
    pick("live-out");
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    const confirm = screen.getByRole("group", { name: "Change where they live" });
    expect(confirm.textContent).toContain("Rosa Dela Cruz will see this change in their app.");
    expect(confirm.textContent).not.toMatch(/pay|rest|premium/i);
    expect(onSet).not.toHaveBeenCalled();
  });

  it("saves once on confirm, even on a double tap, then closes", async () => {
    let release: () => void = () => {};
    const onSet = open({});
    onSet.mockImplementation(() => new Promise<void>((r) => (release = r)));
    pick("live-out");
    fireEvent.click(save());
    const yes = within(screen.getByRole("group", { name: "Change where they live" })).getByRole(
      "button",
      { name: "Change" },
    );
    fireEvent.click(yes);
    fireEvent.click(save());
    expect(onSet).toHaveBeenCalledTimes(1);
    expect(onSet).toHaveBeenCalledWith("live-out");
    expect(save().disabled).toBe(true);
    expect(lives().disabled).toBe(true);
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("leaves the old value when the confirmation is cancelled", () => {
    const onSet = open({});
    pick("live-out");
    fireEvent.click(save());
    fireEvent.click(
      within(screen.getByRole("group", { name: "Change where they live" })).getByRole("button", {
        name: "Cancel",
      }),
    );
    expect(screen.queryByRole("group", { name: "Change where they live" })).toBeNull();
    expect(lives().value).toBe("live-in");
    expect(save().disabled).toBe(true);
    expect(onSet).not.toHaveBeenCalled();
  });

  it("does not ask, or save, when the value is picked and then put back", () => {
    const onSet = open({});
    pick("live-out");
    pick("live-in");
    expect(save().disabled).toBe(true);
    fireEvent.click(save());
    expect(screen.queryByRole("group", { name: "Change where they live" })).toBeNull();
    expect(onSet).not.toHaveBeenCalled();
  });

  it("edits an invited member's through the same handler, with no question, once on a double tap", async () => {
    let release: () => void = () => {};
    const onSet = open({ status: "pending" });
    onSet.mockImplementation(() => new Promise<void>((r) => (release = r)));
    pick("live-out");
    fireEvent.click(save());
    fireEvent.click(save());
    expect(screen.queryByRole("group", { name: "Change where they live" })).toBeNull();
    expect(onSet).toHaveBeenCalledTimes(1);
    expect(onSet).toHaveBeenCalledWith("live-out");
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows the error in the sheet and restores the old value when the save fails", async () => {
    const onSet = open({});
    onSet.mockRejectedValue(new Error("Only the main manager or a co-manager can change it"));
    pick("live-out");
    fireEvent.click(save());
    fireEvent.click(
      within(screen.getByRole("group", { name: "Change where they live" })).getByRole("button", {
        name: "Change",
      }),
    );
    expect((await sheet().findByRole("alert")).textContent).toBe(
      "Only the main manager or a co-manager can change it",
    );
    expect(lives().value).toBe("live-in");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(save().disabled).toBe(true);
  });

  it("changes the station and where they live together, station first, and reports a refusal of the second", async () => {
    const calls: string[] = [];
    const onSetStation = vi.fn(async () => void calls.push("station"));
    const onSet = open({ status: "pending" }, { stations: ["Cook", "Driver"], onSetStation });
    onSet.mockImplementation(async () => {
      calls.push("lives");
      throw new Error("refused");
    });
    fireEvent.change(sheet().getByLabelText("Station"), { target: { value: "Driver" } });
    pick("live-out");
    fireEvent.click(save());
    expect((await sheet().findByRole("alert")).textContent).toBe("refused");
    expect(calls).toEqual(["station", "lives"]);
    expect(lives().value).toBe("live-in");
  });
});
