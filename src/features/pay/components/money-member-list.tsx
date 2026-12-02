import { ChevronRight, Plus, Search, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Avatar } from "@/components/shared/avatar";
import { Col, PageColumns } from "@/components/shared/desktop-layout";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fmtHoursMinutes } from "@/features/ledger/ledger.utils";
import type { Helper } from "@/features/people/people.types";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { cn } from "@/lib/utils";

import type { MoneyOverview } from "../hooks/use-money-overview";
import { memberStatus, searchMembers } from "../money-members";

type Filter = "all" | "requests" | "accounts";

const ROW_FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";

/**
 * The Money list (hm-32, empty hm-34): what is waiting on the manager, a
 * search, and one row per member with their status and rest owed. Tapping a
 * row opens that member's money page.
 */
export function MoneyMemberList({
  members,
  overview,
  onOpen,
}: {
  members: Helper[];
  overview: MoneyOverview;
  onOpen: (helperId: string) => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const requestCount = members.reduce((sum, m) => sum + (overview.pending[m.id] ?? 0), 0);
  const noAccountCount = members.filter((m) => overview.noAccount.has(m.id)).length;

  const visible = useMemo(() => {
    const byFilter = members.filter((m) =>
      filter === "requests"
        ? (overview.pending[m.id] ?? 0) > 0
        : filter === "accounts"
          ? overview.noAccount.has(m.id)
          : true,
    );
    return searchMembers(byFilter, query);
  }, [members, overview, filter, query]);

  if (members.length === 0) {
    return (
      <div className="lg:mx-auto lg:w-full lg:max-w-[40rem]">
        <EmptyState
          icon={<Wallet />}
          heading={richText(t("pay.money.emptyHeading"), {
            word: <span className="text-accent-word">{t("pay.money.emptyAccent")}</span>,
          })}
          body={t("pay.money.emptyBody")}
          action={
            <Button asChild>
              <Link to="/manager/people">
                <Plus aria-hidden />
                {t("dashboard.inviteAHelper")}
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  const showWaiting = requestCount > 0 || noAccountCount > 0;
  const actionClass = cn(
    "-my-1 -mr-1 inline-flex min-h-11 shrink-0 items-center rounded-button px-1 text-item font-bold text-apricot-deep",
    "transition-opacity duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:opacity-75 active:opacity-60 motion-reduce:transition-none",
    ROW_FOCUS,
  );

  return (
    <>
      {overview.failed && (
        <AlertStrip tone="rose">
          <span role="alert">{t("pay.money.overviewFailed")}</span>
        </AlertStrip>
      )}

      <PageColumns>
        <Col span={5}>
          {showWaiting && (
            <section
              aria-labelledby="money-waiting"
              className="rounded-card bg-apricot-tint px-3 py-3"
            >
              <h2
                id="money-waiting"
                className="text-small font-bold uppercase tracking-wide text-apricot-deep"
              >
                {t("pay.money.waitingOnYou")}
              </h2>
              <ul className="mt-1 divide-y divide-apricot/25">
                {requestCount > 0 && (
                  <li className="flex items-center justify-between gap-3">
                    <span className="min-w-0 text-item font-normal text-foreground">
                      {t("pay.money.requestsWaiting", { count: requestCount })}
                    </span>
                    <button
                      type="button"
                      className={actionClass}
                      onClick={() => setFilter("requests")}
                    >
                      {t("pay.money.review")}
                    </button>
                  </li>
                )}
                {noAccountCount > 0 && (
                  <li className="flex items-center justify-between gap-3">
                    <span className="min-w-0 text-item font-normal text-foreground">
                      {t("pay.money.needAccount", { count: noAccountCount })}
                    </span>
                    <button
                      type="button"
                      className={actionClass}
                      onClick={() => setFilter("accounts")}
                    >
                      {t("pay.money.seeWho")}
                    </button>
                  </li>
                )}
              </ul>
            </section>
          )}

          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint"
            />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("pay.money.searchMembers")}
              aria-label={t("pay.money.searchMembers")}
              autoComplete="off"
              className="h-9 rounded-card pl-9"
            />
          </div>

          {filter !== "all" && (
            <div className="flex items-center justify-between gap-3 px-1">
              <span className="min-w-0 text-small text-muted-ink">
                {filter === "requests"
                  ? t("pay.money.filteringRequests")
                  : t("pay.money.filteringAccounts")}
              </span>
              <button
                type="button"
                onClick={() => setFilter("all")}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center rounded-button px-1 text-small font-bold text-header-green",
                  ROW_FOCUS,
                )}
              >
                {t("pay.money.showAll")}
              </button>
            </div>
          )}
        </Col>
        <Col span={7}>
          <div className="flex items-center justify-between gap-3 px-1">
            <span className="text-small font-bold uppercase tracking-wide text-muted-ink">
              {t("pay.money.membersCount", { count: visible.length })}
            </span>
            <span className="text-small text-muted-ink">{t("pay.money.restOwedColumn")}</span>
          </div>

          {visible.length === 0 ? (
            <Card>
              <p className="py-2 text-center text-body text-muted-ink [overflow-wrap:anywhere]">
                {query.trim()
                  ? t("pay.money.noMatch", { query: query.trim() })
                  : t("pay.money.nothingToShow")}
              </p>
            </Card>
          ) : (
            <Card className="overflow-hidden p-0">
              <ul className="divide-y divide-neutral-tint">
                {visible.map((m) => {
                  const pending = overview.pending[m.id] ?? 0;
                  const status = memberStatus(pending, overview.noAccount.has(m.id));
                  const balance = overview.balances?.[m.id];
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => onOpen(m.id)}
                        className={cn(
                          "flex min-h-11 w-full items-center gap-3 px-[14.5px] py-[14px] text-left",
                          "transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-background active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100",
                          ROW_FOCUS,
                        )}
                      >
                        <Avatar single initials={m.initials} colorKey={m.id} size="row" />
                        <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                          <span className="max-w-full truncate text-[13.5px] font-bold text-foreground">
                            {m.short}
                            <span className="ml-1.5 font-normal text-muted-ink">{m.station}</span>
                          </span>
                          {status === "request" ? (
                            <span className="rounded-full bg-apricot-tint px-2.5 py-0.5 text-chip font-semibold text-apricot-deep">
                              {t("pay.money.requestsWaiting", { count: pending })}
                            </span>
                          ) : status === "noAccount" ? (
                            <span className="rounded-full bg-rose-chip px-2.5 py-0.5 text-chip font-semibold text-rose-ink">
                              {t("pay.money.noAccountPill")}
                            </span>
                          ) : (
                            <span className="text-small text-muted-ink">
                              {t("pay.money.allSet")}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-[13.5px] font-bold tabular-nums text-foreground">
                          {balance === undefined ? "…" : fmtHoursMinutes(balance)}
                        </span>
                        <ChevronRight aria-hidden className="size-4 shrink-0 text-faint" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </Col>
      </PageColumns>
    </>
  );
}
