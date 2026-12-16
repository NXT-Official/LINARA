// Spring easing curves for the motion tokens in src/styles.css.
//
// A damped spring (mass 1) released from 0 towards 1 with no starting
// velocity, sampled at evenly spaced moments from t = 0 until it has settled
// (stays within 0.1% of the target). The samples become a CSS `linear()`
// easing: evenly spaced points need no percentages. The CSS duration that
// uses a curve should be about its settle time (printed below).
//
//   node scripts/spring-curve.mjs        prints the three curves
//
// src/lib/motion/motion-css.test.tsx checks that styles.css holds exactly
// what this prints, so change both together.

/** The three springs. Damping ratio = damping / (2 * sqrt(stiffness * mass)). */
export const SPRINGS = {
  // Small controls (indicators, press release, toggles): critically damped,
  // fastest settle with no overshoot.
  snappy: { stiffness: 2025, damping: 90, points: 24 },
  // Content (dialogs, view swaps, the summary card): just under critical, a soft
  // landing with no visible overshoot (0.2%).
  standard: { stiffness: 550, damping: 42, points: 28 },
  // The phone bottom sheet: a few pixels of overshoot (about 1.5% of its travel).
  sheet: { stiffness: 415, damping: 33, points: 36 },
};

const SETTLE = 0.001;

/** Position at time t (seconds) of a unit spring released from 0 towards 1. */
export function springAt(t, { stiffness, damping, mass = 1 }) {
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const e = Math.exp(-zeta * w0 * t);
    return 1 - e * (Math.cos(wd * t) + ((zeta * w0) / wd) * Math.sin(wd * t));
  }
  if (zeta === 1) return 1 - (1 + w0 * t) * Math.exp(-w0 * t);
  // Overdamped.
  const r1 = -w0 * (zeta - Math.sqrt(zeta * zeta - 1));
  const r2 = -w0 * (zeta + Math.sqrt(zeta * zeta - 1));
  const c2 = r1 / (r2 - r1);
  const c1 = -1 - c2;
  return 1 + c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t);
}

/** Milliseconds until the spring stays within 0.1% of its target. */
export function settleMs(spring) {
  let last = 0;
  for (let ms = 0; ms <= 4000; ms++) {
    if (Math.abs(1 - springAt(ms / 1000, spring)) >= SETTLE) last = ms;
  }
  return last + 1;
}

/** The evenly spaced samples, rounded to 3 decimals; the last is exactly 1. */
export function springPoints(spring) {
  const total = settleMs(spring) / 1000;
  const n = spring.points;
  const out = [];
  for (let i = 0; i < n; i++) {
    const v = i === n - 1 ? 1 : springAt((i / (n - 1)) * total, spring);
    out.push(Math.round(v * 1000) / 1000);
  }
  return out;
}

/** The CSS `linear()` function for a spring. */
export function linearEasing(spring) {
  return `linear(${springPoints(spring).join(", ")})`;
}

const isMain =
  typeof process !== "undefined" &&
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());

if (isMain) {
  for (const [name, s] of Object.entries(SPRINGS)) {
    const zeta = s.damping / (2 * Math.sqrt(s.stiffness));
    const peak = Math.max(...springPoints(s));
    console.log(
      `/* ${name}: stiffness ${s.stiffness}, damping ${s.damping}, mass 1 (damping ratio ${zeta.toFixed(2)}); settles in ${settleMs(s)}ms; peak ${peak} */`,
    );
    console.log(linearEasing(s));
  }
}
