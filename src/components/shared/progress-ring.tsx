import { useRef, type ReactNode } from "react";

import { useArmed } from "@/lib/motion/use-armed";

import { clampFraction } from "./progress.utils";

export function ProgressRing({
  value,
  max,
  label,
  size = 56,
  labelClassName = "text-[12px]",
  children,
}: {
  value: number;
  max: number;
  label: string;
  size?: number;
  /** Text size of the centre label (Today draws 13.5px in a 58px ring). */
  labelClassName?: string;
  children?: ReactNode;
}) {
  const f = clampFraction(value, max);
  const validMax = Number.isFinite(max) && max > 0;
  const stroke = (size * 6) / 56;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  // New values sweep the arc (stroke-dashoffset); the first paint does not.
  const arcRef = useRef<SVGCircleElement>(null);
  useArmed(arcRef);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={validMax ? max : 0}
      aria-valuenow={validMax ? f * max : 0}
      className="relative inline-grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="absolute inset-0"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          className="stroke-neutral-tint"
        />
        <circle
          ref={arcRef}
          data-arc
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - f)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="stroke-header-green"
          style={{ opacity: f === 0 ? 0 : 1 }}
        />
      </svg>
      <span className={`relative font-bold text-foreground ${labelClassName}`}>{children}</span>
    </div>
  );
}
