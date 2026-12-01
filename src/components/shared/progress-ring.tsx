import type { ReactNode } from "react";

import { clampFraction } from "./progress.utils";

export function ProgressRing({
  value,
  max,
  label,
  size = 56,
  children,
}: {
  value: number;
  max: number;
  label: string;
  size?: number;
  children?: ReactNode;
}) {
  const f = clampFraction(value, max);
  const validMax = Number.isFinite(max) && max > 0;
  const stroke = (size * 6) / 56;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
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
      <span className="relative text-[12px] font-bold text-foreground">{children}</span>
    </div>
  );
}
