// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { LocaleProvider } from "@/lib/i18n/locale-context";

import { LabelChips } from "./label-chip";
import { TeamGroup } from "./team-group";

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<LocaleProvider initial="en">{node}</LocaleProvider>);

describe("TeamGroup", () => {
  it("starts closed, opens and closes on tap, and says so with aria-expanded", () => {
    wrap(
      <TeamGroup title="Kitchen" count={12} defaultOpen={false}>
        <p>the lanes</p>
      </TeamGroup>,
    );
    const head = screen.getByRole("button", { name: /Kitchen/ });
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("the lanes")).toBeNull();
    fireEvent.click(head);
    expect(screen.getByText("the lanes")).toBeTruthy();
    fireEvent.click(head);
    expect(screen.queryByText("the lanes")).toBeNull();
  });

  it("shows how many need the manager even while closed, and hides zero", () => {
    const { rerender } = wrap(
      <TeamGroup title="Grounds" count={1} attention={3} defaultOpen={false}>
        <p />
      </TeamGroup>,
    );
    expect(screen.getByText("3 need you")).toBeTruthy();
    expect(screen.getByText("1 person")).toBeTruthy();
    rerender(
      <LocaleProvider initial="en">
        <TeamGroup title="Grounds" count={1} attention={0} defaultOpen={false}>
          <p />
        </TeamGroup>
      </LocaleProvider>,
    );
    expect(screen.queryByText(/need you|needs you/)).toBeNull();
  });

  it("keeps a very long CJK team name in the header", () => {
    const name = "厨房チーム".repeat(40);
    wrap(
      <TeamGroup title={name} count={0} defaultOpen>
        <p>inside</p>
      </TeamGroup>,
    );
    expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText("0 people")).toBeTruthy();
  });
});

describe("LabelChips", () => {
  const labels = ["a", "b", "c", "d", "e"].map((id) => ({
    id,
    name: `Label ${id}`,
    tone: "sand" as const,
  }));

  it("renders nothing for no labels", () => {
    const { container } = render(<LabelChips labels={[]} />);
    expect(container.textContent).toBe("");
  });

  it("caps the row and counts the rest", () => {
    const { container } = render(<LabelChips labels={labels} max={3} />);
    expect(screen.getByText("Label c")).toBeTruthy();
    expect(screen.queryByText("Label d")).toBeNull();
    expect(screen.getByText("+2").getAttribute("title")).toBe("Label d, Label e");
    expect(container.querySelectorAll("span").length).toBe(4);
  });
});
