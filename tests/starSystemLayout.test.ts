import test from "node:test"
import assert from "node:assert/strict"
import * as THREE from "three"
import {
  CRUISE_TOUR_STOPS,
  CRUISE_WAYPOINTS,
  PILOT_RELAY_POS,
  SECTOR_PERIMETER_RADIUS,
  STAR_LANDMARKS,
  getLandmarkByHotkey,
  getLandmarkById,
} from "../src/three/starSystemLayout.ts"

test("star system defines 10 well-separated landmarks with valid orbits and unique hotkeys 1-9 and 0", () => {
  assert.equal(STAR_LANDMARKS.length, 10)
  const hotkeys = new Set(STAR_LANDMARKS.map((l) => l.hotkey))
  assert.equal(hotkeys.size, 10)
  for (const k of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]) {
    assert.ok(getLandmarkByHotkey(k), `missing hotkey ${k}`)
  }

  for (let i = 0; i < STAR_LANDMARKS.length; i++) {
    const a = STAR_LANDMARKS[i]
    assert.ok(a.orbitRadius > a.radius + 1.5, `${a.id} orbitRadius must safely clear surface radius`)
    assert.ok(a.lockRange > a.orbitRadius, `${a.id} lockRange must exceed orbitRadius`)
    const distOrigin = Math.hypot(...a.pos)
    assert.ok(distOrigin < SECTOR_PERIMETER_RADIUS - 12, `${a.id} too close to sector perimeter`)
    if (a.kind !== "core") {
      assert.ok(distOrigin >= 22, `${a.id} must clear the 11.5u spiral galaxy disc`)
    }
    for (let j = i + 1; j < STAR_LANDMARKS.length; j++) {
      const b = STAR_LANDMARKS[j]
      const d = Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2])
      assert.ok(d >= 12, `landmarks ${a.id} and ${b.id} overlap (${d.toFixed(2)}u)`)
    }
  }

  const planets = STAR_LANDMARKS.filter((l) => l.kind === "planet")
  assert.equal(planets.length, 6)
  assert.deepEqual(
    planets.map((p) => p.projectIndex),
    [0, 1, 2, 3, 4, 5],
  )

  const relay = getLandmarkById("relay")
  assert.deepEqual(relay?.pos, PILOT_RELAY_POS)

  const bh = getLandmarkById("blackhole")
  assert.ok(bh && bh.tidalRadius && bh.captureRadius)
  assert.ok(bh.orbitRadius > bh.tidalRadius, "Black Hole viewing orbit must stay outside tidal pull zone")
  assert.ok(bh.tidalRadius > bh.captureRadius, "Tidal pull zone must start outside capture radius")

  assert.ok(CRUISE_WAYPOINTS.length >= 6)
})

test("CRUISE_WAYPOINTS forms an oriented close-flyby Grand Tour passing near all 10 landmarks with strict Black Hole & surface clearance", () => {
  const curve = new THREE.CatmullRomCurve3(
    CRUISE_WAYPOINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    true,
    "centripetal",
  )
  const samples = 400
  const pts = Array.from({ length: samples }, (_, i) => curve.getPointAt(i / samples))

  for (const pt of pts) {
    assert.ok(pt.length() < SECTOR_PERIMETER_RADIUS - 10, `cruise point too close to sector perimeter (${pt.length().toFixed(2)}u)`)
  }

  for (const lm of STAR_LANDMARKS) {
    const center = new THREE.Vector3(...lm.pos)
    let minD = Infinity
    for (const pt of pts) minD = Math.min(minD, pt.distanceTo(center))

    // Must actually swoop close enough to admire every single element up close
    const maxFlybyDist = lm.kind === "blackhole" ? 21.5 : lm.kind === "core" ? 18.5 : lm.orbitRadius * 1.25
    assert.ok(minD <= maxFlybyDist, `${lm.id} flyby too far (${minD.toFixed(2)}u > ${maxFlybyDist.toFixed(2)}u)`)

    // Must safely clear every surface, planetary ring, and the Black Hole tidal capture zone
    const minSafeDist =
      lm.kind === "blackhole"
        ? (lm.tidalRadius ?? 16) + 0.8
        : lm.kind === "core"
          ? 12.0
          : lm.radius * 2.15
    assert.ok(minD >= minSafeDist, `${lm.id} flyby dangerously close (${minD.toFixed(2)}u < ${minSafeDist.toFixed(2)}u)`)
  }

  assert.equal(CRUISE_TOUR_STOPS.length, 10)
  const stopIds = new Set(CRUISE_TOUR_STOPS.map((s) => s.landmarkId))
  for (const lm of STAR_LANDMARKS) {
    assert.ok(stopIds.has(lm.id), `missing CRUISE_TOUR_STOPS entry for ${lm.id}`)
  }
})
