// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { QuickChip } from "./quick-chip";

afterEach(cleanup);

describe("QuickChip", () => {
  it("sends on tap and exposes unsent state", () => {
    const onSend = vi.fn();
    render(<QuickChip onSend={onSend}>More rice</QuickChip>);
    const b = screen.getByRole("button", { name: "More rice" });
    expect(b.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(b);
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("does not call onSend when already sent, and reports pressed", () => {
    const onSend = vi.fn();
    render(
      <QuickChip sent onSend={onSend}>
        More rice
      </QuickChip>,
    );
    const b = screen.getByRole("button");
    expect(b.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(b);
    fireEvent.click(b);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("double-tap in a real parent sends once", () => {
    const onSend = vi.fn();
    function Host() {
      const [sent, setSent] = useState(false);
      return (
        <QuickChip
          sent={sent}
          onSend={() => {
            onSend();
            setSent(true);
          }}
        >
          Go
        </QuickChip>
      );
    }
    render(<Host />);
    const b = screen.getByRole("button");
    fireEvent.click(b);
    fireEvent.click(b);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(b.getAttribute("aria-pressed")).toBe("true");
  });

  it("ignores taps when disabled", () => {
    const onSend = vi.fn();
    render(
      <QuickChip disabled onSend={onSend}>
        Go
      </QuickChip>,
    );
    const b = screen.getByRole("button") as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    fireEvent.click(b);
    expect(onSend).not.toHaveBeenCalled();
  });

  it("is a focusable native button, so Enter and Space activate it", () => {
    render(<QuickChip onSend={() => {}}>Go</QuickChip>);
    const b = screen.getByRole("button");
    expect(b.tagName).toBe("BUTTON");
    b.focus();
    expect(document.activeElement).toBe(b);
  });
});
