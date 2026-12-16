import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The 20px round status mark behind a task or routine tick: a ring (grey by
 * default, `ringClassName` to tint it), anything inside it (`children`, the
 * in-progress dot), and the green done fill with a white tick on top.
 *
 * Motion (styles.css "Task status mark"): when `done` turns on, the fill
 * grows in and the tick draws itself (stroke-dashoffset on a path with
 * pathLength 1); turning it off reverses. Both are transitions, so a quick
 * tick and untick reverses from where it is, and nothing moves on first paint.
 * Decorative: the caller says the state in words.
 */
export function CheckMark({
  done,
  ringClassName,
  tickClassName = "size-[13px]",
  children,
}: {
  done: boolean;
  ringClassName?: string;
  tickClassName?: string;
  children?: ReactNode;
}) {
  return (
    <span aria-hidden="true" className="relative flex size-5 items-center justify-center">
      <span
        className={cn(
          "absolute inset-0 rounded-full border-2 border-ring-track bg-card",
          ringClassName,
        )}
      />
      {children}
      <span
        data-done={done ? "" : undefined}
        className="task-mark-fill absolute inset-0 flex items-center justify-center rounded-full bg-header-green text-white"
        style={{ opacity: done ? 1 : 0, transform: done ? "scale(1)" : "scale(0.6)" }}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={tickClassName}
        >
          <path
            className="task-mark-tick"
            pathLength={1}
            d="M20 6 9 17l-5-5"
            style={{ strokeDashoffset: done ? 0 : 1 }}
          />
        </svg>
      </span>
    </span>
  );
}
