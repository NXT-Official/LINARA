import type { PlaceRef } from "@/features/sharing/sharing.types";
import {
  base64,
  bool,
  clock,
  described,
  instant,
  list,
  nullable,
  obj,
  num,
  oneOf,
  optional,
  opaqueToken,
  ruleInfo,
  type Rule,
  httpUrl,
  slug,
  secret,
  text,
  textOrEmpty,
  token,
  uuid,
  uuidOrNull,
  ymd,
} from "@/lib/input-validation";

/**
 * Every length and range a server function accepts, in one place. Each is at
 * or above the limit the database or the phone app already enforces for that
 * field (a CHECK in supabase/*.sql, a maxLength in LINARA_MOBILE), and below
 * the column's type. Over a limit is refused with a message naming the field.
 *
 * Money columns are NUMERIC(10,2) (99,999,999.99), quantities NUMERIC(6,2)
 * (9,999.99): the app has always capped a grocery quantity at 9,999.
 */
export const LIMITS = {
  /** Task, routine, event and SOP titles. */
  title: 120,
  /** Pantry and grocery item names (task_templates / grocery_template_items CHECK: 80). */
  itemName: 80,
  /** A person's name: invite, claim, sender, household. */
  personName: 80,
  householdName: 80,
  unit: 40,
  /** household_stations.name CHECK. */
  station: 30,
  /** Extra role tags on one person (add-extra-stations.sql). */
  extraStations: 4,
  /** household_teams.name CHECK, household_places.name CHECK. */
  team: 40,
  place: 40,
  /** household_labels.name CHECK. */
  label: 30,
  /** household_places.detail CHECK, in characters. */
  placeDetail: 80,
  /** appointments.location CHECK. */
  eventLocation: 120,
  /** Task notes (the phone app's edit form: 500). */
  note: 500,
  /** ticket_comments.body CHECK. */
  comment: 1000,
  /** A quick request. */
  quickRequest: 280,
  /** A reason or decline reason, a vale reason. */
  reason: 200,
  /** Free text sent with a payment, a deletion request, a run note (grocery_runs.note CHECK: 300). */
  longNote: 300,
  /** An AI prompt. */
  prompt: 500,
  phone: 32,
  password: 256,
  email: 254,
  sopDescription: 1000,
  sopStep: 300,
  sopTool: 120,
  sopList: 30,
  /** Rows of one batch write. */
  batch: 500,
  helpers: 200,
  /** An existing row's text may be this long and stay as it is (legacy rows). */
  legacyCeiling: 10_000,
  /** NUMERIC(10,2). */
  money: 99_999_999.99,
  /** NUMERIC(6,2); the app's own cap. */
  quantity: 9_999,
  /** A day has this many minutes. */
  dayMinutes: 1_440,
} as const;

/** One end of a trip: a house or a saved place. */
const placeRefShape = obj<{ kind: "house" | "place"; id: string }>({
  kind: oneOf(["house", "place"] as const),
  id: uuid,
});
const placeRef: Rule<PlaceRef> = described(
  (v, field) => placeRefShape(v, field) as PlaceRef,
  ruleInfo(placeRefShape),
);

/** A uuid, or "" (the one place the app sends "nobody yet" that way). */
const uuidOrEmpty: Rule<string> = described((v, field) => (v === "" ? "" : uuid(v, field)), {
  kind: "custom",
  sample: "",
});

