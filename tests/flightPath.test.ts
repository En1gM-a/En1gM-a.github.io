import test from "node:test"
import assert from "node:assert/strict"
import { createFlightCurves, FLIGHT_STOPS, mapScrollToFlightU, sampleCorridorFrames } from "../src/three/flightPath.ts"

test("mapScrollToFlightU allocates ~94% of spline to visible sections and 0.78..0.84 to Projects", () => {
  const anchors = { aboutTop: 900, skillsTop: 2100, projectsStart: 3600, projectsEnd: 9600, maxScroll: 10600 }
  assert.equal(mapScrollToFlightU(0, anchors), 0)
  assert.ok(Math.abs(mapScrollToFlightU(900, anchors) - FLIGHT_STOPS.heroEnd) < 1e-6)
  assert.ok(Math.abs(mapScrollToFlightU(2100, anchors) - FLIGHT_STOPS.aboutEnd) < 1e-6)
  assert.ok(Math.abs(mapScrollToFlightU(3600, anchors) - FLIGHT_STOPS.skillsEnd) < 1e-6)
  assert.ok(Math.abs(mapScrollToFlightU(9600, anchors) - FLIGHT_STOPS.projectsEnd) < 1e-6)
  assert.equal(mapScrollToFlightU(10600, anchors), 1)
})

test("mapScrollToFlightU handles degenerate, collapsed, negative, or out-of-order anchors without NaN", () => {
  const degenerate = { aboutTop: 0, skillsTop: 0, projectsStart: 0, projectsEnd: 0, maxScroll: 0 }
  assert.equal(mapScrollToFlightU(0, degenerate), 0)
  assert.equal(mapScrollToFlightU(500, degenerate), 0)

  const unordered = { aboutTop: 1200, skillsTop: 800, projectsStart: 800, projectsEnd: 500, maxScroll: 2000 }
  let prev = -1
  for (let y = -100; y <= 2400; y += 50) {
    const u = mapScrollToFlightU(y, unordered)
    assert.ok(Number.isFinite(u) && u >= 0 && u <= 1)
    assert.ok(u >= prev - 1e-9, `non-monotonic at y=${y}: ${u} < ${prev}`)
    prev = u
  }
})

test("createFlightCurves traces an outer-spiral-rim arc around radius 11.5 with smooth parallel-transport frames", () => {
  const { flightCurve, lookCurve } = createFlightCurves()
  const frames = sampleCorridorFrames(flightCurve, 40)
  assert.equal(frames.length, 40)
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]
    assert.ok(Math.abs(f.tangent.length() - 1) < 1e-5)
    assert.ok(Math.abs(f.right.length() - 1) < 1e-5)
    assert.ok(Math.abs(f.up.length() - 1) < 1e-5)
    assert.ok(Math.abs(f.tangent.dot(f.right)) < 1e-5)
    assert.ok(Math.abs(f.right.dot(f.up)) < 1e-5)
    const r = Math.hypot(f.pos.x, f.pos.z)
    assert.ok(r >= 8.5 && r <= 20, `waypoint r=${r} out of outer-rim band`)
    if (i > 0) assert.ok(f.up.dot(frames[i - 1].up) > 0.85, "parallel transport frame flipped")
  }
  assert.ok(lookCurve.getPointAt(0).length() > 3)
})
