import { beforeEach, describe, expect, it, vi } from "vitest";

import { TOKEN, uid } from "@/test/ids";

/**
 * Every exported server function, attacked field by field through its own
 * validator (the same enumeration household-scope.coverage.test.ts uses).
 *
 * A function whose validator is not an `input({...})` fails here, so does a
 * field that lets through what its kind must refuse: a non-uuid, a 1 MB
 * string or an injection string for an id; a string, NaN, Infinity or an
 * out-of-range value for a number; an over-long value for a capped text (with
 * the translated message). Each refusal must happen before any Supabase or
 * network call, and name the field. Unknown fields are dropped.
 *
 * Boundaries only: the server-function wrapper (runs the validator, then the
 * handler, as the real one does), the Supabase client and fetch (both count
 * every call), and the locale cookie. Validators and rules are the real code.
 */

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate: ((d: unknown) => unknown) | undefined;
    const builder = {
      middleware: () => builder,
      validator: (fn: (d: unknown) => unknown) => {
        validate = fn;
        return builder;
      },
      inputValidator: (fn: (d: unknown) => unknown) => builder.validator(fn),
      handler: (fn: (ctx: { data: unknown; context: unknown }) => unknown) =>
        Object.assign(
          async (opts?: { data?: unknown; context?: unknown }) =>
            fn({ data: validate ? validate(opts?.data) : opts?.data, context: opts?.context }),
          { __serverFn: true, __validator: validate },
        ),
    };
    return builder;
  },
}));
vi.mock("@/lib/i18n/locale-cookie", () => ({ readLocale: () => "en" }));

const calls = vi.hoisted(() => ({ supabase: 0, fetch: 0 }));
vi.mock("@/lib/supabase", () => {
  const q: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "then") return undefined;
        calls.supabase++;
        return () => q;
      },
    },
  );
  const client = new Proxy(
    {},
    {
      get: () => {
        calls.supabase++;
        return () => q;
      },
    },
  );
  return { supabaseClient: client, createAuthedClient: () => client };
});
// The household check is not what this file is about: it lets every call
// through, so a handler's own legacy-text guard is what decides (below).
vi.mock("@/lib/household-scope.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/household-scope.server")>()),
  requireShownHousehold: async () => ({
    householdId: "10000000-0000-4000-8000-000000000001",
    userId: "00000000-0000-4000-8000-0000000000aa",
    userType: "primary_manager",
    householdName: "Beach House",
  }),
  assertChanged: () => undefined,
}));
vi.stubGlobal(
  "fetch",
  vi.fn(async () => {
    calls.fetch++;
    return new Response("{}", { status: 200 });
  }),
);

import { AppError } from "@/lib/app-error";
import { legacyLongFields, validatorShape, type RuleInfo } from "@/lib/input-validation";
import * as appointments from "@/features/appointments/appointment.actions";
import * as groceryRuns from "@/features/groceries/grocery-runs.actions";
import * as grocery from "@/features/groceries/grocery.actions";
import * as leave from "@/features/leave/leave.actions";
import * as ledger from "@/features/ledger/ledger.actions";
import * as restOff from "@/features/ledger/rest-off.actions";
import * as pantry from "@/features/pantry/pantry.actions";
import * as pay from "@/features/pay/pay.actions";
import * as payoutAccount from "@/features/pay/payout-account.actions";
import * as household from "@/features/people/household.actions";
import * as people from "@/features/people/people.actions";
import * as stations from "@/features/people/stations.actions";
import * as plan from "@/features/plan/plan.actions";
import * as sharing from "@/features/sharing/sharing.actions";
import * as tasks from "@/features/tasks/task.actions";
import * as taskPhotos from "@/features/tasks/task-photos.actions";
import * as teams from "@/features/teams/teams.actions";
import * as utos from "@/features/utos/utos.actions";

type ServerFn = ((opts: { data?: unknown }) => Promise<unknown>) & {
  __serverFn: true;
  __validator?: (d: unknown) => unknown;
};

const MODULES: Record<string, Record<string, unknown>> = {
  appointments,
  groceryRuns,
  grocery,
  leave,
  ledger,
  restOff,
  pantry,
  pay,
  payoutAccount,
  household,
  people,
  stations,
  plan,
  sharing,
  tasks,
  taskPhotos,
  teams,
  utos,
};

const SERVER_FNS: Record<string, ServerFn> = Object.fromEntries(
  Object.values(MODULES).flatMap((mod) =>
    Object.entries(mod).filter(
      ([, v]) => typeof v === "function" && (v as { __serverFn?: boolean }).__serverFn,
    ),
  ),
) as Record<string, ServerFn>;

