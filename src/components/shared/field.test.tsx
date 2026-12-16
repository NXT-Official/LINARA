// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Input } from "@/components/ui/input";
import { Field } from "./field";

afterEach(cleanup);

describe("Field", () => {
  it("ties the label to the control", () => {
    render(
      <Field label="Name">
        <Input />
      </Field>,
    );
    expect(screen.getByLabelText("Name").tagName).toBe("INPUT");
  });

  it("shows the error as an alert and hides it when cleared", () => {
    const { rerender } = render(
      <Field label="Name" error="Required">
        <Input />
      </Field>,
    );
    expect(screen.getByRole("alert").textContent).toBe("Required");
    rerender(
      <Field label="Name" error={null}>
        <Input />
      </Field>,
    );
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(
      <Field label="Name" error="">
        <Input />
      </Field>,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("handles very long and CJK labels and errors", () => {
    const long = "名前".repeat(400);
    render(
      <Field label={long} error={long}>
        <Input />
      </Field>,
    );
    expect(screen.getByRole("alert").textContent).toBe(long);
    expect(screen.getByRole("textbox")).toBeTruthy();
  });
});
