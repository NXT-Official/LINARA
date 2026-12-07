// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button } from "./button";

afterEach(cleanup);

const variants = [
  "default",
  "destructive",
  "outline",
  "secondary",
  "ghost",
  "link",
  "apricot",
] as const;
const sizes = ["default", "sm", "lg", "icon"] as const;

describe("Button", () => {
  it.each(variants)("renders the %s variant and fires onClick once per click", (variant) => {
    const onClick = vi.fn();
    render(
      <Button variant={variant} onClick={onClick}>
        Go
      </Button>,
    );
    const btn = screen.getByRole("button", { name: "Go" });
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it.each(sizes)("renders size %s", (size) => {
    render(<Button size={size}>x</Button>);
    expect(screen.getByRole("button")).toBeTruthy();
  });

  it("maps variants to the design colours", () => {
    render(
      <>
        <Button>main</Button>
        <Button variant="apricot">send</Button>
        <Button variant="outline">hist</Button>
      </>,
    );
    expect(screen.getByText("main").className).toContain("bg-header-green");
    expect(screen.getByText("send").className).toContain("bg-apricot");
    expect(screen.getByText("send").className).toContain("rounded-full");
    expect(screen.getByText("hist").className).toContain("border-neutral-tint");
  });

  it("does not fire when disabled", () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Nope
      </Button>,
    );
    const btn = screen.getByRole("button", { name: "Nope" }) as HTMLButtonElement;
    fireEvent.click(btn);
    expect(btn.disabled).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("is a real focusable button so Enter and Space activate it natively", () => {
    const onKeyDown = vi.fn();
    render(<Button onKeyDown={onKeyDown}>Key</Button>);
    const btn = screen.getByRole("button", { name: "Key" });
    expect(btn.tagName).toBe("BUTTON");
    btn.focus();
    expect(document.activeElement).toBe(btn);
    fireEvent.keyDown(btn, { key: "Enter" });
    fireEvent.keyDown(btn, { key: " " });
    expect(onKeyDown).toHaveBeenCalledTimes(2);
  });

  it("works with asChild on a link and keeps its href", () => {
    const onClick = vi.fn();
    render(
      <Button asChild variant="apricot">
        <a href="/somewhere" onClick={onClick}>
          Link
        </a>
      </Button>,
    );
    const a = screen.getByRole("link", { name: "Link" });
    expect(a.getAttribute("href")).toBe("/somewhere");
    expect(screen.queryByRole("button")).toBeNull();
    fireEvent.click(a);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("forwards ref and renders very long and CJK labels", () => {
    const ref = createRef<HTMLButtonElement>();
    const long = "長い".repeat(300);
    render(<Button ref={ref}>{long}</Button>);
    expect(ref.current?.textContent).toBe(long);
  });
});
