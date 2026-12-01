import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Avatar } from "@/components/shared/avatar";
import { HelpTip } from "@/components/shared/help-tip";
import { ListRow } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import type { Helper } from "@/features/people/people.types";
import { useT } from "@/lib/i18n/locale-context";

import { getPayoutAccountFn, type PayoutAccount } from "../payout-account.actions";
import type { PayoutChannelCode } from "../pay.types";

const WALLET: Record<PayoutChannelCode, string> = { PH_GCASH: "GCash", PH_PAYMAYA: "Maya" };

/**
 * Where to send a helper's pay: the GCash or Maya account they saved in
 * their app. The household pays them directly; Linara moves no money and
 * keeps no payslips. Separate from the pay & HR switch (lib/pay-hr.ts), which
 * is about Linara's own staff.
 */
export function HelperWalletCard({ helper, token }: { helper: Helper; token: string | null }) {
  const t = useT();
  const [account, setAccount] = useState<PayoutAccount | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!token) return;
    let live = true;
    setAccount(null);
    setFailed(false);
    getPayoutAccountFn({ data: { token, helperId: helper.id } })
      .then((a) => live && setAccount(a))
      .catch((err) => {
        console.error("[HelperWalletCard] Failed to load the payout account:", err);
        if (live) setFailed(true);
      });
    // A reply for the helper picked before must not land on this one.
    return () => {
      live = false;
    };
  }, [token, helper.id]);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard refused: the number is on screen to type in.
    }
  };

  const wallet = account?.source === "helper" ? WALLET[account.method] : "GCash";

  const title = t("pay.wallet.title", { name: helper.short });

  return (
    <Card aria-labelledby="helper-wallet-title" role="region">
      <div className="flex items-center gap-1.5">
        <CardTitle id="helper-wallet-title">{title}</CardTitle>
        <HelpTip
          title={title}
          body={t("pay.wallet.lead")}
          label={t("dashboard.aboutScreen", { title })}
        />
      </div>

      {failed ? (
        <AlertStrip tone="rose" className="mt-2">
          <span role="alert">{t("pay.wallet.loadFailed")}</span>
        </AlertStrip>
      ) : !account ? (
        <div className="mt-2 space-y-2" aria-busy="true" aria-label={t("pay.wallet.loading")}>
          <div className="h-4 w-24 animate-pulse rounded bg-grey-chip motion-reduce:animate-none" />
          <div className="h-6 w-44 animate-pulse rounded bg-grey-chip motion-reduce:animate-none" />
        </div>
      ) : account.source === "none" ? (
        <p className="mt-2 rounded-field bg-grey-chip px-3 py-3 text-body text-foreground">
          {t("pay.wallet.none", { name: helper.short })}
        </p>
      ) : (
        <div className="mt-2">
          {account.source === "invite" && (
            <AlertStrip className="mb-2">
              {t("pay.numberFromInvite", { name: helper.short })}
            </AlertStrip>
          )}
          <ListRow
            leading={<Avatar initials={helper.initials} colorKey={helper.id} />}
            title={<span className="tabular-nums tracking-wide">{account.accountNumber}</span>}
            meta={
              <>
                <span>
                  {account.source === "helper"
                    ? t("pay.wallet.number", { wallet })
                    : t("pay.wallet.numberUnconfirmed")}
                </span>
                {" · "}
                <span>{t("pay.nameOnAccount")}</span> <span>{account.accountName}</span>
              </>
            }
            trailing={
              <Button
                variant="outline"
                onClick={() => void copy(account.accountNumber)}
                aria-label={t("pay.wallet.copyNumber")}
              >
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                {copied ? t("pay.copied") : t("pay.copy")}
              </Button>
            }
          />
          {account.source === "helper" && account.qrUrl && (
            <img
              src={account.qrUrl}
              alt={t("pay.walletQrAlt", { name: helper.short, wallet })}
              className="mt-2 size-32 rounded-field border border-neutral-tint bg-white object-contain"
            />
          )}
        </div>
      )}
    </Card>
  );
}
