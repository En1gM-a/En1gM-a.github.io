import test from "node:test"
import assert from "node:assert/strict"
import * as THREE from "three"
import { CRUISE_WAYPOINTS, SECTOR_PERIMETER_RADIUS, STAR_LANDMARKS, getLandmarkById } from "../src/three/starSystemLayout.ts"
import { createFlightPilot } from "../src/three/flightPilot.ts"

test("starts in Autopilot Cruise on enter(), ignores passive corner cursor, and switches to manual on flight input", () => {
  const pilot = createFlightPilot(STAR_LANDMARKS, CRUISE_WAYPOINTS, { mobile: false })
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 360)
  cam.position.set(1.1, 4.4, 17.6)
  cam.lookAt(8.4, -2.9, 0)
  pilot.enter(cam)

  assert.equal(pilot.getSubMode(), "cruise")

  // Simulate post-click mouse parked in top-right navbar corner with no drag or keys
  pilot.setInput({ lookX: 0.92, lookY: 0.9, activeSteering: false })
  const startPos = cam.position.clone()
  let lastSnap = pilot.update(cam, 0.016, 16 / 9)
  for (let i = 0; i < 45; i++) {
    lastSnap = pilot.update(cam, 0.016, 16 / 9)
  }

  assert.equal(lastSnap.subMode, "cruise")
  assert.ok(cam.position.distanceTo(startPos) > 0.5, "cruise should smoothly move forward along scenic arc")
  assert.ok(Number.isFinite(cam.position.x) && Number.isFinite(cam.position.y) && Number.isFinite(cam.position.z))

  // Any explicit flight input takes over manual control immediately
  pilot.setInput({ throttle: 1 })
  const manualSnap = pilot.update(cam, 0.016, 16 / 9)
  assert.equal(manualSnap.subMode, "manual")

  // Re-engaging Autopilot Cruise works cleanly
  pilot.setInput({ throttle: 0 })
  pilot.resumeCruise()
  assert.equal(pilot.getSubMode(), "cruise")
})

test("manual Hyperspace Boost accelerates speed, widens FOV within safe cap, drains capacitor, and recharges after release", () => {
  const pilot = createFlightPilot(STAR_LANDMARKS, CRUISE_WAYPOINTS, { mobile: false })
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 360)
  cam.position.set(0, 6, 20)
  cam.lookAt(0, 6, 0)
  pilot.enter(cam)

  pilot.setInput({ throttle: 1, boost: true })
  let sawBoosting = false
  let peakFov = 55
  let peakSpeed = 0
  let endSnap = pilot.update(cam, 0.016, 16 / 9)

  for (let i = 0; i < 220; i++) {
    endSnap = pilot.update(cam, 0.016, 16 / 9)
    if (endSnap.boosting) sawBoosting = true
    peakFov = Math.max(peakFov, cam.fov)
    peakSpeed = Math.max(peakSpeed, endSnap.speedUnits)
  }

  assert.ok(sawBoosting, "expected boost to activate")
  assert.ok(peakSpeed > 18, `expected boosted speed > 18 u/s, got ${peakSpeed}`)
  assert.ok(peakFov > 62 && peakFov <= 55 + 16.5, `expected FOV push within safe cap, got ${peakFov}`)
  assert.ok(endSnap.boostEnergy < 0.1, `expected capacitor to drain, got ${endSnap.boostEnergy}`)

  pilot.setInput({ throttle: 0, boost: false })
  for (let i = 0; i < 240; i++) {
    endSnap = pilot.update(cam, 0.016, 16 / 9)
  }
  assert.ok(endSnap.boostEnergy > 0.5, `expected capacitor to recharge > 0.5, got ${endSnap.boostEnergy}`)
})

test("manual pitch clamps to +-72 deg, roll auto-levels at rest, and sector perimeter steers ship back inward", () => {
  const pilot = createFlightPilot(STAR_LANDMARKS, CRUISE_WAYPOINTS, { mobile: false })
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 360)
  cam.position.set(0, 4, 20)
  cam.lookAt(0, 4, 0)
  pilot.enter(cam)

  // Hard upward pitch & manual roll
  pilot.setInput({ activeSteering: true, steerY: 1, roll: 1 })
  let snap = pilot.update(cam, 0.016, 16 / 9)
  for (let i = 0; i < 120; i++) {
    snap = pilot.update(cam, 0.016, 16 / 9)
  }
  assert.ok(Math.abs(snap.pitchDeg) <= 72.5, `pitch ${snap.pitchDeg} exceeded 72 deg clamp`)
  const rolledDeg = Math.abs(snap.rollDeg)
  assert.ok(rolledDeg > 8, `expected noticeable roll, got ${rolledDeg}`)

  // Release roll -> auto-levels gently back toward 0
  pilot.setInput({ activeSteering: false, steerY: 0, roll: 0 })
  for (let i = 0; i < 150; i++) {
    snap = pilot.update(cam, 0.016, 16 / 9)
  }
  assert.ok(Math.abs(snap.rollDeg) < rolledDeg * 0.25, `roll did not auto-level (${snap.rollDeg} vs ${rolledDeg})`)

  // Outside sector perimeter facing outward -> perimeterWarning active & pulled inward
  const outerCam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 360)
  outerCam.position.set(0, 0, SECTOR_PERIMETER_RADIUS + 8)
  outerCam.lookAt(0, 0, SECTOR_PERIMETER_RADIUS + 30)
  pilot.enter(outerCam)
  pilot.setInput({ throttle: 1 })
  let warnSeen = false
  for (let i = 0; i < 90; i++) {
    snap = pilot.update(outerCam, 0.016, 16 / 9)
    if (snap.perimeterWarning) warnSeen = true
  }
  assert.ok(warnSeen, "expected perimeterWarning beyond 78u")
  assert.ok(outerCam.position.length() < SECTOR_PERIMETER_RADIUS + 14, "ship drifted unchecked outside sector")
})

