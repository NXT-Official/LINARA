// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppStoreContext, type AppStores } from "@/features/dashboard/app-store-context";

const sign = vi.hoisted(() => vi.fn());
vi.mock("@/features/groceries/grocery.actions", () => ({ signEvidenceDownloadsFn: sign }));
const inApp = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/mobile-app", () => ({ inMobileApp: () => inApp.value }));

import { SavePhotoButton } from "./save-photo-button";

const H = "10000000-0000-4000-8000-000000000001";
const PATH = `${H}/receipts/1.jpg`;
const TASK_PATH = `${H}/tickets/t1-1.jpg`;
const onScreen = (path: string) =>
  `https://x.supabase.co/storage/v1/object/sign/household-evidence/${path}?token=EXPIRED`;
const FRESH = (path: string) =>
  `https://x.supabase.co/storage/v1/object/sign/household-evidence/${path}?token=FRESH`;

const stores = (token: string | undefined) => ({ session: { token } }) as unknown as AppStores;
const show = (props: Partial<Parameters<typeof SavePhotoButton>[0]> = {}, token = "tok") =>
  render(
    <AppStoreContext.Provider value={stores(token)}>
      <SavePhotoButton
        photoUrl={onScreen(PATH)}
        kind="receipt"
        when="2026-12-02T12:00:00Z"
        label="Weekly palengke"
        {...props}
      />
    </AppStoreContext.Provider>,
  );

const fetchMock = vi.fn();
const createObjectURL = vi.fn((_b: Blob) => "blob:linara/1");
const revokeObjectURL = vi.fn();
let clicks: { href: string; download: string }[];

const okJpeg = () =>
  new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
    status: 200,
    headers: { "content-type": "image/jpeg" },
  });
const press = () => fireEvent.click(screen.getByRole("button", { name: /save photo|saving/i }));

beforeEach(() => {
  inApp.value = false;
  clicks = [];
  sign.mockReset();
  sign.mockImplementation(async ({ data }: { data: { paths: string[] } }) =>
    Object.fromEntries(data.paths.map((p) => [p, FRESH(p)])),
  );
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => okJpeg());
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicks.push({ href: this.href, download: this.download });
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SavePhotoButton", () => {
  it("saves the full photo under the dated, slugged name, using a freshly signed link", async () => {
    show();
    press();
    await waitFor(() => expect(clicks).toHaveLength(1));
    // The link on screen had expired; the fetch used the one signed just now.
    expect(sign).toHaveBeenCalledWith({ data: { token: "tok", paths: [PATH] } });
    expect(fetchMock.mock.calls[0][0]).toBe(FRESH(PATH));
    expect(fetchMock.mock.calls[0][0]).not.toContain("EXPIRED");
    expect(clicks[0]).toEqual({
      href: "blob:linara/1",
      download: "linara-receipt-2026-12-02-weekly-palengke.jpg",
    });
  });

  it("names a task photo for the task", async () => {
    show({
      photoUrl: onScreen(TASK_PATH),
      kind: "task",
      label: "Clean the kitchen",
      when: Date.parse("2026-12-02T12:00:00Z"),
    });
    press();
    await waitFor(() => expect(clicks).toHaveLength(1));
    expect(clicks[0].download).toBe("linara-task-2026-12-02-clean-the-kitchen.jpg");
  });

  it("a double click (and a click while saving) downloads once", async () => {
    show();
    const button = screen.getByRole("button", { name: /save photo/i });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(clicks).toHaveLength(1));
    await act(async () => {});
    expect(sign).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("shows a disabled, busy button with the saving label while it works, then comes back", async () => {
    let release: (r: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (release = r)));
    show();
    press();
    const busy = await screen.findByRole("button", { name: "Saving…" });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    expect(busy.getAttribute("aria-busy")).toBe("true");
    release(okJpeg());
    const again = await screen.findByRole("button", { name: "Save photo" });
    expect((again as HTMLButtonElement).disabled).toBe(false);
  });

  it("can be pressed again after it finishes", async () => {
    show();
    press();
    await waitFor(() => expect(clicks).toHaveLength(1));
    await screen.findByRole("button", { name: "Save photo" });
    press();
    await waitFor(() => expect(clicks).toHaveLength(2));
  });

  it("revokes the object URL afterwards", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    show();
    press();
    await waitFor(() => expect(clicks).toHaveLength(1));
    expect(revokeObjectURL).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:linara/1");
  });

  it("says a receipt photo was removed after 60 days when it is gone", async () => {
    sign.mockResolvedValue({ [PATH]: null });
    show();
    press();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "This photo was removed after 60 days.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(clicks).toEqual([]);
  });

  it("says a task photo was removed after 30 days", async () => {
    sign.mockResolvedValue({ [TASK_PATH]: null });
    show({ photoUrl: onScreen(TASK_PATH), kind: "task" });
    press();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "This photo was removed after 30 days.",
    );
  });

  it("treats a 404 from storage the same as gone", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 404 }));
    show();
    press();
    expect((await screen.findByRole("alert")).textContent).toContain("removed after 60 days");
  });

  it("shows a plain message, never the raw error, when the save fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("ECONNRESET 10.0.0.7:443 secret-detail"));
    show();
    press();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Couldn't save the photo. Check your connection and try again.");
    expect(document.body.textContent).not.toMatch(/ECONNRESET|secret-detail/);
    expect(clicks).toEqual([]);
  });

  it("shows the same plain message when signing fails, and clears it on the next try", async () => {
    sign.mockRejectedValueOnce(new Error("Unauthorized: Invalid token"));
    show();
    press();
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't save the photo");
    expect(document.body.textContent).not.toMatch(/Unauthorized/);
    press();
    await waitFor(() => expect(clicks).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("closing the viewer mid-download saves nothing and does not touch the page afterwards", async () => {
    let release: (r: Response) => void = () => {};
    fetchMock.mockImplementation(
      (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise<Response>((resolve, reject) => {
          release = resolve;
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const view = show();
    press();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    view.unmount();
    release(okJpeg());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(clicks).toEqual([]);
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(document.querySelector("a")).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("renders nothing for a photo that is not one of ours, or with no session", () => {
    const a = show({ photoUrl: "https://example.test/p.jpg" });
    expect(a.container.textContent).toBe("");
    a.unmount();
    const b = show({}, "");
    expect(b.container.textContent).toBe("");
  });

  it("inside the app's WebView opens the signed link instead of making a blob", async () => {
    inApp.value = true;
    show();
    press();
    await waitFor(() => expect(clicks).toHaveLength(1));
    expect(clicks[0].href).toBe(
      `${FRESH(PATH)}&download=linara-receipt-2026-12-02-weekly-palengke.jpg`,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
