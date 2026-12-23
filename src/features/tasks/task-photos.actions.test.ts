import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN } from "@/test/ids";

/**
 * The task photo server functions, attacked: someone else's household, a
 * member's account, bytes that are not a photo, a sixth photo, an insert that
 * fails after the upload, a table that is not there yet, a delete that row
 * security refuses. Boundaries only: the server function wrapper, the locale
 * cookie and the Supabase client (tables and storage). The handlers, the
 * household check, the byte checks and the signing are the real code.
 */

const H1 = "10000000-0000-4000-8000-000000000001";
const H2 = "10000000-0000-4000-8000-000000000002";
const T1 = "50000000-0000-4000-8000-000000000001";
const P1 = "60000000-0000-4000-8000-000000000001";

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

type DbError = { message: string; code?: string; hint?: string; details?: string } | null;

const db = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  profile: null as null | { household_id: string | null; user_type: string; full_name: string },
  ticket: null as null | { id: string; household_id: string },
  listRows: [] as Record<string, unknown>[],
  listError: null as DbError,
  insertError: null as DbError,
  deleteRows: [] as Record<string, unknown>[],
  deleteError: null as DbError,
  uploadError: null as null | { message: string },
  thumbUploadError: null as null | { message: string },
  removeThrows: false,
  removeError: null as null | { message: string },
  signError: null as null | { message: string },
  /** Paths the storage cannot sign (deleted by the purge). */
  missing: new Set<string>(),
  // What was asked of the database and the bucket, in order.
  uploads: [] as string[],
  removed: [] as string[][],
  inserts: [] as unknown[],
  deletes: [] as { filters: [string, unknown][] }[],
  listQueries: [] as { filters: [string, unknown][]; order: unknown[] }[],
  ticketReads: 0,
  rule: null as unknown,
  ruleError: null as DbError,
  rpcs: [] as unknown[],
}));

