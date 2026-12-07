import { PageColumns } from "@/components/shared/desktop-layout";
import { SkeletonListCard, SkeletonRegion } from "@/components/shared/skeletons";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Today before its first read (a cold load): the same blocks as the real
 * page (summary card over the band, the quick card, the view switch, a lane
 * per member), with the same classes and line heights, so the content
 * replaces it in place and nothing real moves. No spinner, no "Loading…"
 * text on screen (it is announced once, for screen readers).
 */
export function TodaySkeleton({ canEndDay = false }: { canEndDay?: boolean }) {
  return (
    <SkeletonRegion>
      {/* Desktop: summary and the day in the wide left column, the quick card in the 320px
          right one (it spans both rows, so it never changes the left rows' heights). */}
      <PageColumns className="gap-2.5 lg:grid-cols-1 lg:gap-[18px] xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-x-[22px] xl:gap-y-6">
        <Card
          aria-hidden
          className="px-[18px] py-[18px] shadow-raised xl:col-start-1 xl:row-start-1 lg:px-5 lg:shadow-soft"
        >
          <div className="flex items-center gap-2.5 min-[360px]:gap-[17px] lg:gap-5">
            <Skeleton className="size-[58px] shrink-0 rounded-full lg:size-[74px]" />
            <div className="min-w-0 flex-1">
              <p className="text-[14.5px] font-bold leading-[1.25] lg:text-[1.0625rem]">
                <SummaryLineBar className="w-40" />
              </p>
              <ul className="mt-1 text-[11.5px] leading-[19px] lg:flex lg:gap-x-4 lg:text-body lg:leading-[22px]">
                <li>
                  <SummaryLineBar className="w-20" />
                </li>
                <li>
                  <SummaryLineBar className="w-16" />
                </li>
              </ul>
            </div>
            {canEndDay && (
              <Skeleton className="h-[35px] w-[5.25rem] shrink-0 rounded-button lg:h-11 lg:w-[7.625rem]" />
            )}
          </div>
        </Card>
        <Card
          aria-hidden
          className="px-[18px] py-[18px] xl:col-start-2 xl:row-span-2 xl:row-start-1 lg:p-5"
        >
          <Skeleton className="h-11 w-full rounded-button" />
        </Card>
        <div className="flex min-w-0 flex-col gap-2.5 xl:col-start-1 xl:row-start-2 lg:gap-4">
          <Skeleton
            aria-hidden
            className="mt-[9px] h-[46px] w-full rounded-[13px] lg:mt-0 lg:h-10"
          />
          <DayListSkeleton lanes={2} />
        </div>
      </PageColumns>
    </SkeletonRegion>
  );
}

/** The day's lanes while another day is read: one card per member (as many as are known). */
export function DayListSkeleton({ lanes = 2 }: { lanes?: number }) {
  return (
    <div aria-hidden data-skeleton="" className="flex flex-col gap-2">
      {Array.from({ length: lanes }, (_, i) => (
        <SkeletonListCard key={i} rows={2} rowHeight={52} />
      ))}
    </div>
  );
}

/**
 * A bar standing in for one line of text, inside that line (so the line keeps
 * its own height). `label` is read to screen readers in its place.
 */
export function SummaryLineBar({ className, label }: { className?: string; label?: string }) {
  return (
    <>
      {/* A span (not the div primitive): it sits inside a <p>. Same tint and pulse. */}
      <span
        aria-hidden
        data-skeleton-bar=""
        className={cn(
          "inline-block h-[0.75em] animate-pulse rounded-[8px] bg-neutral-tint align-middle motion-reduce:animate-none",
          className,
        )}
      />
      {label && <span className="sr-only">{label}</span>}
    </>
  );
}
