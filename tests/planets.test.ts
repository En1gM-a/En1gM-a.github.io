import test from "node:test"
import assert from "node:assert/strict"
import {
  PLANET_SLUGS,
  claimFrameUploadSlot,
  decodePackedAlpha,
  getPlanetTextureUrls,
  shouldPreferImageBitmap,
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

  // Out-of-range and non-finite indices resolve safely without throwing
  assert.equal(getPlanetTextureUrls(99, false).slug, "echo")
  assert.equal(getPlanetTextureUrls(-1, false).slug, "medica")
  assert.equal(getPlanetTextureUrls(Number.NaN, false).slug, "sugbo")
  assert.equal(getPlanetTextureUrls(Number.POSITIVE_INFINITY, false).slug, "sugbo")
})

test("decodePackedAlpha inverts the Safari-safe 0.50..1.0 remap and clamps extremes", () => {
  assert.equal(decodePackedAlpha(0.5), 0)
  assert.equal(decodePackedAlpha(0.0), 0)
  assert.equal(decodePackedAlpha(1.0), 1)
  assert.equal(decodePackedAlpha(1.2), 1)
  assert.ok(Math.abs(decodePackedAlpha(0.75) - 0.5) < 1e-6)
})

test("shouldStartDeferredLoad blocks frame-0 warm-up fetches and fires once time advances", () => {
  assert.equal(shouldStartDeferredLoad(0.0, true, false), false)
  assert.equal(shouldStartDeferredLoad(0.04, true, false), false)
  assert.equal(shouldStartDeferredLoad(0.06, false, false), false)
  assert.equal(shouldStartDeferredLoad(0.06, true, true), false)
  assert.equal(shouldStartDeferredLoad(0.06, true, false), true)
})

test("claimFrameUploadSlot limits GPU planet texture uploads to at most 1 pack per animation frame", () => {
  assert.equal(claimFrameUploadSlot(-1, 0.2), true)
  assert.equal(claimFrameUploadSlot(0.2, 0.2), false)
  assert.equal(claimFrameUploadSlot(0.2, 0.20005), false)
  assert.equal(claimFrameUploadSlot(0.2, 0.216), true)
  assert.equal(claimFrameUploadSlot(0.2, Number.NaN), false)
})

test("shouldPreferImageBitmap bypasses createImageBitmap on Safari/iOS WebKit and enables it on Chromium/Firefox", () => {
  assert.equal(
    shouldPreferImageBitmap(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    ),
    false,
  )
  assert.equal(
    shouldPreferImageBitmap(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    ),
    false,
  )
  assert.equal(
    shouldPreferImageBitmap(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    ),
    true,
  )
  assert.equal(
    shouldPreferImageBitmap("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0"),
    true,
  )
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
  const s5 = stepOrbitProximity(false, Number.NaN, 11.5, 15.0)
  assert.deepEqual(s5, { near: false, entered: false, exited: false })
})
