import { Info } from "lucide-react";

import { PAY_HR_ENABLED } from "@/lib/pay-hr";

import { computeStatutorySplit } from "../people.utils";
import { useT } from "@/lib/i18n/locale-context";

interface LegalContributionSplitCardProps {
  wagePHP: number;
}

export function LegalContributionSplitCard({ wagePHP }: LegalContributionSplitCardProps) {
  const t = useT();
  if (!PAY_HR_ENABLED) return null;
  const {
    isUnder5k,
    sssEmployer,
    sssEmployee,
    philhealthEmployer,
    philhealthEmployee,
    pagibigEmployer,
    pagibigEmployee,
    totalEmployer,
    totalEmployee,
  } = computeStatutorySplit(wagePHP);

  return (
    <div className="space-y-3 rounded-field bg-background p-3">
      <div className="flex items-center gap-1.5 text-item font-semibold text-foreground">
        <Info className="h-3.5 w-3.5 shrink-0 text-header-green" aria-hidden />
        {t("people.legalContributionSplitBatasKasambahay")}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-body">
          <thead>
            <tr className="border-b border-neutral-tint text-muted-ink">
              <th className="pb-1.5 font-normal">{t("people.contribution")}</th>
              <th className="pb-1.5 text-right font-normal">{t("people.employerShare")}</th>
              <th className="pb-1.5 text-right font-normal">{t("people.employeeShare")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-tint text-foreground">
            <tr>
              <td className="py-2 font-semibold">{t("people.sssPremium")}</td>
              <td className="py-2 text-right tabular-nums">₱{sssEmployer.toLocaleString()}</td>
              <td className="py-2 text-right tabular-nums">
                {isUnder5k ? (
                  <span className="font-semibold text-header-green">{t("people.00")}</span>
                ) : (
                  `₱${sssEmployee.toLocaleString()}`
                )}
              </td>
            </tr>
            <tr>
              <td className="py-2 font-semibold">{t("people.philhealth")}</td>
              <td className="py-2 text-right tabular-nums">
                ₱{philhealthEmployer.toLocaleString()}
              </td>
              <td className="py-2 text-right tabular-nums">
                {isUnder5k ? (
                  <span className="font-semibold text-header-green">{t("people.00")}</span>
                ) : (
                  `₱${philhealthEmployee.toLocaleString()}`
                )}
              </td>
            </tr>
            <tr>
              <td className="py-2 font-semibold">{t("people.pagIbigFund")}</td>
              <td className="py-2 text-right tabular-nums">₱{pagibigEmployer.toLocaleString()}</td>
              <td className="py-2 text-right tabular-nums">
                {isUnder5k ? (
                  <span className="font-semibold text-header-green">{t("people.00")}</span>
                ) : (
                  `₱${pagibigEmployee.toLocaleString()}`
                )}
              </td>
            </tr>
            <tr className="border-t border-neutral-tint font-semibold">
              <td className="pt-2 font-semibold text-header-green">
                {t("people.totalContribution")}
              </td>
              <td className="pt-2 text-right tabular-nums text-header-green">
                ₱{totalEmployer.toLocaleString()}
              </td>
              <td className="pt-2 text-right tabular-nums text-header-green">
                {isUnder5k ? (
                  <span className="font-semibold">{t("people.0")}</span>
                ) : (
                  `₱${totalEmployee.toLocaleString()}`
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <p className="text-small text-muted-ink">{t("people.perMonthAtThe2026")}</p>
      {isUnder5k && (
        <p className="text-small font-semibold text-header-green">
          {t("people.dahilAngBuwanangSweldoAy")}
        </p>
      )}
    </div>
  );
}