test("Quantum Warp to a planet transitions smoothly into Orbital Lock; warping to Black Hole settles in safe viewing orbit without capture", () => {
  const pilot = createFlightPilot(STAR_LANDMARKS, CRUISE_WAYPOINTS, { mobile: false })
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 360)
  cam.position.set(1.1, 4.4, 17.6)
  cam.lookAt(8.4, -2.9, 0)
  pilot.enter(cam)

  assert.equal(pilot.warpTo("planet-0"), true)
  assert.equal(pilot.getSubMode(), "warp")

  let snap = pilot.update(cam, 0.016, 16 / 9)
  for (let i = 0; i < 180; i++) {
    snap = pilot.update(cam, 0.016, 16 / 9)
  }
  const sugbo = getLandmarkById("planet-0")!
  const distSugbo = cam.position.distanceTo(new THREE.Vector3(...sugbo.pos))
  assert.equal(snap.subMode, "orbit")
  assert.equal(snap.lockedLandmarkId, "planet-0")
  assert.ok(Math.abs(distSugbo - Math.hypot(sugbo.orbitRadius, sugbo.orbitElevation)) < 2.0, `unexpected orbit dist ${distSugbo}`)

  // Warp to Black Hole -> safe viewing orbit at 18.5u outside 16u tidal zone, never auto-captured
  assert.equal(pilot.warpTo("blackhole"), true)
  for (let i = 0; i < 200; i++) {
    snap = pilot.update(cam, 0.016, 16 / 9)
    assert.equal(snap.blackHoleCaptured, false, "Black Hole warp must never prematurely capture the player")
  }
  assert.equal(snap.subMode, "orbit")
  assert.equal(snap.lockedLandmarkId, "blackhole")
  assert.equal(snap.blackHolePull, 0)
})

test("flying manually inside Black Hole tidal zone ramps pull and triggers capture inside 6.8u", () => {
  const pilot = createFlightPilot(STAR_LANDMARKS, CRUISE_WAYPOINTS, { mobile: false })
  const bh = getLandmarkById("blackhole")!
  const bhPos = new THREE.Vector3(...bh.pos)
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 360)
  cam.position.set(bh.pos[0] + 12.5, bh.pos[1], bh.pos[2])
  cam.lookAt(bhPos)
  pilot.enter(cam)

  pilot.setInput({ throttle: 1, boost: false })
  let maxPull = 0
  let captured = false
  for (let i = 0; i < 180; i++) {
    const snap = pilot.update(cam, 0.016, 16 / 9)
    maxPull = Math.max(maxPull, snap.blackHolePull)
    if (snap.blackHoleCaptured) {
      captured = true
      break
    }
  }

  assert.ok(maxPull > 0.2, `expected gravitational pull inside 16u, got ${maxPull}`)
  assert.equal(captured, true, "expected capture once flying inside 6.8u event horizon")
})

test("survives huge tab-switch dt spikes and NaN steering inputs without NaN camera state", () => {
  const pilot = createFlightPilot(STAR_LANDMARKS, CRUISE_WAYPOINTS, { mobile: false })
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 360)
  cam.position.set(10, 4, 20)
  cam.lookAt(0, 0, 0)
  pilot.enter(cam)

  pilot.setInput({
    activeSteering: true,
    steerX: Number.NaN,
    steerY: Number.POSITIVE_INFINITY,
    lookX: Number.NaN,
    lookY: Number.NaN,
    throttle: Number.NaN,
    strafe: Number.NaN,
    roll: Number.NaN,
    boost: true,
  })

  const snap = pilot.update(cam, 5.0, 16 / 9)
  assert.ok(Number.isFinite(cam.position.x) && Number.isFinite(cam.position.y) && Number.isFinite(cam.position.z))
  assert.ok(Number.isFinite(cam.quaternion.x) && Number.isFinite(cam.quaternion.w))
  assert.ok(Number.isFinite(snap.speedNorm) && Number.isFinite(snap.boostEnergy) && Number.isFinite(snap.headingDeg))
})

