// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BottomSheet } from "./bottom-sheet";
import { Modal, ModalBody, modalFormClass } from "./modal";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

/**
 * Tall dialogs on desktop: the header and the footer actions stay in view and only the body
 * scrolls. jsdom has no layout, so this pins the structure that makes it so: the body is the
 * scroll container, and the header and footer are outside it (siblings in the panel).
 */
describe("Modal with a scrolling body", () => {
  const dialog = () => (
    <Modal onClose={() => {}} scroll="body">
      <div>
        <h3>Edit task</h3>
        <button>Close dialog</button>
      </div>
      <ModalBody>
        <label>
          Title <input />
        </label>
        <p>a very long form</p>
      </ModalBody>
      <div>
        <button>Save</button>
      </div>
    </Modal>
  );

  it("keeps the header and the actions outside the scrolling body, in reading order", () => {
    render(dialog());
    const panel = screen.getByRole("dialog");
    const body = panel.querySelector("[data-modal-body]") as HTMLElement;
    expect(body).toBeTruthy();
    expect(body.contains(screen.getByRole("textbox"))).toBe(true);
    expect(body.contains(screen.getByRole("heading", { name: "Edit task" }))).toBe(false);
    expect(body.contains(screen.getByRole("button", { name: "Close dialog" }))).toBe(false);
    expect(body.contains(screen.getByRole("button", { name: "Save" }))).toBe(false);
    const kids = [...panel.children];
    expect(kids.indexOf(body)).toBe(1);
    expect(kids[0]!.contains(screen.getByRole("heading"))).toBe(true);
    expect(kids[2]!.contains(screen.getByRole("button", { name: "Save" }))).toBe(true);
  });

  it("is the one scroller from lg, and the panel is a column that does not scroll itself there", () => {
    render(dialog());
    const panel = screen.getByRole("dialog");
    const body = panel.querySelector("[data-modal-body]") as HTMLElement;
    expect(body.className).toContain("lg:overflow-y-auto");
    expect(body.className).toContain("lg:min-h-0");
    expect(panel.className).toContain("lg:flex-col");
    expect(panel.className).toContain("lg:overflow-hidden");
    // The phone keeps scrolling the whole panel, as drawn.
    expect(panel.className).toContain("overflow-y-auto");
    expect(panel.className).toContain("max-h-full");
  });

  it("caps the dialog under the header with a 24px margin from lg, 12px before", () => {
    render(dialog());
    const wrapper = screen.getByRole("dialog").parentElement as HTMLElement;
    expect(wrapper.style.paddingTop).toBe("var(--modal-pt)");
    expect(wrapper.className).toContain("[--modal-pt:calc(var(--app-header-bottom,0px)+0.75rem)]");
    expect(wrapper.className).toContain(
      "lg:[--modal-pt:calc(var(--app-header-bottom,0px)+1.5rem)]",
    );
    expect(wrapper.className).toContain("lg:pb-6");
  });

  it("a form dialog keeps its form as a column so the footer inside it stays below the body", () => {
    render(
      <Modal onClose={() => {}} scroll="body">
        <h3>New task</h3>
        <form className={modalFormClass} aria-label="new task">
          <ModalBody>
            <input aria-label="title" />
          </ModalBody>
          <div>
            <button type="submit">Add</button>
          </div>
        </form>
      </Modal>,
    );
    const form = screen.getByRole("form");
    expect(form.className).toContain("lg:flex-col");
    expect(form.className).toContain("lg:min-h-0");
    const body = form.querySelector("[data-modal-body]")!;
    expect(body.contains(screen.getByRole("button", { name: "Add" }))).toBe(false);
    expect(form.lastElementChild!.contains(screen.getByRole("button", { name: "Add" }))).toBe(true);
  });

  it("leaves a panel-scroll dialog as it was (the whole panel scrolls, no column)", () => {
    render(
      <Modal onClose={() => {}}>
        <h3>Plain</h3>
      </Modal>,
    );
    const panel = screen.getByRole("dialog");
    expect(panel.className).toContain("overflow-y-auto");
    expect(panel.className).not.toContain("lg:flex-col");
  });
});

describe("BottomSheet as a desktop dialog", () => {
  it("scrolls its contents in one body while the title row and the close link stay outside it", () => {
    render(
      <BottomSheet
        open
        onOpenChange={() => {}}
        title="Edit member"
        closeLabel="Close"
        headerAction={<button>Save</button>}
      >
        <p>fields</p>
      </BottomSheet>,
    );
    const dlg = screen.getByRole("dialog");
    const body = dlg.querySelector("[data-sheet-body]") as HTMLElement;
    expect(body).toBeTruthy();
    expect(body.contains(screen.getByText("fields"))).toBe(true);
    expect(body.contains(screen.getByRole("heading", { name: "Edit member" }))).toBe(false);
    expect(body.contains(screen.getByRole("button", { name: "Save" }))).toBe(false);
    expect(body.className).toContain("lg:overflow-y-auto");
    expect(body.className).toContain("lg:min-h-0");
    expect(dlg.className).toContain("overflow-y-auto");
    expect(dlg.className).toContain("lg:overflow-hidden");
    expect(dlg.className).toContain("lg:max-h-[calc(100dvh-var(--app-header-bottom,0px)-3rem)]");
  });
});
