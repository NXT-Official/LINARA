import { AppError } from "@/lib/app-error";
import { currentT } from "@/lib/i18n/current-t";

/**
 * Strict input checks for server functions. Every function's `.validator` is
 * `input<Type>({ ...one rule per field })`, so a field added to a type without
 * a rule fails the typecheck, and every id, number, date, enum and string is
 * checked before a handler uses it in a query.
 *
 * - Unknown extra fields are dropped (today they are ignored by the handlers).
 * - Strings are trimmed; NUL is rejected (Postgres cannot store it), other
 *   control characters are stripped (single-line fields turn them into a
 *   space), and the length is counted in characters, not UTF-16 units.
 * - A failure throws AppError(INVALID_INPUT) with a translated message that
 *   names the field, so a form can show it where the input is.
 * - A malformed or missing token is AUTH_REQUIRED, whatever else is wrong.
 *
 * Isomorphic on purpose: no server APIs, so the rules can be tested and, if
 * ever wanted, run in the browser too.
 */

/** Which field a message is about: `common.fields.<label>` has its words. */
export type FieldLabel =
  | "title"
  | "name"
  | "note"
  | "detail"
  | "unit"
  | "category"
  | "location"
  | "comment"
  | "request"
  | "reason"
  | "message"
  | "quantity"
  | "amount"
  | "cost"
  | "budget"
  | "wage"
  | "minutes"
  | "number"
  | "date"
  | "time"
  | "phone"
  | "password"
  | "description"
  | "steps"
  | "tools"
  | "safety"
  | "search"
  | "prompt"
  | "code"
  | "list"
  | "photo"
  | "choice"
  | "recurrence"
  | "path"
  | "personName"
  | "item";

export type Rule<T> = (value: unknown, field: string) => T;

/**
 * What a rule checks, readable by a test (input-validation.coverage.test.ts
 * walks every server function's validator with it and attacks each field by
 * its kind). Rules made here describe themselves; a rule written by hand in
 * an actions file is described with `described()`, or it shows up there as
 * "custom" and is attacked as such.
 */
export type RuleInfo =
  | { kind: "token" | "opaque" | "uuid" | "slug" | "url" | "bool" | "ymd" | "instant" | "clock" }
  | { kind: "text"; max: number; empty: boolean; legacyCeiling?: number }
  | { kind: "secret" | "base64"; max: number }
  | { kind: "num"; min: number; max: number; int: boolean }
  | { kind: "oneOf"; allowed: readonly (string | number)[] }
  | { kind: "optional" | "nullable"; inner: RuleInfo }
  | { kind: "list" | "dict"; inner: RuleInfo; max: number }
  | { kind: "obj"; shape: Record<string, RuleInfo> }
  | { kind: "custom"; sample: unknown };

const INFO = new WeakMap<object, RuleInfo>();
const SHAPES = new WeakMap<object, Record<string, RuleInfo>>();

/** Attaches what `rule` checks to it (for tests); returns the same rule. */
export function described<T>(rule: Rule<T>, info: RuleInfo): Rule<T> {
  INFO.set(rule, info);
  return rule;
}

/** What a rule checks; "custom" (with no sample) when nobody said. */
export function ruleInfo(rule: unknown): RuleInfo {
  return (typeof rule === "function" && INFO.get(rule)) || { kind: "custom", sample: undefined };
}

/** The field rules of a validator made by `input()`, or null for any other function. */
export function validatorShape(validator: unknown): Record<string, RuleInfo> | null {
  return (typeof validator === "function" && SHAPES.get(validator)) || null;
}

/** Characters in a text that no stored name or note should hold. */
// eslint-disable-next-line no-control-regex
const NUL = /\u0000/;
// eslint-disable-next-line no-control-regex
const CONTROL_ONE_LINE = /[\u0001-\u001f\u007f-\u009f\u2028\u2029]+/g;
// eslint-disable-next-line no-control-regex
const CONTROL_MULTI_LINE = /[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029]/g;

const t = (key: string, vars?: Record<string, string | number>): string =>
  (currentT() as unknown as (k: string, v?: unknown) => string)(key, vars);

const labelOf = (label: FieldLabel) => t(`common.fields.${label}`);

function invalid(label: FieldLabel, field: string): never {
  throw new AppError("INVALID_INPUT", t("common.validation.invalid", { field: labelOf(label) }), {
    field,
  });
}

/** An id, a choice or a shape the client should never send: no field words help. */
function badRequest(field: string): never {
  throw new AppError("INVALID_INPUT", t("common.validation.badRequest"), { field });
}

/* ------------------------------------------------------------------ */
/* Token                                                               */
/* ------------------------------------------------------------------ */

