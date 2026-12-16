/** The most a monthly wage can be on the invite form, in whole pesos. */
export const MAX_MONTHLY_WAGE = 1_000_000;

export type WageProblem = "negative" | "digits" | "zero" | "huge";

/**
 * What is wrong with the wage someone typed, if anything. Nothing typed is
 * not a problem (the form just can't be sent yet). Commas and spaces are
 * allowed as thousands separators. A minus sign, letters or a decimal point
 * are refused as typed instead of being quietly rewritten into another figure.
 */
export function wageProblem(raw: string): WageProblem | null {
  const text = raw.replace(/[,\s]/g, "");
  if (text === "") return null;
  if (text.includes("-")) return "negative";
  if (!/^\d+$/.test(text)) return "digits";
  const n = Number(text);
  if (n === 0) return "zero";
  if (n > MAX_MONTHLY_WAGE) return "huge";
  return null;
}

/** The whole-peso wage typed, or 0 when empty or refused. */
export function wageAmount(raw: string): number {
  return wageProblem(raw) === null ? Number(raw.replace(/[,\s]/g, "")) || 0 : 0;
}
