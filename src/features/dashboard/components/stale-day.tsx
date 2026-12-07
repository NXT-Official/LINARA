import { Loader2 } from "lucide-react";
import { useRef, useState } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatSimDate, parseISODate } from "@/lib/time";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * The board is more than two weeks behind: says so plainly, and moves it to
 * today in one tap. Unfinished tasks carry over as past due, as every day's do.
 */
export function StaleDayNotice({
  from,
  today,
  onMove,
}: {
  from: Date;
  today: string;
  onMove: () => Promise<boolean>;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);

  const move = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    const ok = await onMove().catch(() => false);
    inFlight.current = false;
    setBusy(false);
    if (!ok) setFailed(true);
  };

  return (
    <Card className="space-y-2 px-[18px] py-[18px]">
      <AlertStrip>
        <span className="font-semibold">
          {t("dashboard.thisBoardIsStillOn", {
            value: formatSimDate(from),
            value2: formatSimDate(parseISODate(today)),
          })}
        </span>{" "}
        {t("dashboard.moveItToTodayTo")}
      </AlertStrip>
      {failed ? (
        <AlertStrip tone="rose">
          <span role="alert" className="font-semibold">
            {t("dashboard.couldnTMoveTheBoard")}
          </span>
        </AlertStrip>
      ) : null}
      <Button type="button" onClick={move} disabled={busy} className="w-full">
        {richText(t("dashboard.moveToToday"), {
          value: busy ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : null,
        })}
      </Button>
    </Card>
  );
}
