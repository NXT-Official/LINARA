import type { SaveOutcome } from "@/lib/save-photo";

/**
 * "Save all receipt photos (N)": the month's photos, one after another, with a
 * count, a cancel, and a summary. A photo that is gone or fails never stops
 * the rest. No zip: each is its own download, so the browser may ask the
 * manager to allow several; the summary says what was handed over.
 */
export type SaveAllItem = { id: string; path: string; filename: string };

export type SaveAllState = {
  status: "running" | "done" | "cancelled";
  total: number;
  /** Photos finished one way or another; the "3" in "3 of 12". */
  finished: number;
  saved: number;
  gone: number;
  failed: number;
};

/** A short gap between downloads: browsers that allow "multiple downloads" still dislike a burst. */
export const GAP_MS = 350;

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
  });

export async function saveAllPhotos(args: {
  items: SaveAllItem[];
  save: (item: SaveAllItem, signal: AbortSignal) => Promise<SaveOutcome>;
  onProgress: (state: SaveAllState) => void;
  signal: AbortSignal;
  gapMs?: number;
}): Promise<SaveAllState> {
  const { items, save, onProgress, signal, gapMs = GAP_MS } = args;
  const state: SaveAllState = {
    status: "running",
    total: items.length,
    finished: 0,
    saved: 0,
    gone: 0,
    failed: 0,
  };
  const publish = () => onProgress({ ...state });
  publish();

  for (let i = 0; i < items.length; i++) {
    if (signal.aborted) break;
    let outcome: SaveOutcome;
    try {
      outcome = await save(items[i], signal);
    } catch {
      outcome = "failed";
    }
    // Cancelled while this one was in flight: it was not saved, and is not counted.
    if (outcome === "aborted" || (signal.aborted && outcome !== "saved")) break;
    state.finished++;
    if (outcome === "saved") state.saved++;
    else if (outcome === "gone") state.gone++;
    else state.failed++;
    publish();
    if (i < items.length - 1) await wait(gapMs, signal);
  }

  state.status = signal.aborted && state.finished < state.total ? "cancelled" : "done";
  publish();
  return state;
}
