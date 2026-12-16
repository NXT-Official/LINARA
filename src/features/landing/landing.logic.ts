/** "₱1,499" */
export function peso(amount: number): string {
  return `₱${amount.toLocaleString("en-PH")}`;
}

/** What paying by the year works out to, in whole pesos and percent. */
export function yearlyDeal({ monthly, yearly }: { monthly: number; yearly: number }) {
  return {
    perMonth: Math.round(yearly / 12),
    perDay: Math.round(yearly / 365),
    percent: Math.round((1 - yearly / (monthly * 12)) * 100),
  };
}

export type ContactForm = { name: string; email: string; message: string };

/** The fields that still need something, in the order they're on the form. */
export function contactErrors(form: ContactForm): (keyof ContactForm)[] {
  const missing: (keyof ContactForm)[] = [];
  if (!form.name.trim()) missing.push("name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) missing.push("email");
  if (!form.message.trim()) missing.push("message");
  return missing;
}

/** A field's length limit can cut an emoji in half, which encodeURIComponent throws on. */
const encode = (text: string) => encodeURIComponent(text.replace(/\p{Surrogate}/gu, ""));

/**
 * The message as an email the visitor sends from their own email app. The page
 * has no mail service behind it, so nothing is sent or stored by Linara here.
 */
export function contactMailto(to: string, subject: string, form: ContactForm): string {
  // One line only: a pasted line break can't add a header of its own.
  const oneLine = subject.replace(/\s+/g, " ").trim();
  const body = `${form.message.trim()}\n\n${form.name.trim()}\n${form.email.trim()}`;
  return `mailto:${to}?subject=${encode(oneLine)}&body=${encode(body)}`;
}
