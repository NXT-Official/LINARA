// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppStoreContext, type AppStores } from "@/features/dashboard/app-store-context";

const sign = vi.hoisted(() => vi.fn());
vi.mock("../grocery.actions", () => ({ signEvidenceDownloadsFn: sign }));
vi.mock("@/features/groceries/grocery.actions", () => ({ signEvidenceDownloadsFn: sign }));

import { GroceryContext } from "../grocery-context";
import type { GroceryContextValue, GroceryReceipt } from "../grocery.types";
import { ReceiptSlot } from "./receipt-slot";

const H = "10000000-0000-4000-8000-000000000001";
const receipt: GroceryReceipt = {
  id: "r1",
  url: `https://x.supabase.co/storage/v1/object/sign/household-evidence/${H}/receipts/1.jpg?token=OLD`,
  thumbUrl: null,
  createdAt: "2026-12-02T12:00:00Z",
  byName: "Kuya Marito",
  runId: "run1",
};

afterEach(cleanup);

describe("ReceiptSlot full-size view", () => {
  it("offers Save photo, named for the run, next to the retention note", async () => {
    sign.mockResolvedValue({ [`${H}/receipts/1.jpg`]: null });
    render(
      <AppStoreContext.Provider value={{ session: { token: "tok" } } as unknown as AppStores}>
        <GroceryContext.Provider value={{ receipts: [] } as unknown as GroceryContextValue}>
          <ReceiptSlot receipts={[receipt]} nameHint="Weekly palengke" />
        </GroceryContext.Provider>
      </AppStoreContext.Provider>,
    );
    fireEvent.click(screen.getByText("From Marito"));
    expect(screen.getByText("Kept 2 months")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save photo" }));
    // Deleted by retention: the message names the receipt's 60 days.
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("This photo was removed after 60 days."),
    );
    expect(sign).toHaveBeenCalledWith({ data: { token: "tok", paths: [`${H}/receipts/1.jpg`] } });
  });
});