/** Functions that take no input at all, and why that is safe. */
const NO_INPUT: Record<string, string> = {
  getCatalogFn: "a GET with no data: the public price list, read with the anonymous key",
};

const NAMES = Object.keys(SERVER_FNS).filter((n) => !(n in NO_INPUT));

const HUGE = "x".repeat(1_000_000);
const INJECT = "'; drop table tickets; --";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]).toString("base64");

/** A value every rule of this kind accepts. */
function sample(info: RuleInfo): unknown {
  switch (info.kind) {
    case "token":
      return TOKEN;
    case "opaque":
      return "abc.def-ghi";
    case "uuid":
      return uid(7);
    case "slug":
      return "normal";
    case "url":
      return "https://linara.example/return";
    case "bool":
      return true;
    case "ymd":
      return "2026-12-02";
    case "instant":
      return "2026-12-02T08:00:00.000Z";
    case "clock":
      return "07:00";
    case "text":
      return "MT ok";
    case "secret":
      return "Passw0rd!";
    case "base64":
      return JPEG;
    case "num": {
      const n = Math.min(Math.max(1, info.min), info.max);
      return info.int ? Math.ceil(n) : n;
    }
    case "oneOf":
      return info.allowed[0];
    case "optional":
    case "nullable":
      return sample(info.inner);
    case "list":
      return [sample(info.inner)];
    case "dict":
      return { k: sample(info.inner) };
    case "obj":
      return Object.fromEntries(Object.entries(info.shape).map(([k, r]) => [k, sample(r)]));
    case "custom":
      return info.sample;
  }
}

type Attack = {
  value: unknown;
  why: string;
  code: "INVALID_INPUT" | "AUTH_REQUIRED" | "ANY";
  /** The exact message the refusal must carry (capped text). */
  message?: RegExp;
};

const NOT_A_STRING = [5, {}, [], true];

/** What each kind of field must refuse. */
function attacksFor(info: RuleInfo): Attack[] {
  const bad = (why: string, value: unknown): Attack => ({ value, why, code: "INVALID_INPUT" });
  switch (info.kind) {
    case "token":
    case "opaque":
      // A refresh token is opaque ("garbage" is a fine shape); a session token is a JWT.
      return (
        info.kind === "token"
          ? [undefined, "", "garbage", "a.b", "a b.c d.e f", HUGE, 12, {}]
          : [undefined, "", "a b", "a\u0000b", HUGE, 12, {}]
      ).map((value) => ({
        value,
        why: `token ${JSON.stringify(value)?.slice(0, 20)}`,
        code: "AUTH_REQUIRED" as const,
      }));
    case "uuid":
      return [
        bad("non-uuid", "not-a-uuid"),
        bad("1 MB id", HUGE),
        bad("injection", INJECT),
        bad("uuid + space", `${uid(1)} `),
        bad("uuid + injection", `${uid(1)}' or 1=1 --`),
        bad("braces", `{${uid(1)}}`),
        bad("empty", ""),
        ...NOT_A_STRING.map((v) => bad(`non-string ${JSON.stringify(v)}`, v)),
      ];
    case "num": {
      const out = [
        bad("numeric string", "5"),
        bad("NaN", Number.NaN),
        bad("Infinity", Infinity),
        bad("-Infinity", -Infinity),
        bad("1 MB string", HUGE),
        bad("object", {}),
        bad("boolean", true),
        bad("above max", info.max + 1),
        bad("far above max", 1e15),
        bad("below min", info.min - 1),
      ];
      if (info.int) out.push(bad("fraction", info.min + 0.5));
      return out;
    }
    case "text": {
      const limit = info.legacyCeiling ?? info.max;
      const out: Attack[] = [
        ...NOT_A_STRING.map((v) => bad(`non-string ${JSON.stringify(v)}`, v)),
        bad("1 MB text", HUGE),
        bad("NUL", "a\u0000b"),
        {
          value: "a".repeat(limit + 1),
          why: `${limit + 1} characters`,
          code: "INVALID_INPUT",
          message: new RegExp(` is too long \\(${info.max} characters at most\\)\\.$`),
        },
      ];
      if (!info.empty) out.push(bad("blank", "   "));
      return out;
    }
    case "secret":
      return [
        ...NOT_A_STRING.map((v) => bad(`non-string ${JSON.stringify(v)}`, v)),
        bad("over max", "a".repeat(info.max + 1)),
        bad("1 MB", HUGE),
        bad("NUL", "a\u0000b"),
      ];
    case "base64":
      return [
        ...NOT_A_STRING.map((v) => bad(`non-string ${JSON.stringify(v)}`, v)),
        bad("empty", ""),
        bad("not base64", "<script>"),
        bad("over max", "A".repeat(info.max + 4)),
      ];
    case "slug":
      return [bad("1 MB", HUGE), bad("injection", INJECT), bad("upper", "Normal"), bad("num", 5)];
    case "url":
      return [
        bad("1 MB", HUGE),
        bad("javascript:", "javascript:alert(1)"),
        bad("not a url", "nope"),
        bad("num", 5),
      ];
    case "bool":
      return [bad("string", "true"), bad("number", 1), bad("1 MB", HUGE), bad("object", {})];
    case "ymd":
    case "instant":
      return [
        bad("1 MB", HUGE),
        bad("impossible day", "2026-02-30"),
        bad("month 13", "2026-13-01"),
        bad("year 9999", "9999-01-01"),
        bad("words", "tomorrow"),
        bad("number", 5),
      ];
    case "clock":
      return [bad("1 MB", HUGE), bad("25:00", "25:00"), bad("words", "noon"), bad("number", 7)];
    case "oneOf":
      return [
        bad("unknown choice", "zz-not-a-choice"),
        bad("1 MB", HUGE),
        bad("injection", INJECT),
        bad("number", -98765),
        bad("object", {}),
      ];
    case "optional":
    case "nullable":
      return attacksFor(info.inner);
    case "list":
      return [
        bad("1 MB string for a list", HUGE),
        bad("object for a list", {}),
        bad(
          `${info.max + 1} items`,
          Array.from({ length: info.max + 1 }, () => sample(info.inner)),
        ),
      ];
    case "dict":
    case "obj":
      return [bad("1 MB string for an object", HUGE), bad("array for an object", [])];
    case "custom":
      return [
        { value: HUGE, why: "1 MB string", code: "ANY" },
        { value: {}, why: "object", code: "ANY" },
      ];
  }
}

