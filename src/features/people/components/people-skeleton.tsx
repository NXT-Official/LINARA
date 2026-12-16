import { Col, PageColumns } from "@/components/shared/desktop-layout";
import { SkeletonLabel, SkeletonListCard, SkeletonRegion } from "@/components/shared/skeletons";
import type { PeopleTab } from "../people-tabs";

/**
 * A People tab before its first read: the same blocks the tab will show (a
 * section label and its card of rows), in the same columns on desktop, so
 * the list replaces it in place. The plan and account cards below wait for
 * the list (people-page.tsx), so nothing is pushed down when it lands.
 */
export function PeopleSkeleton({ tab }: { tab: PeopleTab }) {
  if (tab === "stations") {
    return (
      <SkeletonRegion>
        <PageColumns>
          <Col span={7}>
            <div>
              <SkeletonLabel className="mb-1.5" />
              <SkeletonListCard title={false} rows={3} rowHeight={56} />
            </div>
          </Col>
          <Col span={5}>
            <SkeletonListCard rows={2} rowHeight={52} />
          </Col>
        </PageColumns>
      </SkeletonRegion>
    );
  }
  return (
    <SkeletonRegion className="flex flex-col gap-2 lg:gap-4">
      <div>
        <SkeletonLabel className="mb-1.5" />
        <SkeletonListCard title={false} rows={tab === "leave" ? 2 : 3} rowHeight={84} />
      </div>
    </SkeletonRegion>
  );
}
