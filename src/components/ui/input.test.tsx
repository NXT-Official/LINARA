// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Input } from "./input";
import { Textarea } from "./textarea";

afterEach(cleanup);

describe("Input", () => {
  it("forwards ref and value", () => {
    const ref = createRef<HTMLInputElement>();
    render(<Input ref={ref} defaultValue="Detergent" placeholder="Add an item" />);
    expect(ref.current).toBe(screen.getByDisplayValue("Detergent"));
  });

  it("exposes aria-invalid", () => {
    render(<Input aria-label="a" aria-invalid="true" />);
    expect(screen.getByLabelText("a").getAttribute("aria-invalid")).toBe("true");
  });

  it("reports changes, including very long and CJK values", () => {
    const onChange = vi.fn();
    render(<Input aria-label="a" onChange={onChange} />);
    const el = screen.getByLabelText("a") as HTMLInputElement;
    const long = "日本語🙂".repeat(2000);
    fireEvent.change(el, { target: { value: long } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(el.value).toBe(long);
  });

  it("blocks typing when disabled", () => {
    render(<Input aria-label="a" disabled defaultValue="x" />);
    const el = screen.getByLabelText("a") as HTMLInputElement;
    expect(el.disabled).toBe(true);
    el.focus();
    expect(document.activeElement).not.toBe(el);
  });

  it("textarea forwards ref, value, disabled and aria-invalid", () => {
    const ref = createRef<HTMLTextAreaElement>();
    render(<Textarea ref={ref} aria-label="t" defaultValue="多行" disabled aria-invalid="true" />);
    expect(ref.current?.value).toBe("多行");
    expect(ref.current?.disabled).toBe(true);
    expect(ref.current?.getAttribute("aria-invalid")).toBe("true");
  });
});
