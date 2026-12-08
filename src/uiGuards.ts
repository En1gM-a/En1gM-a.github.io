/**
 * Pure UI/layout guards kept React-free so node:test can verify performance and
 * accessibility invariants directly without a DOM harness.
 */

/** True when an orbiting skill button sits directly behind the central core planet. */
export function isOrbitNodeOccluded(depth: number, x: number, halfWidth: number): boolean {
  if (halfWidth <= 0) return false
  return depth < 0.25 && Math.abs(x) < halfWidth * 0.22
}

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * Opacity curve for a Projects voyage destination card.
 * Overlapping arrive/depart ramps avoid blank mid-scroll dead zones, and Stop 0
 * fades in smoothly as the sticky stage enters the viewport.
 */
export function destinationOpacity(d: number, entry: number, isFirst: boolean): number {
  const base = d < 0 ? smoothstep(-0.68, -0.1, d) : 1 - smoothstep(0.08, 0.62, d)
  return isFirst ? base * smoothstep(0.22, 0.72, entry) : base
}
