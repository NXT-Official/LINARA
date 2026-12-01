import { weekdayName, WEEKDAYS, type Weekday } from "@/lib/time";

/** A native select or date control, drawn like `Input` (white, 1.5px border, 10px radius). */
export const FIELD_CLASS =
  "flex h-11 w-full min-w-0 rounded-field border-[1.5px] border-neutral-tint bg-white px-3 text-item font-normal text-foreground transition-[border-color] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none focus-visible:border-header-green focus-visible:outline-none aria-[invalid=true]:border-destructive disabled:cursor-not-allowed disabled:bg-background disabled:opacity-60";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";
const MOTION =
  "transition-colors duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none";

/**
 * "How often" choice used by the new task and new routine forms: a few
 * options side by side, and the weekday chips when the option is "specific days".
 */
export function RepeatPicker<K extends string>({
  options,
  value,
  onChange,
  weekdaysKey,
  days,
  onToggleDay,
}: {
  options: readonly { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
  /** The option that opens the weekday chips. */
  weekdaysKey: K;
  days: Weekday[];
  onToggleDay: (d: Weekday) => void;
}) {
  return (
    <>
      <div className="inline-flex w-full rounded-button bg-grey-chip p-1">
        {options.map((opt) => {
          const active = value === opt.key;
          return (
            <button
              type="button"
              key={opt.key}
              onClick={() => onChange(opt.key)}
              aria-pressed={active}
              className={`min-h-11 min-w-0 flex-1 rounded-field px-2 text-small font-semibold ${MOTION} ${FOCUS} ${
                active
                  ? "bg-header-green text-white"
                  : "text-muted-ink hover:bg-card hover:text-foreground"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {value === weekdaysKey && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {WEEKDAYS.map((d) => {
            const active = days.includes(d);
            return (
              <button
                type="button"
                key={d}
                onClick={() => onToggleDay(d)}
                aria-pressed={active}
                className={`min-h-11 rounded-full border-[1.5px] px-3.5 text-small font-semibold ${MOTION} ${FOCUS} ${
                  active
                    ? "border-header-green bg-header-green text-white"
                    : "border-neutral-tint bg-card text-foreground hover:bg-background"
                }`}
              >
                {weekdayName(d)}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
