// Two label/value row shapes used across the pay record and invite review screens.

export function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 text-body">
      <span className="min-w-0 text-muted-ink">{label}</span>
      <span
        className={`text-right font-semibold [overflow-wrap:anywhere] ${muted ? "text-muted-ink" : "text-foreground"}`}
      >
        {value}
      </span>
    </div>
  );
}

export function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-small font-semibold text-muted-ink">{label}</span>
      <span className="min-w-0 text-right text-body font-semibold text-foreground [overflow-wrap:anywhere]">
        {value}
      </span>
    </div>
  );
}
