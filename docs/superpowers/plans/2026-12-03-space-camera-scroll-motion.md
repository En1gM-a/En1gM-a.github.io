# Space Camera & Scroll Motion Overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace camera-glued 2D space wallpaper with a section-anchored, world-space flight along the outer spiral rim of the galaxy featuring layered camera kinematics, instanced GPU-tumbled asteroids, volumetric nebula pass-throughs, a two-pass cockpit EVA astronaut, and subtle HUD depth coupling.

**Architecture:** A shared `scrollKinematics` bus feeds Lenis/scroll velocity and teleport events into a pure section-anchored `flightPath` mapper (`u ∈ [0, 1]`), a zero-allocation layered `CameraComposer`, and `scrollFlight.ts` audio. `galaxy.ts` scales the galaxy disc to `radius = 11.5` and renders in two passes on the single shared `WebGLRenderer` (`autoClear = false`): Pass 1 draws `worldScene` (sky dome, galaxy, bidirectional dust, world-space `corridor.ts` instanced asteroids/ice shards, volumetric `nebula.ts` curtains, world-space spike stars, and left-flank Orbital Relay Beacon with world-space lights); Pass 2 clears depth and renders `astroScene` (`props.ts` EVA astronaut with isolated hero lighting and flight-inertia tether physics). Foreground DOM sections (`Hero`, `SectionHeading`, `About`, `Skills`, `Contact`) add GPU-transform-only scroll parallax via a reusable `<DepthLayer>`.

