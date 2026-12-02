// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StatusChip, type ChipStatus } from "./status-chip";

afterEach(cleanup);

const MAP: Record<ChipStatus, string[]> = {
  todo: ["bg-grey-chip", "text-muted-ink"],
  onit: ["bg-apricot-tint", "text-apricot-deep"],
  done: ["bg-sage-tint", "text-header-green"],
  onhold: ["bg-rose-chip", "text-rose-ink"],
};

describe("StatusChip", () => {
  for (const status of Object.keys(MAP) as ChipStatus[]) {
    it(`renders ${status} with its label and colours`, () => {
      render(<StatusChip status={status}>{`label-${status}`}</StatusChip>);
      const el = screen.getByText(`label-${status}`);
      for (const c of MAP[status]) expect(el.className).toContain(c);
    });
  }

  it("never wraps, even for a long CJK label", () => {
    render(<StatusChip status="todo">{"未開始の作業がたくさんあります ".repeat(5)}</StatusChip>);
    expect(screen.getByText(/未開始/).className).toContain("whitespace-nowrap");
  });

  it("renders an empty label without crashing", () => {
    const { container } = render(<StatusChip status="done">{""}</StatusChip>);
    expect(container.firstElementChild?.textContent).toBe("");
  });
});

describe("StatusChip size", () => {
  it("keeps the small chip by default and the 11px one only for lg", () => {
    render(
      <>
        <StatusChip status="todo">small</StatusChip>
        <StatusChip status="todo" size="lg">
          large
        </StatusChip>
      </>,
    );
    expect(screen.getByText("small").className).toContain("text-chip");
    expect(screen.getByText("large").className).toContain("text-[11px]");
    expect(screen.getByText("large").className).not.toContain("text-chip");
  });
});
