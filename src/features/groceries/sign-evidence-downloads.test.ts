import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN } from "@/test/ids";

/**
 * signEvidenceDownloadsFn hands out links to private photos, so it is attacked
 * here: another household's files, thumbnails, payout QR codes, path tricks,
 * helpers, a screen showing the wrong household. Boundaries only: the server
 * function wrapper, the locale cookie and the Supabase client (its storage and
 * profile reads). The handler and the household check are the real code.
 */

const H1 = "10000000-0000-4000-8000-000000000001";
const H2 = "10000000-0000-4000-8000-000000000002";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate: (d: unknown) => unknown = (d) => d;
    const builder = {
      middleware: () => builder,
      validator: (fn: (d: unknown) => unknown) => ((validate = fn), builder),
      handler:
        (fn: (ctx: { data: unknown; context: unknown }) => unknown) =>
        async (opts?: { data?: unknown; context?: unknown }) =>
          fn({ data: validate(opts?.data), context: opts?.context }),
    };
    return builder;
  },
}));
vi.mock("@/lib/i18n/locale-cookie", () => ({ readLocale: () => "en" }));

const db = vi.hoisted(() => ({
  profile: null as null | { household_id: string | null; user_type: string; full_name: string },
  user: { id: "u1" } as { id: string } | null,
  signCalls: [] as string[][],
  /** Paths the storage reports as missing (deleted by the retention job). */
  missing: new Set<string>(),
  storageError: null as null | { message: string },
}));

vi.mock("@/lib/supabase", () => {
  const client = {
    auth: { getUser: async () => ({ data: { user: db.user }, error: null }) },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: table === "user_profiles" ? db.profile : null,
            error: null,
          }),
          maybeSingle: async () => ({ data: { name: "Beach House" }, error: null }),
        }),
      }),
    }),
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => {
          db.signCalls.push(paths);
          if (db.storageError) return { data: null, error: db.storageError };
          return {
            data: paths.map((path) =>
              db.missing.has(path)
                ? { path, signedUrl: null, error: "Object not found" }
                : { path, signedUrl: `https://s.test/sign/${path}?token=t`, error: null },
            ),
            error: null,
          };
        },
      }),
    },
  };
  return { createAuthedClient: () => client, supabaseClient: client };
});

import { signEvidenceDownloadsFn } from "./grocery.actions";

const call = (paths: unknown, context: unknown = { shownHouseholdId: H1 }) =>
  (signEvidenceDownloadsFn as unknown as (o: unknown) => Promise<Record<string, string | null>>)({
    data: { token: TOKEN, paths },
    context,
  });

beforeEach(() => {
  db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
  db.user = { id: "u1" };
  db.signCalls = [];
  db.missing = new Set();
  db.storageError = null;
});

describe("signEvidenceDownloadsFn", () => {
  it("signs the household's own receipt and task photos, full size", async () => {
    const out = await call([`${H1}/receipts/1.jpg`, `${H1}/tickets/t-2.jpg`]);
    expect(out[`${H1}/receipts/1.jpg`]).toContain("token=");
    expect(out[`${H1}/tickets/t-2.jpg`]).toContain("token=");
    expect(db.signCalls).toEqual([[`${H1}/receipts/1.jpg`, `${H1}/tickets/t-2.jpg`]]);
  });

  it("signs a task photo added by the new task photo upload (<household>/tickets/<id>-<ms>-<random>.jpg), never its thumbnail", async () => {
    const photo = `${H1}/tickets/50000000-0000-4000-8000-000000000001-1764763200000-a1b2c3d4e5f6.jpg`;
    const thumb = photo.replace(/\.jpg$/, ".thumb.jpg");
    const out = await call([photo, thumb]);
    expect(out[photo]).toContain("token=");
    expect(out[thumb]).toBeNull();
    expect(db.signCalls).toEqual([[photo]]);
  });

  it("a photo the retention job deleted comes back null, the others still sign", async () => {
    db.missing.add(`${H1}/receipts/old.jpg`);
    const out = await call([`${H1}/receipts/old.jpg`, `${H1}/receipts/new.jpg`]);
    expect(out[`${H1}/receipts/old.jpg`]).toBeNull();
    expect(out[`${H1}/receipts/new.jpg`]).toContain("token=");
  });

  it.each([
    ["another household's receipt", `${H2}/receipts/1.jpg`],
    ["a thumbnail", `${H1}/receipts/1.thumb.jpg`],
    ["a payout QR", "payout/u1/qr.png"],
    ["a folder that is not a photo folder", `${H1}/payout/qr.jpg`],
    ["a path climbing out", `${H1}/receipts/../../${H2}/receipts/1.jpg`],
    ["the household folder itself", `${H1}/receipts/`],
    ["the household id alone", H1],
  ])("never signs %s", async (_label, path) => {
    const out = await call([path]);
    expect(out[path]).toBeNull();
    expect(db.signCalls).toEqual([]);
  });

  it("refuses an empty path before anything is signed (new contract: the validator rejects it)", async () => {
    await expect(call([""])).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(db.signCalls).toEqual([]);
  });

  it("answers an uppercase household id in the path the same as lowercase", async () => {
    const path = `${H1.toUpperCase()}/receipts/1.jpg`;
    expect((await call([path]))[path]).toContain("token=");
  });

  it("refuses a household member who is not a manager, signing nothing", async () => {
    db.profile = { household_id: H1, user_type: "helper", full_name: "Ana" };
    await expect(call([`${H1}/receipts/1.jpg`])).rejects.toThrow(/managers/i);
    expect(db.signCalls).toEqual([]);
  });

  it.each(["primary_manager", "co_manager", "remote_admin"])("allows a %s", async (role) => {
    db.profile = { household_id: H1, user_type: role, full_name: "Ben" };
    expect((await call([`${H1}/receipts/1.jpg`]))[`${H1}/receipts/1.jpg`]).toContain("token=");
  });

  it("refuses a screen that shows another household than the account is in", async () => {
    db.profile = { household_id: H2, user_type: "primary_manager", full_name: "Ben" };
    await expect(call([`${H1}/receipts/1.jpg`])).rejects.toMatchObject({
      code: "HOUSEHOLD_CHANGED",
    });
    expect(db.signCalls).toEqual([]);
  });

  it("refuses a missing user", async () => {
    db.user = null;
    await expect(call([`${H1}/receipts/1.jpg`])).rejects.toThrow();
    expect(db.signCalls).toEqual([]);
  });

  it.each([
    null,
    undefined,
    "x",
    5,
    {},
    [1],
    [null],
    Array.from({ length: 201 }, (_, i) => `${i}`),
  ])("rejects a malformed or oversized request %j before touching storage", async (paths) => {
    await expect(call(paths)).rejects.toThrow();
    expect(db.signCalls).toEqual([]);
  });

  it("an empty request signs nothing and costs no storage call", async () => {
    expect(await call([])).toEqual({});
    expect(db.signCalls).toEqual([]);
  });

  it("duplicates are signed once", async () => {
    const p = `${H1}/receipts/1.jpg`;
    await call([p, p, p]);
    expect(db.signCalls).toEqual([[p]]);
  });

  it("a storage failure is an error, not a silent 'gone'", async () => {
    db.storageError = { message: "storage down" };
    await expect(call([`${H1}/receipts/1.jpg`])).rejects.toThrow("storage down");
  });
});
