import test from "node:test"
import assert from "node:assert/strict"
import { createFlightCurves, sampleCorridorFrames } from "../src/three/flightPath.ts"
import { CORRIDOR_LIMITS, generateCorridorLayout } from "../src/three/corridorLayout.ts"

test("desktop corridor strictly preserves clear center reading tunnel, clean Hero vista, and instance budgets", () => {
  const { flightCurve } = createFlightCurves()
  const frames = sampleCorridorFrames(flightCurve, 120)
  const layout = generateCorridorLayout(frames, false)

  assert.ok(layout.rocks.length >= 100 && layout.rocks.length <= CORRIDOR_LIMITS.maxDesktopRocks)
  assert.ok(layout.nebulae.length >= 14 && layout.nebulae.length <= CORRIDOR_LIMITS.maxDesktopNebulae)
  assert.equal(layout.spikeCount, CORRIDOR_LIMITS.maxDesktopSpikes)

  for (const r of layout.rocks) {
    assert.ok(Math.abs(r.lateral) >= CORRIDOR_LIMITS.minDesktopLateral, `rock at u=${r.u} intruded center lane: lateral=${r.lateral}`)
    // Keep Hero vista open & avoid bloated boulders
    assert.ok(r.u >= 0.1 && r.u <= 0.96, `rock at u=${r.u} too close to Hero overlook`)
    assert.ok(r.scale <= 0.8, `rock scale ${r.scale} too large`)
  }

  // Left-flank Orbital Relay Beacon near About -> Skills overlook
  assert.ok(layout.beaconU >= 0.44 && layout.beaconU <= 0.5)
  assert.ok(layout.beaconLateral <= -CORRIDOR_LIMITS.minDesktopLateral)

  // At least two ionized nebula curtains form the Skills -> Projects dive veil (u in 0.73..0.81)
  const gateClouds = layout.nebulae.filter((n) => n.u >= 0.73 && n.u <= 0.81)
  assert.ok(gateClouds.length >= 2)
})

test("mobile corridor respects strict GPU instance/nebula/spike caps", () => {
  const { flightCurve } = createFlightCurves()
  const frames = sampleCorridorFrames(flightCurve, 120)
  const layout = generateCorridorLayout(frames, true)
  assert.ok(layout.rocks.length <= CORRIDOR_LIMITS.maxMobileRocks)
  assert.ok(layout.nebulae.length <= CORRIDOR_LIMITS.maxMobileNebulae)
  assert.ok(layout.spikeCount <= CORRIDOR_LIMITS.maxMobileSpikes)
})
