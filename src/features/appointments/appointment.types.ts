// Fixed calendar events plus the prep tasks they schedule backwards from.

import type { Station } from "@/features/people/people.types";

export type Appointment = {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time: string; // "6:00 AM"
  /** Which EVENT_TEMPLATES recipe this was created from, if any (e.g.
   * "tmpl-airport") -- undefined for a manually-built or AI-scheduled one. */
  recipeType?: string;
  /** Where it is, free text; absent for none (and until add-appointment-location.sql is applied). */
  location?: string;
};

/** The longest location the database stores (appointments_location_check), in characters. */
export const LOCATION_MAX = 120;

/** What a save did. "location-failed": the event itself is saved, only its location is not. */
export type SaveOutcome =
  | { kind: "saved" }
  | { kind: "failed" }
  | { kind: "location-failed"; appointmentId: string; message: string };

// Templates describe a station, not a specific helper -- who occupies that station
// varies per household, so the specific assignee is resolved when a template is
// applied (see new-appointment-modal.tsx).
export type TemplatePrep = { title: string; leadMinutes: number; station: Station; note: string };
export type EventTemplate = { id: string; title: string; blurb: string; preps: TemplatePrep[] };

// A prep row as submitted from a form — lead time is already normalised to minutes.
export type PrepDraft = { title: string; leadMinutes: number; helperId: string; note?: string };
