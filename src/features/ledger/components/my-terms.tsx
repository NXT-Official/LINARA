import { currentT } from "@/lib/i18n/current-t";
import { useState } from "react";

import { ReviewRow } from "@/components/shared/detail-row";
import type { Helper, Invite } from "@/features/people/people.types";
import { LegalContributionSplitCard } from "@/features/people/components/legal-contribution-split-card";
import { useT } from "@/lib/i18n/locale-context";
import { shownTime, weekdayFullName } from "@/lib/time";

export function MyTerms({ helper, invite }: { helper: Helper; invite: Invite | null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const employment = invite?.employment
    ? invite.employment === "live-in"
      ? currentT()("ledger.liveIn")
      : currentT()("ledger.liveOut")
    : "—";
  const role = invite?.station ?? helper.station;
  const shift = invite?.shift ?? helper.shift;
  const restDay = invite?.restDay ?? helper.restDay;
  const wage = invite?.wagePHP
    ? currentT()("ledger.wagePerMonth", { amount: invite.wagePHP.toLocaleString() })
    : currentT()("ledger.notOnFile");
  return (
    <section className="rounded-card bg-card p-3 shadow-soft">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full cursor-pointer items-start justify-between gap-3 rounded-field text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
        aria-expanded={open}
      >
        <div className="min-w-0">
          <div className="text-small font-semibold text-muted-ink">
            {t("ledger.onFileWithThisHousehold")}
          </div>
          <div className="mt-1 text-card-title text-foreground">
            {t("ledger.yourTermsAsTheEmployer")}
          </div>
          <p className="mt-0.5 text-small text-muted-ink">
            {open ? t("ledger.readOnlyTapToHide") : t("ledger.readOnlyTapToReview")}
          </p>
        </div>
        <span className="mt-1 shrink-0 rounded-full bg-grey-chip px-2.5 py-1 text-chip text-muted-ink">
          {open ? t("ledger.hide") : t("ledger.review")}
        </span>
      </button>
      {open && (
        <div className="mt-3 space-y-4 border-t border-neutral-tint pt-3 text-body">
          <div className="space-y-2">
            <ReviewRow label={t("ledger.pangalan")} value={invite?.name ?? helper.name} />
            <ReviewRow label={t("ledger.roleStation")} value={role} />
            <ReviewRow label={t("ledger.employment")} value={employment} />
            <ReviewRow label={t("ledger.shift")} value={shownTime(shift)} />
            <ReviewRow label={t("ledger.restDay")} value={weekdayFullName(restDay)} />
            <ReviewRow label={t("ledger.monthlyWage")} value={wage} />
            {invite?.phone && <ReviewRow label={t("ledger.contactOnFile")} value={invite.phone} />}
          </div>

          <LegalContributionSplitCard wagePHP={invite?.wagePHP ?? 16000} />

          <p className="pt-2 text-small text-muted-ink">{t("ledger.mayMaliSabihinMoSa")}</p>
        </div>
      )}
    </section>
  );
}
