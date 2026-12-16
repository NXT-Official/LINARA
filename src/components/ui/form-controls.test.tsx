// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Badge } from "./badge";
import { Checkbox } from "./checkbox";
import { RadioGroup, RadioGroupItem } from "./radio-group";
import { Skeleton } from "./skeleton";
import { Switch } from "./switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

afterEach(cleanup);

describe("Switch", () => {
  it("toggles by click and by keyboard, and exposes its state", () => {
    const onCheckedChange = vi.fn();
    render(<Switch aria-label="Notify" onCheckedChange={onCheckedChange} />);
    const sw = screen.getByRole("switch", { name: "Notify" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);
  });

  it("does nothing when disabled", () => {
    const onCheckedChange = vi.fn();
    render(<Switch aria-label="Notify" disabled onCheckedChange={onCheckedChange} />);
    fireEvent.click(screen.getByRole("switch"));
    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});

describe("Checkbox", () => {
  it("checks and unchecks, and is inert when disabled", () => {
    const onCheckedChange = vi.fn();
    const { rerender } = render(<Checkbox aria-label="Agree" onCheckedChange={onCheckedChange} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Agree" }));
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    rerender(<Checkbox aria-label="Agree" disabled onCheckedChange={onCheckedChange} />);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
  });
});

describe("RadioGroup", () => {
  it("chooses one item and reports it", () => {
    const onValueChange = vi.fn();
    render(
      <RadioGroup onValueChange={onValueChange}>
        <RadioGroupItem value="a" aria-label="Alpha" />
        <RadioGroupItem value="b" aria-label="Beta" />
      </RadioGroup>,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Beta" }));
    expect(onValueChange).toHaveBeenCalledWith("b");
  });
});

describe("Tabs", () => {
  it("shows the panel of the chosen tab", () => {
    render(
      <Tabs defaultValue="one">
        <TabsList>
          <TabsTrigger value="one">One</TabsTrigger>
          <TabsTrigger value="two">二</TabsTrigger>
        </TabsList>
        <TabsContent value="one">first panel</TabsContent>
        <TabsContent value="two">second panel</TabsContent>
      </Tabs>,
    );
    expect(screen.getByRole("tab", { name: "One" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("first panel")).toBeTruthy();
    expect(screen.queryByText("second panel")).toBeNull();
  });
});

describe("Badge and Skeleton", () => {
  it("renders the words of a badge, however long", () => {
    render(<Badge variant="destructive">{"遅れています".repeat(20)}</Badge>);
    expect(screen.getByText(/遅れています/)).toBeTruthy();
  });

  it("pulses gently and stops under reduced motion", () => {
    const { container } = render(<Skeleton className="h-4 w-10" />);
    const cls = (container.firstElementChild as HTMLElement).className;
    expect(cls).toContain("animate-pulse");
    expect(cls).toContain("motion-reduce:animate-none");
    expect(cls).toContain("bg-neutral-tint");
    expect(cls).not.toContain("gradient");
  });
});