vi.mock("@/lib/supabase", () => {
  const client = {
    rpc: async (name: string, args: unknown) => {
      db.rpcs.push([name, args]);
      return { data: db.rule, error: db.ruleError };
    },
    auth: { getUser: async () => ({ data: { user: db.user }, error: null }) },
    from: (table: string) => {
      const filters: [string, unknown][] = [];
      const order: unknown[] = [];
      const q: Record<string, unknown> = {
        eq: (c: string, v: unknown) => (filters.push([c, v]), q),
        order: (...a: unknown[]) => (order.push(...a), q),
        select: () => q,
        single: async () => ({
          data: table === "user_profiles" ? db.profile : null,
          error: null,
        }),
        maybeSingle: async () => {
          if (table === "tickets") db.ticketReads++;
          return {
            data: table === "tickets" ? db.ticket : { name: "Beach House" },
            error: null,
          };
        },
        insert: async (row: unknown) => {
          db.inserts.push(row);
          return { error: db.insertError };
        },
        delete: () => {
          const d = { filters };
          db.deletes.push(d);
          return q;
        },
        then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
          if (table === "ticket_photos" && db.deletes.length && filters.length && !order.length) {
            return Promise.resolve({ data: db.deleteRows, error: db.deleteError }).then(
              resolve,
              reject,
            );
          }
          db.listQueries.push({ filters, order });
          return Promise.resolve({
            data: db.listError ? null : db.listRows,
            error: db.listError,
          }).then(resolve, reject);
        },
      };
      return q;
    },
    storage: {
      from: () => ({
        upload: async (path: string) => {
          db.uploads.push(path);
          const isThumb = path.endsWith(".thumb.jpg");
          const error = isThumb ? db.thumbUploadError : db.uploadError;
          return error ? { data: null, error } : { data: { path }, error: null };
        },
        remove: async (paths: string[]) => {
          if (db.removeThrows) throw new Error("network down");
          db.removed.push(paths);
          return { data: [], error: db.removeError };
        },
        createSignedUrls: async (paths: string[]) => {
          if (db.signError) return { data: null, error: db.signError };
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

import {
  addTaskPhotoFn,
  deleteTaskPhotoFn,
  getTaskPhotoRuleFn,
  listTaskPhotosFn,
} from "./task-photos.actions";

type Fn = (o: unknown) => Promise<unknown>;
const run = (fn: unknown, data: unknown, context: unknown = { shownHouseholdId: H1 }) =>
  (fn as Fn)({ data, context });

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]).toString("base64");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64");
const jpegOfSize = (n: number) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(n - 3)]).toString("base64");

const list = (over: Record<string, unknown> = {}) =>
  run(listTaskPhotosFn, { token: TOKEN, ticketId: T1, ...over });
const add = (over: Record<string, unknown> = {}, context?: unknown) =>
  run(addTaskPhotoFn, { token: TOKEN, ticketId: T1, photo: JPEG, thumb: JPEG, ...over }, context);
const del = (over: Record<string, unknown> = {}) =>
  run(deleteTaskPhotoFn, { token: TOKEN, id: P1, ...over });

const row = (id: string, path: string, over: Record<string, unknown> = {}) => ({
  id,
  ticket_id: T1,
  storage_path: path,
  uploaded_by: "u1",
  uploader_name: "Ben",
  source: "added",
  created_at: "2026-12-03T01:00:00.000Z",
  ...over,
});

beforeEach(() => {
  db.user = { id: "u1" };
  db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
  db.ticket = { id: T1, household_id: H1 };
  db.listRows = [];
  db.listError = null;
  db.insertError = null;
  db.deleteRows = [{ id: P1, storage_path: `${H1}/tickets/${T1}-1-a.jpg` }];
  db.deleteError = null;
  db.uploadError = null;
  db.thumbUploadError = null;
  db.removeThrows = false;
  db.removeError = null;
  db.signError = null;
  db.missing = new Set();
  db.uploads = [];
  db.removed = [];
  db.inserts = [];
  db.deletes = [];
  db.listQueries = [];
  db.ticketReads = 0;
  db.rule = null;
  db.ruleError = null;
  db.rpcs = [];
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("listTaskPhotosFn", () => {
  it("returns the photos in the order the database gives (newest first), signed, thumbnail and full", async () => {
    const a = `${H1}/tickets/${T1}-2-a.jpg`;
    const b = `${H1}/tickets/${T1}-1-b.jpg`;
    db.listRows = [row("p2", a, { source: "completion" }), row("p1", b)];
    const out = (await list()) as { id: string; url: string; thumbUrl: string; source: string }[];
    expect(out.map((p) => p.id)).toEqual(["p2", "p1"]);
    expect(out[0]).toMatchObject({
      source: "completion",
      url: `https://s.test/sign/${a}?token=t`,
      thumbUrl: `https://s.test/sign/${a.replace(".jpg", ".thumb.jpg")}?token=t`,
      uploaderName: "Ben",
      createdAt: "2026-12-03T01:00:00.000Z",
    });
    expect(db.listQueries[0].filters).toContainEqual(["ticket_id", T1]);
    expect(db.listQueries[0].order).toEqual(["created_at", { ascending: false }]);
  });

  it("drops a photo that does not sign and keeps the rest", async () => {
    const gone = `${H1}/tickets/${T1}-1-gone.jpg`;
    const ok = `${H1}/tickets/${T1}-2-ok.jpg`;
    db.missing.add(gone);
    db.listRows = [row("g", gone), row("o", ok)];
    expect(((await list()) as { id: string }[]).map((p) => p.id)).toEqual(["o"]);
  });

  it("a photo with no thumbnail still shows, with thumbUrl null", async () => {
    const p = `${H1}/tickets/${T1}-1-a.jpg`;
    db.missing.add(p.replace(".jpg", ".thumb.jpg"));
    db.listRows = [row("p", p)];
    const out = (await list()) as { thumbUrl: string | null; url: string }[];
    expect(out[0].thumbUrl).toBeNull();
    expect(out[0].url).toContain("token=");
  });

  it("an unknown source reads as an added photo, never as the completion one", async () => {
    db.listRows = [row("p", `${H1}/tickets/${T1}-1-a.jpg`, { source: "weird" })];
    expect(((await list()) as { source: string }[])[0].source).toBe("added");
  });

  it.each([
    ["Postgres", { code: "42P01", message: 'relation "public.ticket_photos" does not exist' }],
    [
      "PostgREST",
      {
        code: "PGRST205",
        message: "Could not find the table 'public.ticket_photos' in the schema cache",
      },
    ],
  ])("a table that is not there yet (%s) is an empty list, not an error", async (_n, err) => {
    db.listError = err;
    expect(await list()).toEqual([]);
  });

  it("any other database failure is an error, not a quiet empty list", async () => {
    db.listError = { code: "XX000", message: "connection to server lost" };
    await expect(list()).rejects.toThrow();
  });

  it("rows that all fail to sign because storage is down is an error, not 'no photos'", async () => {
    db.listRows = [row("p", `${H1}/tickets/${T1}-1-a.jpg`)];
    db.signError = { message: "storage down" };
    await expect(list()).rejects.toThrow(/couldn't load the photos/i);
  });

  it("no rows signs nothing and is an empty list", async () => {
    expect(await list()).toEqual([]);
  });

  it.each([["not-a-uuid"], [""], [null], [123], ["'; drop table ticket_photos; --"]])(
    "refuses a bad ticket id %j before touching the database",
    async (bad) => {
      await expect(list({ ticketId: bad })).rejects.toThrow();
      expect(db.listQueries).toEqual([]);
    },
  );
});

describe("the plan's photo rule", () => {
  const rule = (ticketId: unknown = T1) => run(getTaskPhotoRuleFn, { token: TOKEN, ticketId });

  it("is the database's answer for this task", async () => {
    db.rule = { perTask: 15, keepDays: 30 };
    expect(await rule()).toEqual({ perTask: 15, keepDays: 30 });
    expect(db.rpcs).toEqual([["ticket_photo_rule", { p_ticket_id: T1 }]]);
  });

  it("no photos on the plan stays none, not the default", async () => {
    db.rule = { perTask: 0, keepDays: 7 };
    expect(await rule()).toEqual({ perTask: 0, keepDays: 7 });
  });

  it("before the SQL is applied, or with a junk answer, it's the old 5 and 7 days", async () => {
    db.ruleError = { code: "PGRST202", message: "Could not find the function" };
    expect(await rule()).toEqual({ perTask: 5, keepDays: 7 });
    db.ruleError = null;
    db.rule = "yes";
    expect(await rule()).toEqual({ perTask: 5, keepDays: 7 });
  });

  it("refuses a bad ticket id before asking", async () => {
    await expect(rule("nope")).rejects.toThrow();
    expect(db.rpcs).toEqual([]);
  });

  it("a photo's own delete date comes with it, null where the column isn't there yet", async () => {
    const a = `${H1}/tickets/${T1}-2-a.jpg`;
    const b = `${H1}/tickets/${T1}-1-b.jpg`;
    db.listRows = [row("p2", a, { expires_at: "2027-01-02T01:00:00.000Z" }), row("p1", b)];
    const out = (await list()) as { expiresAt: string | null }[];
    expect(out.map((p) => p.expiresAt)).toEqual(["2027-01-02T01:00:00.000Z", null]);
  });

  it("a refusal for the plan says so, and the uploaded files are removed", async () => {
    db.insertError = { code: "P0001", message: "no", hint: "ticket_photos_plan" };
    await expect(add()).rejects.toThrow(/aren't on this household's plan/);
    expect(db.removed).toEqual([db.uploads]);
  });

  it("a refusal for the number names the plan's own number", async () => {
    db.insertError = { code: "P0001", message: "x", hint: "ticket_photos_limit", details: "15" };
    await expect(add()).rejects.toThrow(/already has 15 added photos/);
    db.insertError = { code: "P0001", message: "x", hint: "ticket_photos_limit" };
    await expect(add()).rejects.toThrow(/already has 5 added photos/);
  });
});

describe("addTaskPhotoFn", () => {
  it("uploads the photo and its thumbnail, then inserts only the ticket and the path", async () => {
    const out = (await add()) as { path: string };
    expect(out.path).toMatch(new RegExp(`^${H1}/tickets/${T1}-\\d+-[0-9a-f]{12}\\.jpg$`));
    expect(db.uploads).toEqual([out.path, out.path.replace(/\.jpg$/, ".thumb.jpg")]);
    expect(db.inserts).toEqual([{ ticket_id: T1, storage_path: out.path }]);
    expect(db.removed).toEqual([]);
  });

  it("builds the path from the task row, ignoring a path or household the browser sends", async () => {
    const out = (await add({
      path: `${H2}/tickets/${T1}-9-evil.jpg`,
      householdId: H2,
      storage_path: "../../x.jpg",
      uploaded_by: "someone-else",
    })) as { path: string };
    expect(out.path.startsWith(`${H1}/tickets/${T1}-`)).toBe(true);
    expect(db.inserts).toEqual([{ ticket_id: T1, storage_path: out.path }]);
  });

  it("two photos in the same millisecond still get different paths", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    const [a, b] = (await Promise.all([add(), add()])) as { path: string }[];
    expect(a.path).not.toBe(b.path);
  });

  it.each(["helper", "member", ""])("refuses a %j account, uploading nothing", async (role) => {
    db.profile = { household_id: H1, user_type: role, full_name: "Ana" };
    await expect(add()).rejects.toThrow(/only managers/i);
    expect(db.uploads).toEqual([]);
    expect(db.inserts).toEqual([]);
    expect(db.ticketReads).toBe(0);
  });

  it.each(["primary_manager", "co_manager", "remote_admin"])("allows a %s", async (role) => {
    db.profile = { household_id: H1, user_type: role, full_name: "Ben" };
    await expect(add()).resolves.toMatchObject({ path: expect.any(String) });
  });

  it("refuses another household's task, uploading nothing", async () => {
    db.ticket = { id: T1, household_id: H2 };
    await expect(add()).rejects.toThrow(/can't be found/i);
    expect(db.uploads).toEqual([]);
    expect(db.inserts).toEqual([]);
  });

  it("refuses another household's task whatever the case of its id", async () => {
    db.ticket = { id: T1, household_id: H2.toUpperCase() };
    await expect(add()).rejects.toThrow(/can't be found/i);
    expect(db.uploads).toEqual([]);
  });

  it("accepts the same household written in capitals, and keeps the path lowercase", async () => {
    db.ticket = { id: T1, household_id: H1.toUpperCase() };
    const out = (await add()) as { path: string };
    expect(out.path.startsWith(`${H1}/tickets/`)).toBe(true);
  });

  it("a task she cannot see (row security hides it) is the same refusal", async () => {
    db.ticket = null;
    await expect(add()).rejects.toThrow(/can't be found/i);
    expect(db.uploads).toEqual([]);
  });

  it("a screen showing another household is refused with HOUSEHOLD_CHANGED, nothing uploaded", async () => {
    db.profile = { household_id: H2, user_type: "primary_manager", full_name: "Ben" };
    await expect(add()).rejects.toMatchObject({ code: "HOUSEHOLD_CHANGED" });
    expect(db.uploads).toEqual([]);
    expect(db.ticketReads).toBe(0);
  });

  it("refuses a missing user", async () => {
    db.user = null;
    await expect(add()).rejects.toThrow();
    expect(db.uploads).toEqual([]);
  });

  it("refuses bytes that are not a JPEG, before anything else is touched", async () => {
    await expect(add({ photo: PNG })).rejects.toThrow(/isn't a photo/i);
    expect(db.uploads).toEqual([]);
    expect(db.ticketReads).toBe(0);
  });

  it("refuses a photo over 3 MB and takes one of exactly 3 MB", async () => {
    await expect(add({ photo: jpegOfSize(3 * 1024 * 1024 + 1) })).rejects.toThrow(/too large/i);
    expect(db.uploads).toEqual([]);
    await expect(add({ photo: jpegOfSize(3 * 1024 * 1024) })).resolves.toBeDefined();
  });

  it.each([
    ["empty", ""],
    ["whitespace", "   "],
  ])("refuses an %s photo", async (_n, photo) => {
    await expect(add({ photo })).rejects.toThrow();
    expect(db.uploads).toEqual([]);
  });

  it("a thumbnail that is not a JPEG is skipped: the photo still goes in", async () => {
    const out = (await add({ thumb: PNG })) as { path: string };
    expect(db.uploads).toEqual([out.path]);
    expect(db.inserts).toHaveLength(1);
  });

  it("a thumbnail upload that fails is skipped: the photo still goes in", async () => {
    db.thumbUploadError = { message: "thumb failed" };
    await expect(add()).resolves.toBeDefined();
    expect(db.inserts).toHaveLength(1);
  });

  it("a photo upload that fails inserts no row and says so", async () => {
    db.uploadError = { message: "bucket exploded" };
    await expect(add()).rejects.toThrow(/couldn't upload the photo/i);
    expect(db.inserts).toEqual([]);
  });

  it("the sixth photo (limit HINT) removes both files and says why in plain words", async () => {
    db.insertError = { code: "P0001", message: "limit", hint: "ticket_photos_limit" };
    await expect(add()).rejects.toThrow(/already has 5 added photos/i);
    const path = db.uploads[0];
    expect(db.removed).toEqual([[path, path.replace(/\.jpg$/, ".thumb.jpg")]]);
  });

  it("a refused path (path HINT) removes both files and says so", async () => {
    db.insertError = { code: "P0001", message: "path", hint: "ticket_photos_path" };
    await expect(add()).rejects.toThrow(/can't be added to this task/i);
    expect(db.removed).toHaveLength(1);
  });

  it("a table that is not there yet removes the files and says photos are not available yet", async () => {
    db.insertError = {
      code: "42P01",
      message: 'relation "public.ticket_photos" does not exist',
    };
    await expect(add()).rejects.toThrow(/aren't available yet/i);
    expect(db.removed).toHaveLength(1);
  });

  it("any other insert failure removes both files and never leaks the database's words", async () => {
    db.insertError = { code: "42501", message: "new row violates row-level security policy" };
    const err = await add().then(
      () => null,
      (e: Error) => e,
    );
    expect(err).toBeInstanceOf(Error);
    expect(err!.message).not.toMatch(/row-level|violates/i);
    expect(db.removed).toHaveLength(1);
    expect(db.removed[0]).toHaveLength(2);
  });

  it("when the cleanup itself fails the real reason still reaches her", async () => {
    db.insertError = { code: "P0001", message: "limit", hint: "ticket_photos_limit" };
    db.removeThrows = true;
    await expect(add()).rejects.toThrow(/already has 5 added photos/i);
  });

  it.each([
    ["ticketId", "not-a-uuid"],
    ["ticketId", ""],
    ["photo", 12345],
    ["photo", null],
    ["thumb", undefined],
  ])("refuses a bad %s (%j) before any upload", async (field, value) => {
    await expect(add({ [field]: value })).rejects.toThrow();
    expect(db.uploads).toEqual([]);
  });
});

describe("deleteTaskPhotoFn", () => {
  it("deletes the row by id, then removes the file and its thumbnail", async () => {
    await expect(del()).resolves.toEqual({ id: P1 });
    expect(db.deletes[0].filters).toContainEqual(["id", P1]);
    const path = `${H1}/tickets/${T1}-1-a.jpg`;
    expect(db.removed).toEqual([[path, path.replace(/\.jpg$/, ".thumb.jpg")]]);
  });

  it("someone else's photo (row security deletes 0 rows) is an error, and no file is touched", async () => {
    db.deleteRows = [];
    await expect(del()).rejects.toThrow(/can't be deleted/i);
    expect(db.removed).toEqual([]);
  });

  it("refuses a member's account before deleting anything", async () => {
    db.profile = { household_id: H1, user_type: "helper", full_name: "Ana" };
    await expect(del()).rejects.toThrow(/only managers/i);
    expect(db.deletes).toEqual([]);
  });

  it("a screen showing another household is refused, nothing deleted", async () => {
    db.profile = { household_id: H2, user_type: "primary_manager", full_name: "Ben" };
    await expect(del()).rejects.toMatchObject({ code: "HOUSEHOLD_CHANGED" });
    expect(db.deletes).toEqual([]);
  });

  it("a database failure is an error, files untouched", async () => {
    db.deleteError = { code: "XX000", message: "boom" };
    await expect(del()).rejects.toThrow();
    expect(db.removed).toEqual([]);
  });

  it("a table that is not there yet says photos are not available yet", async () => {
    db.deleteError = { code: "42P01", message: 'relation "public.ticket_photos" does not exist' };
    await expect(del()).rejects.toThrow(/aren't available yet/i);
  });

  it("the row is gone even if removing the files fails (the nightly purge is the backstop)", async () => {
    db.removeThrows = true;
    await expect(del()).resolves.toEqual({ id: P1 });
    db.removeThrows = false;
    db.removeError = { message: "denied" };
    await expect(del()).resolves.toEqual({ id: P1 });
  });

  it("a deleted row that names no path removes no file", async () => {
    db.deleteRows = [{ id: P1 }];
    await expect(del()).resolves.toEqual({ id: P1 });
    expect(db.removed).toEqual([]);
  });

  it.each([["not-a-uuid"], [""], [null], ["1 or 1=1"]])(
    "refuses a bad id %j before touching the database",
    async (bad) => {
      await expect(del({ id: bad })).rejects.toThrow();
      expect(db.deletes).toEqual([]);
    },
  );
});
