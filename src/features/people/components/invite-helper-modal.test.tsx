// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hr = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/hr-section", async (original) => ({
  ...(await original<typeof import("@/lib/hr-section")>()),
  get HR_SECTION_ENABLED() {
    return hr.on;
  },
}));
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({ stations: { names: ["Cook", "Driver"] } }),
}));
vi.mock("@/features/teams/components/team-label-fields", () => ({ TeamLabelFields: () => null }));

import { InviteHelperModal } from "./invite-helper-modal";

afterEach(cleanup);

const wage = () => screen.getByRole("textbox", { name: /Monthly wage/ }) as HTMLInputElement;
const name = () => screen.getByRole("textbox", { name: /Full name/ }) as HTMLInputElement;
const send = () =>
  screen.getByRole("button", { name: "Generate invite code" }) as HTMLButtonElement;

function open(onSubmit = vi.fn().mockResolvedValue(undefined)) {
  render(<InviteHelperModal onClose={() => {}} onSubmit={onSubmit} />);
  fireEvent.change(name(), { target: { value: "Marites" } });
  return onSubmit;
}

describe("invite while HR is hidden", () => {
  beforeEach(() => {
    hr.on = false;
  });

  it("asks nothing about pay, the minimum wage or the first day of work", () => {
    open();
    expect(screen.queryByRole("textbox", { name: /wage/i })).toBeNull();
    expect(document.body.textContent).not.toMatch(
      /₱|wage|minimum|payday|contribution|SSS|first day/i,
    );
  });

  it("sends once with only a name, and no wage", async () => {
    const onSubmit = open();
    await act(async () => {
      fireEvent.submit(name().closest("form")!);
      fireEvent.submit(name().closest("form")!);
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ wagePHP: 0, name: "Marites" });
  });

  it("still refuses a blank name", async () => {
    const onSubmit = open();
    fireEvent.change(name(), { target: { value: "   " } });
    expect(send().disabled).toBe(true);
    await act(async () => {
      fireEvent.submit(name().closest("form")!);
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("invite wage input", () => {
  beforeEach(() => {
    hr.on = true;
  });

  it("keeps -5 as typed and refuses it with a message, instead of turning it into 5", () => {
    open();
    fireEvent.change(wage(), { target: { value: "-5" } });
    expect(wage().value).toBe("-5");
    expect(screen.getByRole("alert").textContent).toBe("The wage can't be negative.");
    expect(send().disabled).toBe(true);
  });

  it.each([
    ["0", "The wage must be more than ₱0."],
    ["abc", "Use whole pesos, digits only, for example 6000."],
    ["6000.5", "Use whole pesos, digits only, for example 6000."],
    ["99999999999", "That wage is too high. Enter a monthly amount up to ₱1,000,000."],
  ])("refuses %j with a message and cannot be sent", async (value, message) => {
    const onSubmit = open();
    fireEvent.change(wage(), { target: { value } });
    expect(screen.getByRole("alert").textContent).toBe(message);
    expect(send().disabled).toBe(true);
    await act(async () => {
      fireEvent.submit(wage().closest("form")!);
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("sends the whole-peso wage once, even on Enter then a click", async () => {
    let release: () => void = () => {};
    const onSubmit = vi.fn((_data: unknown) => new Promise<void>((r) => (release = r)));
    open(onSubmit);
    fireEvent.change(wage(), { target: { value: "6,500" } });
    expect(screen.queryByRole("alert")).toBeNull();
    const form = wage().closest("form")!;
    expect(send().type).toBe("submit");
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ wagePHP: 6500, name: "Marites" });
    await act(async () => release());
  });

  it("Enter with nothing typed sends nothing", async () => {
    const onSubmit = open();
    await act(async () => {
      fireEvent.submit(wage().closest("form")!);
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