const JWT_RE = /^[A-Za-z0-9_-]{1,4096}\.[A-Za-z0-9_-]{1,4096}\.[A-Za-z0-9_-]{1,4096}$/;
const MAX_TOKEN_LENGTH = 8192;

export function authRequired(): AppError {
  return new AppError("AUTH_REQUIRED", t("common.errors.signInAgain"));
}

/** A session token: three dot-separated base64url parts, never more than 8 KB. */
export const token: Rule<string> = described(
  (v) => {
    if (typeof v !== "string" || v.length > MAX_TOKEN_LENGTH || !JWT_RE.test(v))
      throw authRequired();
    return v;
  },
  { kind: "token" },
);

/** A refresh token or a link token: opaque, short, printable. */
export const opaqueToken: Rule<string> = described(
  (v) => {
    if (
      typeof v !== "string" ||
      v.length < 1 ||
      v.length > 2048 ||
      !/^[A-Za-z0-9._~+/=-]+$/.test(v)
    )
      throw authRequired();
    return v;
  },
  { kind: "opaque" },
);

/* ------------------------------------------------------------------ */
/* Ids                                                                 */
/* ------------------------------------------------------------------ */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A uuid (36 characters, hex and dashes), never anything longer. */
export const uuid: Rule<string> = described(
  (v, field) => {
    if (typeof v !== "string" || v.length !== 36 || !UUID_RE.test(v)) badRequest(field);
    return v;
  },
  { kind: "uuid" },
);

export const uuidOrNull: Rule<string | null> = described(
  (v, field) => (v === null ? null : uuid(v, field)),
  { kind: "nullable", inner: { kind: "uuid" } },
);

/* ------------------------------------------------------------------ */
/* Text                                                                */
/* ------------------------------------------------------------------ */

export type TextOptions = {
  /** Most characters (code points) after trimming. */
  max: number;
  /** Allow an empty value (default false: empty is "required"). */
  empty?: boolean;
  /** Keep line breaks (notes, comments). Default: one line. */
  lines?: boolean;
  /** Collapse runs of whitespace to one space (names). */
  collapse?: boolean;
  /**
   * For text a manager may edit but that older rows may hold longer than
   * `max` (no database limit): the value passes this validator up to this
   * many characters, flagged, and `guardLegacyLong` accepts it only when it is
   * exactly what the row holds now. Absent: over `max` is always refused.
   */
  legacyCeiling?: number;
};

/** Per validated input: the text fields over their limit that may stay as they are (legacy rows). */
const flagged = new WeakMap<object, string[]>();
let collector: string[] | null = null;

export function text(label: FieldLabel, opts: TextOptions): Rule<string> {
  const { max, empty = false, lines = false, collapse = false, legacyCeiling } = opts;
  const rule: Rule<string> = (v, field) => {
    if (typeof v !== "string") invalid(label, field);
    const ceiling = legacyCeiling ?? max;
    // Code points never outnumber UTF-16 units and never fall below half of
    // them: past 2 x ceiling it is too long, without copying a huge string.
    if (v.length > ceiling * 2 + 2) tooLong(label, field, max);
    if (NUL.test(v)) {
      throw new AppError(
        "INVALID_INPUT",
        t("common.validation.badChars", { field: labelOf(label) }),
        { field },
      );
    }
    let s = lines ? v.replace(CONTROL_MULTI_LINE, "") : v.replace(CONTROL_ONE_LINE, " ");
    if (lines) s = s.replace(/\r\n?/g, "\n");
    s = s.trim();
    if (collapse) s = s.replace(/\s+/g, " ");
    const length = [...s].length;
    if (length > ceiling) tooLong(label, field, max);
    if (length > max) collector?.push(field);
    if (!empty && s.length === 0) {
      throw new AppError(
        "INVALID_INPUT",
        t("common.validation.required", { field: labelOf(label) }),
        { field },
      );
    }
    return s;
  };
  return described(rule, { kind: "text", max, empty, legacyCeiling });
}

function tooLong(label: FieldLabel, field: string, max: number): never {
  throw new AppError(
    "INVALID_INPUT",
    t("common.validation.tooLong", { field: labelOf(label), max }),
    { field },
  );
}

/** Text that may be empty. */
export const textOrEmpty = (label: FieldLabel, opts: Omit<TextOptions, "empty">) =>
  text(label, { ...opts, empty: true });

/** A base64 payload (a photo), at most `maxChars` characters. */
export function base64(label: FieldLabel, maxChars: number): Rule<string> {
  const rule: Rule<string> = (v, field) => {
    if (typeof v !== "string") invalid(label, field);
    const s = v as string;
    if (s.length > maxChars) {
      throw new AppError(
        "INVALID_INPUT",
        t("common.validation.tooLarge", { field: labelOf(label) }),
        {
          field,
        },
      );
    }
    if (s.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) invalid(label, field);
    return s;
  };
  return described(rule, { kind: "base64", max: maxChars });
}

