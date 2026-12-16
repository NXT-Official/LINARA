import { useRef, type ReactNode } from "react";

import { useListMotion } from "@/lib/motion/use-list-motion";

/**
 * A plain `div` around a list's rows that animates rows arriving and leaving
 * (lib/motion/use-list-motion): the new row fades in, a removed row fades out
 * where it was and the rows after it close the gap with a transform.
 */
export function MotionList({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useListMotion(ref);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
