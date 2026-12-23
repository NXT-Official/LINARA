// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppStoreContext, type AppStores } from "@/features/dashboard/app-store-context";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  rule: vi.fn(),
  add: vi.fn(),
  del: vi.fn(),
  shrink: vi.fn(),
  save: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("../task-photos.actions", () => ({
  listTaskPhotosFn: api.list,
  getTaskPhotoRuleFn: api.rule,
  addTaskPhotoFn: api.add,
  deleteTaskPhotoFn: api.del,
}));
const plan = vi.hoisted(() => ({
  now: {
    subscription: { planId: "free", status: "active" },
    owner: true,
    paymentsOpen: true,
    known: true,
  },
  inApp: false,
}));
vi.mock("@/features/plan/plan.store", () => ({ usePlan: () => plan.now }));
vi.mock("@/lib/mobile-app", async (orig) => ({
  ...(await orig<typeof import("@/lib/mobile-app")>()),
  inMobileApp: () => plan.inApp,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search, children }: { to: string; search?: object; children: ReactNode }) => (
    <a href={`${to}?${JSON.stringify(search ?? {})}`}>{children}</a>
  ),
}));
vi.mock("@/lib/shrink-photo", () => ({ shrinkPhoto: api.shrink }));
vi.mock("@/lib/save-photo", async (orig) => ({
  ...(await orig<typeof import("@/lib/save-photo")>()),
  saveEvidencePhoto: api.save,
}));
vi.mock("sonner", () => ({ toast: { success: api.success, error: api.error } }));

import type { TaskPhoto } from "../task-photos.actions";
import { TaskPhotos } from "./task-photos";

const H = "10000000-0000-4000-8000-000000000001";
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const photo = (id: string, over: Partial<TaskPhoto> = {}): TaskPhoto => ({
  id,
  ticketId: "t1",
  createdAt: new Date(Date.now() - HOUR).toISOString(),
  source: "added",
  uploadedBy: "me",
  uploaderName: "Ben",
  url: `https://x.supabase.co/storage/v1/object/sign/household-evidence/${H}/tickets/t1-${id}.jpg?token=T`,
  thumbUrl: `https://x.supabase.co/storage/v1/object/sign/household-evidence/${H}/tickets/t1-${id}.thumb.jpg?token=T`,
  ...over,
});

type Props = Partial<Parameters<typeof TaskPhotos>[0]>;
const ui = (props: Props = {}) => (
  <AppStoreContext.Provider value={{ session: { token: "tok" } } as unknown as AppStores}>
    <TaskPhotos
      token="tok"
      ticketId="t1"
      title="Water the plants"
      online
      myUserId="me"
      canDeleteAny={false}
      {...props}
    />
  </AppStoreContext.Provider>
);
const show = (props: Props = {}) => render(ui(props));

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const file = (name = "p.jpg") =>
  new File([new Uint8Array([1, 2, 3])], name, { type: "image/jpeg" });
const input = () => screen.getByTestId("task-photo-input") as HTMLInputElement;
const choose = (f: File | null = file()) =>
  fireEvent.change(input(), { target: { files: f ? [f] : [] } });
const addButton = () => screen.getByRole("button", { name: /^add photo$/i }) as HTMLButtonElement;
const tile = (n: number) => screen.getByRole("button", { name: `Open photo ${n}` });
const loaded = async () => await screen.findByRole("button", { name: /^add photo$/i });

