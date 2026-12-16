import { currentT } from "@/lib/i18n/current-t";
import { ChevronRight, Loader2, Plus, Repeat, X } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Field } from "@/components/shared/field";
import { Modal, ModalBody } from "@/components/shared/modal";
import { ProgressBar } from "@/components/shared/progress-bar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { parseAmount } from "@/features/pantry/pantry.utils";
import { HelperPicker } from "@/features/teams/components/helper-picker";

import { useGrocery } from "../grocery-context";
import type {
  GroceryItem,
  GroceryReceipt,
  GroceryRun,
  RunDraft,
  RunStatus,
  TemplateItem,
} from "../grocery.types";
import {
  WEEKDAYS,
  expectedChange,
  fmtPeso,
  reconcile,
  shortDate,
  spentOn,
  unpricedCount,
} from "../grocery.utils";
import { GroceryRow } from "./grocery-row";
import { PoolPicker } from "./pool-picker";
import { ReceiptSlot } from "./receipt-slot";
import { RunStatusPill } from "./run-status-pill";
import { useT } from "@/lib/i18n/locale-context";
import { taskDayIso } from "@/features/tasks/planner.utils";
import type { Task } from "@/features/tasks/task.types";
import { householdNow, shownTime, toISODate } from "@/lib/time";

/** The day of a task that isn't today's: a repeating one is listed once per day it is on. */
function taskDay(task: Task): string | null {
  const day = taskDayIso(task);
  return day && day !== toISODate(householdNow()) ? shortDate(day) : null;
}

const FIELD =
  "flex h-11 w-full rounded-field border-[1.5px] border-neutral-tint bg-white px-3 text-item text-foreground focus-visible:border-header-green focus-visible:outline-none";
const NO_TASK = "";

const fromRun = (run: GroceryRun): RunDraft => ({
  title: run.title,
  teamId: run.teamId,
  shopOn: run.shopOn,
  ticketId: run.ticketId,
  note: run.note,
  cashGiven: run.cashGiven,
  shopperIds: run.shopperIds,
});

