import { Link } from "@tanstack/react-router";
import { ShoppingBasket } from "lucide-react";

import type { Task } from "@/features/tasks/task.types";
import { isPalengke } from "@/features/tasks/task.utils";

import { useGrocery } from "../grocery-context";
import { fmtPeso, progress, spentOn } from "../grocery.utils";
import { useT } from "@/lib/i18n/locale-context";

/**
 * On a task that carries a grocery run (linked from the run, or a task
 * called "palengke"): how far the run is, or how much is still needed, and
 * a jump to the Pantry page. Nothing for any other task. `className` wraps
 * it, for cards that space it on its own line.
 */
export function PalengkeChip({
  task,
  compact,
  className,
}: {
  task: Task;
  compact?: boolean;
  className?: string;
}) {
  const t = useT();
  const ctx = useGrocery();
  const run = ctx.runForTask(task.id);
  if (!run && !isPalengke(task)) return null;

  let label = t("groceries.groceryToBuy", { count: ctx.toBuyCount });
  if (run) {
    const items = ctx.itemsByRun.get(run.id) ?? [];
    const p = progress(items);
    label = t("groceries.runProgress", {
      title: run.title,
      bought: p.bought,
      total: p.total,
      spent: fmtPeso(spentOn(items)),
    });
  }
  const chip = (
    <Link
      to="/manager/pantry"
      search={{ tab: "grocery", view: run ? "runs" : undefined }}
      className={`inline-flex max-w-full items-center gap-1 rounded-full bg-apricot-tint font-semibold text-apricot-deep transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:underline active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:active:scale-100 ${
        compact ? "px-2 py-0.5 text-chip" : "px-2.5 py-1 text-chip"
      }`}
      title={run ? t("groceries.theGroceryRunOnThis") : t("groceries.groceryList")}
    >
      <ShoppingBasket aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );
  return className ? <div className={className}>{chip}</div> : chip;
}
