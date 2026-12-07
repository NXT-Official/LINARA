// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppStoreContext, type AppStores } from "@/features/dashboard/app-store-context";

const sign = vi.hoisted(() => vi.fn());
vi.mock("../grocery.actions", () => ({ signEvidenceDownloadsFn: sign }));
const inApp = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/mobile-app", () => ({ inMobileApp: () => inApp.value }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import type { GroceryHistory, GroceryReceipt } from "../grocery.types";
import { HistoryExport } from "./history-export";

const H = "10000000-0000-4000-8000-000000000001";
const MONTH = new Date(2026, 11, 1);
const urlFor = (id: string) =>
  `https://x.supabase.co/storage/v1/object/sign/household-evidence/${H}/receipts/${id}.jpg?token=OLD`;
const receipt = (id: string, createdAt: string, runId: string | null = null): GroceryReceipt => ({
  id,
  url: urlFor(id),
  thumbUrl: null,
  createdAt,
  byName: null,
  runId,
});
const run = (over = {}): GroceryHistory["runs"][number] => ({
  id: "r1",
  title: "Weekly palengke",
  status: "done",
  teamId: null,
  shopOn: null,
  ticketId: null,
  templateId: null,
  cashGiven: null,
  changeReturned: null,
  note: "",
  shopperIds: ["h1"],
  createdByName: null,
  approvedByName: null,
  closedByName: null,
  createdAt: "2026-12-01T00:00:00Z",
  closedAt: "2026-12-05T06:00:00Z",
  items: [
    {
      id: "i1",
      name: "Rice, jasmine",
      qty: 2,
      unit: "kg",
      bought: true,
      costPHP: 120,
      boughtAt: "2026-12-05T04:00:00Z",
      addedBy: "me",
    },
  ],
  receipts: [],
  ...over,
});
const withReceipts = (n: number): GroceryHistory => ({
  runs: [
    run({
      receipts: Array.from({ length: n }, (_, i) =>
        receipt(`r${i + 1}`, `2026-12-0${i + 1}T04:00:00Z`, "r1"),
      ),
    }),
  ],
  outside: [],
  outsideReceipts: [],
});
const EMPTY: GroceryHistory = { runs: [], outside: [], outsideReceipts: [] };

const stores = (token: string | undefined, adminType = "primary") =>
  ({
    session: {
      token,
      userId: "me",
      adminType,
      admins: [{ id: "me", name: "Ben Reyes", type: adminType }],
    },
    activeHelpers: [{ id: "h1", name: "Ana Cruz" }],
    staffProfiles: [],
  }) as unknown as AppStores;

const show = (history: GroceryHistory, opts: { token?: string; adminType?: string } = {}) =>
  render(
    <AppStoreContext.Provider value={stores(opts.token ?? "tok", opts.adminType)}>
      <HistoryExport history={history} month={MONTH} label="December 2026" />
    </AppStoreContext.Provider>,
  );

const fetchMock = vi.fn();
const createObjectURL = vi.fn((_b: Blob) => "blob:linara/x");
const revokeObjectURL = vi.fn();
let clicks: { download: string }[];
const okJpeg = () =>
  new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
    status: 200,
    headers: { "content-type": "image/jpeg" },
  });
const saveAllButton = () => screen.getByRole("button", { name: /Save all receipt photos/ });

