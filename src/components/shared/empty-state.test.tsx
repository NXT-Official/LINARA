// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EmptyState } from "./empty-state";

afterEach(cleanup);

describe("EmptyState", () => {
  it("shows heading with an accent word, bold body phrase and one action", () => {
    const onClick = vi.fn();
    render(
      <EmptyState
        icon={<svg data-testid="icon" />}
        heading={
          <>
            No <span className="text-accent-word">members</span> yet
          </>
        }
        body={
          <>
            Tap the <strong>People icon</strong> below.
          </>
        }
        action={<button onClick={onClick}>Invite a member</button>}
      />,
    );
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("No members yet");
    expect(screen.getByText("members").className).toContain("text-accent-word");
    expect(screen.getByText("People icon").tagName).toBe("STRONG");
    fireEvent.click(screen.getByRole("button", { name: "Invite a member" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("hides the icon from screen readers and draws the dashed card", () => {
    const { container } = render(
      <EmptyState icon={<svg data-testid="icon" />} heading="Nothing" />,
    );
    const holder = screen.getByTestId("icon").parentElement!;
    expect(holder.getAttribute("aria-hidden")).toBe("true");
    expect(holder.className).toContain("bg-sage-tint");
    expect((container.firstElementChild as HTMLElement).className).toContain("border-dashed");
  });

  it("uses the apricot holder for tone=apricot and h2 when asked", () => {
    render(
      <EmptyState icon={<svg data-testid="icon" />} tone="apricot" as="h2" heading="Nothing" />,
    );
    expect(screen.getByTestId("icon").parentElement!.className).toContain("bg-apricot-tint");
    expect(screen.getByRole("heading", { level: 2 })).toBeTruthy();
  });

  it("renders no body or action wrapper when missing, and survives empty and very long text", () => {
    const { container, rerender } = render(<EmptyState icon={null} heading="" />);
    expect(container.querySelectorAll("p, button")).toHaveLength(0);
    const long = "長".repeat(500) + "x".repeat(500);
    rerender(<EmptyState icon={null} heading={long} body={long} />);
    expect(screen.getAllByText(long)).toHaveLength(2);
    expect(screen.getByRole("heading").className).toContain("[overflow-wrap:anywhere]");
  });

  it("on desktop the heading is clearly larger than the body, phone sizes unchanged", () => {
    render(<EmptyState icon={<svg />} heading="Nothing" body="Add one." />);
    const heading = screen.getByRole("heading", { level: 3 });
    expect(heading.className).toContain("text-[0.9375rem]");
    expect(heading.className).toContain("lg:text-[1.0625rem]");
    const body = screen.getByText("Add one.");
    expect(body.className).toContain("text-body");
    expect(body.className).toContain("lg:text-[0.8125rem]");
  });
});
