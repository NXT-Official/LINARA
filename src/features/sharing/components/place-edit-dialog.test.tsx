// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlaceEditDialog } from "./place-edit-dialog";

afterEach(cleanup);

const place = { id: "p1", name: "Kids' school", detail: "Quezon City" };

function open(over: Partial<ComponentProps<typeof PlaceEditDialog>> = {}) {
  const props = {
    place,
    detailAvailable: true,
    onSave: vi.fn().mockResolvedValue(undefined),
    onRemove: vi.fn().mockResolvedValue(undefined),
    onClose: vi.fn(),
    ...over,
  };
  render(<PlaceEditDialog {...props} />);
  return props;
}
const nameField = () => screen.getByLabelText("Name") as HTMLInputElement;
const detailField = () => screen.getByLabelText(/^Details/) as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Save" });

describe("PlaceEditDialog", () => {
  it("opens with the place's name and detail", () => {
    open();
    expect(nameField().value).toBe("Kids' school");
    expect(detailField().value).toBe("Quezon City");
  });

  it("saves a new name and detail, then closes", async () => {
    const p = open();
    fireEvent.change(nameField(), { target: { value: "School" } });
    fireEvent.change(detailField(), { target: { value: "Katipunan" } });
    fireEvent.click(save());
    await waitFor(() => expect(p.onClose).toHaveBeenCalledTimes(1));
    expect(p.onSave).toHaveBeenCalledWith("School", "Katipunan");
  });

  it("clearing the detail sends an empty string (the action turns it into null)", async () => {
    const p = open();
    fireEvent.change(detailField(), { target: { value: "" } });
    fireEvent.click(save());
    await waitFor(() => expect(p.onSave).toHaveBeenCalledWith("Kids' school", ""));
  });

  it("stops typing at 80 characters, counting an emoji as one, and shows the count", () => {
    open({ place: { ...place, detail: null } });
    fireEvent.change(detailField(), { target: { value: "x".repeat(120) } });
    expect(detailField().value).toHaveLength(80);
    expect(screen.getByText("80/80")).toBeTruthy();
    fireEvent.change(detailField(), { target: { value: "😀".repeat(100) } });
    expect([...detailField().value]).toHaveLength(80);
  });

  it("only spaces in the name can't be saved", () => {
    const p = open();
    fireEvent.change(nameField(), { target: { value: "    " } });
    expect((save() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(save());
    expect(p.onSave).not.toHaveBeenCalled();
  });

  it("double tap on Save saves once", async () => {
    let finish: () => void = () => {};
    const onSave = vi.fn(() => new Promise<void>((r) => (finish = r)));
    const p = open({ onSave });
    fireEvent.click(save());
    fireEvent.click(save());
    fireEvent.submit(nameField().closest("form")!);
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await waitFor(() => expect(p.onClose).toHaveBeenCalledTimes(1));
  });

  it("a failed save keeps the sheet open, says why, and can be retried", async () => {
    const onSave = vi
      .fn()
      .mockRejectedValueOnce(new Error("There's already a place with that name"))
      .mockResolvedValueOnce(undefined);
    const p = open({ onSave });
    fireEvent.click(save());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "There's already a place with that name",
    );
    expect(p.onClose).not.toHaveBeenCalled();
    expect(nameField().value).toBe("Kids' school");
    fireEvent.click(save());
    await waitFor(() => expect(p.onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a failure with no message still says something", async () => {
    open({ onSave: vi.fn().mockRejectedValue("nope") });
    fireEvent.click(save());
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't save the place");
  });

  it("without the detail column: the field is hidden and Save sends no detail", async () => {
    const p = open({ detailAvailable: false });
    expect(screen.queryByLabelText(/^Details/)).toBeNull();
    fireEvent.change(nameField(), { target: { value: "School" } });
    fireEvent.click(save());
    await waitFor(() => expect(p.onSave).toHaveBeenCalledWith("School", undefined));
  });

  it("Remove asks first, then removes; Keep backs out", async () => {
    const p = open();
    fireEvent.click(screen.getByRole("button", { name: "Remove Kids' school" }));
    expect(p.onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.queryByRole("button", { name: "Keep" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove Kids' school" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(p.onClose).toHaveBeenCalledTimes(1));
    expect(p.onRemove).toHaveBeenCalledTimes(1);
  });

  it("a failed remove stays open with the error", async () => {
    const p = open({ onRemove: vi.fn().mockRejectedValue(new Error("Couldn't remove it")) });
    fireEvent.click(screen.getByRole("button", { name: "Remove Kids' school" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't remove it");
    expect(p.onClose).not.toHaveBeenCalled();
  });

  it("keeps a CJK name and detail intact", () => {
    open({ place: { id: "p", name: "学校の近くの図書館", detail: "马尼拉市中心" } });
    expect(nameField().value).toBe("学校の近くの図書館");
    expect(detailField().value).toBe("马尼拉市中心");
  });
});