**Tech Stack:** React 19, Vite 8, TypeScript (strict: `noUnusedLocals`, `noUnusedParameters`), Tailwind CSS v4, Three.js `0.186.1`, Lenis `1.3.26`, Motion (`motion/react` `14.3`), anime.js `4.5`, Node `24.18` built-in test runner (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-03-space-camera-scroll-motion-design.md`

## Global Constraints

- Zero new npm dependencies and zero external `.glb` / image downloads (procedural Three.js + GLSL only; keep `corridor.landmarkMount` modular for optional future `.glb`).
- Must pass `npm run build` (`tsc -b && vite build`) with strict TypeScript (`noUnusedLocals`, `noUnusedParameters`).
- Preserve 100% compatibility with existing `Projects` Voyage (`src/three/voyage.ts`), Big Bang / Black Hole cinema stages (`src/three/filmStage.ts`), `Skills` CorePlanet (`src/three/corePlanet.ts`), `Contact` Outpost diorama (`src/three/diorama.ts`), `ParticlePortrait`, `WarpJump`, and all 27 cues in `src/audio/`.
- `prefers-reduced-motion: reduce` disables banking, micro-shake, pointer orbit, FOV surge, dust streaks, vertex-shader rock tumbling, and `<DepthLayer>` transforms; camera snaps statically to `flightCurve(u)` on scroll.
- Mobile (`mobile: true`) budgets: `dpr <= 1.5`, asteroid + ice-shard instances `<= 55`, world-space nebulae `<= 8`, world-space spike stars `<= 35`, `MAX_BANK <= 2.5°`, no pointer-orbit parallax on coarse pointers, shadows off.
- Desktop corridor budgets: `<= 160` rock + ice-shard instances across 4 `InstancedMesh` draw calls with GPU-only vertex-shader tumbling (zero per-frame CPU `setMatrixAt` loops); `14–16` world-space nebulae; `75` spike stars.
- Two-pass single-renderer isolation (`worldScene` → `clearDepth()` → `astroScene`) using one shared `spaceEnvironment` PMREM texture; never dispose `o.userData.sharedSuit` buffers.
- No CSS `blur()` or 3D tilt distortion on body copy cards; `About`, `Skills`, and `Contact` keep natural vertical scrolling.

## Review Focus

- **Degenerate / missing / reduced-motion section anchors** (e.g., `Projects` rendering `ProjectList` instead of sticky `Voyage`, or zero-height sections before layout settles): `mapScrollToFlightU` must return finite, strictly non-decreasing values in `[0, 1]` with zero `NaN` or division by zero (pinned in Task 2).
- **Instant teleports (`WarpJump`, `BlackHole` reset, hash jumps, rapid resize)**: `scrollKinematics` and `CameraComposer` must snap `u` cleanly and zero velocity, banking, FOV surge, and tremor in a single frame with zero whiplash or stray audio spikes (pinned in Tasks 1 & 3).
- **Extreme scroll velocity spikes (trackpad flicks / fast wheel)**: banking must clamp strictly within `±5.5°` desktop / `±2.5°` mobile, FOV surge within `+5.5°` / `+3.0°`, and micro-tremor strictly `0` when `speed <= 0.42` or under `reduce` (pinned in Task 3).
- **Center reading-lane occlusion & mobile budgets**: no world-space asteroid or ice shard may spawn with `|lateral| < 3.3` on desktop, Orbital Relay must sit on the left flank (`u ≈ 0.44–0.50`, `lateral < 0`), and mobile budgets (`<= 55` rocks, `<= 8` nebulae, `<= 35` spikes) must never be exceeded (pinned in Task 4).
- **Two-pass WebGL clearing & resource disposal**: `galaxy.ts` must call `renderer.clear(true, true, false)` before `worldScene`, `renderer.clearDepth()` before `astroScene`, warm both scenes with `compileAsync`, pause cleanly when `galaxyBus.pause(true)`, and dispose all new geometries, shader materials, `ResizeObserver`, and Lenis hooks on unmount without touching `sharedSuit` (verified in Task 5 & Task 6).

---

### Task 1: Shared Scroll Kinematics & Teleport Guard

**Files:**
- Create: `src/scrollKinematics.ts`
- Modify: `src/smoothScroll.ts`
- Modify: `src/audio/scrollFlight.ts`
- Modify: `src/components/WarpJump.tsx:110-120`
- Modify: `src/components/BlackHole.tsx:210-217,243-250`
- Test: `tests/scrollKinematics.test.ts`

**Interfaces:**
- Consumes: `Lenis` instance in `src/smoothScroll.ts`; `soundEngine.setScrollFlight` in `src/audio/scrollFlight.ts`
- Produces (from `src/scrollKinematics.ts`):
  - `export type ScrollSample = { scrollY: number; velocityPxPerSec: number; speed: number; direction: number; teleportCount: number }`
  - `export function shapeScrollSpeed(pxPerSec: number): number`
  - `export function isTeleportJump(dy: number, viewportHeight: number): boolean`
  - `export function createScrollKinematics(): ScrollKinematics` (pure testable state engine with `feed(scrollY, dt, viewportHeight, externalVelPxPerSec?)`, `sample(dt)`, `notifyTeleport()`, `reset(scrollY)`)
  - `export const scrollKinematics: ScrollKinematics & { attachLenis(lenis: Lenis): () => void; startWindowFallback(): () => void }`
  - `export function notifyTeleport(): void`

- [ ] **Step 1: Write the failing unit tests in `tests/scrollKinematics.test.ts`**

```ts
import test from "node:test"
import assert from "node:assert/strict"
import { createScrollKinematics, isTeleportJump, shapeScrollSpeed } from "../src/scrollKinematics.ts"

test("shapeScrollSpeed maps rest to 0, clamps at 1950 px/s, and uses 0.78 power curve", () => {
  assert.equal(shapeScrollSpeed(0), 0)
  assert.equal(shapeScrollSpeed(20), 0) // raw <= 0.015 deadzone
  assert.ok(shapeScrollSpeed(600) > 0.3 && shapeScrollSpeed(600) < 0.5)
  assert.equal(shapeScrollSpeed(5000), 1)
})

test("isTeleportJump detects jumps exceeding max(480, 0.82 * vh)", () => {
  assert.equal(isTeleportJump(400, 900), false)
  assert.equal(isTeleportJump(750, 900), true)
  assert.equal(isTeleportJump(-500, 500), true)
})

test("createScrollKinematics tracks signed velocity, smooth decay, and teleport suppression", () => {
  const k = createScrollKinematics()
  k.reset(0)
  k.feed(120, 0.05, 900) // +2400 px/s -> clamped speed 1, dir +1
  const s1 = k.sample(0.016)
  assert.ok(s1.speed > 0.7)
  assert.equal(s1.direction, 1)

  // Instant teleport zeroes speed/velocity and bumps teleportCount
  k.notifyTeleport()
  const s2 = k.sample(0.016)
  assert.equal(s2.speed, 0)
  assert.equal(s2.velocityPxPerSec, 0)
  assert.equal(s2.teleportCount, 1)

  // Large jump without explicit notifyTeleport also triggers teleport guard
  k.feed(3000, 0.016, 900)
  const s3 = k.sample(0.016)
  assert.equal(s3.speed, 0)
  assert.equal(s3.teleportCount, 2)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/scrollKinematics.test.ts`  
Expected: FAIL (`Cannot find module '../src/scrollKinematics.ts'`)

- [ ] **Step 3: Implement `src/scrollKinematics.ts`**

Implement `shapeScrollSpeed` (`raw = min(1, abs(pxPerSec) / 1950)`, deadzone `raw <= 0.015 ? 0 : raw ** 0.78`), `isTeleportJump` (`abs(dy) > max(480, vh * 0.82)`), `createScrollKinematics()` (tracks smoothed `speed`, signed `velocityPxPerSec`, `direction` `-1 | 0 | 1`, `teleportCount`, exponential decay toward `0` on `sample(dt)` when idle, zeroing velocity/speed on `notifyTeleport()` or jump detection), singleton `scrollKinematics`, `attachLenis(lenis)` (subscribes to `lenis.on("scroll", ...)` converting Lenis velocity to `px/s` when non-zero and handling `lenis.scroll`), `startWindowFallback()` (ref-counted passive `scroll` listener for touch/non-Lenis scroll), and exported `notifyTeleport()`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/scrollKinematics.test.ts`  
Expected: PASS (3/3 tests passing)

- [ ] **Step 5: Wire `src/smoothScroll.ts`, `src/audio/scrollFlight.ts`, `src/components/WarpJump.tsx`, and `src/components/BlackHole.tsx`**

- In `src/smoothScroll.ts`: attach `scrollKinematics.attachLenis(lenis)` inside `startSmoothScroll()` and call its cleanup on destroy.
- In `src/audio/scrollFlight.ts`: check `scrollKinematics.sample(0).teleportCount` inside `onScroll` (suppressing audio spike whenever a teleport occurred since the last scroll event, matching `WarpJump` / `BlackHole` cuts cleanly) while preserving the existing 0-RAF-at-rest behavior and `soundEngine.setScrollFlight(speed, dir)` calls.
- In `src/components/WarpJump.tsx`: call `notifyTeleport()` right before `arriveAt(jump.id)` at the `CUT` frame.
- In `src/components/BlackHole.tsx`: call `notifyTeleport()` right before `handlers.current.onBlackout()` in both the primary Three.js timeline (`3480 ms`) and the fallback timeout path.

- [ ] **Step 6: Verify build and tests**

Run: `node --test tests/scrollKinematics.test.ts && npm run build`  
Expected: PASS, `vite build` exits 0 with zero TypeScript errors.

---

### Task 2: Section-Anchored Flight Mapper & Spiral-Rim Splines

**Files:**
- Create: `src/three/flightPath.ts`
- Test: `tests/flightPath.test.ts`

**Interfaces:**
- Consumes: `three` (`Vector3`, `CatmullRomCurve3`)
- Produces (from `src/three/flightPath.ts`):
  - `export type SectionAnchors = { aboutTop: number; skillsTop: number; projectsStart: number; projectsEnd: number; maxScroll: number }`
  - `export type FlightCurves = { flightCurve: THREE.CatmullRomCurve3; lookCurve: THREE.CatmullRomCurve3; away: THREE.Vector3; awayLook: THREE.Vector3 }`
  - `export type CorridorFrame = { u: number; pos: THREE.Vector3; tangent: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3 }`
  - `export const FLIGHT_STOPS = { heroEnd: 0.18, aboutEnd: 0.5, skillsEnd: 0.78, projectsEnd: 0.84 } as const`
  - `export function mapScrollToFlightU(scrollY: number, anchors: SectionAnchors): number`
  - `export function createSectionAnchors(): { read: () => SectionAnchors; measure: () => void; dispose: () => void }`
  - `export function createFlightCurves(): FlightCurves`
  - `export function sampleCorridorFrames(curve: THREE.CatmullRomCurve3, samples: number): CorridorFrame[]`

- [ ] **Step 1: Write the failing unit tests in `tests/flightPath.test.ts`**

```ts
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
    // Stays near outer spiral rim (radial distance 8.5..20 from origin)
    const r = Math.hypot(f.pos.x, f.pos.z)
    assert.ok(r >= 8.5 && r <= 20, `waypoint r=${r} out of outer-rim band`)
    if (i > 0) assert.ok(f.up.dot(frames[i - 1].up) > 0.85, "parallel transport frame flipped")
  }
  // Core (0,0,0) kept off-center at Hero (u=0) and About (u=0.34)
  assert.ok(lookCurve.getPointAt(0).length() > 3)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/flightPath.test.ts`  
Expected: FAIL (`Cannot find module '../src/three/flightPath.ts'`)

- [ ] **Step 3: Implement `src/three/flightPath.ts`**

- `mapScrollToFlightU(scrollY, anchors)`: clamp/sanitize anchor stops into strictly non-decreasing breakpoints `[0, a1, a2, a3, a4, max]` corresponding to `u = [0, 0.18, 0.50, 0.78, 0.84, 1.00]`; handle `max <= 0` returning `0`, clamp `scrollY` to `[0, max]`, piecewise-linearly interpolate within the active segment (handling zero-width segments cleanly without division by zero).
- `createSectionAnchors()`: measures `#about` (`top - 0.25vh`), `#skills` (`top - 0.25vh`), `#projects` sticky voyage track (or `#projects` top/bottom fallback when `ProjectList` renders under reduced motion), `#contact`, and `maxScroll`; attaches `resize` listener + `ResizeObserver` on `document.body` + cleans up on `dispose()`.
- `createFlightCurves()`: defines 10 curated centripetal `CatmullRomCurve3` waypoints tracing a sweeping ~210° outer-spiral-rim arc around the `radius = 11.5` galaxy (`Hero` overlook `(1.5, 4.4, 17.5)` → `About` outer-rim skim `(11.8, 2.2, 10.6)` → `(14.2, 1.4, 1.6)` → `Skills` banked ridge rise `(11.6, 5.8, -8.8)` → `(3.4, 7.2, -13.6)` → `Projects` nebula veil dive `(-6.8, 3.8, -12.4)` → bridge `(-11.4, 2.6, -7.8)` → `Contact` far-rim return `(-12.2, 2.4, 2.8)` → `(-6.8, 2.8, 12.2)` → `(-1.2, 2.5, 13.8)`), paired with `lookCurve` keeping the galactic core `(0, 0, 0)` framed off-center for UI readability, plus proportionally scaled `away = (-10, 26, 74)` and `awayLook = (-18, -9, 0)`.
- `sampleCorridorFrames(curve, samples)`: computes rotation-minimizing parallel-transport frames (`tangent`, `right`, `up`) along `u ∈ [0, 1]` starting from world `(0, 1, 0)` so corridor placement never twists.

- [ ] **Step 4: Run tests and build**

Run: `node --test tests/flightPath.test.ts && npm run build`  
Expected: PASS (3/3 tests passing, `vite build` exits 0)

---

### Task 3: Emotion-Style Layered Camera Composer

**Files:**
- Create: `src/three/cameraComposer.ts`
- Test: `tests/cameraComposer.test.ts`

**Interfaces:**
- Consumes: `FlightCurves` from `src/three/flightPath.ts`
- Produces (from `src/three/cameraComposer.ts`):
  - `export type ComposerInput = { dt: number; time: number; targetU: number; arrive: number; warp: number; speed: number; direction: number; pointerX: number; pointerY: number; aspect: number; teleported: boolean }`
  - `export type ComposerState = { u: number; roll: number; speed: number; direction: number; fov: number }`
  - `export type CameraComposer = { update: (camera: THREE.PerspectiveCamera, input: ComposerInput) => ComposerState; snap: (camera: THREE.PerspectiveCamera, u: number, arrive: number, aspect: number) => ComposerState }`
  - `export const CAMERA_LIMITS = { desktopMaxBankRad: (5.5 * Math.PI) / 180, mobileMaxBankRad: (2.5 * Math.PI) / 180, desktopMaxFovPush: 5.5, mobileMaxFovPush: 3.0, warpFovPush: 18, maxTremor: 0.024, tremorThreshold: 0.42 } as const`
  - `export function createCameraComposer(curves: FlightCurves, opts: { mobile: boolean; reduce: boolean; coarsePointer?: boolean }): CameraComposer`

- [ ] **Step 1: Write the failing unit tests in `tests/cameraComposer.test.ts`**

```ts
import test from "node:test"
import assert from "node:assert/strict"
import * as THREE from "three"
import { createFlightCurves } from "../src/three/flightPath.ts"
import { CAMERA_LIMITS, createCameraComposer } from "../src/three/cameraComposer.ts"

test("curvature banking clamps to +-5.5 deg desktop and +-2.5 deg mobile, and returns near 0 at rest", () => {
  const curves = createFlightCurves()
  const desk = createCameraComposer(curves, { mobile: false, reduce: false })
  const mob = createCameraComposer(curves, { mobile: true, reduce: false })
  const camD = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const camM = new THREE.PerspectiveCamera(70, 9 / 16, 0.1, 320)

  for (let i = 0; i < 60; i++) {
    const sD = desk.update(camD, { dt: 0.016, time: i * 0.016, targetU: 0.45, arrive: 1, warp: 0, speed: 1, direction: 1, pointerX: 0, pointerY: 0, aspect: 16 / 9, teleported: false })
    const sM = mob.update(camM, { dt: 0.016, time: i * 0.016, targetU: 0.45, arrive: 1, warp: 0, speed: 1, direction: 1, pointerX: 0, pointerY: 0, aspect: 9 / 16, teleported: false })
    assert.ok(Math.abs(sD.roll) <= CAMERA_LIMITS.desktopMaxBankRad + 0.008)
    assert.ok(Math.abs(sM.roll) <= CAMERA_LIMITS.mobileMaxBankRad + 0.008)
  }
})

test("reduced motion disables banking, FOV surge, tremor, and mouse orbit", () => {
  const curves = createFlightCurves()
  const comp = createCameraComposer(curves, { mobile: false, reduce: true })
  const camA = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const camB = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const sA = comp.update(camA, { dt: 0.016, time: 1.2, targetU: 0.35, arrive: 1, warp: 0.8, speed: 1, direction: 1, pointerX: -1, pointerY: 1, aspect: 16 / 9, teleported: false })
  const sB = comp.update(camB, { dt: 0.016, time: 5.7, targetU: 0.35, arrive: 1, warp: 0, speed: 0, direction: 0, pointerX: 1, pointerY: -1, aspect: 16 / 9, teleported: false })
  assert.equal(sA.roll, 0)
  assert.equal(camA.fov, 55)
  assert.ok(camA.position.distanceTo(camB.position) < 1e-6)
})

test("teleported frame snaps u immediately and zeroes FOV surge and banking", () => {
  const curves = createFlightCurves()
  const comp = createCameraComposer(curves, { mobile: false, reduce: false })
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  for (let i = 0; i < 20; i++) {
    comp.update(cam, { dt: 0.016, time: i * 0.016, targetU: 0.35, arrive: 1, warp: 0, speed: 1, direction: 1, pointerX: 0.8, pointerY: 0.5, aspect: 16 / 9, teleported: false })
  }
  const s = comp.update(cam, { dt: 0.016, time: 1, targetU: 0.9, arrive: 1, warp: 0, speed: 0, direction: 0, pointerX: 0, pointerY: 0, aspect: 16 / 9, teleported: true })
  assert.equal(s.u, 0.9)
  assert.equal(s.roll, 0)
  assert.equal(cam.fov, 55)
})

test("pivot-around-target mouse look orbits desktop camera without changing focal distance and is disabled on coarse pointers", () => {
  const curves = createFlightCurves()
  const desk = createCameraComposer(curves, { mobile: false, reduce: false, coarsePointer: false })
  const touch = createCameraComposer(curves, { mobile: false, reduce: false, coarsePointer: true })
  const c0 = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const c1 = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const cT0 = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const cT1 = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)

  desk.snap(c0, 0.3, 1, 16 / 9)
  touch.snap(cT0, 0.3, 1, 16 / 9)
  for (let i = 0; i < 60; i++) {
    desk.update(c1, { dt: 0.016, time: 0, targetU: 0.3, arrive: 1, warp: 0, speed: 0, direction: 0, pointerX: 1, pointerY: 0.5, aspect: 16 / 9, teleported: false })
    touch.update(cT1, { dt: 0.016, time: 0, targetU: 0.3, arrive: 1, warp: 0, speed: 0, direction: 0, pointerX: 1, pointerY: 0.5, aspect: 16 / 9, teleported: false })
  }
  assert.ok(c1.position.distanceTo(c0.position) > 0.2, "desktop pointer should pivot camera")
  assert.ok(cT1.position.distanceTo(cT0.position) < 0.05, "coarse pointer must not pivot camera")
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/cameraComposer.test.ts`  
Expected: FAIL (`Cannot find module '../src/three/cameraComposer.ts'`)

- [ ] **Step 3: Implement `src/three/cameraComposer.ts`**

Implement the 5-layer zero-allocation composer (all scratch `Vector3` / `Quaternion` allocated once in closure):
1. Smooth `u` (`dt * 10`, or instant snap on `reduce || teleported`), sample `flightCurve.getPointAt(u)` and `lookCurve.getPointAt(u)`, blend `25%..40%` (scaled by `speed`) with forward look-ahead `flightCurve.getPointAt(min(1, u + 0.05))`.
2. Lerp from `away` / `awayLook` by `arrive`.
3. Desktop fine-pointer pivot-around-target orbit (`±3.6°` yaw around world-up, `±2.0°` pitch around camera-right, damped `dt * 3.5`), rotating `(camPos - lookTarget)` around `lookTarget`.
4. Curvature banking from `(tangent(u + 0.018) - tangent(u - 0.018))` projected onto camera-right, scaled by `(0.28 + 0.72 * speed)` and signed direction, clamped to `desktopMaxBankRad` / `mobileMaxBankRad`, plus subtle `organicRoll = sin(time * 0.42) * 0.006` and `organicYaw` when `!reduce`, damped `dt * 4.5`; rotate `(0, 1, 0)` around forward axis into `camera.up` before `camera.lookAt`.
5. FOV surge (`baseFov = aspect < 1 ? 70 : 55`, `+ speed * maxFovPush + warp * 18`, damped `dt * 6`, instant reset on `teleported` / `reduce`) + dual-frequency micro-tremor (`<= 0.024` units) gated strictly by `smoothstep(0.42, 1.0, speed) + warp * 0.8` (strictly `0` at rest and under `reduce`).

- [ ] **Step 4: Run tests and build**

Run: `node --test tests/cameraComposer.test.ts && npm run build`  
Expected: PASS (4/4 tests passing, `vite build` exits 0)

---

### Task 4: World-Space Corridor, Volumetric Nebulae & Orbital Relay

**Files:**
- Modify: `src/three/nebula.ts`
- Create: `src/three/corridorLayout.ts` (pure placement solver; `import type` only so Node 24 runs unit tests directly)
- Create: `src/three/corridor.ts` (Three.js `InstancedMesh` asteroids/ice shards, world-space nebulae, spike stars, Orbital Relay Beacon, world lights)
- Test: `tests/corridorLayout.test.ts`

**Interfaces:**
- Consumes: `CorridorFrame`, `sampleCorridorFrames` (`src/three/flightPath.ts`), `bakeNebulae`, `nebulaMaterial` (`src/three/nebula.ts`)
- Produces:
  - Updated `nebulaMaterial(map?: THREE.Texture | null, opts?: { worldSpace?: boolean })` in `src/three/nebula.ts` (adds `uDim`, near-camera dissolve `smoothstep(2.0, 9.0, vViewDepth)`, and grazing-angle fade `pow(abs(dot(vViewDir, vNormal)), 0.75)` when `worldSpace: true`, while staying backward-compatible with `voyage.ts`'s default call signature `nebulaMaterial(map)`!)
  - From `src/three/corridorLayout.ts`:
    - `export type RockPlacement = { u: number; lateral: number; vertical: number; scale: number; variant: 0 | 1 | 2 | 3; pos: [number, number, number]; rot: [number, number, number]; spinAxis: [number, number, number]; spinSpeed: number }`
    - `export type NebulaPlacement = { u: number; pos: [number, number, number]; lookAt: [number, number, number]; size: number; tint: number; alpha: number }`
    - `export type CorridorLayout = { rocks: RockPlacement[]; nebulae: NebulaPlacement[]; spikeCount: number; beaconU: number; beaconPos: [number, number, number]; beaconLookAt: [number, number, number]; beaconLateral: number }`
    - `export const CORRIDOR_LIMITS = { minDesktopLateral: 3.3, maxMobileRocks: 55, maxDesktopRocks: 160, maxMobileNebulae: 8, maxDesktopNebulae: 16, maxMobileSpikes: 35, maxDesktopSpikes: 75 } as const`
    - `export function generateCorridorLayout(frames: CorridorFrame[], mobile: boolean): CorridorLayout`
  - From `src/three/corridor.ts`:
    - `export type Corridor = { root: THREE.Group; landmarkMount: THREE.Group; ready: Promise<void>; update: (time: number, dt: number, dim: number, arrive: number) => void; dispose: () => void }`
    - `export function createCorridor(renderer: THREE.WebGLRenderer, curve: THREE.CatmullRomCurve3, opts: { mobile: boolean; reduce: boolean; dpr: number }): Corridor`

- [ ] **Step 1: Write the failing unit tests in `tests/corridorLayout.test.ts`**

```ts
import test from "node:test"
import assert from "node:assert/strict"
import { createFlightCurves, sampleCorridorFrames } from "../src/three/flightPath.ts"
import { CORRIDOR_LIMITS, generateCorridorLayout } from "../src/three/corridorLayout.ts"

test("desktop corridor strictly preserves clear center reading tunnel and instance budgets", () => {
  const { flightCurve } = createFlightCurves()
  const frames = sampleCorridorFrames(flightCurve, 120)
  const layout = generateCorridorLayout(frames, false)

  assert.ok(layout.rocks.length >= 120 && layout.rocks.length <= CORRIDOR_LIMITS.maxDesktopRocks)
  assert.ok(layout.nebulae.length >= 14 && layout.nebulae.length <= CORRIDOR_LIMITS.maxDesktopNebulae)
  assert.equal(layout.spikeCount, CORRIDOR_LIMITS.maxDesktopSpikes)

  for (const r of layout.rocks) {
    assert.ok(Math.abs(r.lateral) >= CORRIDOR_LIMITS.minDesktopLateral, `rock at u=${r.u} intruded center lane: lateral=${r.lateral}`)
    assert.ok(r.u >= 0.04 && r.u <= 0.96)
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/corridorLayout.test.ts`  
Expected: FAIL (`Cannot find module '../src/three/corridorLayout.ts'`)

- [ ] **Step 3: Upgrade `src/three/nebula.ts` for world-space volumetric pass-through**

Keep `nebulaMaterial(map)` 100% backward-compatible for `src/three/voyage.ts`. Add optional `{ worldSpace?: boolean }` parameter:
- Pass `vViewDepth = -mvPosition.z`, `vNormal = normalize(normalMatrix * normal)`, `vViewDir = normalize(-mvPosition.xyz)` in a world-space vertex shader (`worldQuadVertex`).
- Add `uDim` uniform (default `1`) and apply `smoothstep(2.0, 9.0, vViewDepth)` near-camera dissolve + `pow(abs(dot(normalize(vViewDir), normalize(vNormal))), 0.75)` grazing-angle fade + `DoubleSide` when `worldSpace: true`.

- [ ] **Step 4: Implement `src/three/corridorLayout.ts` and `src/three/corridor.ts`**

- In `src/three/corridorLayout.ts` (uses `import type { CorridorFrame } from "./flightPath"` only): implement deterministic PRNG (Mulberry32) + `generateCorridorLayout(frames, mobile)` interpolating along the parallel-transport frames:
  - Desktop: ~145 rocks/shards (`~30%` peripheral occluders at `|lateral| ∈ [3.3, 5.8]`, `~70%` midground belt at `|lateral| ∈ [6.2, 17.0]`, balanced left/right sides across `u ∈ [0.04, 0.96]`), 15 world-space nebulae (including 3-layer ionized cyan/violet veil around `u ∈ [0.74, 0.80]`), 75 world-space jewel stars, left-flank Orbital Relay Beacon at `u = 0.46`, `lateral = -5.6`.
  - Mobile: 50 rocks/shards, 8 nebulae, 35 jewel stars, same left-flank beacon.
- In `src/three/corridor.ts`: implement `createCorridor(renderer, curve, { mobile, reduce, dpr })` sampling `sampleCorridorFrames(curve, 120)` + `generateCorridorLayout(frames, mobile)`:
  - 3 procedural cratered-basalt geometries (`IcosahedronGeometry(1, 3)` with deterministic 3D fBM + 5 smooth parabolic craters + triaxial stretch + vertex-color ambient occlusion) + 1 sculpted crystalline ice-shard geometry (`OctahedronGeometry`).
  - 4 `InstancedMesh` batches (`variant 0..2` basalt with `MeshStandardMaterial`, `variant 3` ice shard with crisp cyan specular/roughness) patched via `onBeforeCompile` with per-instance `aSpin` (`vec4`) Rodrigues vertex + normal rotation driven by `uTime` (`0` when `reduce`) and near-camera soft dissolve (`smoothstep(1.3, 3.8, -mvPosition.z)` dithering/alpha fade) — zero CPU per-frame matrix updates.
  - World-space baked Hubble/JWST nebula planes (`bakeNebulae`, 4 palettes, `mobile ? 512 : 768`) + world-space diffraction-spike jewel `Points` shader (perspective-scaled + near-camera fade).
  - Multi-part procedural PBR **Orbital Relay Beacon** (octagonal gold MLI foil hull, structural truss mast, dual articulated solar panels with cell canvas texture, parabolic high-gain dish + feed horn, slow cyan pulse ring, blinking red strobe) mounted under `landmarkMount: THREE.Group` at `layout.beaconPos`.
  - World-space lights (`DirectionalLight(0xfff1dc, 2.8)` positioned near galactic core `[0, 2.2, 0]` + `HemisphereLight(0x52c4d3, 0x261538, 0.65)`).
  - Full deterministic `dispose()` freeing every geometry, material, baked render target, and canvas texture.

- [ ] **Step 5: Run tests and build**

Run: `node --test tests/corridorLayout.test.ts && npm run build`  
Expected: PASS (2/2 tests passing, `vite build` exits 0)

---

### Task 5: Two-Pass Galaxy Integration & Flight-Coupled EVA Astronaut

**Files:**
- Modify: `src/three/props.ts`
- Modify: `src/three/galaxy.ts`

**Interfaces:**
- Consumes: `scrollKinematics` (`src/scrollKinematics.ts`), `createSectionAnchors`, `createFlightCurves`, `mapScrollToFlightU` (`src/three/flightPath.ts`), `createCameraComposer` (`src/three/cameraComposer.ts`), `createCorridor` (`src/three/corridor.ts`), `spaceEnvironment` (`src/three/env.ts`)
- Produces:
  - Updated `createProps(renderer, env, { mobile, reduce, invalidate, onSuit })` in `src/three/props.ts` returning `{ scene: THREE.Scene; camera: THREE.PerspectiveCamera; update: (dt: number, arrive: number, flight: { roll: number; speed: number; direction: number; fov: number; aspect: number; near: number; far: number }) => void; dispose: () => void }`
  - Updated `createGalaxy` in `src/three/galaxy.ts` keeping its exact exported `Galaxy` type (`arrive`, `setWarp`, `setPaused`, `ready`, `dispose`) unchanged so `GalaxyBackground.tsx` and `galaxyBus` remain drop-in compatible.

- [ ] **Step 1: Refactor `src/three/props.ts` to own Pass 2 (Cockpit EVA Astronaut + Shooting Stars)**

- Remove camera-glued clouds, asteroids, spike stars, near-field dust, and old satellite (all moved to `corridor.ts` in Task 4).
- Create isolated `astroScene = new THREE.Scene()` (`astroScene.environment = env`) and origin-fixed `astroCamera = new THREE.PerspectiveCamera(55, 1, 0.1, 320)`.
- Attach astronaut's dedicated hero lighting (`hemi`, shadow-casting `key`, `rim`) directly to `astroScene` (zero leak into `worldScene`).
- Preserve 100% of `WIDE`/`TALL` anchors, grab/drag/throw/tap-poke pointer physics, cursor head-tracking, `Projects` tuck-away, `astro.twirl()`, shooting stars, and `onSuit` shader warming (`renderer.compileAsync(suit, astroCamera, astroScene)`).
- Add flight-inertia coupling in `update(dt, arrive, flight)`: mirror `fov`, `aspect`, `near`, `far` onto `astroCamera` (`updateProjectionMatrix()`), feed `flight.roll` into gentle counter-lean spring target and `flight.speed * flight.direction` into subtle Z-depth drift (`±0.45` units, clamped, disabled while grabbed or under `reduce`).
- Keep `o.userData.sharedSuit` guard in `dispose()` so shared `emu.glb` buffers are never disposed.

- [ ] **Step 2: Refactor `src/three/galaxy.ts` for enlarged spiral rim, `CameraComposer`, `Corridor`, and two-pass rendering**

- Scale `buildGalaxy` from `radius: 6.4` to `radius: 11.5` with richer outer-rim wispy stars and H-II knots, proportionally scaled core glow (`6.2`), disc nebula puffs (`r ∈ [3.2, 10.6]`), polar grid (`16`), and pulse ring; enlarge `skyDome` radius to `180`, `stars` shell to `r ∈ [55, 115]`, and `camera.far = 320`.
- Re-check `DISTANT_GALAXIES` positions (`[-40..+40, 14..26, -72..-96]`) so Andromeda/Sombrero/whirlpool vistas sit cleanly beyond the enlarged spiral rim.
- Share one `env = spaceEnvironment(renderer)` between `worldScene.environment` and `createProps(renderer, env, ...)`.
- Wire `createSectionAnchors()`, `createFlightCurves()`, `createCameraComposer(curves, { mobile, reduce, coarsePointer })`, `createCorridor(renderer, curves.flightCurve, { mobile, reduce, dpr })`, and `scrollKinematics.startWindowFallback()`.
- Make camera-attached `dust` tunnel bidirectional: integrate signed displacement (`velocityPxPerSec * dt * FLIGHT_DIR + warp * dt * 60`), wrap via positive `mod`, suppress streak spikes on `teleported`, and drive `uStreak` from smoothed `speed` + `warp`.
- Configure `renderer.autoClear = false`; in `render()`:
  - `renderer.clear(true, true, false)`
  - `renderer.render(worldScene, camera)`
  - `renderer.clearDepth()`
  - `renderer.render(props.scene, props.camera)`
- Warm both `worldScene` and `props.scene` via `Promise.all([renderer.compileAsync(worldScene, camera), renderer.compileAsync(props.scene, props.camera), corridor.ready])`.
- In `dispose()`: clean up `anchors`, `corridor`, `props`, `env`, window fallback, listeners, and scene buffers cleanly.

- [ ] **Step 3: Verify strict build and existing test suite**

Run: `node --test tests/*.test.ts && npm run build`  
Expected: All tests PASS, `tsc -b && vite build` exits 0 with zero errors or unused-symbol warnings.

---

### Task 6: Foreground HUD Depth Coupling & Live Browser Verification

**Files:**
- Create: `src/components/fx/DepthLayer.tsx`
- Modify: `src/components/Hero.tsx:321-330,405-412`
- Modify: `src/components/SectionHeading.tsx`
- Modify: `src/components/About.tsx:195-226`
- Modify: `src/components/Skills.tsx:248-292`
- Modify: `src/components/Contact.tsx:73-170`

**Interfaces:**
- Consumes: `motion`, `useReducedMotion`, `useScroll`, `useTransform` (`motion/react`)
- Produces (from `src/components/fx/DepthLayer.tsx`):
  - `export function DepthLayer({ children, offset = 16, scaleRange, className }: { children: ReactNode; offset?: number; scaleRange?: [number, number, number]; className?: string })`

- [ ] **Step 1: Implement `src/components/fx/DepthLayer.tsx`**

Implement `<DepthLayer>` using `useScroll({ target: ref, offset: ["start end", "end start"] })` + `useTransform` mapping `[0, 0.5, 1]` to GPU-only `y: [amp, 0, -amp]` and optional `scale: scaleRange`, where `amp` halves on viewports `< 768px` and renders a plain passthrough `<div>` when `useReducedMotion()` is true. Never apply `filter` / `blur` or `rotateX`/`rotateY` to text panels.

- [ ] **Step 2: Apply subtle HUD depth stratification across `Hero`, `SectionHeading`, `About`, `Skills`, and `Contact`**

- `src/components/Hero.tsx`: add `scale = useTransform(scrollYProgress, [0, 1], [1, 1.04])` (when `!reduce`) alongside existing `y` and `opacity` on the hero text container.
- `src/components/SectionHeading.tsx`: wrap `<h2>` in `<DepthLayer offset={16}>` and subtitle `<p>` in `<DepthLayer offset={8}>`, keeping existing 3D letter-flip spring and signal glitch untouched.
- `src/components/About.tsx`: wrap bio glass card in `<DepthLayer offset={14} scaleRange={[0.985, 1, 0.99]}>` and `CrewCard` column in `<DepthLayer offset={28}>`; keep `Statement` word reveal and `CrewCard` flip/tilt untouched.
- `src/components/Skills.tsx`: wrap `OrbitSystem` block in `<DepthLayer offset={18} scaleRange={[0.95, 1, 0.98]}>`; wrap skill cards in light alternating desktop depth (`offset={i % 2 === 0 ? 10 : 20}`).
- `src/components/Contact.tsx`: wrap terminal uplink panel in `<DepthLayer offset={12}>` and 3D Orbital Outpost diorama card in `<DepthLayer offset={22}>`.

- [ ] **Step 3: Run full unit tests and production build**

Run: `node --test tests/*.test.ts && npm run build`  
Expected: All unit tests PASS, `tsc -b && vite build` exits 0.

- [ ] **Step 4: Live visual & interaction verification on `http://localhost:5173/`**

Use the `browser` subagent against live `http://localhost:5173/` to verify and capture evidence across:
1. Desktop (`1440×900`): pass Launch Gate → Hero overlook framing (spiral rim + off-center core + astronaut) → scroll smoothly through `About` (peripheral asteroids rushing past edges, clean center text contrast, Crew ID parallax) → `Skills` (banked ridge vista + left-flank Orbital Relay Beacon + CorePlanet orbit) → enter & exit `Projects` Voyage (`galaxyBus.dim` fade/pause, planets work cleanly) → `Contact` (far-rim core horizon + Outpost diorama).
2. Interactive checks: grab/throw EVA astronaut still works; `WarpJump` nav click (`#contact` / `#about`) snaps cleanly with zero whiplash; `Back to orbit` Black Hole outro → Big Bang handoff works cleanly; zero browser console / WebGL errors.
3. Mobile (`390×844`) + `prefers-reduced-motion: reduce`: crisp readability, zero text occlusion, static reduced-motion framing.
4. Tune any waypoint / brightness / placement details visually if screenshots show glare over headings or under-pronounced peripheral motion, then re-run `node --test tests/*.test.ts && npm run build`.