beforeEach(() => {
  api.list.mockReset();
  api.rule.mockReset();
  api.rule.mockResolvedValue({ perTask: 5, keepDays: 7 });
  plan.now = {
    subscription: { planId: "free", status: "active" },
    owner: true,
    paymentsOpen: true,
    known: true,
  };
  plan.inApp = false;
  api.add.mockReset();
  api.del.mockReset();
  api.shrink.mockReset();
  api.save.mockReset();
  api.success.mockReset();
  api.error.mockReset();
  api.list.mockResolvedValue([]);
  api.shrink.mockResolvedValue({ photo: "PHOTO", thumb: "THUMB" });
  api.add.mockResolvedValue({ path: "p" });
  api.del.mockResolvedValue({ id: "x" });
  api.save.mockResolvedValue("saved");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("TaskPhotos, loading and empty", () => {
  it("shows skeleton tiles while the first answer is on its way, then the photos", async () => {
    const d = deferred<TaskPhoto[]>();
    api.list.mockReturnValue(d.promise);
    show();
    expect(screen.getByRole("status", { busy: true })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /add photo/i })).toBeNull();
    await act(async () => d.resolve([photo("a")]));
    expect(screen.queryByRole("status", { busy: true })).toBeNull();
    expect(tile(1)).toBeTruthy();
  });

  it("asks for this task's photos with the session token", async () => {
    show({ ticketId: "t9", token: "tok9" });
    await loaded();
    expect(api.list).toHaveBeenCalledWith({ data: { token: "tok9", ticketId: "t9" } });
  });

  it("with no photos: says so, counts 0 of 5, says how long they're kept, and the add control works", async () => {
    show();
    await loaded();
    expect(screen.getByText("No photos on this task yet.")).toBeTruthy();
    expect(screen.getByText("0 of 5")).toBeTruthy();
    expect(screen.getByText("Photos are deleted after 7 days.")).toBeTruthy();
    expect(addButton().disabled).toBe(false);
    expect(input().accept).toBe("image/*");
  });

  it("the add tile opens the file picker (the camera or the gallery on a phone)", async () => {
    show();
    await loaded();
    const click = vi.spyOn(input(), "click");
    fireEvent.click(addButton());
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("a failed load is visible with a way to try again, and the retry works", async () => {
    api.list.mockRejectedValueOnce(new Error("Couldn't load the photos. Check your connection."));
    show();
    expect(await screen.findByText(/Couldn't load the photos/)).toBeTruthy();
    // No skeleton forever behind the error.
    expect(screen.queryByRole("status", { busy: true })).toBeNull();
    api.list.mockResolvedValueOnce([photo("a")]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Open photo 1" })).toBeTruthy();
    expect(screen.queryByText(/Couldn't load the photos/)).toBeNull();
  });

  it("a failed refresh keeps the photos already on screen and shows the error", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    api.list.mockResolvedValueOnce([photo("a")]);
    show();
    await screen.findByRole("button", { name: "Open photo 1" });
    api.list.mockRejectedValueOnce(new Error("Couldn't load the photos."));
    await act(async () => void vi.advanceTimersByTime(30_000));
    expect(await screen.findByText("Couldn't load the photos.")).toBeTruthy();
    expect(tile(1)).toBeTruthy();
  });
});

describe("TaskPhotos, the limit and offline", () => {
  const five = (extra: TaskPhoto[] = []) => [
    ...extra,
    ...["a", "b", "c", "d", "e"].map((id) => photo(id)),
  ];

  it("5 added photos: the add control is disabled and the count says 5 of 5", async () => {
    api.list.mockResolvedValue(five());
    show();
    await screen.findByRole("button", { name: "Open photo 5" });
    expect(addButton().disabled).toBe(true);
    expect(screen.getByText("5 of 5")).toBeTruthy();
    expect(screen.getByText(/already|has 5 added photos/i)).toBeTruthy();
  });

  it("the completion photo does not count: 4 added + 1 completion still adds", async () => {
    api.list.mockResolvedValue([
      photo("c", { source: "completion" }),
      ...["a", "b", "c1", "d"].map((id) => photo(id)),
    ]);
    show();
    await screen.findByRole("button", { name: "Open photo 5" });
    expect(screen.getByText("4 of 5")).toBeTruthy();
    expect(addButton().disabled).toBe(false);
  });

  it("5 added + the completion photo: still disabled, never a sixth", async () => {
    api.list.mockResolvedValue(five([photo("c", { source: "completion" })]));
    show();
    await screen.findByRole("button", { name: "Open photo 6" });
    expect(screen.getByText("5 of 5")).toBeTruthy();
    expect(addButton().disabled).toBe(true);
  });

  it("a file sent anyway at 5 (a stale control, a drop) uploads nothing", async () => {
    api.list.mockResolvedValue(five());
    show();
    await screen.findByRole("button", { name: "Open photo 5" });
    choose();
    await act(async () => undefined);
    expect(api.shrink).not.toHaveBeenCalled();
    expect(api.add).not.toHaveBeenCalled();
  });

  it("offline: the add control is disabled and says why", async () => {
    show({ online: false });
    await loaded();
    expect(addButton().disabled).toBe(true);
    expect(screen.getByText(/You're offline/)).toBeTruthy();
    expect(addButton().getAttribute("aria-describedby")).toBeTruthy();
  });

  it("offline: a file sent anyway uploads nothing", async () => {
    show({ online: false });
    await loaded();
    choose();
    await act(async () => undefined);
    expect(api.add).not.toHaveBeenCalled();
  });

  it("going offline and back online re-enables the control", async () => {
    const view = show({ online: false });
    await loaded();
    expect(addButton().disabled).toBe(true);
    view.rerender(ui({ online: true }));
    expect(addButton().disabled).toBe(false);
    expect(screen.queryByText(/You're offline/)).toBeNull();
  });
});

describe("TaskPhotos, the countdown and who added it", () => {
  const aged = (ms: number, over: Partial<TaskPhoto> = {}) =>
    photo("a", { createdAt: new Date(Date.now() - ms).toISOString(), ...over });

  it.each([
    ["just added", 0, "Deleted in 7 days. Save it to keep it."],
    ["2 days old", 2 * DAY, "Deleted in 5 days. Save it to keep it."],
    ["6 days old", 6 * DAY, "Deleted tomorrow. Save it to keep it."],
    ["6 days 23 hours old", 6 * DAY + 23 * HOUR, "Deleted tomorrow. Save it to keep it."],
    ["exactly 7 days old", 7 * DAY, "Deleted today. Save it to keep it."],
    ["8 days old (the purge is late)", 8 * DAY, "Deleted today. Save it to keep it."],
  ])("%s: %s", async (_label, age, text) => {
    api.list.mockResolvedValue([aged(age)]);
    show();
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it("an unreadable date says deleted today, never NaN", async () => {
    api.list.mockResolvedValue([aged(0, { createdAt: "not a date" })]);
    show();
    expect(await screen.findByText("Deleted today. Save it to keep it.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/NaN|undefined/);
  });

  it("names who added it, or that someone did, or that it came from finishing the task", async () => {
    api.list.mockResolvedValue([
      photo("a", { uploaderName: "Ben" }),
      photo("b", { uploaderName: null }),
      photo("c", { source: "completion", uploaderName: "Ana" }),
    ]);
    show();
    expect(await screen.findByText("Added by Ben")).toBeTruthy();
    expect(screen.getByText("Added by someone")).toBeTruthy();
    expect(screen.getByText("From finishing the task")).toBeTruthy();
  });

  it("shows the thumbnail in the grid and falls back to the full photo without one", async () => {
    const a = photo("a");
    const b = photo("b", { thumbUrl: null });
    api.list.mockResolvedValue([a, b]);
    show();
    const imgs = (await screen.findAllByRole("button", { name: /^Open photo/ })).map((el) =>
      el.querySelector("img")!.getAttribute("src"),
    );
    expect(imgs).toEqual([a.thumbUrl, b.url]);
  });
});

describe("TaskPhotos, the full-size view", () => {
  const openFirst = async () => {
    const t = await screen.findByRole("button", { name: "Open photo 1" });
    t.focus();
    fireEvent.click(t);
    return t;
  };
  const viewer = () => screen.getByRole("dialog");

  it("tiles are real buttons in the tab order, so Enter and Space open them", async () => {
    api.list.mockResolvedValue([photo("a")]);
    show();
    const t = await screen.findByRole("button", { name: "Open photo 1" });
    expect(t.tagName).toBe("BUTTON");
    expect(t.getAttribute("type")).toBe("button");
    expect(t.tabIndex).toBeGreaterThanOrEqual(0);
  });

  it("opens the full photo with who added it and the countdown", async () => {
    const a = photo("a");
    api.list.mockResolvedValue([a]);
    show();
    await openFirst();
    expect(
      within(viewer()).getByRole("img", { name: "Photo on this task" }).getAttribute("src"),
    ).toBe(a.url);
    expect(within(viewer()).getByText("Added by Ben")).toBeTruthy();
    expect(within(viewer()).getByText(/Deleted in 7 days/)).toBeTruthy();
    expect(viewer().getAttribute("aria-labelledby")).toBeTruthy();
  });

  it("Escape closes only the photo, not the dialog under it, and focus returns to the tile", async () => {
    api.list.mockResolvedValue([photo("a")]);
    show();
    const t = await openFirst();
    const underneath = vi.fn();
    document.addEventListener("keydown", underneath);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    document.removeEventListener("keydown", underneath);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(underneath).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(t);
  });

  it("the Close button closes it and focus returns to the tile", async () => {
    api.list.mockResolvedValue([photo("a"), photo("b")]);
    show();
    await screen.findByRole("button", { name: "Open photo 2" });
    const second = tile(2);
    second.focus();
    fireEvent.click(second);
    fireEvent.click(within(viewer()).getByRole("button", { name: "Close photo" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(second);
  });

  it("a tap outside the photo closes it", async () => {
    api.list.mockResolvedValue([photo("a")]);
    show();
    await openFirst();
    fireEvent.mouseDown(viewer().parentElement!);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Tab stays inside the viewer, wrapping from the last control to the first and back", async () => {
    api.list.mockResolvedValue([photo("a")]);
    show();
    await openFirst();
    const buttons = within(viewer()).getAllByRole("button");
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
    // Focus that fell out of the viewer is pulled back in.
    (document.body as HTMLElement).focus();
    fireEvent.keyDown(document.body, { key: "Tab" });
    expect(viewer().contains(document.activeElement)).toBe(true);
  });

  it("Save uses the existing save path for this photo, named for the task", async () => {
    const a = photo("a");
    api.list.mockResolvedValue([a]);
    show();
    await openFirst();
    fireEvent.click(within(viewer()).getByRole("button", { name: /save photo/i }));
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    const args = api.save.mock.calls[0][0];
    expect(args.path).toBe(`${H}/tickets/t1-a.jpg`);
    expect(args.filename).toMatch(/^linara-task-/);
    expect(args.filename).toMatch(/\.jpg$/);
  });

  it("a photo that vanishes from the list (purged elsewhere) closes the viewer", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    api.list.mockResolvedValueOnce([photo("a")]);
    show();
    await openFirst();
    api.list.mockResolvedValueOnce([]);
    await act(async () => void vi.advanceTimersByTime(30_000));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("TaskPhotos, deleting", () => {
  const openFirst = async () => {
    const t = await screen.findByRole("button", { name: "Open photo 1" });
    t.focus();
    fireEvent.click(t);
    return t;
  };
  const viewer = () => screen.getByRole("dialog");

  it("asks first: nothing is deleted until the confirming step", async () => {
    api.list.mockResolvedValue([photo("a")]);
    show();
    await openFirst();
    fireEvent.click(within(viewer()).getByRole("button", { name: "Delete photo" }));
    expect(api.del).not.toHaveBeenCalled();
    expect(within(viewer()).getByText("Delete this photo for everyone?")).toBeTruthy();
    fireEvent.click(within(viewer()).getByRole("button", { name: "Keep it" }));
    expect(api.del).not.toHaveBeenCalled();
    expect(within(viewer()).getByRole("button", { name: "Delete photo" })).toBeTruthy();
  });

  it("confirming deletes that photo once, closes the viewer, drops the tile and says so", async () => {
    api.list.mockResolvedValueOnce([photo("a"), photo("b")]);
    api.list.mockResolvedValue([photo("b")]);
    show();
    await openFirst();
    fireEvent.click(within(viewer()).getByRole("button", { name: "Delete photo" }));
    const yes = within(viewer()).getByRole("button", { name: "Yes, delete it" });
    fireEvent.click(yes);
    fireEvent.click(yes);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.del).toHaveBeenCalledTimes(1);
    expect(api.del).toHaveBeenCalledWith({ data: { token: "tok", id: "a" } });
    expect(api.success).toHaveBeenCalledWith("Photo deleted.");
    expect(screen.getAllByRole("button", { name: /^Open photo/ })).toHaveLength(1);
  });

  it("a delete the server refuses keeps the photo, keeps the viewer open and shows the reason", async () => {
    api.list.mockResolvedValue([photo("a")]);
    api.del.mockRejectedValue(new Error("That photo can't be deleted."));
    show();
    await openFirst();
    fireEvent.click(within(viewer()).getByRole("button", { name: "Delete photo" }));
    fireEvent.click(within(viewer()).getByRole("button", { name: "Yes, delete it" }));
    await waitFor(() => expect(api.error).toHaveBeenCalledWith("That photo can't be deleted."));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open photo 1" })).toBeTruthy();
    expect(api.success).not.toHaveBeenCalled();
  });

  it("someone else's photo has no Delete for a member of the household's team who is not main or co", async () => {
    api.list.mockResolvedValue([photo("a", { uploadedBy: "someone-else" })]);
    show({ canDeleteAny: false });
    await openFirst();
    expect(within(viewer()).queryByRole("button", { name: "Delete photo" })).toBeNull();
    expect(within(viewer()).getByRole("button", { name: /save photo/i })).toBeTruthy();
  });

  it("her own photo can be deleted by her", async () => {
    api.list.mockResolvedValue([photo("a", { uploadedBy: "me" })]);
    show({ canDeleteAny: false });
    await openFirst();
    expect(within(viewer()).getByRole("button", { name: "Delete photo" })).toBeTruthy();
  });

  it("a main or co-manager can delete anyone's, the completion photo included", async () => {
    api.list.mockResolvedValue([photo("a", { uploadedBy: "ana", source: "completion" })]);
    show({ canDeleteAny: true });
    await openFirst();
    expect(within(viewer()).getByRole("button", { name: "Delete photo" })).toBeTruthy();
  });

  it("without knowing who she is, nothing counts as hers", async () => {
    api.list.mockResolvedValue([photo("a", { uploadedBy: null })]);
    show({ myUserId: null, canDeleteAny: false });
    await openFirst();
    expect(within(viewer()).queryByRole("button", { name: "Delete photo" })).toBeNull();
  });

  it("a list that left the server before the delete and arrives after it does not bring the photo back", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const a = photo("a");
    const b = photo("b");
    api.list.mockResolvedValueOnce([a, b]);
    show();
    await screen.findByRole("button", { name: "Open photo 2" });

    // A refresh goes out (still has b) and stays on the road...
    const slow = deferred<TaskPhoto[]>();
    api.list.mockReturnValueOnce(slow.promise);
    await act(async () => void vi.advanceTimersByTime(30_000));
    expect(api.list).toHaveBeenCalledTimes(2);

    // ...while b is deleted and the list is asked again (without b).
    api.list.mockResolvedValue([a]);
    const second = tile(2);
    second.focus();
    fireEvent.click(second);
    fireEvent.click(within(viewer()).getByRole("button", { name: "Delete photo" }));
    fireEvent.click(within(viewer()).getByRole("button", { name: "Yes, delete it" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: /^Open photo/ })).toHaveLength(1),
    );

    // The old answer finally arrives, still listing b.
    await act(async () => slow.resolve([a, b]));
    expect(screen.getAllByRole("button", { name: /^Open photo/ })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Open photo 2" })).toBeNull();
  });

  it("a stale list that arrives between the delete and its own refresh does not bring the photo back either", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const a = photo("a");
    const b = photo("b");
    api.list.mockResolvedValueOnce([a, b]);
    show();
    await screen.findByRole("button", { name: "Open photo 2" });

    const stale = deferred<TaskPhoto[]>();
    api.list.mockReturnValueOnce(stale.promise);
    await act(async () => void vi.advanceTimersByTime(30_000));

    const fresh = deferred<TaskPhoto[]>();
    api.list.mockReturnValueOnce(fresh.promise);
    const second = tile(2);
    second.focus();
    fireEvent.click(second);
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete photo" }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Yes, delete it" }),
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Open photo 2" })).toBeNull());

    // The stale answer lands first (the refresh after the delete is still out)...
    await act(async () => stale.resolve([a, b]));
    expect(screen.queryByRole("button", { name: "Open photo 2" })).toBeNull();
    // ...and the real one agrees.
    await act(async () => fresh.resolve([a]));
    expect(screen.getAllByRole("button", { name: /^Open photo/ })).toHaveLength(1);
  });

  it("a slow older list never overwrites a newer one", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    api.list.mockResolvedValueOnce([photo("a")]);
    show();
    await screen.findByRole("button", { name: "Open photo 1" });
    const older = deferred<TaskPhoto[]>();
    const newer = deferred<TaskPhoto[]>();
    api.list.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    await act(async () => void vi.advanceTimersByTime(30_000));
    await act(async () => void vi.advanceTimersByTime(30_000));
    await act(async () => newer.resolve([photo("a"), photo("n")]));
    expect(screen.getAllByRole("button", { name: /^Open photo/ })).toHaveLength(2);
    await act(async () => older.resolve([photo("a")]));
    expect(screen.getAllByRole("button", { name: /^Open photo/ })).toHaveLength(2);
  });
});

describe("TaskPhotos, adding", () => {
  it("shrinks the file, uploads it once, refreshes the list and says so", async () => {
    api.list.mockResolvedValueOnce([]);
    show();
    await loaded();
    api.list.mockResolvedValue([photo("n")]);
    choose();
    await waitFor(() => expect(api.add).toHaveBeenCalledTimes(1));
    expect(api.add).toHaveBeenCalledWith({
      data: { token: "tok", ticketId: "t1", photo: "PHOTO", thumb: "THUMB" },
    });
    expect(await screen.findByRole("button", { name: "Open photo 1" })).toBeTruthy();
    expect(api.success).toHaveBeenCalledWith("Photo added.");
    expect(screen.getByText("1 of 5")).toBeTruthy();
  });

  it("shows an upload-in-flight tile and disables adding meanwhile", async () => {
    const d = deferred<{ path: string }>();
    api.add.mockReturnValue(d.promise);
    show();
    await loaded();
    choose();
    expect(await screen.findByRole("status", { name: "Uploading photo…" })).toBeTruthy();
    expect(addButton().disabled).toBe(true);
    await act(async () => d.resolve({ path: "p" }));
    await waitFor(() =>
      expect(screen.queryByRole("status", { name: "Uploading photo…" })).toBeNull(),
    );
    expect(addButton().disabled).toBe(false);
  });

  it("a double tap sends one upload, not two", async () => {
    const d = deferred<{ path: string }>();
    api.add.mockReturnValue(d.promise);
    show();
    await loaded();
    choose();
    choose();
    choose(file("again.jpg"));
    await act(async () => d.resolve({ path: "p" }));
    expect(api.shrink).toHaveBeenCalledTimes(1);
    expect(api.add).toHaveBeenCalledTimes(1);
  });

  it("a cancelled picker (no file) does nothing", async () => {
    show();
    await loaded();
    choose(null);
    await act(async () => undefined);
    expect(api.shrink).not.toHaveBeenCalled();
    expect(screen.queryByRole("status", { name: "Uploading photo…" })).toBeNull();
  });

  it("the server's refusal (the limit, a path) is shown as it was written, and the list is refreshed", async () => {
    api.add.mockRejectedValue(new Error("This task already has 5 added photos."));
    show();
    await loaded();
    const before = api.list.mock.calls.length;
    choose();
    await waitFor(() =>
      expect(api.error).toHaveBeenCalledWith("This task already has 5 added photos."),
    );
    await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(before));
    expect(api.success).not.toHaveBeenCalled();
    expect(screen.queryByRole("status", { name: "Uploading photo…" })).toBeNull();
    expect(addButton().disabled).toBe(false);
  });

  it("a file the browser cannot read is a plain message, and nothing is sent", async () => {
    api.shrink.mockRejectedValue(new DOMException("The source image could not be decoded."));
    show();
    await loaded();
    choose(file("x.heic"));
    await waitFor(() => expect(api.error).toHaveBeenCalledWith("Couldn't read that photo."));
    expect(api.add).not.toHaveBeenCalled();
    expect(api.error).not.toHaveBeenCalledWith(expect.stringMatching(/decoded/));
  });

  it("a failure with no message still says something", async () => {
    api.add.mockRejectedValue("boom");
    show();
    await loaded();
    choose();
    await waitFor(() => expect(api.error).toHaveBeenCalledWith("Couldn't add the photo."));
  });

  it("can add again after a failure", async () => {
    api.add.mockRejectedValueOnce(new Error("nope"));
    show();
    await loaded();
    choose();
    await waitFor(() => expect(api.error).toHaveBeenCalled());
    await waitFor(() => expect(addButton().disabled).toBe(false));
    choose();
    await waitFor(() => expect(api.add).toHaveBeenCalledTimes(2));
  });

  it("closing the dialog during an upload sets nothing and asks for nothing afterwards", async () => {
    const shrinking = deferred<{ photo: string; thumb: string }>();
    api.shrink.mockReturnValue(shrinking.promise);
    const view = show();
    await loaded();
    choose();
    await waitFor(() => expect(api.shrink).toHaveBeenCalled());
    const listCalls = api.list.mock.calls.length;
    view.unmount();
    await act(async () => shrinking.resolve({ photo: "P", thumb: "T" }));
    await act(async () => undefined);
    // The upload itself may finish (the file is already on its way), but the
    // closed dialog neither refreshes nor errors.
    expect(api.list.mock.calls.length).toBe(listCalls);
    expect(console.error).not.toHaveBeenCalledWith(expect.stringMatching(/unmounted/i));
  });

  it("closing the dialog while the list is loading sets nothing", async () => {
    const d = deferred<TaskPhoto[]>();
    api.list.mockReturnValue(d.promise);
    const view = show();
    view.unmount();
    await act(async () => d.resolve([photo("a")]));
    expect(document.body.querySelector("[aria-label='Photos']")).toBeNull();
  });
});

describe("TaskPhotos, polling", () => {
  it("checks again every 30 seconds while open, not sooner, and stops when closed", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    api.list.mockResolvedValue([]);
    const view = show();
    await loaded();
    expect(api.list).toHaveBeenCalledTimes(1);
    await act(async () => void vi.advanceTimersByTime(29_999));
    expect(api.list).toHaveBeenCalledTimes(1);
    api.list.mockResolvedValue([photo("m")]);
    await act(async () => void vi.advanceTimersByTime(1));
    expect(await screen.findByRole("button", { name: "Open photo 1" })).toBeTruthy();
    expect(api.list).toHaveBeenCalledTimes(2);
    view.unmount();
    await act(async () => void vi.advanceTimersByTime(120_000));
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("does not ask while offline", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    show({ online: false });
    await loaded();
    await act(async () => void vi.advanceTimersByTime(90_000));
    expect(api.list).toHaveBeenCalledTimes(1);
  });
});

describe("TaskPhotos, by plan", () => {
  const none = { perTask: 0, keepDays: 7 };

  it("on a plan with no photos: no add control, no picker to reach, and the way to a plan that has them", async () => {
    api.rule.mockResolvedValue(none);
    show();
    const link = await screen.findByRole("link", { name: "Upgrade to Pro" });
    expect(link.getAttribute("href")).toContain('"upgrade":"normal"');
    expect(screen.getByText(/Adding photos is on the Pro and Premium plans\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /add photo/i })).toBeNull();
    expect(screen.queryByText(/of 0/)).toBeNull();
    // Even a file pushed into the hidden input goes nowhere.
    await act(async () => void choose());
    expect(api.shrink).not.toHaveBeenCalled();
    expect(api.add).not.toHaveBeenCalled();
  });

  it("photos from a plan she had before can still be opened and deleted", async () => {
    api.rule.mockResolvedValue(none);
    api.list.mockResolvedValue([photo("a")]);
    show();
    await screen.findByRole("link", { name: "Upgrade to Pro" });
    fireEvent.click(tile(1));
    expect(screen.getByRole("button", { name: /delete photo/i })).toBeTruthy();
  });

  it.each([
    ["a co-manager", { owner: false }, false],
    ["payments closed", { paymentsOpen: false }, false],
    ["the Android app", {}, true],
  ])("%s is never offered the upgrade", async (_n, over, inApp) => {
    api.rule.mockResolvedValue(none);
    plan.now = { ...plan.now, ...over };
    plan.inApp = inApp;
    show();
    expect(await screen.findByRole("link", { name: "See your plan" })).toBeTruthy();
    expect(screen.queryByText(/Upgrade/)).toBeNull();
  });

  it("an overdue plan says it's overdue instead of selling it again", async () => {
    api.rule.mockResolvedValue(none);
    plan.now = { ...plan.now, subscription: { planId: "premium", status: "restricted" } };
    show();
    expect(await screen.findByText(/Premium plan's payment is overdue/)).toBeTruthy();
    expect(screen.queryByText(/Upgrade/)).toBeNull();
  });

  it("Premium: 15 fit, the 16th doesn't, and each counts down from 30 days", async () => {
    api.rule.mockResolvedValue({ perTask: 15, keepDays: 30 });
    const made = new Date(Date.now() - HOUR);
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        photo(`p${i}`, {
          createdAt: made.toISOString(),
          expiresAt: new Date(made.getTime() + 30 * DAY).toISOString(),
        }),
      );
    api.list.mockResolvedValue(many(14));
    const first = show();
    await loaded();
    expect(screen.getByText("14 of 15")).toBeTruthy();
    expect(screen.getByText("Photos are deleted after 30 days.")).toBeTruthy();
    expect(screen.getAllByText("Deleted in 30 days. Save it to keep it.")).toHaveLength(14);
    expect(addButton().disabled).toBe(false);
    first.unmount();
    api.list.mockResolvedValue(many(15));
    show();
    await loaded();
    expect(addButton().disabled).toBe(true);
    expect(screen.getByText(/has 15 added photos/)).toBeTruthy();
  });

  it("never flashes the add control before the plan's answer", async () => {
    const d = deferred<typeof none>();
    api.rule.mockReturnValue(d.promise);
    show();
    await act(async () => undefined);
    expect(api.list).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /add photo/i })).toBeNull();
    await act(async () => void choose());
    expect(api.add).not.toHaveBeenCalled();
    await act(async () => d.resolve(none));
    expect(screen.queryByRole("button", { name: /add photo/i })).toBeNull();
  });

  it("when the plan can't be read, photos work as before and the database decides", async () => {
    api.rule.mockRejectedValue(new Error("offline"));
    show();
    await loaded();
    expect(screen.getByText("0 of 5")).toBeTruthy();
  });

  it("a plan bought while the dialog is open opens the add control", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.rule.mockResolvedValueOnce(none);
    show();
    await screen.findByRole("link", { name: "Upgrade to Pro" });
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
    expect(addButton().disabled).toBe(false);
  });
});