beforeEach(() => {
  inApp.value = false;
  clicks = [];
  sign.mockReset();
  sign.mockImplementation(async ({ data }: { data: { paths: string[] } }) =>
    Object.fromEntries(data.paths.map((p) => [p, `https://s.test/${p}?token=NEW`])),
  );
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => okJpeg());
  createObjectURL.mockClear();
  toast.success.mockClear();
  toast.error.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicks.push({ download: this.download });
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("HistoryExport: the CSV", () => {
  it("an empty month disables both actions and says why", () => {
    show(EMPTY);
    expect(
      (screen.getByRole("button", { name: "Export this month" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((saveAllButton() as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.getByText("Nothing was bought in December 2026, so there is nothing to export."),
    ).toBeTruthy();
    expect(screen.getByText("No receipt photos in December 2026.")).toBeTruthy();
    expect(saveAllButton().textContent).toContain("(0)");
  });

  it("exports linara-groceries-2026-12.csv with a BOM, escaped values and the shopper's name", async () => {
    show(withReceipts(0));
    fireEvent.click(screen.getByRole("button", { name: "Export this month" }));
    expect(clicks).toEqual([{ download: "linara-groceries-2026-12.csv" }]);
    const blob = createObjectURL.mock.calls[0][0];
    const text = await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.readAsText(blob, "utf-8");
    });
    expect(blob.type).toContain("text/csv");
    // FileReader strips a BOM when decoding as UTF-8; check the raw bytes instead.
    const bytes = await new Promise<Uint8Array>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
      r.readAsArrayBuffer(blob);
    });
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(text).toContain(
      '2026-12-05,Weekly palengke,Item,"Rice, jasmine",2,kg,120,Ben Reyes,Ana Cruz',
    );
    expect(toast.success).toHaveBeenCalledWith("Saved linara-groceries-2026-12.csv");
  });

  it("a failure while building says so in plain words", () => {
    createObjectURL.mockImplementationOnce(() => {
      throw new Error("blob exploded");
    });
    show(withReceipts(0));
    fireEvent.click(screen.getByRole("button", { name: "Export this month" }));
    expect(toast.error).toHaveBeenCalledWith("Couldn't create the file. Try again.");
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("HistoryExport: save all receipt photos", () => {
  it("shows the count on the button and the retention line", () => {
    show(withReceipts(3));
    expect(saveAllButton().textContent).toBe("Save all receipt photos (3)");
    expect(
      screen.getByText("Receipt photos are kept for 60 days. You can save them before then."),
    ).toBeTruthy();
  });

  it("saves them in date order with the receipt names, counting 1 of 3 up to the end", async () => {
    const seen: string[] = [];
    let release: () => void = () => {};
    fetchMock.mockImplementation(async (url: string) => {
      seen.push(url);
      if (seen.length === 2) await new Promise<void>((r) => (release = r));
      return okJpeg();
    });
    show(withReceipts(3));
    fireEvent.click(saveAllButton());

    await waitFor(() => expect(seen).toHaveLength(2), { timeout: 3000 });
    // Two photos are in: the second is being saved.
    expect(screen.getByRole("status").textContent).toContain("Saving 2 of 3");
    expect(screen.queryByRole("button", { name: /Save all receipt photos/ })).toBeNull();
    release();

    await waitFor(() => expect(screen.getByText(/3 saved\./)).toBeTruthy(), { timeout: 3000 });
    expect(seen.map((u) => u.match(/\/(r\d)\.jpg/)![1])).toEqual(["r1", "r2", "r3"]);
    expect(clicks.map((c) => c.download)).toEqual([
      "linara-receipt-2026-12-01-weekly-palengke.jpg",
      "linara-receipt-2026-12-02-weekly-palengke.jpg",
      "linara-receipt-2026-12-03-weekly-palengke.jpg",
    ]);
    // Every one went through a fresh signing, not the link in the data.
    expect(seen.every((u) => u.includes("token=NEW"))).toBe(true);
    // The button is back for another go, and the browser note is there.
    expect(saveAllButton()).toBeTruthy();
    expect(screen.getByText(/may ask to allow several downloads/)).toBeTruthy();
  });

  it("keeps going past a deleted photo and a failed one, then says what happened", async () => {
    sign.mockImplementation(async ({ data }: { data: { paths: string[] } }) =>
      Object.fromEntries(
        data.paths.map((p) => [p, p.endsWith("/r1.jpg") ? null : `https://s.test/${p}`]),
      ),
    );
    fetchMock.mockImplementation(async (url: string) =>
      url.includes("/r2.jpg") ? new Response("", { status: 500 }) : okJpeg(),
    );
    show(withReceipts(4));
    fireEvent.click(saveAllButton());
    await waitFor(
      () =>
        expect(
          screen.getByText("2 saved, 1 no longer available, 1 couldn't be saved."),
        ).toBeTruthy(),
      { timeout: 4000 },
    );
    expect(clicks).toHaveLength(2);
  });

  it("all deleted: nothing saved, and no browser note about downloads", async () => {
    sign.mockImplementation(async ({ data }: { data: { paths: string[] } }) =>
      Object.fromEntries(data.paths.map((p) => [p, null])),
    );
    show(withReceipts(3));
    fireEvent.click(saveAllButton());
    await waitFor(() => expect(screen.getByText("0 saved, 3 no longer available.")).toBeTruthy(), {
      timeout: 3000,
    });
    expect(clicks).toEqual([]);
    expect(screen.queryByText(/may ask to allow several downloads/)).toBeNull();
  });

  it("cancel stops after the photo in progress and reports what was saved", async () => {
    let n = 0;
    let release: () => void = () => {};
    fetchMock.mockImplementation(async () => {
      n++;
      if (n === 2) await new Promise<void>((r) => (release = r));
      return okJpeg();
    });
    show(withReceipts(5));
    fireEvent.click(saveAllButton());
    await waitFor(() => expect(n).toBe(2), { timeout: 3000 });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    release();
    await waitFor(() => expect(screen.getByText(/^Stopped\./)).toBeTruthy(), { timeout: 3000 });
    await new Promise((r) => setTimeout(r, 700));
    expect(n).toBe(2);
    expect(screen.getByText("Stopped. 1 saved.")).toBeTruthy();
    expect(clicks).toHaveLength(1);
  });
});

describe("HistoryExport: who sees it", () => {
  it.each(["primary", "co", "remote"])("shows for a %s manager", (adminType) => {
    show(withReceipts(1), { adminType });
    expect(screen.getByRole("button", { name: "Export this month" })).toBeTruthy();
  });

  it("is not there without a session token", () => {
    const { container } = show(withReceipts(1), { token: "" });
    expect(container.textContent).toBe("");
  });

  it("is not there inside the Android app's WebView, where a made file cannot be saved", async () => {
    inApp.value = true;
    const { container } = show(withReceipts(1));
    await waitFor(() => expect(container.textContent).toBe(""));
  });

  it("a double click on Save all starts one run", async () => {
    show(withReceipts(2));
    const button = saveAllButton();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByText(/2 saved\./)).toBeTruthy(), { timeout: 3000 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(within(document.body).getAllByRole("status")).toHaveLength(1);
  });
});