/** A plan or add-on id: a short lowercase slug. */
export const slug: Rule<string> = described(
  (v, field) => {
    if (typeof v !== "string" || v.length > 41 || !/^[a-z][a-z0-9_-]{1,40}$/.test(v))
      badRequest(field);
    return v;
  },
  { kind: "slug" },
);

/** An http(s) address, at most 300 characters. */
export const httpUrl: Rule<string> = described(
  (v, field) => {
    if (typeof v !== "string" || v.length > 300) badRequest(field);
    let ok = false;
    try {
      const u = new URL(v as string);
      ok = u.protocol === "https:" || u.protocol === "http:";
    } catch {
      ok = false;
    }
    if (!ok) badRequest(field);
    return v as string;
  },
  { kind: "url" },
);

/** A secret as typed (a password): never trimmed or changed, no NUL, at most `max` characters. */
export function secret(label: FieldLabel, max: number): Rule<string> {
  const rule: Rule<string> = (v, field) => {
    if (typeof v !== "string") invalid(label, field);
    const s = v as string;
    if (s.length > max) tooLong(label, field, max);
    if (NUL.test(s)) invalid(label, field);
    return s;
  };
  return described(rule, { kind: "secret", max });
}

/* ------------------------------------------------------------------ */
/* Numbers, booleans, choices                                          */
/* ------------------------------------------------------------------ */

export type NumberOptions = { min: number; max: number; int?: boolean };

function rangeError(label: FieldLabel, field: string, min: number, max: number): never {
  throw new AppError(
    "INVALID_INPUT",
    t("common.validation.range", { field: labelOf(label), min, max }),
    { field },
  );
}

/** A finite number within [min, max]; a string, NaN or Infinity is refused. */
export function num(label: FieldLabel, { min, max, int = false }: NumberOptions): Rule<number> {
  const rule: Rule<number> = (v, field) => {
    if (typeof v !== "number" || !Number.isFinite(v)) invalid(label, field);
    if (int && !Number.isInteger(v)) invalid(label, field);
    if (v < min || v > max) rangeError(label, field, min, max);
    return v;
  };
  return described(rule, { kind: "num", min, max, int });
}

export const bool: Rule<boolean> = described(
  (v, field) => {
    if (typeof v !== "boolean") badRequest(field);
    return v;
  },
  { kind: "bool" },
);

export function oneOf<const T extends string | number>(allowed: readonly T[]): Rule<T> {
  const rule: Rule<T> = (v, field) => {
    if ((typeof v !== "string" && typeof v !== "number") || !allowed.includes(v as T))
      badRequest(field);
    return v as T;
  };
  return described(rule, { kind: "oneOf", allowed });
}

/**
 * A rule with its own words: `accept` decides, `message` is the translated
 * refusal the screen already shows for that field ("Choose On-site or
 * Stay-out."). `info` says what it checks, for the coverage test.
 */
export function check<T>(
  info: RuleInfo,
  accept: (v: unknown) => boolean,
  message: () => string,
): Rule<T> {
  return described((v, field) => {
    if (!accept(v)) throw new AppError("INVALID_INPUT", message(), { field });
    return v as T;
  }, info);
}

/* ------------------------------------------------------------------ */
/* Dates and times                                                     */
/* ------------------------------------------------------------------ */

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
// Fixed-width pieces only, so there is nothing to backtrack over.
// eslint-disable-next-line security/detect-unsafe-regex
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