test("oriented Autopilot Cruise sweeps close to all 10 landmarks, faces each smoothly during flyby, varies speed, and never enters Black Hole tidal zone", () => {
  const pilot = createFlightPilot(STAR_LANDMARKS, CRUISE_WAYPOINTS, { mobile: false })
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 360)
  cam.position.set(14.5, 4.8, 19.8)
  cam.lookAt(19, 3.5, 16)
  pilot.enter(cam)

  const minDists = new Map<string, number>()
  const bestAlignment = new Map<string, number>()
  let minCruiseSpeed = Infinity
  let maxCruiseSpeed = 0
  let maxAngularJumpDeg = 0

  // Simulate ~130 seconds of full Grand Tour cruise (dt = 0.05s -> 2600 ticks, >3 full laps)
  const fwd = new THREE.Vector3()
  const toLm = new THREE.Vector3()
  const prevQuat = new THREE.Quaternion()
  for (let step = 0; step < 2600; step++) {
    prevQuat.copy(cam.quaternion)
    const snap = pilot.update(cam, 0.05, 16 / 9)
    assert.equal(snap.subMode, "cruise")
    assert.equal(snap.blackHoleCaptured, false, "Autopilot must never fall into the Black Hole")
    assert.equal(snap.blackHolePull, 0, "Autopilot must stay safely outside Black Hole tidal zone")
    if (step > 45) {
      minCruiseSpeed = Math.min(minCruiseSpeed, snap.speedUnits)
      maxCruiseSpeed = Math.max(maxCruiseSpeed, snap.speedUnits)
      const stepDeg = (prevQuat.angleTo(cam.quaternion) * 180) / Math.PI
      maxAngularJumpDeg = Math.max(maxAngularJumpDeg, stepDeg)
    }
    fwd.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize()
    for (const lm of STAR_LANDMARKS) {
      const center = new THREE.Vector3(...lm.pos)
      const d = cam.position.distanceTo(center)
      minDists.set(lm.id, Math.min(minDists.get(lm.id) ?? Infinity, d))
      const closeBand = lm.kind === "blackhole" ? 23 : lm.kind === "core" ? 20 : lm.orbitRadius * 1.45
      if (d <= closeBand) {
        toLm.subVectors(center, cam.position).normalize()
        bestAlignment.set(lm.id, Math.max(bestAlignment.get(lm.id) ?? -1, fwd.dot(toLm)))
      }
    }
  }

  for (const lm of STAR_LANDMARKS) {
    const align = bestAlignment.get(lm.id) ?? -1
    assert.ok(align > 0.85, `Autopilot failed to frame ${lm.id} centrally during close flyby (dot=${align.toFixed(2)})`)
  }
  assert.ok(minCruiseSpeed < 5.5 && maxCruiseSpeed > 8.5, `Expected variable flyby pacing (min=${minCruiseSpeed.toFixed(1)}, max=${maxCruiseSpeed.toFixed(1)})`)
  assert.ok(maxAngularJumpDeg < 10, `Expected smooth damped orientation without whip-pan (max jump ${maxAngularJumpDeg.toFixed(2)} deg/tick)`)
})

test("manual takeover mid-flyby preserves heading without pop, and resumeCruise() re-enters safely without crossing the Black Hole", () => {
  const pilot = createFlightPilot(STAR_LANDMARKS, CRUISE_WAYPOINTS, { mobile: false })
  const bh = getLandmarkById("blackhole")!
  const bhPos = new THREE.Vector3(...bh.pos)
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 360)
  // Start on the far side of the Black Hole so naive straight-line resumeCruise would slice straight through it!
  cam.position.set(bh.pos[0] + 17.5, bh.pos[1] + 2.0, bh.pos[2] + 6.0)
  cam.lookAt(bhPos)
  pilot.enter(cam)

  // Take over manually for 10 ticks, verify zero orientation pop on takeover tick
  pilot.setInput({ throttle: 1 })
  const beforeQuat = cam.quaternion.clone()
  const takeSnap = pilot.update(cam, 0.016, 16 / 9)
  assert.equal(takeSnap.subMode, "manual")
  const takeoverPopDeg = (beforeQuat.angleTo(cam.quaternion) * 180) / Math.PI
  assert.ok(takeoverPopDeg < 5, `Manual takeover popped camera by ${takeoverPopDeg.toFixed(2)} deg`)

  // Now resumeCruise() from behind and below the Black Hole (outside 16u tidal zone) -> must stay strictly outside tidalRadius!
  const lowerFarCam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 360)
  lowerFarCam.position.set(bh.pos[0] + 22.0, bh.pos[1] - 8.5, bh.pos[2] + 4.0)
  lowerFarCam.lookAt(bhPos)
  pilot.enter(lowerFarCam)
  pilot.setInput({ throttle: 0 })
  pilot.resumeCruise()
  let minBhDist = Infinity
  for (let i = 0; i < 180; i++) {
    const snap = pilot.update(lowerFarCam, 0.025, 16 / 9)
    assert.equal(snap.subMode, "cruise")
    assert.equal(snap.blackHoleCaptured, false)
    assert.equal(snap.blackHolePull, 0)
    minBhDist = Math.min(minBhDist, lowerFarCam.position.distanceTo(bhPos))
  }
  assert.ok(minBhDist >= (bh.tidalRadius ?? 16.0), `resumeCruise() entered Black Hole tidal zone (${minBhDist.toFixed(2)}u < ${bh.tidalRadius}u)`)
})
