import test from "node:test"
import assert from "node:assert/strict"
import {
  PLANET_SLUGS,
  decodePackedAlpha,
  getPlanetTextureUrls,
  shouldStartDeferredLoad,
  stepOrbitProximity,
} from "../src/three/planetAssets.ts"

test("getPlanetTextureUrls maps all 6 planets with desktop/mobile tiers, clouds, masks, and moon styles", () => {
  assert.equal(PLANET_SLUGS.length, 6)
  const sugboDesk = getPlanetTextureUrls(0, false)
  assert.equal(sugboDesk.slug, "sugbo")
  assert.equal(sugboDesk.albedo, "/textures/planets/sugbo/albedo.webp")
  assert.equal(sugboDesk.normal, "/textures/planets/sugbo/normal.webp")
  assert.equal(sugboDesk.clouds, "/textures/planets/sugbo/clouds.webp")
  assert.equal(sugboDesk.hasAlbedoMask, true)
  assert.equal(sugboDesk.moonStyle, "rocky")

  const voltaDesk = getPlanetTextureUrls(1, false)
  assert.equal(voltaDesk.slug, "volta")
  assert.equal(voltaDesk.clouds, null)
  assert.equal(voltaDesk.hasAlbedoMask, false)
  assert.equal(voltaDesk.moonStyle, "rocky")

  const calendraMob = getPlanetTextureUrls(2, true)
  assert.equal(calendraMob.slug, "calendra")
  assert.equal(calendraMob.albedo, "/textures/planets/calendra/albedo-m.webp")
  assert.equal(calendraMob.normal, "/textures/planets/calendra/normal-m.webp")
  assert.equal(calendraMob.clouds, null)
  assert.equal(calendraMob.hasAlbedoMask, false)
  assert.equal(calendraMob.moonStyle, "icy")

  const ignisDesk = getPlanetTextureUrls(4, false)
  assert.equal(ignisDesk.slug, "ignis")
  assert.equal(ignisDesk.hasAlbedoMask, true)
  assert.equal(ignisDesk.clouds, null)
  assert.equal(ignisDesk.moonStyle, "rocky")

  const medicaMob = getPlanetTextureUrls(5, true)
  assert.equal(medicaMob.slug, "medica")
  assert.equal(medicaMob.clouds, "/textures/planets/medica/clouds-m.webp")
  assert.equal(medicaMob.hasAlbedoMask, true)
  assert.equal(medicaMob.moonStyle, "icy")

  // Out-of-range index wraps/clamps safely without throwing
  assert.equal(getPlanetTextureUrls(99, false).slug, "echo")
  assert.equal(getPlanetTextureUrls(-1, false).slug, "medica")
})

test("decodePackedAlpha inverts the 0.02..1.0 safe remap and clamps extremes", () => {
  assert.equal(decodePackedAlpha(0.02), 0)
  assert.equal(decodePackedAlpha(0.0), 0)
  assert.equal(decodePackedAlpha(1.0), 1)
  assert.equal(decodePackedAlpha(1.2), 1)
  assert.ok(Math.abs(decodePackedAlpha(0.51) - 0.5) < 1e-6)
})

test("shouldStartDeferredLoad blocks frame-0 warm-up fetches and fires once time advances", () => {
  assert.equal(shouldStartDeferredLoad(0.0, true, false), false)
  assert.equal(shouldStartDeferredLoad(0.04, true, false), false)
  assert.equal(shouldStartDeferredLoad(0.06, false, false), false)
  assert.equal(shouldStartDeferredLoad(0.06, true, true), false)
  assert.equal(shouldStartDeferredLoad(0.06, true, false), true)
})

test("stepOrbitProximity applies hysteresis so boundary jitter never re-triggers pulses", () => {
  const s1 = stepOrbitProximity(false, 12.0, 11.5, 15.0)
  assert.deepEqual(s1, { near: false, entered: false, exited: false })
  const s2 = stepOrbitProximity(false, 11.4, 11.5, 15.0)
  assert.deepEqual(s2, { near: true, entered: true, exited: false })
  const s3 = stepOrbitProximity(true, 13.0, 11.5, 15.0)
  assert.deepEqual(s3, { near: true, entered: false, exited: false })
  const s4 = stepOrbitProximity(true, 15.2, 11.5, 15.0)
  assert.deepEqual(s4, { near: false, entered: false, exited: true })
  // NaN / non-finite distances never trigger spurious enters
  const s5 = stepOrbitProximity(false, Number.NaN, 11.5, 15.0)
  assert.deepEqual(s5, { near: false, entered: false, exited: false })
})
