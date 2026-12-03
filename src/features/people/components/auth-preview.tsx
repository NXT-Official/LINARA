import { Check } from "lucide-react";
import { useEffect, useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { StatusChip } from "@/components/shared/status-chip";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { useT } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";

/** The beat between the card settling and the middle row finishing, in ms. */
export const PREVIEW_DONE_DELAY_MS = 1200;

const ease = "ease-[cubic-bezier(0.2,0.8,0.2,1)]";
/** Opacity and transform only, 300 ms; no transition at all for reduced motion. */
const enter = `transition-[opacity,transform] duration-300 ${ease} motion-reduce:transition-none`;
/** Chip swap: 200 ms, opacity (and the check's scale). */
const swap = `transition-[opacity,transform] duration-200 ${ease} motion-reduce:transition-none`;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

type Row = { task: string; member: string; status: "done" | "onit" | "todo" };

/**
 * A small picture of the Today page for the desktop brand panel: one card with
 * three task rows and a pantry line. Illustration only (sample content, no
 * figures): `aria-hidden`, nothing in it can take focus. It rises in once, then
 * the middle row's chip turns Done. Reduced motion shows the end state at once.
 * Rendered only at `lg`; the height gate is CSS so a short window hides it.
 */
export function AuthPreview() {
  const desktop = useIsDesktop();
  return desktop ? <AuthPreviewBody /> : null;
}

function AuthPreviewBody() {
  const t = useT();
  const [reduced] = useState(prefersReducedMotion);
  const [entered, setEntered] = useState(reduced);
  const [finished, setFinished] = useState(reduced);

  useEffect(() => {
    if (reduced) return;
    const raf = window.setTimeout(() => setEntered(true), 16);
    const done = window.setTimeout(() => setFinished(true), PREVIEW_DONE_DELAY_MS);
    return () => {
      window.clearTimeout(raf);
      window.clearTimeout(done);
    };
  }, [reduced]);

  const rows: Row[] = [
    { task: t("people.authPreviewTask1"), member: t("people.authPreviewMember1"), status: "done" },
    {
      task: t("people.authPreviewTask2"),
      member: t("people.authPreviewMember2"),
      status: finished ? "done" : "onit",
    },
    { task: t("people.authPreviewTask3"), member: t("people.authPreviewMember3"), status: "todo" },
  ];
  const chipLabel = (s: Row["status"]) =>
    s === "done"
      ? t("people.authPreviewDone")
      : s === "onit"
        ? t("people.authPreviewProgress")
        : t("people.authPreviewTodo");

  const rise = (index: number) => ({
    className: cn(enter, entered ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"),
    style: { transitionDelay: reduced ? undefined : `${index * 60}ms` },
  });

  return (
    <div
      aria-hidden
      data-testid="auth-preview"
      data-state={finished ? "done" : "enter"}
      className="pointer-events-none relative z-10 hidden w-full max-w-[26rem] select-none flex-col gap-3 lg:[@media(min-height:860px)]:flex"
    >
      <div
        style={rise(0).style}
        className={cn("rounded-card bg-white px-4 pb-2 pt-3.5 shadow-soft", rise(0).className)}
      >
        <p className="text-body font-bold text-foreground">{t("people.authPreviewDay")}</p>
        <ul className="mt-1.5 divide-y divide-neutral-tint">
          {rows.map((row, i) => (
            <li
              key={i}
              data-row={i}
              style={rise(i + 1).style}
              className={cn("flex items-center gap-3 py-2.5", rise(i + 1).className)}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-semibold text-foreground">
                  {row.task}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-small text-muted-ink">
                  <Avatar initials={row.member} single size="sm" />
                  <span className="truncate">{row.member}</span>
                </span>
              </span>
              {i === 1 ? (
                <span className="relative grid shrink-0 justify-items-end">
                  <span
                    className={cn(
                      "col-start-1 row-start-1",
                      swap,
                      finished ? "opacity-0" : "opacity-100",
                    )}
                  >
                    <StatusChip status="onit">{t("people.authPreviewProgress")}</StatusChip>
                  </span>
                  <span
                    data-testid="auth-preview-done-chip"
                    className={cn(
                      "col-start-1 row-start-1",
                      swap,
                      finished ? "opacity-100" : "opacity-0",
                    )}
                  >
                    <StatusChip status="done">
                      <Check
                        strokeWidth={3}
                        className={cn(
                          "mr-1 size-3 origin-left",
                          swap,
                          finished ? "scale-100 opacity-100" : "scale-50 opacity-0",
                        )}
                      />
                      {t("people.authPreviewDone")}
                    </StatusChip>
                  </span>
                </span>
              ) : (
                <StatusChip status={row.status}>{chipLabel(row.status)}</StatusChip>
              )}
            </li>
          ))}
        </ul>
      </div>
      <div
        style={rise(4).style}
        className={cn(
          "flex items-center justify-between gap-3 rounded-card bg-white/15 px-4 py-2.5 text-body text-white",
          rise(4).className,
        )}
      >
        <span className="min-w-0 truncate">{t("people.authPreviewPantry")}</span>
        <span className="shrink-0 rounded-full bg-white/20 px-2.5 py-1 text-chip font-semibold">
          {t("people.authPreviewAdd")}
        </span>
      </div>
    </div>
  );
}
