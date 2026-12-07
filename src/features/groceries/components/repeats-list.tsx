import { currentT } from "@/lib/i18n/current-t";
import { ChevronRight, Loader2, Plus, Repeat, Trash2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Field } from "@/components/shared/field";
import { EmptyState } from "@/components/shared/empty-state";
import { LearnMore } from "@/components/shared/help-tip";
import { Modal } from "@/components/shared/modal";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { parseAmount } from "@/features/pantry/pantry.utils";
import { HelperPicker } from "@/features/teams/components/helper-picker";

import { useGrocery } from "../grocery-context";
import { ActionsPortal } from "./actions-slot";
import { ROW_CARD, RowIcon } from "./market-run-row";
import type { GroceryTemplate, TemplateDraft, TemplateItem } from "../grocery.types";
import { WEEKDAYS, fmtPeso, fmtQty, isoDate, nextDue } from "../grocery.utils";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * Repeat runs ("Weekly palengke"): the usual name, day, team, people, cash
 * and items. Start makes a draft run from one (start_grocery_run), pulling
 * matching lines out of Needed instead of listing them twice.
 */
export function RepeatsList({
  onStarted,
  actionsSlot,
}: {
  onStarted: (runId: string) => void;
  /** Desktop: where "Add repeating item" goes (under the budget, left); the phone keeps it under the card. */
  actionsSlot?: HTMLElement | null;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const ctx = useGrocery();
  const { teams } = useAppStores();
  const [editing, setEditing] = useState<GroceryTemplate | "new" | null>(null);
  const [starting, setStarting] = useState<string | null>(null);

  const start = async (t: GroceryTemplate) => {
    setStarting(t.id);
    try {
      onStarted(await ctx.startTemplate(t.id, nextDue(t, new Date())?.date ?? isoDate(new Date())));
    } catch {
      // useGroceryList already said what went wrong.
    } finally {
      setStarting(null);
    }
  };

  const addRepeat = (
    <Button type="button" variant="outline" onClick={() => setEditing("new")}>
      <Plus aria-hidden /> {t("groceries.addRepeatingItem")}
    </Button>
  );

  return (
    <div className="space-y-3">
      <LearnMore
        linkLabel={t("groceries.learnMore")}
        body={richText(t("groceries.repeatsHelp"), {
          a: <strong>{t("groceries.repeatsHelpA")}</strong>,
          b: <strong>{t("groceries.repeatsHelpB")}</strong>,
        })}
      />
      {ctx.templates.length === 0 ? (
        desktop ? (
          <EmptyState
            icon={<Repeat />}
            heading={t("groceries.repeatsEmptyHeading")}
            body={<span className="block text-balance">{t("groceries.noRepeatsYetMakeOne")}</span>}
          />
        ) : (
          <p className="py-4 text-center text-body text-muted-ink">
            {t("groceries.noRepeatsYetMakeOne")}
          </p>
        )
      ) : (
        <div className={ROW_CARD}>
          {ctx.templates.map((item) => {
            const meta = [
              item.weekday === null
                ? t("groceries.noFixedDay")
                : t("groceries.everyWeekDay", { day: WEEKDAYS[item.weekday] }),
              item.teamId && teams.teamById.get(item.teamId)?.name,
              item.cashDefault !== null && `${fmtPeso(item.cashDefault)} cash`,
            ].filter(Boolean);
            return (
              <div key={item.id} className="flex items-center gap-3 py-3">
                <RowIcon tone="sage">
                  <Repeat />
                </RowIcon>
                <button
                  type="button"
                  onClick={() => setEditing(item)}
                  aria-label={t("groceries.editItem", { name: item.title })}
                  className="-my-1 flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-field py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:opacity-70 motion-reduce:active:opacity-100"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="break-words text-item font-bold text-foreground">
                      {item.title}
                    </span>
                    <span className="break-words text-small text-muted-ink">
                      {meta.join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-item font-bold tabular-nums text-muted-ink">
                    {t("groceries.itemCount", { count: item.items.length })}
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-faint" />
                </button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 shrink-0"
                  disabled={starting !== null}
                  onClick={() => void start(item)}
                >
                  {richText(t("groceries.start"), {
                    value: starting === item.id && <Loader2 className="animate-spin" />,
                  })}
                </Button>
              </div>
            );
          })}
        </div>
      )}
      <ActionsPortal
        slot={actionsSlot}
        fallback={<div className="flex justify-center">{addRepeat}</div>}
      >
        {addRepeat}
      </ActionsPortal>
      {editing && (
        <TemplateModal
          template={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

const FIELD =
  "flex h-11 w-full rounded-field border-[1.5px] border-neutral-tint bg-white px-3 text-item text-foreground focus-visible:border-header-green focus-visible:outline-none";

function TemplateModal({ template, onClose }: { template?: GroceryTemplate; onClose: () => void }) {
  const t = useT();
  const ctx = useGrocery();
  const { teams, activeHelpers } = useAppStores();
  const [draft, setDraft] = useState<TemplateDraft>(
    template
      ? {
          title: template.title,
          teamId: template.teamId,
          weekday: template.weekday,
          cashDefault: template.cashDefault,
          shopperIds: template.shopperIds,
          items: template.items,
        }
      : { title: "", teamId: null, weekday: 6, cashDefault: null, shopperIds: [], items: [] },
  );
  const [cash, setCash] = useState(
    template?.cashDefault != null ? String(template.cashDefault) : "",
  );
  const [line, setLine] = useState({ name: "", qty: "1", unit: "pcs" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);

  const set = <K extends keyof TemplateDraft>(key: K, value: TemplateDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const helperName = (id: string) =>
    activeHelpers.find((h) => h.id === id)?.name ?? currentT()("tasks.someone");
  // Someone who no longer works here stays listed only until this is saved.
  const shoppers = draft.shopperIds.filter((id) => activeHelpers.some((h) => h.id === id));

  const addLine = () => {
    const n = parseAmount(line.qty);
    if (!line.name.trim()) return setError(currentT()("groceries.typeWhatToBuy"));
    if (n === null || n === 0) return setError(currentT()("groceries.qtyAboveZero"));
    setError(null);
    set("items", [
      ...draft.items,
      { name: line.name.trim(), qty: n, unit: line.unit.trim() || "pcs", pantryItemId: null },
    ]);
    setLine({ name: "", qty: "1", unit: "pcs" });
  };

  const copyNeeded = () => {
    const have = new Set(draft.items.map((i) => i.name.toLowerCase()));
    const extra: TemplateItem[] = ctx.needed
      .filter((g) => !g.bought && !have.has(g.name.toLowerCase()))
      .map((g) => ({
        name: g.name,
        qty: g.qty,
        unit: g.unit,
        pantryItemId: g.pantryItemId ?? null,
      }));
    set("items", [...draft.items, ...extra]);
  };

  const save = async () => {
    if (!draft.title.trim()) return setError(currentT()("groceries.nameIt"));
    const c = cash.trim() === "" ? null : Number(cash.replace(/[,₱\s]/g, ""));
    if (c !== null && (!Number.isFinite(c) || c < 0)) {
      return setError(currentT()("groceries.usualCashAmount"));
    }
    setError(null);
    setBusy("save");
    try {
      await ctx.saveTemplate({ ...draft, shopperIds: shoppers, cashDefault: c }, template?.id);
      toast.success(t("groceries.repeatSaved"));
      onClose();
    } catch {
      // useGroceryList already said what went wrong.
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!template) return;
    setBusy("delete");
    try {
      await ctx.deleteTemplate(template.id);
      toast.success(t("groceries.repeatDeletedRunsMadeFrom"));
      onClose();
    } catch {
      // useGroceryList already said what went wrong.
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal onClose={onClose} size="lg">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 break-words text-card-title font-semibold text-foreground">
          {template ? template.title : t("groceries.newRepeat")}
        </h3>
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
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label={t("groceries.name")}>
            <Input
              value={draft.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder={t("groceries.eGWeeklyPalengke")}
              maxLength={60}
            />
          </Field>
        </div>
        <Field label={t("groceries.every")}>
          <select
            value={draft.weekday ?? ""}
            onChange={(e) => set("weekday", e.target.value === "" ? null : Number(e.target.value))}
            className={FIELD}
          >
            <option value="">{t("groceries.noFixedDay")}</option>
            {WEEKDAYS.map((d, i) => (
              <option key={d} value={i}>
                {d}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("groceries.usualCash")}>
          <Input
            value={cash}
            onChange={(e) => setCash(e.target.value)}
            inputMode="decimal"
            placeholder={t("groceries.none")}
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
        <div className="sm:col-span-2" role="group" aria-label={t("groceries.whoUsuallyGoes")}>
          <span className="mb-1.5 block text-small font-semibold text-muted-ink">
            {t("groceries.whoUsuallyGoes")}
          </span>
          {shoppers.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {shoppers.map((id) => (
                <Button
                  key={id}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    set(
                      "shopperIds",
                      shoppers.filter((x) => x !== id),
                    )
                  }
                  aria-label={t("groceries.takeOffRepeat", { name: helperName(id) })}
                >
                  {helperName(id)} <X className="text-muted-ink" />
                </Button>
              ))}
            </div>
          )}
          <HelperPicker
            helpers={activeHelpers.filter((h) => !shoppers.includes(h.id))}
            value=""
            onChange={(id) => id && set("shopperIds", [...shoppers, id])}
            ariaLabel={currentT()("groceries.addSomeoneRepeat")}
            before={[{ value: "", label: currentT()("groceries.addSomeoneEllipsis") }]}
          />
        </div>
      </div>

      <div className="mt-5">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-small font-semibold text-muted-ink">
            {richText(t("groceries.usualItems"), { length: draft.items.length })}
          </span>
          {ctx.needed.some((g) => !g.bought) && (
            <Button type="button" variant="ghost" size="sm" onClick={copyNeeded}>
              {t("groceries.copyWhatSInNeeded")}
            </Button>
          )}
        </div>
        <ul className="divide-y divide-neutral-tint">
          {draft.items.map((it, i) => (
            <li key={`${it.name}-${i}`} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1 truncate text-item text-foreground">{it.name}</span>
              <span className="shrink-0 text-small tabular-nums text-muted-ink">
                {fmtQty(it.qty, it.unit)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-mr-2 shrink-0 text-muted-ink"
                onClick={() =>
                  set(
                    "items",
                    draft.items.filter((_, j) => j !== i),
                  )
                }
                aria-label={t("groceries.removeItem", { name: it.name })}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="min-w-0 basis-full sm:basis-auto sm:flex-1">
            <span className="mb-1 block text-small font-semibold text-muted-ink">
              {t("groceries.addAnItem")}
            </span>
            <Input
              value={line.name}
              onChange={(e) => setLine((l) => ({ ...l, name: e.target.value }))}
              onKeyDown={(e) => e.key === "Enter" && addLine()}
              placeholder={t("groceries.eGItlog")}
            />
          </label>
          <label className="w-16">
            <span className="mb-1 block text-small font-semibold text-muted-ink">
              {t("groceries.qty")}
            </span>
            <Input
              value={line.qty}
              onChange={(e) => setLine((l) => ({ ...l, qty: e.target.value }))}
              inputMode="decimal"
              className="px-2 text-center tabular-nums"
            />
          </label>
          <label className="w-20">
            <span className="mb-1 block text-small font-semibold text-muted-ink">
              {t("groceries.unit")}
            </span>
            <Input
              value={line.unit}
              onChange={(e) => setLine((l) => ({ ...l, unit: e.target.value }))}
              className="px-2 text-center"
            />
          </label>
          <Button type="button" variant="outline" onClick={addLine}>
            <Plus /> {t("groceries.add")}
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-small font-semibold text-destructive">
          {error}
        </p>
      )}
      <div className="mt-5 flex items-center justify-end gap-2 border-t border-neutral-tint pt-4">
        {template && (
          <Button
            type="button"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => void remove()}
            className="mr-auto text-muted-ink hover:text-destructive"
          >
            {busy === "delete" ? <Loader2 className="animate-spin" /> : <Trash2 />}{" "}
            {t("groceries.delete")}
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onClose} disabled={busy !== null}>
          {t("groceries.cancel")}
        </Button>
        <Button type="button" onClick={() => void save()} disabled={busy !== null}>
          {busy === "save" && <Loader2 className="animate-spin" />} {t("groceries.save")}
        </Button>
      </div>
    </Modal>
  );
}
