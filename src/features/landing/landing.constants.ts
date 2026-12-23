/**
 * What marketing still has to confirm on the landing page (their document,
 * 2026-12-07). Null or empty hides that part, so a visitor never reads a
 * made-up figure, review or address. Fill one in and it shows again.
 */
export const PLACEHOLDERS: {
  rating: number | null;
  households: string | null;
  tasksDone: string | null;
  contactEmail: string | null;
  city: string | null;
  replyTime: string | null;
} = {
  /** The app's store rating, like 4.5. */
  rating: null,
  households: null,
  tasksDone: null,
  /** Without it the contact form and the footer's contact links are hidden. */
  contactEmail: null,
  city: null,
  /** How soon we reply, like "1 business day". */
  replyTime: null,
};

/** Real reviews, in the reader's words. The whole section waits for the first. */
export const REVIEWS: {
  role: "manager" | "member" | "coManager";
  words: string;
  name: string;
  city: string;
}[] = [];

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

/** Pesos a month on top of Pro or Premium, as billing_addons sells them. */
export const ADDON_PRICES = { member: 49, household: 149 } as const;
