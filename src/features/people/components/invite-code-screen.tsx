import type { Invite } from "../people.types";

import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

import { InviteCodeBlock, SheetHeader } from "./people-ui";

export function InviteCodeScreen({ invite, onClose }: { invite: Invite; onClose: () => void }) {
  const t = useT();
  return (
    <Modal onClose={onClose}>
      <SheetHeader
        title={richText(t("people.shareThisCodeWith"), { name: invite.name })}
        intro={t("people.inviteCreated")}
        onClose={onClose}
      />

      <InviteCodeBlock code={invite.code} />

      <div className="mt-4 space-y-1 rounded-field bg-background p-3 text-body text-muted-ink">
        <div>
          <span className="font-semibold text-foreground">{invite.station}</span> ·{" "}
          {invite.employment === "live-in" ? t("people.liveIn") : t("people.liveOut")}
        </div>
        <div>{richText(t("people.shift"), { shift: invite.shift })}</div>
        <div>{richText(t("people.restDay2"), { restDay: invite.restDay })}</div>
        <div className="tabular-nums">
          {richText(t("people.wageMonth"), { value: invite.wagePHP.toLocaleString() })}
        </div>
        {invite.phone && <div>{richText(t("people.contact"), { phone: invite.phone })}</div>}
      </div>

      <p className="mt-4 text-body text-muted-ink">
        {richText(t("people.theyLlSetUpAnd"), {
          span: <span className="font-semibold text-foreground">{t("people.invitedPending")}</span>,
        })}
      </p>

      <div className="mt-5">
        <Button type="button" onClick={onClose} className="w-full">
          {t("people.done")}
        </Button>
      </div>
    </Modal>
  );
}