function isRealDay(y: number, m: number, d: number): boolean {
  if (y < MIN_YEAR || y > MAX_YEAR || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** A calendar day "YYYY-MM-DD" that exists, 2000 to 2100. */
export function ymd(label: FieldLabel = "date"): Rule<string> {
  const rule: Rule<string> = (v, field) => {
    const m = typeof v === "string" && v.length === 10 ? YMD_RE.exec(v) : null;
    if (!m || !isRealDay(Number(m[1]), Number(m[2]), Number(m[3]))) invalid(label, field);
    return v as string;
  };
  return described(rule, { kind: "ymd" });
}

/** A day, or a full ISO timestamp, that parses and falls 2000 to 2100. */
export function instant(label: FieldLabel = "date"): Rule<string> {
  const rule: Rule<string> = (v, field) => {
    if (typeof v !== "string" || v.length > 40) invalid(label, field);
    const s = v as string;
    const dayPart = YMD_RE.exec(s.slice(0, 10));
    const shapeOk = s.length === 10 ? true : INSTANT_RE.test(s);
    const ms = Date.parse(s);
    if (!dayPart || !shapeOk || !Number.isFinite(ms)) invalid(label, field);
    const year = new Date(ms).getUTCFullYear();
    if (
      year < MIN_YEAR ||
      year > MAX_YEAR ||
      !isRealDay(Number(dayPart![1]), Number(dayPart![2]), Number(dayPart![3]))
    )
      invalid(label, field);
    return s;
  };
  return described(rule, { kind: "instant" });
}

/** A clock time "HH:MM" (or "HH:MM:SS"). */
export function clock(label: FieldLabel = "time"): Rule<string> {
  const rule: Rule<string> = (v, field) => {
    if (typeof v !== "string" || v.length > 8 || !HHMM_RE.test(v)) invalid(label, field);
    return v as string;
  };
  return described(rule, { kind: "clock" });
}

/* ------------------------------------------------------------------ */
/* Combinators                                                         */
/* ------------------------------------------------------------------ */

/** The field may be left out (undefined); the key then stays out of the result. */
export const optional = <T>(rule: Rule<T>): Rule<T | undefined> =>
  described((v, field) => (v === undefined ? undefined : rule(v, field)), {
    kind: "optional",
    inner: ruleInfo(rule),
  });

/** null is a value the function understands ("none", "unassigned"). */
export const nullable = <T>(rule: Rule<T>): Rule<T | null> =>
  described((v, field) => (v === null ? null : rule(v, field)), {
    kind: "nullable",
    inner: ruleInfo(rule),
  });

/** Left out or null. */
export const maybe = <T>(rule: Rule<T>): Rule<T | null | undefined> => optional(nullable(rule));

export function list<T>(rule: Rule<T>, { max }: { max: number }): Rule<T[]> {
  const checked: Rule<T[]> = (v, field) => {
    if (!Array.isArray(v)) badRequest(field);
    const items = v as unknown[];
    if (items.length > max) {
      throw new AppError("INVALID_INPUT", t("common.validation.tooMany", { max }), { field });
    }
    return items.map((item, i) => rule(item, `${field}[${i}]`));
  };
  return described(checked, { kind: "list", inner: ruleInfo(rule), max });
}

type Shape<T> = { [K in keyof T]-?: Rule<T[K]> };

function build<T extends object>(shape: Shape<T>, raw: unknown, path: string): T {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) badRequest(path || "data");
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(shape)) {
    const rule = (shape as Record<string, Rule<unknown>>)[key];
    const value = Object.prototype.hasOwnProperty.call(src, key) ? src[key] : undefined;
    const checked = rule(value, path ? `${path}.${key}` : key);
    if (checked !== undefined) out[key] = checked;
  }
  return out as T;
}

/** A nested object: the same rules, keys the shape does not name are dropped. */
export function obj<T extends object>(shape: Shape<T>): Rule<T> {
  return described((v, field) => build(shape, v, field), {
    kind: "obj",
    shape: describeShape(shape),
  });
}

function describeShape(shape: object): Record<string, RuleInfo> {
  return Object.fromEntries(Object.entries(shape).map(([k, rule]) => [k, ruleInfo(rule)]));
}

/** An object of any keys whose values all pass `rule` (at most `max` keys). */
export function dict<T>(rule: Rule<T>, { max }: { max: number }): Rule<Record<string, T>> {
  const checked: Rule<Record<string, T>> = (v, field) => {
    if (v === null || typeof v !== "object" || Array.isArray(v)) badRequest(field);
    const entries = Object.entries(v as Record<string, unknown>);
    if (entries.length > max) badRequest(field);
    return Object.fromEntries(entries.map(([k, x]) => [k, rule(x, `${field}.${k}`)]));
  };
  return described(checked, { kind: "dict", inner: ruleInfo(rule), max });
}

/**
 * The validator of a server function. `T` is the type its callers send; the
 * shape must hold a rule for every key of it (the compiler checks). `finish`,
 * when given, runs on the checked fields (a rule across fields, a default).
 */
export function input<T extends object>(shape: Shape<T>): (data: T) => T;
export function input<T extends object, U>(
  shape: Shape<T>,
  finish: (checked: T) => U,
): (data: T) => U;
export function input<T extends object, U>(
  shape: Shape<T>,
  finish?: (checked: T) => U,
): (data: T) => T | U {
  const validator = (data: T): T | U => {
    const found: string[] = [];
    collector = found;
    let out: T;
    try {
      out = build(shape, data, "");
    } finally {
      collector = null;
    }
    const result = finish ? finish(out) : out;
    if (found.length && result !== null && typeof result === "object") flagged.set(result, found);
    return result;
  };
  SHAPES.set(validator, describeShape(shape));
  return validator;
}

/** The text fields of a validated input that are over their limit but allowed to stay. */
export function legacyLongFields(data: object): string[] {
  return flagged.get(data) ?? [];
}
