// @vitest-environment jsdom
import { cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useInertHeader } from "./use-inert-header";

afterEach(cleanup);

function chrome() {
  render(
    <>
      <aside data-side-menu>
        <a href="/manager/pass">Today</a>
      </aside>
      <header data-app-header>pill</header>
      <main>
        <a href="/x">page</a>
      </main>
    </>,
  );
  return {
    menu: document.querySelector("[data-side-menu]")!,
    header: document.querySelector("header[data-app-header]")!,
    main: document.querySelector("main")!,
  };
}

describe("useInertHeader", () => {
  it("locks the desktop side menu together with the header, and nothing else", () => {
    const { menu, header, main } = chrome();
    const hold = renderHook(() => useInertHeader(true));
    expect(header.hasAttribute("inert")).toBe(true);
    expect(menu.hasAttribute("inert")).toBe(true);
    expect(main.hasAttribute("inert")).toBe(false);
    hold.unmount();
    expect(header.hasAttribute("inert")).toBe(false);
    expect(menu.hasAttribute("inert")).toBe(false);
  });

  it("keeps both locked until the last of two stacked holds lets go", () => {
    const { menu, header } = chrome();
    const sheet = renderHook(() => useInertHeader(true));
    const dialog = renderHook(() => useInertHeader(true));
    dialog.unmount();
    expect(menu.hasAttribute("inert")).toBe(true);
    expect(header.hasAttribute("inert")).toBe(true);
    sheet.unmount();
    expect(menu.hasAttribute("inert")).toBe(false);
    expect(header.hasAttribute("inert")).toBe(false);
  });

  it("does nothing while not active, and locks when it turns active", () => {
    const { menu } = chrome();
    const hold = renderHook(({ on }) => useInertHeader(on), { initialProps: { on: false } });
    expect(menu.hasAttribute("inert")).toBe(false);
    hold.rerender({ on: true });
    expect(menu.hasAttribute("inert")).toBe(true);
    hold.rerender({ on: false });
    expect(menu.hasAttribute("inert")).toBe(false);
  });

  it("works with no side menu on the page (phone)", () => {
    render(<header data-app-header>pill</header>);
    const header = document.querySelector("header[data-app-header]")!;
    const hold = renderHook(() => useInertHeader(true));
    expect(header.hasAttribute("inert")).toBe(true);
    hold.unmount();
    expect(header.hasAttribute("inert")).toBe(false);
  });
});
