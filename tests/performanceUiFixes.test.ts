import test from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { destinationOpacity, isOrbitNodeOccluded } from "../src/uiGuards.ts"
import { clampMarkerPosition } from "../src/three/flightGuards.ts"

const ICONS_DIR = join(process.cwd(), "public", "icons")

test("all skill SVG icons are free of expensive <filter> / feGaussianBlur nodes", () => {
  const svgs = readdirSync(ICONS_DIR).filter((f) => f.endsWith(".svg"))
  assert.ok(svgs.length > 0, "expected SVG icons in public/icons")
  for (const file of svgs) {
    const src = readFileSync(join(ICONS_DIR, file), "utf8")
    assert.ok(!/<filter\b/i.test(src), `${file} must not contain SVG <filter> elements`)
    assert.ok(!/feGaussianBlur/i.test(src), `${file} must not contain feGaussianBlur`)
  }
})

test("express.svg renders with light crisp stroke/fill for dark-space readability", () => {
  const src = readFileSync(join(ICONS_DIR, "express.svg"), "utf8")
  assert.ok(!src.includes('fill="#222222"'), "express.svg should not rely on dark #222222 fill")
  assert.ok(/stroke-width=/i.test(src), "express.svg should thicken its hairline paths for icon sizes")
})

test("isOrbitNodeOccluded hides pointer hits behind core planet without blocking foreground or side nodes", () => {
  assert.equal(isOrbitNodeOccluded(0.1, 0, 400), true)
  assert.equal(isOrbitNodeOccluded(0.24, 80, 400), true)
  assert.equal(isOrbitNodeOccluded(0.24, -80, 400), true)
  assert.equal(isOrbitNodeOccluded(0.24, 140, 400), false)
  assert.equal(isOrbitNodeOccluded(0.6, 0, 400), false)
  assert.equal(isOrbitNodeOccluded(0.1, 0, 0), false)
})

test("destinationOpacity avoids blank mid-scroll dead zones and ramps Stop 0 smoothly on entry", () => {
  assert.equal(destinationOpacity(0, 1, false), 1)
  assert.equal(destinationOpacity(0, 1, true), 1)
  assert.equal(destinationOpacity(1, 1, false), 0)
  assert.equal(destinationOpacity(-1, 1, false), 0)

  // Every point along a stop-to-stop transition keeps at least one card legible
  for (let step = 0; step <= 20; step++) {
    const t = step / 20
    const visiblePeak = Math.max(destinationOpacity(t, 1, false), destinationOpacity(t - 1, 1, false))
    assert.ok(visiblePeak > 0.12, `expected visible card at transition t=${t}, got ${visiblePeak}`)
  }

  // Stop 0 fades in well before full sticky lock without popping in at 0
  assert.equal(destinationOpacity(0, 0.1, true), 0)
  assert.ok(destinationOpacity(0, 0.5, true) > 0.5)
  assert.equal(destinationOpacity(0, 1, true), 1)
})

test("clampMarkerPosition keeps 3D HUD landmark labels safely inside viewport edges", () => {
  const tl = clampMarkerPosition(0.01, 0.01, 1440, 900)
  assert.ok(tl.x >= 112 && tl.y >= 74, `expected top-left clamped for wide badges, got ${JSON.stringify(tl)}`)

  const br = clampMarkerPosition(0.99, 0.99, 1440, 900)
  assert.ok(br.x <= 1440 - 112 && br.y <= 900 - 96, `expected bottom-right clamped for wide badges, got ${JSON.stringify(br)}`)

  const center = clampMarkerPosition(0.5, 0.5, 1440, 900)
  assert.deepEqual(center, { x: 720, y: 450 })

  const mobile = clampMarkerPosition(0.01, 0.5, 390, 844)
  assert.ok(mobile.x >= 108 && mobile.x <= 390 - 108, `expected mobile x in safe range for wide badges, got ${mobile.x}`)

  const tiny = clampMarkerPosition(0.5, 0.5, 100, 100)
  assert.equal(tiny.x, 50)
  assert.equal(tiny.y, 50)
})