/** Rules used by many functions, so the same field is checked the same way everywhere. */
export const R = {
  token,
  /** A refresh token, a recovery link's token. */
  opaque: opaqueToken,
  id: uuid,
  idOrNull: uuidOrNull,
  ids: (max: number = LIMITS.batch) => list(uuid, { max }),
  helperIds: list(uuid, { max: LIMITS.helpers }),
  bool,
  optionalBool: optional(bool),

  /** A JPEG as base64 (receipts are capped at 3 MB of bytes: 4 MB of text). */
  photo: base64("photo", 4_400_000),

  title: text("title", { max: LIMITS.title }),
  /**
   * The same fields on an edit, where older rows may be longer than the limit
   * (no database CHECK): up to the legacy ceiling they pass, and the handler
   * accepts them only unchanged (legacy-long.server.ts).
   */
  titleEdit: text("title", { max: LIMITS.title, legacyCeiling: LIMITS.legacyCeiling }),
  itemNameEdit: text("name", {
    max: LIMITS.itemName,
    collapse: true,
    legacyCeiling: LIMITS.legacyCeiling,
  }),
  unitEdit: text("unit", {
    max: LIMITS.unit,
    collapse: true,
    legacyCeiling: LIMITS.legacyCeiling,
  }),
  noteEdit: textOrEmpty("note", {
    max: LIMITS.note,
    lines: true,
    legacyCeiling: LIMITS.legacyCeiling,
  }),
  station: text("name", { max: LIMITS.station, collapse: true }),
  extraStations: list(text("name", { max: LIMITS.station, collapse: true }), {
    max: LIMITS.extraStations,
  }),
  code: text("code", { max: 24 }),
  quickRequest: text("request", { max: LIMITS.quickRequest, lines: true }),
  quickRequestPrompt: text("prompt", { max: LIMITS.quickRequest, lines: true }),
  householdName: text("name", { max: LIMITS.householdName, collapse: true }),
  itemName: text("name", { max: LIMITS.itemName, collapse: true }),
  personName: text("personName", { max: LIMITS.personName, collapse: true }),
  unit: text("unit", { max: LIMITS.unit, collapse: true }),
  note: textOrEmpty("note", { max: LIMITS.note, lines: true }),
  optionalNote: optional(textOrEmpty("note", { max: LIMITS.note, lines: true })),
  longNote: textOrEmpty("note", { max: LIMITS.longNote, lines: true }),
  optionalLongNote: optional(textOrEmpty("note", { max: LIMITS.longNote, lines: true })),
  reason: textOrEmpty("reason", { max: LIMITS.reason }),
  optionalReason: optional(textOrEmpty("reason", { max: LIMITS.reason })),
  prompt: text("prompt", { max: LIMITS.prompt, lines: true }),

  day: ymd(),
  optionalDay: optional(ymd()),
  when: instant(),
  optionalWhen: optional(instant()),
  nullableDay: nullable(ymd()),
  nullableWhen: nullable(instant()),
  clock: clock(),
  nullableClock: nullable(clock()),

  decision: oneOf(["approved", "declined"] as const),
  /** Add-on lines of a plan change: at most 20, 1 to 100 of each. */
  addons: list(
    obj<{ addonId: string; quantity: number }>({
      addonId: slug,
      quantity: num("quantity", { min: 1, max: 100, int: true }),
    }),
    { max: 20 },
  ),
  placeRef,
  nullablePlaceRef: nullable(placeRef),
  idOrEmpty: uuidOrEmpty,
  slug,
  url: httpUrl,
  /** A password as typed: not trimmed. */
  password: secret("password", LIMITS.password),
  phone: textOrEmpty("phone", { max: LIMITS.phone }),
  /** A wage: a monthly rate in pesos. */
  wage: num("wage", { min: 0, max: LIMITS.money }),
  /** A clock break length in minutes. */
  breakMinutes: num("minutes", { min: 0, max: 480, int: true }),
  /** A task's length in minutes. */
  duration: num("minutes", { min: 0, max: LIMITS.dayMinutes, int: true }),
  recurrenceItem: oneOf(["daily", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const),
  status: oneOf(["todo", "in_progress", "done", "blocked", "cancelled"] as const),
  /** A link or storage path to a task photo. */
  photoRef: text("path", { max: 2000 }),

  /** A stock count or par level: 0 to 9,999. */
  stock: num("quantity", { min: 0, max: LIMITS.quantity }),
  /** A planned grocery quantity: more than nothing, 9,999 at most. */
  quantity: num("quantity", { min: 0.01, max: LIMITS.quantity }),
  /** A peso amount, 0 to 99,999,999.99. */
  money: num("amount", { min: 0, max: LIMITS.money }),
  nullableMoney: nullable(num("amount", { min: 0, max: LIMITS.money })),
  optionalNullableMoney: optional(nullable(num("amount", { min: 0, max: LIMITS.money }))),
  /** An amount that has to be more than nothing. */
  positiveMoney: num("amount", { min: 0.01, max: LIMITS.money }),
  minutes: num("minutes", { min: 0, max: LIMITS.dayMinutes, int: true }),
  signedMinutes: num("minutes", { min: -LIMITS.dayMinutes, max: LIMITS.dayMinutes, int: true }),
  weekday: num("number", { min: 0, max: 6, int: true }),
} as const;
