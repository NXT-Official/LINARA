import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/lib/i18n/locale-context";

/**
 * What a screen shows until its first load has finished, in place of the
 * "nothing here yet" it would say about data it has not read. A quiet card
 * with three grey bars, announced as busy; the bars stop pulsing for people
 * who ask for less motion.
 */
export function LoadingCard({ rows = 3 }: { rows?: number }) {
  const t = useT();
  return (
    <Card role="status" aria-busy="true" aria-label={t("common.loadingScreen")}>
      <div className="flex flex-col gap-3">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className={i === 0 ? "h-4 w-32" : "h-3 w-full"} />
        ))}
      </div>
    </Card>
  );
}
