import test from "node:test"
import assert from "node:assert/strict"
import {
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
