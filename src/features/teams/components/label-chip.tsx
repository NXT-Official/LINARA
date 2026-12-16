import { labelToneClass } from "../teams.constants";
import type { Label } from "../teams.types";

/** A helper's label, as a status pill: it says something, it doesn't act. */
export function LabelChip({ label }: { label: Label }) {
  return (
    <span
      className={`inline-flex max-w-full shrink-0 items-center truncate rounded-full px-2.5 py-1 text-chip font-semibold ${labelToneClass[label.tone]}`}
    >
      {label.name}
    </span>
  );
}

/** A helper's labels in a row, capped so a long set doesn't wrap a lane. */
export function LabelChips({ labels, max = 3 }: { labels: Label[]; max?: number }) {
  if (labels.length === 0) return null;
  const shown = labels.slice(0, max);
  const more = labels.length - shown.length;
  return (
    <>
      {shown.map((l) => (
        <LabelChip key={l.id} label={l} />
      ))}
      {more > 0 && (
        <span
          className="rounded-full bg-grey-chip px-2.5 py-1 text-chip font-semibold text-muted-ink"
          title={labels
            .slice(max)
            .map((l) => l.name)
            .join(", ")}
        >
          +{more}
        </span>
      )}
    </>
  );
}
