// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";

import type { MoneyOverview } from "../hooks/use-money-overview";
import { MoneyMemberList } from "./money-member-list";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

afterEach(cleanup);

const member = (id: string, short: string, station: string, name = short): Helper =>
  ({ id, short, name, station, initials: short.slice(0, 1).toUpperCase() }) as Helper;

const MEMBERS = [
  member("a", "Lourdes", "Yaya", "Lourdes Santos"),
  member("b", "Mang Rudy", "Driver"),
  member("c", "Nena", "Cook"),
];

const overview = (over: Partial<MoneyOverview> = {}): MoneyOverview => ({
  loaded: true,
  failed: false,
  pending: {},
  noAccount: new Set(),
  balances: { a: 330, b: 0, c: 120 },
  ...over,
});

const show = (o: MoneyOverview, members = MEMBERS) => {
  const onOpen = vi.fn();
  render(<MoneyMemberList members={members} overview={o} onOpen={onOpen} />);
  return { onOpen };
};

describe("Waiting on you", () => {
  it("shows both rows with their counts, in the drawn words", () => {
    show(overview({ pending: { a: 1, c: 1 }, noAccount: new Set(["b", "c"]) }));
    const card = screen.getByRole("region", { name: "Waiting on you" });
    expect(within(card).getByText("2 time-off requests")).toBeTruthy();
    expect(within(card).getByText("2 members need a pay account")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Review" })).toBeTruthy();
    expect(within(card).getByRole("button", { name: "See who" })).toBeTruthy();
  });

  it("zero requests hides that row only; zero accounts hides the other", () => {
    const { onOpen } = show(overview({ noAccount: new Set(["b"]) }));
    expect(screen.queryByText(/time-off request/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Review" })).toBeNull();
    expect(screen.getByText("1 member needs a pay account")).toBeTruthy();
    expect(onOpen).not.toHaveBeenCalled();
    cleanup();
    show(overview({ pending: { a: 1 } }));
    expect(screen.getByText("1 time-off request", { selector: "span.min-w-0" })).toBeTruthy();
    expect(screen.queryByText(/need a pay account/)).toBeNull();
  });

  it("both zero hides the whole card", () => {
    show(overview());
    expect(screen.queryByText("Waiting on you")).toBeNull();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("counts requests, not members, and ignores pending counts for people not listed", () => {
    show(overview({ pending: { a: 3, ghost: 5 } }));
    expect(screen.getByText("3 time-off requests", { selector: "span.min-w-0" })).toBeTruthy();
  });

  it("Review filters to members with a request; See who to members without an account; Show all clears", () => {
    show(overview({ pending: { a: 1 }, noAccount: new Set(["b"]) }));
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByText("Showing members with time-off requests")).toBeTruthy();
    expect(screen.getByText("Lourdes")).toBeTruthy();
    expect(screen.queryByText("Mang Rudy")).toBeNull();
    expect(screen.getByText("1 member")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "See who" }));
    expect(screen.queryByText("Lourdes", { selector: "span.max-w-full" })).toBeNull();
    expect(screen.getByText("Mang Rudy")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all members" }));
    expect(screen.getByText("3 members")).toBeTruthy();
    expect(screen.queryByText(/^Showing members/)).toBeNull();
  });
});

describe("member rows", () => {
  it("each row shows the name, role, status and rest owed in the existing duration format", () => {
    show(overview({ pending: { a: 1 }, noAccount: new Set(["b"]) }));
    const rows = screen
      .getAllByRole("button")
      .filter((b) => /Yaya|Driver|Cook/.test(b.textContent!));
    expect(rows.map((r) => r.textContent)).toEqual([
      "LLourdesYaya1 time-off request5h 30m",
      "MMang RudyDriverNo GCash or Maya yet0m",
      "NNenaCookAll set2h",
    ]);
  });

  it("rest owed 0 reads 0m, never blank or negative", () => {
    show(overview({ balances: { a: 0, b: 0, c: 0 } }));
    expect(screen.getAllByText("0m")).toHaveLength(3);
  });

  it("a balance that could not be read shows a placeholder, not 0m", () => {
    show(overview({ balances: null, failed: true }));
    expect(screen.queryByText("0m")).toBeNull();
    expect(screen.getAllByText("…")).toHaveLength(3);
    expect(screen.getByRole("alert").textContent).toMatch(/Some details couldn't be loaded/);
  });

  it("a member with both a request and no account shows the request pill only, and is counted in both", () => {
    show(overview({ pending: { a: 2 }, noAccount: new Set(["a"]) }));
    const row = screen.getByRole("button", { name: /Lourdes/ });
    expect(row.textContent).toContain("2 time-off requests");
    expect(row.textContent).not.toContain("No GCash or Maya yet");
    expect(screen.getByText("1 member needs a pay account")).toBeTruthy();
  });

  it("tapping a row opens that member, by id", () => {
    const { onOpen } = show(overview());
    fireEvent.click(screen.getByRole("button", { name: /Nena/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith("c");
  });

  it("very long and CJK names stay whole in the row", () => {
    const long = "田中花子".repeat(30);
    show(overview({ balances: { z: 45 } }), [member("z", long, "料理")]);
    expect(screen.getByText(long)).toBeTruthy();
    expect(screen.getByText("45m")).toBeTruthy();
  });
});

describe("search", () => {
  const search = (q: string) =>
    fireEvent.change(screen.getByRole("searchbox", { name: "Search members" }), {
      target: { value: q },
    });

  it("an empty query shows everyone, and clearing the query brings them back", () => {
    show(overview());
    expect(screen.getByText("3 members")).toBeTruthy();
    search("nena");
    expect(screen.getByText("1 member")).toBeTruthy();
    search("");
    expect(screen.getByText("3 members")).toBeTruthy();
  });

  it("no match says so, with the query shown as text and no rows", () => {
    show(overview());
    search("<b>zzz</b>");
    expect(screen.getByText("No members match “<b>zzz</b>”.")).toBeTruthy();
    expect(screen.getByText("0 members")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Nena/ })).toBeNull();
  });

  it("finds by role and by the full name, ignoring case", () => {
    show(overview());
    search("DRIVER");
    expect(screen.getByText("Mang Rudy")).toBeTruthy();
    expect(screen.queryByText("Nena")).toBeNull();
    search("santos");
    expect(screen.getByText("Lourdes")).toBeTruthy();
  });

  it("finds CJK names and does not choke on them", () => {
    show(overview({ balances: { z: 0, y: 0 } }), [
      member("z", "花子", "料理", "田中 花子"),
      member("y", "Ben", "Driver"),
    ]);
    search("花");
    expect(screen.getByText("花子")).toBeTruthy();
    expect(screen.queryByText("Ben")).toBeNull();
  });

  it("search narrows within a filter, and an empty filtered list says there is nothing to show", () => {
    show(overview({ pending: { a: 1 } }));
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    search("");
    expect(screen.getByText("Lourdes")).toBeTruthy();
    search("nena");
    expect(screen.getByText("No members match “nena”.")).toBeTruthy();
  });
});

describe("no members", () => {
  it("shows the drawn empty state with a way to People, and no search or list", () => {
    show(overview(), []);
    expect(screen.getByRole("heading", { name: "No members yet" })).toBeTruthy();
    expect(
      screen.getByText("Pay details and rest owed show up here once a member joins."),
    ).toBeTruthy();
    const invite = screen.getByRole("link", { name: "Invite a member" });
    expect(invite.getAttribute("href")).toBe("/manager/people");
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByText("Waiting on you")).toBeNull();
  });
});
