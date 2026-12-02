import { dateLocale } from "@/lib/i18n/date-locale";
import type { Translate } from "@/lib/i18n/instance";
import { WEEKDAYS, weekdayName, type Weekday } from "@/lib/time";

import type { Routine } from "../task.types";

const isMonToFri = (days: readonly Weekday[]) =>
  days.length === 5 && days.every((d) => WEEKDAYS.indexOf(d) < 5);

/** Daily, or Monday to Friday: the routines the Daily group holds (hm-41). */
export function repeatsDaily(recurrence: Routine["recurrence"]): boolean {
  if (recurrence === "daily") return true;
  const days = WEEKDAYS.filter((d) => recurrence.includes(d));
  return days.length === WEEKDAYS.length || isMonToFri(days);
}

/** English and Spanish name a weekday that repeats in the plural ("Fridays", "los sábados"). */
function pluralWeekday(name: string): string {
  const lang = dateLocale().toLowerCase();
  if (lang.startsWith("en")) return `${name}s`;
  if (lang.startsWith("es")) return name.endsWith("s") ? name : `${name}s`;
  return name;
}

/**
 * How a routine repeats, as drawn (hm-41): "Every day", "Fridays" for one
 * weekday, a short list in week order ("Mon, Wed, Fri") for several.
 */
export function routinePattern(recurrence: Routine["recurrence"], t: Translate): string {
  if (recurrence === "daily") return t("tasks.routineEveryDay");
  const days = WEEKDAYS.filter((d) => recurrence.includes(d));
  if (days.length === 0) return "";
  if (days.length === WEEKDAYS.length) return t("tasks.routineEveryDay");
  if (isMonToFri(days)) return t("tasks.routineWeekdays");
  if (days.length === 1) {
    return t("tasks.routineOnDay", { day: pluralWeekday(weekdayName(days[0], "long")) });
  }
  return days.map((d) => weekdayName(d)).join(", ");
}
