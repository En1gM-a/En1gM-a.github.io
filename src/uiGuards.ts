/**
 * Pure UI/layout guards kept React-free so node:test can verify performance and
 * accessibility invariants directly without a DOM harness.
 */

/** True when an orbiting skill button sits directly behind the central core planet. */
export function isOrbitNodeOccluded(depth: number, x: number, halfWidth: number): boolean {
  if (halfWidth <= 0) return false
  return depth < 0.25 && Math.abs(x) < halfWidth * 0.22
}
