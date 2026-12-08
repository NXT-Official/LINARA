/**
 * What marketing still has to confirm on the landing page. The values are
 * copied as they stand in marketing's document (2026-12-07): anything in
 * [square brackets] is their placeholder and shows on the page that way.
 * Replace every one before the page goes live.
 */
export const PLACEHOLDERS = {
  /** Their hero says 4.5; the reviews section still says [4.X★]. */
  rating: 4.5,
  reviewsRating: "[4.X★]",
  households: "[X,XXX+]",
  tasksDone: "[XX,XXX]",
  languages: "[Confirm languages]",
  freeMembers: "[X]",
  premiumMembers: "[Unlimited]",
  premiumOnlyFeature: "[Confirm Premium-only feature]",
  contactEmailShown: "[hello@linara.app]",
  contactEmail: "hello@linara.app",
  city: "[City]",
  replyTime: "[1 business day]",
} as const;

/** Placeholder cards until marketing has real reviews: drop `placeholder` then. */
export const REVIEWS = [
  {
    role: "manager",
    placeholder: "PLACEHOLDER: REAL REVIEW",
    words:
      "[A manager's words on what changed after leaving the group chat, e.g. fewer reminders, calmer mornings.]",
    name: "[Name]",
    city: "[City]",
  },
  {
    role: "member",
    placeholder: "PLACEHOLDER: REAL REVIEW",
    words: "[A member's words on knowing their tasks and rest days clearly.]",
    name: "[Name]",
    city: "[City]",
  },
  {
    role: "coManager",
    placeholder: "PLACEHOLDER: REAL REVIEW",
    words: "[A co-manager or OFW parent on staying on top of home from afar.]",
    name: "[Name]",
    city: "[City]",
  },
] as const;

/** The app's store page. Null until it is listed: the buttons open sign-up. */
export const GOOGLE_PLAY_URL: string | null = null;

/** Linara's pages. Null until marketing sends the address: shown, not a link. */
export const SOCIALS: {
  site: "Facebook" | "Instagram" | "LinkedIn" | "TikTok";
  url: string | null;
}[] = [
  { site: "Facebook", url: null },
  { site: "Instagram", url: null },
  { site: "LinkedIn", url: null },
  { site: "TikTok", url: null },
];

/**
 * Prices from marketing's document, in pesos. They are not read from the
 * plans the database sells (billing_catalog): supabase/set-marketing-prices.sql
 * sets the same ones there, so change both together.
 */
export const PRICES = {
  pro: { monthly: 199, yearly: 1499 },
  premium: { monthly: 349, yearly: 2499 },
} as const;