/** Every field path of a shape, with its rule. */
function fieldsOf(shape: Record<string, RuleInfo>, prefix = ""): [string, RuleInfo][] {
  const out: [string, RuleInfo][] = [];
  const walk = (info: RuleInfo, path: string) => {
    out.push([path, info]);
    let inner = info;
    while (inner.kind === "optional" || inner.kind === "nullable") inner = inner.inner;
    if (inner.kind === "obj") {
      for (const [k, r] of Object.entries(inner.shape)) walk(r, `${path}.${k}`);
    } else if (inner.kind === "list") walk(inner.inner, `${path}[0]`);
    else if (inner.kind === "dict") walk(inner.inner, `${path}.k`);
  };
  for (const [k, r] of Object.entries(shape)) walk(r, prefix ? `${prefix}.${k}` : k);
  return out;
}

/** A copy of `data` with the value at `path` ("a.b[0].c") replaced. */
function withValue(data: unknown, path: string, value: unknown): unknown {
  const copy = structuredClone(data) as Record<string, unknown>;
  const keys = path.replace(/\[(\d+)\]/g, ".$1").split(".");
  let node: Record<string, unknown> = copy;
  for (const k of keys.slice(0, -1)) node = node[k] as Record<string, unknown>;
  const last = keys[keys.length - 1];
  if (value === undefined) delete node[last];
  else node[last] = value;
  return copy;
}

const baseline = (shape: Record<string, RuleInfo>) =>
  Object.fromEntries(Object.entries(shape).map(([k, r]) => [k, sample(r)]));

beforeEach(() => {
  calls.supabase = 0;
  calls.fetch = 0;
});

