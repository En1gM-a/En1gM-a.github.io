import test from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { isOrbitNodeOccluded } from "../src/uiGuards.ts"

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
