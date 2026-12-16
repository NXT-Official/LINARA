// Hand-written types for spring-curve.mjs (used by src/lib/motion/motion-css.test.tsx).
export interface Spring {
  stiffness: number;
  damping: number;
  mass?: number;
  points: number;
}
export const SPRINGS: { snappy: Spring; standard: Spring; sheet: Spring };
export function springAt(t: number, spring: Spring): number;
export function settleMs(spring: Spring): number;
export function springPoints(spring: Spring): number[];
export function linearEasing(spring: Spring): string;