describe("every server function validates its input", () => {
  it("finds the whole surface (a module that stops exporting would hide here)", () => {
    expect(Object.keys(SERVER_FNS).length).toBeGreaterThanOrEqual(155);
    for (const name of Object.keys(NO_INPUT)) expect(SERVER_FNS[name]).toBeDefined();
  });

  it.each(Object.keys(NO_INPUT))("%s takes no input and has no validator", (name) => {
    expect(SERVER_FNS[name].__validator).toBeUndefined();
  });

  it.each(NAMES)("%s has an input({...}) validator", (name) => {
    const shape = validatorShape(SERVER_FNS[name].__validator);
    expect(shape, `${name} has no input() validator`).not.toBeNull();
    const custom = fieldsOf(shape!).filter(
      ([, info]) => info.kind === "custom" && info.sample === undefined,
    );
    expect(
      custom.map(([p]) => p),
      `${name}: hand-written rules without a description`,
    ).toEqual([]);
  });

  it.each(NAMES)("%s accepts a well-formed input", (name) => {
    const validate = SERVER_FNS[name].__validator!;
    expect(() => validate(baseline(validatorShape(validate)!))).not.toThrow();
  });

  it.each(NAMES)("%s refuses every bad field before any Supabase call", async (name) => {
    const fn = SERVER_FNS[name];
    const shape = validatorShape(fn.__validator);
    expect(shape, `${name} has no input() validator`).not.toBeNull();
    const good = baseline(shape!);
    const failures: string[] = [];
    for (const [path, info] of fieldsOf(shape!)) {
      for (const attack of attacksFor(info)) {
        calls.supabase = 0;
        calls.fetch = 0;
        const err = await fn({ data: withValue(good, path, attack.value) }).then(
          () => null,
          (e: unknown) => e,
        );
        const label = `${path} <- ${attack.why}`;
        if (calls.supabase || calls.fetch)
          failures.push(`${label}: reached Supabase or the network`);
        if (!(err instanceof AppError)) {
          failures.push(`${label}: not refused by the validator (${String(err).slice(0, 80)})`);
          continue;
        }
        if (attack.code !== "ANY" && err.code !== attack.code)
          failures.push(`${label}: ${err.code}, expected ${attack.code}`);
        if (attack.code === "INVALID_INPUT" && err.field !== path)
          failures.push(`${label}: blamed field ${err.field}`);
        if (attack.message && !attack.message.test(err.message))
          failures.push(`${label}: message "${err.message}"`);
        if (err.message.includes("xxxxxxxx")) failures.push(`${label}: echoed the input`);
      }
    }
    expect(failures).toEqual([]);
  });

  it.each(NAMES)("%s drops fields it does not know", (name) => {
    const validate = SERVER_FNS[name].__validator!;
    const shape = validatorShape(validate)!;
    const out = validate({ ...baseline(shape), evil: HUGE, constructor: "x" }) as Record<
      string,
      unknown
    >;
    expect(Object.keys(out)).not.toContain("evil");
    expect(Object.prototype.hasOwnProperty.call(out, "constructor")).toBe(false);
    for (const key of Object.keys(out)) expect(Object.keys(shape)).toContain(key);
  });
});

describe("over-long legacy text on an edit", () => {
  const legacyFields = NAMES.flatMap((name) => {
    const shape = validatorShape(SERVER_FNS[name].__validator);
    if (!shape) return []; // reported by "has an input({...}) validator"
    return fieldsOf(shape)
      .filter(([, info]) => {
        let inner = info;
        while (inner.kind === "optional" || inner.kind === "nullable") inner = inner.inner;
        return inner.kind === "text" && inner.legacyCeiling !== undefined;
      })
      .map(([path, info]) => [name, path, info] as const);
  });

  it("exists only where edits of older rows need it", () => {
    expect(legacyFields.length).toBeGreaterThan(0);
  });

  it.each(legacyFields)(
    "%s %s: one over the limit passes the validator flagged, for the handler to compare",
    (name, path, info) => {
      let inner = info;
      while (inner.kind === "optional" || inner.kind === "nullable") inner = inner.inner;
      const max = (inner as { max: number }).max;
      const validate = SERVER_FNS[name].__validator!;
      const shape = validatorShape(validate)!;
      const out = validate(withValue(baseline(shape), path, "a".repeat(max + 1))) as object;
      expect(legacyLongFields(out)).toContain(path);
      const ok = validate(withValue(baseline(shape), path, "a".repeat(max))) as object;
      expect(legacyLongFields(ok)).toEqual([]);
    },
  );

  it.each(legacyFields)(
    "%s %s: the handler compares it with the stored row, and refuses a new over-long text",
    async (name, path, info) => {
      let inner = info;
      while (inner.kind === "optional" || inner.kind === "nullable") inner = inner.inner;
      const max = (inner as { max: number }).max;
      const shape = validatorShape(SERVER_FNS[name].__validator)!;
      // The stored row (the counting client) holds no such text: this is new text.
      const err = await SERVER_FNS[name]({
        data: withValue(baseline(shape), path, "a".repeat(max + 1)),
      }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err, `${name} saved a new over-long ${path}`).toBeInstanceOf(AppError);
      expect(err).toMatchObject({ code: "INVALID_INPUT", field: path });
    },
  );
});
