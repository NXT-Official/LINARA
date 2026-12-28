import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { CalendarClock } from "lucide-react";
import { useState } from "react";

import { useMounted } from "@/hooks/use-mounted";
import { formatClock, fromHouseholdClock, householdNow } from "@/lib/time";
import { useT } from "@/lib/i18n/locale-context";

export function SimClock({
  nowTs,
  offsetMs,
  onChange,
}: {
  nowTs: number;
  offsetMs: number | null;
  onChange: (v: number | null) => void;
}) {
  const t = useT();
  const mounted = useMounted();
  const [open, setOpen] = useState(false);
  const jumpTo = (opts: {
    dayOffset?: number;
    toSunday?: boolean;
    hour: number;
    minute?: number;
  }) => {
    // Jumps are to the household's clock ("Sunday 7 PM" in the house).
    const base = householdNow();
    if (opts.toSunday) {
      const dow = base.getDay();
      const add = (7 - dow) % 7 || 7; // next Sunday (never today)
      base.setDate(base.getDate() + add);
    } else if (opts.dayOffset) {
      base.setDate(base.getDate() + opts.dayOffset);
    }
    const target = fromHouseholdClock(
      base.getFullYear(),
      base.getMonth() + 1,
      base.getDate(),
      opts.hour,
      opts.minute ?? 0,
    );
    onChange(target.getTime() - Date.now());
    setOpen(false);
  };
  const isSim = offsetMs !== null;
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex shrink-0 items-center gap-1.5 min-h-11 rounded-button border px-2.5 py-1 text-small font-semibold shadow-soft transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 ${
          isSim
            ? "border-apricot bg-apricot-tint text-apricot-deep"
            : "border-neutral-tint bg-card text-muted-ink"
        }`}
        title={t("dashboard.simulateTheClockForDemo")}
      >
        <CalendarClock className="h-3.5 w-3.5" />
        <span className="whitespace-nowrap tabular-nums" suppressHydrationWarning>
          {mounted ? formatClock(nowTs) : "—"}
        </span>
        {isSim && <span className="rounded-full bg-apricot/30 px-1.5 py-0.5 text-chip">SIM</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-40 mt-2 w-56 rounded-card border border-neutral-tint bg-card p-2 shadow-lift">
          <div className="px-2 pb-1.5 pt-1 text-small font-semibold text-muted-ink">
            {t("dashboard.simulateTime")}
          </div>
          {[
            {
              label: t("dashboard.realTime"),
              desc: t("dashboard.nowLive"),
              action: () => {
                onChange(null);
                setOpen(false);
              },
            },
            {
              label: t("dashboard.afterShift700Pm"),
              desc: t("dashboard.offShiftAutoOff"),
              action: () => jumpTo({ hour: 19 }),
            },
            {
              label: t("dashboard.overnight1100Pm"),
              desc: t("dashboard.quietHoursHardOff"),
              action: () => jumpTo({ hour: 23 }),
            },
            ...(HR_SECTION_ENABLED
              ? [
                  {
                    label: t("dashboard.restDaySun10Am"),
                    desc: t("dashboard.offByDefaultAllDay"),
                    action: () => jumpTo({ toSunday: true, hour: 10 }),
                  },
                ]
              : []),
          ].map((opt) => (
            <button
              key={opt.label}
              onClick={opt.action}
              className="flex w-full flex-col items-start min-h-11 rounded-field px-2.5 py-2 text-left transition-colors duration-200 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green motion-reduce:transition-none"
            >
              <span className="text-item text-foreground">{opt.label}</span>
              <span className="text-small text-muted-ink">{opt.desc}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
