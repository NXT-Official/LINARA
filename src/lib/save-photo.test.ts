// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { REVOKE_AFTER_MS, saveEvidencePhoto } from "./save-photo";

const SIGNED =
  "https://x.supabase.co/storage/v1/object/sign/household-evidence/h/receipts/1.jpg?token=abc";
const okJpeg = () =>
  new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
    status: 200,
    headers: { "content-type": "image/jpeg" },
  });

let clicks: { href: string; download: string; target: string }[];
const fetchMock = vi.fn();
const createObjectURL = vi.fn((_b: Blob) => "blob:linara/1");
const revokeObjectURL = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  clicks = [];
  fetchMock.mockReset();
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicks.push({ href: this.href, download: this.download, target: this.target });
  });
  vi.spyOn(console, "error");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const args = (over: Partial<Parameters<typeof saveEvidencePhoto>[0]> = {}) => ({
  path: "h/receipts/1.jpg",
  filename: "linara-receipt-2026-12-02-x.jpg",
  sign: vi.fn(async () => SIGNED),
  ...over,
});

describe("saveEvidencePhoto in a browser", () => {
  it("signs a fresh link, fetches the full photo as a blob and saves it under the given name", async () => {
    fetchMock.mockResolvedValue(okJpeg());
    const a = args();
    await expect(saveEvidencePhoto(a)).resolves.toBe("saved");
    expect(a.sign).toHaveBeenCalledWith("h/receipts/1.jpg");
    expect(fetchMock.mock.calls[0][0]).toBe(SIGNED);
    expect(fetchMock.mock.calls[0][0]).not.toContain(".thumb.");
    expect(clicks).toEqual([
      { href: "blob:linara/1", download: "linara-receipt-2026-12-02-x.jpg", target: "" },
    ]);
    // The temporary link is gone from the page.
    expect(document.querySelector("a")).toBeNull();
  });

  it("revokes the object URL afterwards, not before the click", async () => {
    fetchMock.mockResolvedValue(okJpeg());
    await saveEvidencePhoto(args());
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(REVOKE_AFTER_MS);
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:linara/1");
  });

  it("revokes even when the click throws", async () => {
    fetchMock.mockResolvedValue(okJpeg());
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {
      throw new Error("blocked");
    });
    await expect(saveEvidencePhoto(args())).resolves.toBe("failed");
    vi.advanceTimersByTime(REVOKE_AFTER_MS);
    expect(revokeObjectURL).toHaveBeenCalledOnce();
  });

  it("says gone, and fetches nothing, when signing finds no photo (deleted by retention)", async () => {
    const a = args({ sign: vi.fn(async () => null) });
    await expect(saveEvidencePhoto(a)).resolves.toBe("gone");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(clicks).toEqual([]);
  });

  it.each([
    [404, "", "gone"],
    [400, '{"statusCode":"404","error":"not_found","message":"Object not found"}', "gone"],
    [400, "bad request", "failed"],
    [403, "", "failed"],
    [500, "", "failed"],
  ])("a %i answer (%j) is %s", async (status, body, outcome) => {
    fetchMock.mockResolvedValue(new Response(body, { status }));
    await expect(saveEvidencePhoto(args())).resolves.toBe(outcome);
    expect(clicks).toEqual([]);
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("fails when signing or the network throws, with no raw error leaking out as the result", async () => {
    await expect(
      saveEvidencePhoto(args({ sign: vi.fn(async () => Promise.reject(new Error("db down"))) })),
    ).resolves.toBe("failed");
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(saveEvidencePhoto(args())).resolves.toBe("failed");
    expect(clicks).toEqual([]);
  });

  it("does not save an empty file or an error page served with a 200", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(new Uint8Array([]), { status: 200, headers: { "content-type": "image/jpeg" } }),
    );
    await expect(saveEvidencePhoto(args())).resolves.toBe("failed");
    fetchMock.mockResolvedValueOnce(
      new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
    );
    await expect(saveEvidencePhoto(args())).resolves.toBe("failed");
    expect(clicks).toEqual([]);
  });

  it("an abort before signing, while signing or while fetching saves nothing", async () => {
    const early = new AbortController();
    early.abort();
    const a1 = args();
    await expect(saveEvidencePhoto({ ...a1, signal: early.signal })).resolves.toBe("aborted");
    expect(a1.sign).not.toHaveBeenCalled();

    const mid = new AbortController();
    const a2 = args({
      sign: vi.fn(async () => {
        mid.abort();
        return SIGNED;
      }),
    });
    await expect(saveEvidencePhoto({ ...a2, signal: mid.signal })).resolves.toBe("aborted");
    expect(fetchMock).not.toHaveBeenCalled();

    const late = new AbortController();
    fetchMock.mockImplementation(async () => {
      late.abort();
      return okJpeg();
    });
    await expect(saveEvidencePhoto({ ...args(), signal: late.signal })).resolves.toBe("aborted");
    expect(clicks).toEqual([]);
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});

describe("saveEvidencePhoto inside the app's WebView", () => {
  it("opens the freshly signed link with a download name, never a blob", async () => {
    const a = args({ inApp: true });
    await expect(saveEvidencePhoto(a)).resolves.toBe("saved");
    expect(a.sign).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(clicks).toHaveLength(1);
    expect(clicks[0].href).toBe(`${SIGNED}&download=linara-receipt-2026-12-02-x.jpg`);
    expect(clicks[0].target).toBe("_blank");
  });

  it("still says gone for a deleted photo", async () => {
    await expect(
      saveEvidencePhoto(args({ inApp: true, sign: vi.fn(async () => null) })),
    ).resolves.toBe("gone");
    expect(clicks).toEqual([]);
  });
});
