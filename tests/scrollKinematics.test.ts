import test from "node:test"
import assert from "node:assert/strict"
import { createScrollKinematics, isTeleportJump, shapeScrollSpeed } from "../src/scrollKinematics.ts"

test("shapeScrollSpeed maps rest to 0, clamps at 1950 px/s, and uses 0.78 power curve", () => {
  assert.equal(shapeScrollSpeed(0), 0)
  assert.equal(shapeScrollSpeed(20), 0)
  assert.ok(shapeScrollSpeed(600) > 0.3 && shapeScrollSpeed(600) < 0.5)
  assert.equal(shapeScrollSpeed(5000), 1)
  assert.equal(shapeScrollSpeed(-5000), 1)
})

test("isTeleportJump detects jumps exceeding max(480, 0.82 * vh)", () => {
  assert.equal(isTeleportJump(400, 900), false)
  assert.equal(isTeleportJump(750, 900), true)
  assert.equal(isTeleportJump(-500, 500), true)
})

test("createScrollKinematics tracks signed velocity, smooth decay, and teleport suppression", () => {
  const k = createScrollKinematics()
  k.reset(0)
  k.feed(120, 0.05, 900)
  const s1 = k.sample(0.016)
  assert.ok(s1.speed > 0.7)
  assert.equal(s1.direction, 1)
  assert.ok(s1.velocityPxPerSec > 500)

  // Reverse direction
  k.feed(60, 0.05, 900)
  const sRev = k.sample(0.016)
  assert.equal(sRev.direction, -1)

  // Instant teleport zeroes speed/velocity and bumps teleportCount, absorbing follow-up jump
  k.notifyTeleport()
  const s2 = k.sample(0.016)
  assert.equal(s2.speed, 0)
  assert.equal(s2.velocityPxPerSec, 0)
  assert.equal(s2.teleportCount, 1)
  k.feed(3200, 0.016, 900)
  const s2b = k.sample(0.016)
  assert.equal(s2b.speed, 0)
  assert.equal(s2b.teleportCount, 1)

  // Large unannounced jump also triggers teleport guard
  k.feed(6200, 0.016, 900)
  const s3 = k.sample(0.016)
  assert.equal(s3.speed, 0)
  assert.equal(s3.teleportCount, 2)

  // Coast-down decay reaches 0 when idle
  k.feed(6320, 0.05, 900)
  let decayed = k.sample(0.016)
  for (let i = 0; i < 60; i++) decayed = k.sample(0.05)
  assert.equal(decayed.speed, 0)
  assert.equal(decayed.direction, 0)

  // Short WarpJump (500px < 0.82*900) preceded by a 0-delta frame must still be absorbed cleanly
  k.notifyTeleport()
  k.feed(6320, 0.016, 900) // 0-delta tick before scrollTo lands
  k.feed(6820, 0.016, 900) // 500px WarpJump arrival
  const sShort = k.sample(0.016)
  assert.equal(sShort.speed, 0)
  assert.equal(sShort.velocityPxPerSec, 0)
})