const money = (s: string): number | null | "bad" => {
  if (s.trim() === "") return null;
  const n = Number(s.replace(/[,₱\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : "bad";
};

/**
 * One grocery run, new or open, or closed (from History): who goes, when,
 * for which team and task, the cash handed over, its lines, receipts and
 * the change that came back. The footer moves it along: send or approve
 * (ready), send back (draft), close (done), cancel or delete. A manager can
 * still fix the figures on a closed one.
 */
export function RunModal({
  run,
  closedItems,
  closedReceipts,
  onClose,
}: {
  /** Absent: a new run. */
  run?: GroceryRun;
  /** A closed run's lines and receipts, from History. */
  closedItems?: GroceryItem[];
  closedReceipts?: GroceryReceipt[];
  onClose: () => void;
}) {
  const t = useT();
  const ctx = useGrocery();
  const { activeHelpers, teams, board } = useAppStores();
  const status: RunStatus = run?.status ?? "draft";
  const closed = status === "done" || status === "cancelled";
  const items = closedItems ?? (run ? (ctx.itemsByRun.get(run.id) ?? []) : []);

  const [draft, setDraft] = useState<RunDraft>(() =>
    run
      ? fromRun(run)
      : {
          title: "",
          teamId: null,
          shopOn: null,
          ticketId: null,
          note: "",
          cashGiven: null,
          shopperIds: [],
        },
  );
  const [cash, setCash] = useState(run?.cashGiven != null ? String(run.cashGiven) : "");
  const [change, setChange] = useState(
    run?.changeReturned != null ? String(run.changeReturned) : "",
  );
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pickingFromPool, setPickingFromPool] = useState(!run);
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [lineName, setLineName] = useState("");
  const [lineQty, setLineQty] = useState("1");
  const [lineUnit, setLineUnit] = useState("pcs");
  // Task and note start folded unless the run already has one.
  const [moreOpen, setMoreOpen] = useState(
    () => !!run && (run.ticketId !== null || run.note.trim() !== ""),
  );

  const set = <K extends keyof RunDraft>(key: K, value: RunDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const spent = spentOn(items);
  const cashN = money(cash);
  const changeN = money(change);
  const unbought = items.filter((g) => !g.bought).length;
  const unpriced = unpricedCount(items);
  const anyBought = items.some((g) => g.bought);
  // A closed run (History) only has its cash and change fixed here.
  const canBuy = status === "ready";

  const helperName = (id: string) =>
    activeHelpers.find((h) => h.id === id)?.name ?? currentT()("tasks.someone");
  const taskOptions = useMemo(() => {
    const open = board.tasks.filter((t) => t.status !== "done" && t.status !== "cancelled");
    const linked = draft.ticketId ? board.tasks.find((t) => t.id === draft.ticketId) : undefined;
    return linked && !open.includes(linked) ? [linked, ...open] : open;
  }, [board.tasks, draft.ticketId]);

  /** Runs one step; shows the error here (the store already toasted). */
  const step = async (label: string, work: () => Promise<unknown>, done?: string) => {
    // `busy` only disables the buttons after a repaint: a second click in the
    // same frame would start the work twice (two drafts from one double click).
    if (running.current) return false;
    running.current = true;
    setBusy(label);
    setError(null);
    try {
      await work();
      if (done) toast.success(done);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : currentT()("groceries.didntSave"));
      return false;
    } finally {
      running.current = false;
      setBusy(null);
    }
  };

  // Left empty, a run is named for its day.
  const defaultTitle = draft.shopOn
    ? t("groceries.runTitleDay", {
        day: WEEKDAYS[new Date(`${draft.shopOn}T12:00:00`).getDay()],
      })
    : t("groceries.runTitle");

  const validDraft = (): RunDraft | null => {
    if (cashN === "bad") {
      setError(currentT()("groceries.cashGivenAmount"));
      return null;
    }
    return { ...draft, title: draft.title.trim() || defaultTitle, cashGiven: cashN };
  };

  const pickedLines = () => {
    const ids = [...picked];
    const real = ids.filter((id) => !id.startsWith("sug-"));
    const newItems: TemplateItem[] = ctx.needed
      .filter((g) => picked.has(g.id) && g.id.startsWith("sug-"))
      .map((g) => ({
        name: g.name,
        qty: g.qty,
        unit: g.unit,
        pantryItemId: g.pantryItemId ?? null,
      }));
    return { itemIds: real, newItems };
  };

  // A run sent to shop needs something to buy and someone to see it: a helper
  // sees a ready run only as its shopper, on its team or on its task
  // (grocery_run_visible). Drafts can stay empty.
  const sendBlocker = (d: RunDraft): string | null => {
    const lines = run ? items.length : picked.size;
    const taskHelper = d.ticketId ? board.tasks.find((t) => t.id === d.ticketId)?.helperId : null;
    const goes = d.shopperIds.length > 0 || d.teamId !== null || !!taskHelper;
    if (!lines && !goes) return currentT()("groceries.pickLineAndWho");
    if (!lines) return currentT()("groceries.pickLine");
    if (!goes) return currentT()("groceries.pickWho");
    return null;
  };

  /** Saves the details (and, for a new run, its chosen lines); with `then`, moves it along after. */
  const save = async (label: string, opts: { send?: boolean; then?: RunStatus } = {}) => {
    const d = validDraft();
    if (!d) return;
    const blocked = opts.send || opts.then === "ready" ? sendBlocker(d) : null;
    if (blocked) return setError(blocked);
    const ok = await step(label, async () => {
      const chosen = pickedLines();
      const id = await ctx.saveRun(d, { id: run?.id, ...chosen, send: !run && opts.send });
      if (run && opts.then) await ctx.setRunStatus({ ...run, id }, opts.then);
    });
    if (ok) {
      toast.success(
        opts.send || opts.then === "ready"
          ? t("groceries.readyToShop", { title: d.title.trim() })
          : run
            ? t("groceries.runSaved")
            : t("groceries.draftSaved"),
      );
      onClose();
    }
  };

  const addPicked = () =>
    step(
      "add",
      async () => {
        if (!run) return;
        const { itemIds } = pickedLines();
        if (itemIds.length) await ctx.moveItems(itemIds, run.id);
        // Suggestions go on linked to their pantry item, so buying them restocks it.
        for (const g of ctx.needed.filter((s) => picked.has(s.id) && s.id.startsWith("sug-"))) {
          await ctx.addSuggestion(g, run.id);
        }
        setPicked(new Set());
        setPickingFromPool(false);
      },
      undefined,
    );

  const addLine = () => {
    const n = parseAmount(lineQty);
    if (!lineName.trim()) return setError(currentT()("groceries.typeWhatToBuy"));
    if (n === null || n === 0) return setError(currentT()("groceries.qtyAboveZero"));
    if (!run) return;
    setError(null);
    ctx.addManual(lineName, n, lineUnit, run.id);
    setLineName("");
    setLineQty("1");
    setLineUnit("pcs");
  };

  // No more change can come back than the cash that went out (KNOWN_GAPS.md O51).
  const changeOverCash =
    cashN !== "bad" && changeN !== "bad" && cashN !== null && changeN !== null && changeN > cashN;
  const overCashError = () =>
    setError(currentT()("groceries.changeOverCash", { cash: fmtPeso(Number(cashN)) }));

  const closeRun = () => {
    if (cashN === "bad") return setError(currentT()("groceries.cashGivenAmount"));
    if (changeN === "bad") return setError(currentT()("groceries.changeAmount"));
    if (changeOverCash) return overCashError();
    if (!run) return;
    // With cash handed over, the change is what makes petty cash add up.
    if (cashN !== null && changeN === null) {
      return setError(
        expected !== null
          ? currentT()("groceries.enterChangeExpected", { expected: fmtPeso(expected) })
          : currentT()("groceries.enterChange"),
      );
    }
    void step(
      "close",
      // The cash too: it's edited in the petty-cash box, and closing used to drop it.
      () => ctx.setRunStatus(run, "done", { cashGiven: cashN, changeReturned: changeN }),
      currentT()("groceries.runClosed", { title: run.title }),
    ).then((ok) => ok && onClose());
  };

  const fixFigures = () => {
    if (!run) return;
    if (cashN === "bad" || changeN === "bad")
      return setError(currentT()("groceries.amountsInPesos"));
    if (changeOverCash) return overCashError();
    void step(
      "fix",
      () => ctx.setRunStatus(run, run.status, { cashGiven: cashN, changeReturned: changeN }),
      currentT()("common.saved"),
    ).then((ok) => ok && onClose());
  };

  const saveAsRepeat = () => {
    const d = validDraft();
    if (!d) return;
    const weekday = d.shopOn ? new Date(`${d.shopOn}T12:00:00`).getDay() : null;
    const source = items.length ? items : ctx.needed.filter((g) => picked.has(g.id));
    void step(
      "repeat",
      () =>
        ctx.saveTemplate({
          title: d.title.trim(),
          teamId: d.teamId,
          weekday,
          cashDefault: d.cashGiven,
          shopperIds: d.shopperIds,
          items: source.map((g) => ({
            name: g.name,
            qty: g.qty,
            unit: g.unit,
            pantryItemId: g.pantryItemId ?? null,
          })),
        }),
      currentT()("groceries.savedAsRepeat", { title: d.title.trim() }),
    );
  };

  const recon = reconcile(
    {
      cashGiven: cashN === "bad" ? null : cashN,
      changeReturned: changeN === "bad" ? null : changeN,
    },
    spent,
  );
  const expected = expectedChange(cashN === "bad" ? null : cashN, spent);

  const btn = (primary = false) => buttonVariants({ variant: primary ? "default" : "outline" });
  const quiet = (extra?: string) =>
    cn(buttonVariants({ variant: "ghost" }), "text-muted-ink", extra);
  const spin = (label: string) =>
    busy === label ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : null;

  const readOnlyRow = (label: string, value: ReactNode) => (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-item">
      <span className="text-small font-semibold text-muted-ink">{label}</span>
      <span className="min-w-0 truncate text-right text-foreground">{value}</span>
    </div>
  );

  const detailsSection = closed ? (
    <div className="divide-y divide-neutral-tint">
      {draft.teamId &&
        readOnlyRow(
          t("groceries.rowTeam"),
          teams.teamById.get(draft.teamId)?.name ?? t("groceries.aTeam"),
        )}
      {draft.shopperIds.length > 0 &&
        readOnlyRow(t("groceries.rowWent"), draft.shopperIds.map(helperName).join(", "))}
      {draft.note && readOnlyRow(t("groceries.rowNote"), draft.note)}
    </div>
  ) : (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Field label={t("groceries.name")}>
          <Input
            value={draft.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder={defaultTitle}
            maxLength={60}
          />
        </Field>
      </div>
      <Field label={t("groceries.day")}>
        <Input
          type="date"
          value={draft.shopOn ?? ""}
          onChange={(e) => set("shopOn", e.target.value || null)}
        />
      </Field>
      {teams.available && teams.teams.length > 0 && (
        <Field label={t("groceries.forTeam")}>
          <select
            value={draft.teamId ?? ""}
            onChange={(e) => set("teamId", e.target.value || null)}
            className={FIELD}
          >
            <option value="">{t("groceries.noTeam")}</option>
            {teams.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="sm:col-span-2" role="group" aria-label={t("groceries.whoGoes")}>
        <span className="mb-1.5 block text-small font-semibold text-muted-ink">
          {t("groceries.whoGoes")}
        </span>
        {draft.shopperIds.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {draft.shopperIds.map((id) => (
              <Button
                key={id}
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  set(
                    "shopperIds",
                    draft.shopperIds.filter((x) => x !== id),
                  )
                }
                aria-label={t("groceries.takeOffRun", { name: helperName(id) })}
              >
                {helperName(id)} <X className="text-muted-ink" />
              </Button>
            ))}
          </div>
        )}
        <HelperPicker
          helpers={activeHelpers.filter((h) => !draft.shopperIds.includes(h.id))}
          value=""
          onChange={(id) => id && set("shopperIds", [...draft.shopperIds, id])}
          ariaLabel={currentT()("groceries.addSomeoneRun")}
          before={[{ value: "", label: currentT()("groceries.addSomeoneEllipsis") }]}
        />
        <span className="mt-1 block text-small text-muted-ink">
          {t("groceries.seenInApp", {
            team: draft.teamId ? t("groceries.seenInAppTeam") : "",
          })}
        </span>
      </div>
      {/* Once it's ready to shop, the cash sits with the spend and change in
          the petty-cash box below, so it's entered in one place. */}
      {status !== "ready" && (
        <Field label={t("groceries.cashGiven")}>
          <Input
            value={cash}
            onChange={(e) => setCash(e.target.value)}
            inputMode="decimal"
            placeholder={
              status === "pending" ? t("groceries.setWhenApproving") : t("groceries.noneYet")
            }
            aria-invalid={cashN === "bad"}
          />
        </Field>
      )}
      <details
        className="group sm:col-span-2"
        open={moreOpen}
        onToggle={(e) => setMoreOpen(e.currentTarget.open)}
      >
        <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-field text-small font-semibold text-header-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
          <ChevronRight
            className="size-3.5 transition-transform duration-200 group-open:rotate-90 motion-reduce:transition-none"
            aria-hidden
          />
          {t("groceries.taskAndNote")}
        </summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <Field label={t("groceries.taskItRidesOn")}>
            <select
              value={draft.ticketId ?? NO_TASK}
              onChange={(e) => set("ticketId", e.target.value || null)}
              className={FIELD}
            >
              <option value={NO_TASK}>{t("groceries.none")}</option>
              {draft.ticketId && !taskOptions.some((t) => t.id === draft.ticketId) && (
                <option value={draft.ticketId}>{t("groceries.aTaskOnAnotherDay")}</option>
              )}
              {taskOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {[taskDay(t), shownTime(t.time), t.title].filter(Boolean).join(" · ")}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("groceries.note")}>
            <Input
              value={draft.note}
              onChange={(e) => set("note", e.target.value)}
              maxLength={300}
              placeholder={t("groceries.eGBuyTheFish")}
            />
          </Field>
        </div>
      </details>
    </div>
  );

  const linesSection = (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-small font-semibold text-muted-ink">
          {run ? t("groceries.onThisRun", { count: items.length }) : t("groceries.whatToBuy")}
        </span>
        {run && !closed && !pickingFromPool && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setPickingFromPool(true)}>
            {t("groceries.addFromNeeded")}
          </Button>
        )}
      </div>
      {pickingFromPool && !closed && (
        <div className="mb-2 space-y-2">
          <PoolPicker items={ctx.needed} picked={picked} onPicked={setPicked} />
          {run && (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPicked(new Set());
                  setPickingFromPool(false);
                }}
                className={buttonVariants({ variant: "outline" })}
              >
                {t("groceries.cancel")}
              </button>
              <button
                type="button"
                disabled={picked.size === 0 || busy !== null}
                onClick={() => void addPicked()}
                className={btn()}
              >
                {spin("add")}{" "}
                {picked.size
                  ? t("groceries.addPickedToRun", { count: picked.size })
                  : t("groceries.addToRun")}
              </button>
            </div>
          )}
        </div>
      )}
      {run && (
        <div className="divide-y divide-neutral-tint">
          {items.map((g) => (
            <GroceryRow
              key={g.id}
              item={g}
              onToggleBought={canBuy ? () => ctx.toggleBought(g) : undefined}
              onCost={canBuy ? (cost) => ctx.setCost(g, cost) : undefined}
              onEdit={closed ? undefined : (patch) => ctx.edit(g, patch)}
              onRemove={closed ? undefined : () => void ctx.moveItems([g.id], null)}
              unlist
            />
          ))}
          {items.length === 0 && (
            <p className="py-3 text-small text-muted-ink">{t("groceries.nothingOnThisRunYet")}</p>
          )}
        </div>
      )}
      {run && !closed && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="min-w-0 basis-full sm:basis-auto sm:flex-1">
            <span className="mb-1 block text-small font-semibold text-muted-ink">
              {t("groceries.addALine")}
            </span>
            <Input
              value={lineName}
              onChange={(e) => setLineName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addLine()}
              placeholder={t("groceries.eGUlamForSunday")}
            />
          </label>
          <label className="w-16">
            <span className="mb-1 block text-small font-semibold text-muted-ink">
              {t("groceries.qty")}
            </span>
            <Input
              value={lineQty}
              onChange={(e) => setLineQty(e.target.value)}
              inputMode="decimal"
              className="px-2 text-center tabular-nums"
            />
          </label>
          <label className="w-20">
            <span className="mb-1 block text-small font-semibold text-muted-ink">
              {t("groceries.unit")}
            </span>
            <Input
              value={lineUnit}
              onChange={(e) => setLineUnit(e.target.value)}
              className="px-2 text-center"
            />
          </label>
          <button type="button" onClick={addLine} className={btn()}>
            <Plus /> {t("groceries.add")}
          </button>
        </div>
      )}
    </div>
  );

  return (
    <Modal onClose={onClose} size="lg" scroll="body">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 break-words text-card-title font-semibold text-foreground">
              {run ? run.title : t("groceries.newRun")}
            </h3>
            {run && <RunStatusPill status={status} started={anyBought} />}
          </div>
          <p className="mt-1 text-small text-muted-ink">
            {run
              ? [
                  run.createdByName && t("groceries.madeBy", { name: run.createdByName }),
                  run.approvedByName && t("groceries.approvedBy", { name: run.approvedByName }),
                  run.closedByName && t("groceries.closedBy", { name: run.closedByName }),
                ]
                  .filter(Boolean)
                  .join(", ")
              : t("groceries.chooseWhatsNeeded")}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-mr-2 -mt-2 shrink-0 text-muted-ink"
          onClick={onClose}
          aria-label={t("groceries.close")}
        >
          <X />
        </Button>
      </div>

      <ModalBody>
        {/* A closed run reads as a record, details first. Otherwise what to buy is
          the point of the run, so it comes first and the details follow. */}
        <div className="mt-4 space-y-5">
          {closed ? detailsSection : linesSection}
          {closed ? linesSection : detailsSection}
        </div>

        {/* Money */}
        {run && (status === "ready" || closed) && (
          <div className="mt-5 border-t border-neutral-tint pt-4">
            <div className="mb-2 text-small font-semibold text-muted-ink">
              {t("groceries.pettyCash")}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-small text-muted-ink">{t("groceries.cashGiven2")}</div>
                <Input
                  value={cash}
                  onChange={(e) => setCash(e.target.value)}
                  inputMode="decimal"
                  placeholder={t("groceries.text")}
                  aria-label={t("groceries.cashGiven2")}
                  aria-invalid={cashN === "bad"}
                  className="mt-1 px-2 text-center tabular-nums"
                />
              </div>
              <div>
                <div className="text-small text-muted-ink">{t("groceries.spent")}</div>
                <div className="text-date-line font-bold tabular-nums text-foreground">
                  {fmtPeso(spent)}
                </div>
              </div>
              <div>
                <div className="text-small text-muted-ink">{t("groceries.changeBack")}</div>
                <Input
                  value={change}
                  onChange={(e) => setChange(e.target.value)}
                  inputMode="decimal"
                  placeholder={t("groceries.text")}
                  aria-label={t("groceries.changeReturned")}
                  className="mt-1 px-2 text-center tabular-nums"
                />
              </div>
            </div>
            {cashN !== "bad" && cashN !== null && cashN > 0 && (
              <div className="mt-3">
                <ProgressBar
                  value={spent}
                  max={cashN}
                  label={t("groceries.spent")}
                  tone="apricot"
                />
              </div>
            )}
            {/* The expected change is said in words, with a button to use it: as a
              placeholder it looked already typed in. Only once every cost is in,
              or it would be a wrong number to accept. */}
            {change.trim() === "" && expected !== null && unpriced === 0 && (
              <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-ink">
                <span>
                  {t("groceries.expectedBack")}{" "}
                  <span className="font-semibold tabular-nums text-foreground">
                    {fmtPeso(expected)}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setChange(String(expected))}
                >
                  {t("groceries.useAmount", { amount: fmtPeso(expected) })}
                </Button>
              </p>
            )}
            {/* A bought line with no cost counts as ₱0, so the gap may be that, not
              missing cash. Say which, rather than "not accounted for". */}
            {unpriced > 0 ? (
              <p className="mt-2 text-small font-semibold text-apricot-deep">
                {t("groceries.unpricedLines", { count: unpriced })}
              </p>
            ) : (
              recon.gap !== null && (
                <p
                  className={`mt-2 text-small font-semibold ${recon.gap === 0 ? "text-header-green" : "text-status-late-ink"}`}
                >
                  {recon.gap === 0
                    ? t("groceries.itBalances")
                    : recon.gap > 0
                      ? t("groceries.notAccountedFor", { amount: fmtPeso(recon.gap) })
                      : t("groceries.moreCameBack", { amount: fmtPeso(-recon.gap) })}
                </p>
              )
            )}
            {status === "ready" && unbought > 0 && (
              <p className="mt-1 text-small text-muted-ink">
                {t("groceries.unboughtBack", { count: unbought })}
              </p>
            )}
          </div>
        )}

        {/* Receipts */}
        {run && (status === "ready" || closed) && (
          <div className="mt-5">
            <div className="mb-2 text-small font-semibold text-muted-ink">
              {t("groceries.receipts")}
            </div>
            {closed ? (
              <ReceiptSlot receipts={closedReceipts ?? []} nameHint={run.title} />
            ) : (
              <ReceiptSlot runId={run.id} nameHint={run.title} />
            )}
          </div>
        )}
      </ModalBody>

      {error && (
        <p role="alert" className="mt-3 text-small font-semibold text-destructive">
          {error}
        </p>
      )}

      {/* Moving it along */}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-neutral-tint pt-4">
        {run && (status === "draft" || status === "pending") && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void step(
                "delete",
                () => ctx.deleteRun(run),
                currentT()("groceries.deletedBack"),
              ).then((ok) => ok && onClose())
            }
            className={quiet("mr-auto hover:text-destructive")}
          >
            {spin("delete")} {t("groceries.delete")}
          </button>
        )}
        {run && status === "ready" && !anyBought && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void step(
                "cancel",
                () => ctx.setRunStatus(run, "cancelled"),
                currentT()("groceries.runCancelled"),
              ).then((ok) => ok && onClose())
            }
            className={quiet("mr-auto hover:text-destructive")}
          >
            {spin("cancel")} {t("groceries.cancelRun")}
          </button>
        )}
        {ctx.runsAvailable && (items.length > 0 || picked.size > 0) && (
          <button type="button" disabled={busy !== null} onClick={saveAsRepeat} className={quiet()}>
            {spin("repeat") ?? <Repeat />} {t("groceries.saveAsRepeat")}
          </button>
        )}

        {!run && (
          <>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void save("draft")}
              className={btn()}
            >
              {spin("draft")} {t("groceries.saveDraft")}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void save("send", { send: true })}
              className={btn(true)}
            >
              {spin("send")} {t("groceries.sendToShop")}
            </button>
          </>
        )}
        {run && status === "draft" && (
          <>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void save("save")}
              className={btn()}
            >
              {spin("save")} {t("groceries.save")}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void save("send", { then: "ready" })}
              className={btn(true)}
            >
              {spin("send")} {t("groceries.sendToShop")}
            </button>
          </>
        )}
        {run && status === "pending" && (
          <>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void step(
                  "back",
                  () => ctx.setRunStatus(run, "draft"),
                  currentT()("groceries.sentBackDraft"),
                ).then((ok) => ok && onClose())
              }
              className={btn()}
            >
              {spin("back")} {t("groceries.sendBack")}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void save("approve", { then: "ready" })}
              className={btn(true)}
            >
              {spin("approve")} {t("groceries.approve")}
            </button>
          </>
        )}
        {run && status === "ready" && (
          <>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void save("save")}
              className={btn()}
            >
              {spin("save")} {t("groceries.save")}
            </button>
            <button type="button" disabled={busy !== null} onClick={closeRun} className={btn(true)}>
              {spin("close")} {t("groceries.closeRun")}
            </button>
          </>
        )}
        {run && closed && (
          <button type="button" disabled={busy !== null} onClick={fixFigures} className={btn(true)}>
            {spin("fix")} {t("groceries.saveFigures")}
          </button>
        )}
      </div>
    </Modal>
  );
}
