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
        data-fill
        className={`h-full w-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${
          tone === "green" ? "bg-header-green" : "bg-apricot"
        }`}
        style={{ transform: `scaleX(${f})` }}
      />
    </div>
  );
}
