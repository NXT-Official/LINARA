// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";

import { QUICK_UTOS_PRESETS } from "../utos.constants";
import { QuickUtosLauncher } from "./quick-utos-launcher";

const rosa = { id: "h1", name: "Rosa Santos", short: "Rosa", initials: "RS" } as Helper;
const [FIRST, SECOND] = QUICK_UTOS_PRESETS;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Props = Parameters<typeof QuickUtosLauncher>[0];

function setup(onSend: Props["onSend"] = vi.fn(), extra: Partial<Props> = {}) {
  const props: Props = {
    onSend,
    helperName: "Rosa",
    activeHelpers: [rosa],
    selectedHelperId: "h1",
    onSelectHelper: vi.fn(),
    ...extra,
  };
  const view = render(<QuickUtosLauncher {...props} />);
  return { ...view, props };
}
const chip = (name: string) => screen.getByRole("button", { name });
const pressed = (name: string) => chip(name).getAttribute("aria-pressed");

describe("quick request chips", () => {
  it("sends the preset once and turns green (pressed)", async () => {
    const onSend = vi.fn();
    setup(onSend);
    expect(pressed(FIRST)).toBe("false");
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    expect(onSend).toHaveBeenCalledWith(FIRST);
    expect(pressed(FIRST)).toBe("true");
    expect(pressed(SECOND)).toBe("false");
  });

  it("a double tap sends once", async () => {
    const onSend = vi.fn();
    setup(onSend);
    await act(async () => {
      fireEvent.click(chip(FIRST));
      fireEvent.click(chip(FIRST));
    });
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("a slow send cannot be sent again while it is out", async () => {
    let done: (v: boolean) => void = () => {};
    const onSend = vi.fn(() => new Promise<boolean>((r) => (done = r)));
    setup(onSend);
    fireEvent.click(chip(FIRST));
    fireEvent.click(chip(FIRST));
    expect(onSend).toHaveBeenCalledTimes(1);
    await act(async () => done(true));
    expect(pressed(FIRST)).toBe("true");
  });

  it("goes back to unsent when the gate sent nothing (resolves false)", async () => {
    setup(vi.fn().mockResolvedValue(false));
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    expect(pressed(FIRST)).toBe("false");
  });

  it("goes back to unsent when sending throws, and can be tried again", async () => {
    const onSend = vi.fn().mockRejectedValue(new Error("offline"));
    setup(onSend);
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    expect(pressed(FIRST)).toBe("false");
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    expect(onSend).toHaveBeenCalledTimes(2);
  });

  it("goes back to unsent when the manager backs out of the availability gate", async () => {
    const { rerender, props } = setup();
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    expect(pressed(FIRST)).toBe("true");
    rerender(<QuickUtosLauncher {...props} gateCancelCount={1} />);
    expect(pressed(FIRST)).toBe("false");
  });

  it("goes back to unsent for a different recipient", async () => {
    const { rerender, props } = setup();
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    rerender(<QuickUtosLauncher {...props} selectedHelperId="h2" />);
    expect(pressed(FIRST)).toBe("false");
  });

  it("can be asked again after a while", async () => {
    const onSend = vi.fn();
    setup(onSend);
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    act(() => {
      vi.advanceTimersByTime(20_001);
    });
    expect(pressed(FIRST)).toBe("false");
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    expect(onSend).toHaveBeenCalledTimes(2);
  });

  it("leaves no timer behind when it goes away", async () => {
    const { unmount } = setup();
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("typed request", () => {
  const field = () => screen.getByPlaceholderText("Type a quick request…") as HTMLInputElement;

  it("cannot send an empty or blank line", () => {
    const onSend = vi.fn();
    setup(onSend);
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field(), { target: { value: "   " } });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
  });

  it("sends the trimmed text once with Enter, then clears the field", () => {
    const onSend = vi.fn();
    setup(onSend);
    fireEvent.change(field(), { target: { value: "  請拿水 🥤  " } });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith("請拿水 🥤");
    expect(field().value).toBe("");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});

describe("recipient", () => {
  it("shows a picker only when there is more than one member", () => {
    setup();
    expect(screen.queryByText("Send a small ask to")).toBeNull();
    cleanup();
    setup(vi.fn(), { activeHelpers: [rosa, { ...rosa, id: "h2", name: "Ana" }] });
    expect(screen.getByText("Send a small ask to")).toBeTruthy();
  });
});

describe("drawn card", () => {
  it("the card can hold a footer", () => {
    setup(vi.fn(), { footer: <button type="button">Footer action</button> });
    expect(screen.getByRole("button", { name: "Footer action" })).toBeTruthy();
  });

  it("the icon send button sends the typed text on tap, once, and is off when empty", () => {
    const onSend = vi.fn();
    setup(onSend);
    const send = screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("Type a quick request…"), {
      target: { value: "More rice" },
    });
    fireEvent.click(send);
    fireEvent.click(send);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith("More rice");
    expect(send.disabled).toBe(true);
  });
});

describe("confirmation line under the chips", () => {
  const status = () => screen.getByRole("status");

  it("says it was sent, and to whom, then goes away", async () => {
    setup(vi.fn().mockResolvedValue(true));
    expect(status().textContent).toBe("");
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    expect(status().textContent).toBe("Sent to Rosa.");
    expect(status().getAttribute("aria-live")).toBe("polite");
    act(() => {
      vi.advanceTimersByTime(5_001);
    });
    expect(status().textContent).toBe("");
  });

  it("shows a visible error, not a confirmation, when the send failed", async () => {
    setup(vi.fn().mockResolvedValue(false));
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    expect(screen.getByRole("alert").textContent).toMatch(/Not sent/);
    expect(status().textContent).toBe("");
  });

  it("shows the error when sending throws", async () => {
    setup(vi.fn().mockRejectedValue(new Error("offline")));
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(status().textContent).toBe("");
  });

  it("does not claim it was sent while the availability gate is still asking", async () => {
    setup(vi.fn().mockResolvedValue("held"));
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    expect(status().textContent).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("confirms a typed request too, and keeps the words when it fails", async () => {
    const onSend = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    setup(onSend);
    const field = screen.getByPlaceholderText("Type a quick request…") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "More rice" } });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(field.value).toBe("More rice");
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(onSend).toHaveBeenCalledTimes(2);
    expect(status().textContent).toBe("Sent to Rosa.");
    expect(field.value).toBe("");
  });

  it("one tap sends exactly one request", async () => {
    const onSend = vi.fn().mockResolvedValue(true);
    setup(onSend);
    await act(async () => {
      fireEvent.click(chip(FIRST));
    });
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});
