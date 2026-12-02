import { useRef } from "react";

import { useArmed } from "@/lib/motion/use-armed";

import { clampFraction } from "./progress.utils";

export function ProgressBar({
  value,
  max,
  label,
  tone = "apricot",
}: {
  value: number;
  max: number;
  label: string;
  tone?: "apricot" | "green";
}) {
  const f = clampFraction(value, max);
  const validMax = Number.isFinite(max) && max > 0;
  // New values grow the fill (transform: scaleX); the first paint does not.
  const fillRef = useRef<HTMLDivElement>(null);
  useArmed(fillRef);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={validMax ? max : 0}
      aria-valuenow={validMax ? f * max : 0}
      className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-tint"
    >
      <div
        ref={fillRef}
        data-fill
        className={`h-full w-full origin-left rounded-full motion-reduce:transition-none ${
          tone === "green" ? "bg-header-green" : "bg-apricot"
        }`}
        style={{ transform: `scaleX(${f})` }}
      />
    </div>
  );
}
