import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { LearnMore } from "@/components/shared/help-tip";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import type { Helper } from "@/features/people/people.types";
import { useT } from "@/lib/i18n/locale-context";

import { COPY_BUTTON, LEARN_MORE_TIGHT } from "../learn-more-tight";
import { getPayoutAccountFn, type PayoutAccount } from "../payout-account.actions";
import { maskAccountNumber } from "../money-members";
import type { PayoutChannelCode } from "../pay.types";

/** GCash brand blue for the wallet tile (hm-46): a brand colour, not an app token. */
const GCASH_BLUE = "#0A5BD3";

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
  // Brand tile: GCash blue as drawn (hm-46). Maya and an unconfirmed number from
  // the invite use the app's own green and a neutral tile: no brand colour is
  // invented for them.
  const tile =
    account?.source === "helper" && account.method === "PH_GCASH"
      ? { style: { backgroundColor: GCASH_BLUE }, className: "text-white" }
      : account?.source === "helper"
        ? { style: undefined, className: "bg-header-green text-white" }
        : { style: undefined, className: "bg-grey-chip text-muted-ink" };

  const title = t("pay.wallet.title", { name: helper.short });

  return (
    <Card aria-labelledby="helper-wallet-title" role="region" className="p-[18px]">
      <div className="text-[11px] font-bold uppercase leading-none tracking-wide text-muted-ink">
        {t("pay.money.payLabel")}
      </div>
      <CardTitle
        id="helper-wallet-title"
        className="mt-2 text-[15px] font-bold leading-[1.3] [overflow-wrap:anywhere]"
      >
        {title}
      </CardTitle>
      <LearnMore
        linkLabel={t("pay.money.learnMore")}
        className={LEARN_MORE_TIGHT}
        compact
        body={
          account?.source === "none"
            ? t("pay.wallet.helpNone")
            : t("pay.wallet.help", { name: helper.short })
        }
      />

      {failed ? (
        <AlertStrip tone="rose" className="mt-1">
          <span role="alert">{t("pay.wallet.loadFailed")}</span>
        </AlertStrip>
      ) : !account ? (
        <div className="mt-1 space-y-2" aria-busy="true" aria-label={t("pay.wallet.loading")}>
          <div className="h-4 w-24 animate-pulse rounded bg-grey-chip motion-reduce:animate-none" />
          <div className="h-6 w-44 animate-pulse rounded bg-grey-chip motion-reduce:animate-none" />
        </div>
      ) : account.source === "none" ? (
        <AlertStrip className="mt-1">{t("pay.wallet.none", { name: helper.short })}</AlertStrip>
      ) : (
        <div className="mt-[3px] space-y-2">
          {account.source === "invite" && (
            <AlertStrip>{t("pay.numberFromInvite", { name: helper.short })}</AlertStrip>
          )}
          <div className="flex items-center gap-3 rounded-[14px] bg-background px-[13px] py-[12.5px]">
            <span
              aria-hidden
              className={`grid size-10 shrink-0 select-none place-items-center rounded-[10px] text-card-title font-bold ${tile.className}`}
              style={tile.style}
            >
              {Array.from(wallet)[0]}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-bold leading-[18px] text-foreground">
                {account.source === "helper" ? wallet : t("pay.wallet.numberUnconfirmed")}
              </div>
              <div className="truncate text-[11.5px] leading-[18px] tabular-nums tracking-wide text-muted-ink">
                {maskAccountNumber(account.accountNumber)}
              </div>
              <div className="truncate text-[11.5px] leading-[18px] text-muted-ink">
                <span className="sr-only">{t("pay.nameOnAccount")} </span>
                {account.accountName}
              </div>
            </div>
            <Button
              variant="outline"
              onClick={() => void copy(account.accountNumber)}
              aria-label={t("pay.wallet.copyNumber")}
              className={`shrink-0 ${COPY_BUTTON}`}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copied ? t("pay.copied") : t("pay.copy")}
            </Button>
          </div>
          {account.source === "helper" && account.qrUrl && (
            <img
              src={account.qrUrl}
              alt={t("pay.walletQrAlt", { name: helper.short, wallet })}
              className="size-32 rounded-field border border-neutral-tint bg-white object-contain"
            />
          )}
        </div>
      )}
    </Card>
  );
}
