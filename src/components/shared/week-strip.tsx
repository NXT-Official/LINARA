export type WeekDay = {
  key: string;
  weekday: string;
  day: number | string;
  isToday?: boolean;
  isRest?: boolean;
};

const TONE = {
  today: "bg-header-green text-white",
  rest: "bg-apricot-tint text-apricot-deep",
  plain: "bg-card text-foreground",
};
const OUTLINE = { on: "border-apricot", off: "border-transparent" };

export function WeekStrip({
  days,
  selectedKey,
  onSelect,
}: {
  days: WeekDay[];
  selectedKey?: string;
  onSelect?: (key: string) => void;
}) {
  return (
    <div className="grid grid-cols-7 gap-[6px]">
      {days.map((d) => {
        const selected = d.key === selectedKey;
        const tone = d.isToday ? TONE.today : d.isRest ? TONE.rest : TONE.plain;
        const outline = selected && !d.isToday ? OUTLINE.on : OUTLINE.off;
        const cls = `flex min-h-11 min-w-0 flex-col items-center justify-center rounded-[10px] border-[1.5px] px-0.5 py-1 ${tone} ${outline}`;
        const inner = (
          <>
            <span className="block w-full truncate text-center text-chip font-medium">
              {d.weekday}
            </span>
            <span className="block text-[14px] font-bold leading-tight">{d.day}</span>
          </>
        );
        if (!onSelect) {
          return (
            <div key={d.key} className={cls} aria-current={d.isToday ? "date" : undefined}>
              {inner}
            </div>
          );
        }
        return (
          <button
            key={d.key}
            type="button"
            onClick={() => onSelect(d.key)}
            aria-current={d.isToday ? "date" : undefined}
            aria-pressed={selected}
            className={`${cls} transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:-translate-y-px active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100`}
          >
            {inner}
          </button>
        );
      })}
    </div>
  );
}
