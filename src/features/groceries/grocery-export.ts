import { dayInZone } from "@/lib/evidence-filename";

import type { GroceryHistory, GroceryItem, GroceryReceipt } from "./grocery.types";
import { spentOn } from "./grocery.utils";

/**
 * The monthly export in Grocery History: a CSV a manager can open in Excel
 * and a list of the month's receipt photos to save. Pure: no browser, no
 * network.
 */

/** Excel reads a UTF-8 file as the local code page unless it starts with this. */
export const CSV_BOM = "﻿";
const EOL = "\r\n";

/** A number as plain digits: no exponent, no thousands separators, at most 2 decimals. */
export function plainNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return n.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 2 });
}

/**
 * One CSV field. Text that a spreadsheet would run as a formula (it starts
 * with = + - @, a tab or a carriage return, even after spaces) gets a leading
 * apostrophe, so it shows as typed. Commas, quotes and line breaks are quoted.
 * Numbers are written plain and are never prefixed (a price of -5 stays -5).
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return plainNumber(value);
  let text = value.split("\u0000").join("");
  if (/^[\t\r]/.test(text) || /^\s*[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvRow = (cells: (string | number | null | undefined)[]): string =>
  cells.map(csvCell).join(",");

/** `linara-groceries-2026-12.csv` for any day in that month (local time, as the month switcher). */
export function exportFileName(month: Date): string {
  return `linara-groceries-${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}.csv`;
}

/** True when `iso` is a real date inside [start, end). */
export function inRange(iso: string | null | undefined, start: Date, end: Date): boolean {
  if (!iso) return false;
  const ms = new Date(iso).getTime();
  return !Number.isNaN(ms) && ms >= start.getTime() && ms < end.getTime();
}

export type CsvLabels = {
  date: string;
  run: string;
  row: string;
  item: string;
  quantity: string;
  unit: string;
  price: string;
  addedBy: string;
  boughtBy: string;
  rowItem: string;
  rowRunTotal: string;
  rowOutsideTotal: string;
  rowMonthTotal: string;
  outsideRun: string;
};

export type CsvPeople = {
  /** Who put the line on the list; "" when unknown. */
  addedBy: (item: GroceryItem) => string;
  /** The people who shopped a run; empty when unknown. */
  shoppers: (run: GroceryHistory["runs"][number]) => string[];
};

const dayOrBlank = (iso: string | null | undefined): string => {
  if (!iso || Number.isNaN(new Date(iso).getTime())) return "";
  return dayInZone(iso);
};

/**
 * The month as CSV: one row per bought line (date, run, item, quantity, unit,
 * price, who added it, who bought it), a total row after each run, one for
 * what was bought outside a run, and the month's total. Lines not ticked
 * bought are left out, as the spend figures leave them out.
 */
export function buildMonthCsv(
  history: GroceryHistory,
  month: { start: Date; end: Date },
  labels: CsvLabels,
  people: CsvPeople,
): string {
  const rows: string[] = [
    csvRow([
      labels.date,
      labels.run,
      labels.row,
      labels.item,
      labels.quantity,
      labels.unit,
      labels.price,
      labels.addedBy,
      labels.boughtBy,
    ]),
  ];
  let monthTotal = 0;

  const runs = history.runs.filter(
    (r) => !r.closedAt || inRange(r.closedAt, month.start, month.end),
  );
  for (const run of runs) {
    const closedDay = dayOrBlank(run.closedAt ?? run.shopOn);
    const bought = run.items.filter((g) => g.bought);
    const shoppers = people.shoppers(run).join(", ");
    for (const g of bought) {
      rows.push(
        csvRow([
          dayOrBlank(g.boughtAt) || closedDay,
          run.title,
          labels.rowItem,
          g.name,
          g.qty,
          g.unit,
          g.costPHP ?? null,
          people.addedBy(g),
          shoppers,
        ]),
      );
    }
    const total = spentOn(run.items);
    monthTotal += total;
    rows.push(csvRow([closedDay, run.title, labels.rowRunTotal, "", "", "", total, "", shoppers]));
  }

  const outside = history.outside.filter(
    (g) => g.bought && inRange(g.boughtAt, month.start, month.end),
  );
  for (const g of outside) {
    rows.push(
      csvRow([
        dayOrBlank(g.boughtAt),
        labels.outsideRun,
        labels.rowItem,
        g.name,
        g.qty,
        g.unit,
        g.costPHP ?? null,
        people.addedBy(g),
        "",
      ]),
    );
  }
  if (outside.length > 0) {
    const total = spentOn(outside);
    monthTotal += total;
    rows.push(csvRow(["", labels.outsideRun, labels.rowOutsideTotal, "", "", "", total, "", ""]));
  }
  rows.push(csvRow(["", "", labels.rowMonthTotal, "", "", "", monthTotal, "", ""]));

  return CSV_BOM + rows.join(EOL) + EOL;
}

export type MonthReceipt = GroceryReceipt & {
  /** The run it belongs to, for the file name; null for one taken outside a run. */
  runTitle: string | null;
};

/** The month's receipts, oldest first (a run's and the loose ones together), each with its run's name. */
export function monthReceipts(
  history: GroceryHistory,
  month: { start: Date; end: Date },
): MonthReceipt[] {
  const all: MonthReceipt[] = [
    ...history.runs.flatMap((r) => r.receipts.map((x) => ({ ...x, runTitle: r.title }))),
    ...history.outsideReceipts
      .filter((x) => inRange(x.createdAt, month.start, month.end))
      .map((x) => ({ ...x, runTitle: null })),
  ];
  const seen = new Set<string>();
  return all
    .filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

/** How many bought lines the CSV would hold (zero means the month has nothing to export). */
export function exportableItemCount(
  history: GroceryHistory,
  month: { start: Date; end: Date },
): number {
  const inRuns = history.runs
    .filter((r) => !r.closedAt || inRange(r.closedAt, month.start, month.end))
    .reduce((n, r) => n + r.items.filter((g) => g.bought).length, 0);
  const outside = history.outside.filter(
    (g) => g.bought && inRange(g.boughtAt, month.start, month.end),
  ).length;
  return inRuns + outside;
}
