# Cinematic Space Flight Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an opt-in, non-scroll Cinematic Space Flight experience directly inside the existing Three.js galaxy canvas with assisted 6-DOF pilot controls, Autopilot Cruise, Quantum Warp, lazy-baked project planets, a custom GLSL Black Hole anomaly, spatial audio, and a diegetic inertial cockpit HUD.

**Architecture:** The playable 3D star system mounts inside `src/three/galaxy.ts`'s existing `worldScene` on the shared `WebGLRenderer` (zero extra WebGL contexts, zero Steady boot cost). Pure, unit-tested physics and layout modules (`flightPilot.ts`, `starSystemLayout.ts`) drive the camera, orbital locks, and 2D screen projections; `starSystem.ts` lazily bakes the 6 procedural planets (1 per frame) via existing `planets.ts` plus a cached NASA astronaut and custom GLSL Black Hole; `FlightHud.tsx` + `FlightInspectCard.tsx` render a RAF-driven inertial cockpit overlay over the live canvas.

**Tech Stack:** React 19, TypeScript 5.9 (strict), Vite 8, Tailwind CSS v4, Three.js `0.186.1`, Motion `14.3`, Lenis `1.3.26`, Node 24 native test runner (`node --test`).

**Spec:** [docs/superpowers/specs/2026-12-06-cinematic-space-flight-design.md](file:///c:/Users/Admin/portifolio_bensi/docs/superpowers/specs/2026-12-06-cinematic-space-flight-design.md)

## Global Constraints

- Single shared `WebGLRenderer` inside `src/three/galaxy.ts` — never spawn a second full-screen WebGL canvas.
- Zero new npm dependencies and zero multi-megabyte external assets.
- `0 ms` boot overhead in default **Steady** recruiter mode — `starSystem` instantiates and bakes planets lazily (1 planet per RAF frame) only on first `"pilot"` entry.
- Strict TypeScript (`tsc -b && vite build` exits `0` with `noUnusedLocals` & `noUnusedParameters`).
- Node 24 native TS test constraint: pure modules imported by `tests/*.test.ts` must only use `import type` for local relative imports (no extensionless local runtime imports that break Node ESM).
- Full `prefers-reduced-motion: reduce` and WebGL `<Starfield />` fallback hiding of Space Flight entry buttons.
- Mobile (`<= 767px` / coarse pointer) support with virtual thumbstick, boost/inspect touch pads, reduced planet bake resolution (`1024×512` / `512×256`), and zero horizontal overflow.

## Review Focus

1. **Entering Space Flight from `#projects` (Voyage):** `Projects.tsx` pauses `galaxy` and sets `galaxyBus.dim` to `0`; entering `"pilot"` must override both (`pause(false)`, `dim.set(1)`) and restore scroll cleanly on exit. *(Pinned in Task 6)*
2. **Post-click corner cursor on entry:** Clicking the top-right navbar `Space Flight` button leaves the pointer near the screen corner; passive cursor movement in `"cruise"` must never break autopilot or pitch the camera away. *(Pinned in Task 2)*
3. **Black Hole (`0 Anomaly`) warp safety:** Calling `warpTo("blackhole")` must settle cleanly in a safe standoff viewing orbit (`18.5u > 16.0u` tidal radius) with `blackHoleCaptured === false`, only triggering plunge on explicit `triggerPlunge()` or manual flight inside `< 6.8u`. *(Pinned in Task 2)*
4. **Tab-switch `dt` spikes & `NaN` inputs:** Huge `dt` values (e.g. `dt = 5.0`) or `NaN` steering inputs must be safely clamped inside `flightPilot.ts` so position, quaternion, speed, and boost capacitor never become `NaN` or breach sector bounds. *(Pinned in Task 2)*
5. **Early exit / disposal mid-bake:** Exiting `"pilot"` or disposing `galaxy` while only a subset of the 6 planets have baked must abort remaining bakes cleanly with zero errors or leaked `WebGLRenderTarget`s. *(Pinned in Task 3)*

---

## File Structure

- **Create `src/three/starSystemLayout.ts`:** Pure deterministic landmark layout (10 landmarks, hotkeys `1–9` & `0`, coordinates, radii, orbit standoffs, Black Hole tidal/capture radii, and cruise spline control points).
- **Create `tests/starSystemLayout.test.ts`:** Unit tests validating all 10 landmarks, finite coordinates, minimum `>= 12u` separation, safe orbit/tidal clearance, and 1:1 mapping to `projects`.
- **Create `src/three/flightPilot.ts`:** Pure zero-allocation 6-DOF flight state machine (`"cruise" | "manual" | "warp" | "orbit"`), assisted banking, pitch clamp, boost capacitor, soft perimeter return, Quantum Warp, Black Hole tidal gravity & capture, and 3D→2D HUD telemetry projection.
- **Create `tests/flightPilot.test.ts`:** Unit tests covering cruise-to-manual takeover, passive pointer immunity in cruise, boost capacitor & FOV surge, pitch clamp & roll leveling, perimeter bounce-back, Quantum Warp into safe orbit (including Black Hole), tidal pull & capture, and huge-`dt`/`NaN` resilience.
- **Create `src/three/starSystem.ts`:** Lazy 3D star system mounted inside `galaxy.ts` — staggered 1-per-frame planet baking via `planets.ts`, cached world-space NASA EVA astronaut via `astronaut.ts` inside an orbital scan ring, custom GLSL Black Hole (`Sagittarius Anomaly` core, photon halo, Doppler FBM accretion disk, Einstein ring), and galactic-core dynamic lighting.
- **Modify `src/three/bus.ts`:** Switch public experience state to `ExperienceMode = "steady" | "pilot"`, add `webglAvailable` store, and add the typed `pilotBridge` command/telemetry event bus.
- **Modify `src/three/corridor.ts`:** Accept optional `pilotRelayPos?: [number, number, number]` in `update(...)` to relocate & force-show `landmarkMount` at the outer rim during Space Flight and restore its scroll-rail pose on exit.
- **Modify `src/three/props.ts`:** Accept `pilotFade` (`0..1`) in `FlightFeedback` so Pass 2 viewport-pinned EVA astronaut smoothly hides during Space Flight and reappears on exit.
- **Modify `src/three/galaxy.ts`:** Integrate `ExperienceMode`, smooth camera handoff into/out of `flightPilot`, lazy `starSystem`, boost/warp dust streaks, and HUD frame + Black Hole trigger forwarding.
- **Modify `src/audio/engine.ts`:** Add `setPilotAudio(state)` and `stopPilotAudio()` reusing existing decoded space-glide, warp-cruise, warp-jump, planet-lock, inspect-in/out, blackhole-pinch, and stereo-panned 6-planet ambient loops.
- **Create `src/components/FlightInspectCard.tsx`:** Aerospace glass Orbital Lock telemetry drawer handling all 5 landmark kinds (Project Planet, EVA Crew Station, Orbital Relay, Galactic Core, Sagittarius Anomaly with `Enter Singularity`).
- **Create `src/components/FlightHud.tsx`:** Diegetic inertial cockpit visor overlay — RAF-driven G-force canopy frame, heading compass tape, pitch/roll boresight reticle, 3D-projected landmark brackets & off-screen edge chevrons, boost capacitor gauge, clickable `1–9`/`0` Waypoint Strip, desktop click-drag & keyboard controller, and mobile thumbstick/boost touch controls.
- **Modify `src/components/GalaxyBackground.tsx`:** Report WebGL readiness/fallback via `galaxyBus.setWebGLAvailable`.
- **Modify `src/components/Nav.tsx`:** Upgrade `FlightToggle` into the `Space Flight` pill button (hidden on reduced motion or WebGL fallback).
- **Modify `src/components/Hero.tsx`:** Add refined `Space Flight` glass CTA in the Hero action bar (hidden on reduced motion or WebGL fallback).
- **Modify `src/App.tsx`:** Subscribe to `ExperienceMode`, manage scroll lock / saved `scrollY` / section fade-out / Projects un-pause & un-dim, mount `<FlightHud />`, and bridge `onBlackHoleTrigger` into existing `<BlackHole />`.

---

### Task 1: Star System Layout & Data Contract

**Files:**
- Create: `src/three/starSystemLayout.ts`
- Test: `tests/starSystemLayout.test.ts`

**Interfaces:**
- Consumes: none (pure math/constants; landmark project index `0..5` aligns with `projects` in `src/data/content.ts`)
- Produces:
  - `export type LandmarkKind = "core" | "eva" | "relay" | "planet" | "blackhole"`
  - `export type StarLandmark = { id: string; hotkey: string; label: string; subtitle: string; kind: LandmarkKind; pos: [number, number, number]; radius: number; orbitRadius: number; orbitElevation: number; lockRange: number; accent: string; projectIndex?: number; tidalRadius?: number; captureRadius?: number }`
  - `export const SECTOR_PERIMETER_RADIUS = 78`
  - `export const PILOT_RELAY_POS: [number, number, number] = [-24, 5.2, 19]`
  - `export const STAR_LANDMARKS: readonly StarLandmark[]`
  - `export const CRUISE_WAYPOINTS: readonly [number, number, number][]`
  - `export function getLandmarkById(id: string): StarLandmark | undefined`
  - `export function getLandmarkByHotkey(key: string): StarLandmark | undefined`

- [ ] **Step 1: Write the failing test in `tests/starSystemLayout.test.ts`**

```ts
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

  // Pairwise minimum separation >= 12u so no two landmarks or orbits ever crowd each other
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
  assert.deepEqual(planets.map((p) => p.projectIndex), [0, 1, 2, 3, 4, 5])

  const relay = getLandmarkById("relay")
  assert.deepEqual(relay?.pos, PILOT_RELAY_POS)

  const bh = getLandmarkById("blackhole")
  assert.ok(bh && bh.tidalRadius && bh.captureRadius)
  assert.ok(bh.orbitRadius > bh.tidalRadius, "Black Hole viewing orbit must stay outside tidal pull zone")
  assert.ok(bh.tidalRadius > bh.captureRadius, "Tidal pull zone must start outside capture radius")

  assert.ok(CRUISE_WAYPOINTS.length >= 6)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/starSystemLayout.test.ts`  
Expected: FAIL with module not found for `../src/three/starSystemLayout.ts`.

- [ ] **Step 3: Implement `src/three/starSystemLayout.ts`**

Create `src/three/starSystemLayout.ts` exporting the exact types, constants (`SECTOR_PERIMETER_RADIUS = 78`, `PILOT_RELAY_POS = [-24, 5.2, 19]`), all 10 `STAR_LANDMARKS` with the exact coordinates/radii/orbits from Spec §5.2 (`core` `(0,0,0)` `r=3.2` `orbit=15`; `eva` `(19,3.5,16)` `r=1.4` `orbit=6.2`; `relay` `(-24,5.2,19)` `r=1.6` `orbit=6.0`; `planet-0` Sugbo `(32,2.0,-4)` `r=2.6` `orbit=8.2`; `planet-1` Volta `(24,6.2,-26)` `r=2.8` `orbit=8.8`; `planet-2` Calendra `(-4,7.5,-36)` `r=3.0` `orbit=9.8`; `planet-3` Echo `(-30,3.8,-22)` `r=2.9` `orbit=9.4`; `planet-4` Ignis `(-34,-2.5,8)` `r=2.5` `orbit=8.0`; `planet-5` Medica `(-16,-4.0,28)` `r=2.6` `orbit=8.2`; `blackhole` Sagittarius Anomaly `(46,-5.5,28)` `r=3.4` `orbit=18.5` `tidalRadius=16.0` `captureRadius=6.8`), closed-loop scenic `CRUISE_WAYPOINTS` gliding gracefully past the spiral arm and planets, plus `getLandmarkById` and `getLandmarkByHotkey`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/starSystemLayout.test.ts`  
Expected: PASS (1/1).

- [ ] **Step 5: Commit**

```powershell
git add src/three/starSystemLayout.ts tests/starSystemLayout.test.ts
git commit -m "feat(flight): add deterministic 10-landmark star system layout"
```

---

### Task 2: Pure 6-DOF Flight Pilot & Camera Engine

**Files:**
- Create: `src/three/flightPilot.ts`
- Test: `tests/flightPilot.test.ts`

**Interfaces:**
- Consumes: `STAR_LANDMARKS`, `CRUISE_WAYPOINTS`, `SECTOR_PERIMETER_RADIUS`, `getLandmarkById`, `type StarLandmark` from `./starSystemLayout.ts` (note: use `import type` or explicit `.ts`-compatible pure helpers — actually check Node 24 TS resolution: remember Node 24 runs `.ts` tests only if local relative imports in `src/` are `import type` OR we pass landmarks into `createFlightPilot(landmarks, cruiseWaypoints)`! **CRITICAL DECISION:** Make `createFlightPilot(landmarks: readonly StarLandmark[], cruiseWaypoints: readonly [number, number, number][], opts: { mobile: boolean })` accept `landmarks` and `cruiseWaypoints` as parameters and use `import type { StarLandmark } from "./starSystemLayout"` — that keeps `flightPilot.ts` 100% pure, dependency-injected, and Node 24 native-test compatible with zero bundler tricks!)
- Produces:
  - `export type PilotSubMode = "cruise" | "manual" | "warp" | "orbit"`
  - `export type PilotControlInput = { throttle: number; strafe: number; roll: number; steerX: number; steerY: number; lookX: number; lookY: number; boost: boolean; activeSteering: boolean }`
  - `export type ProjectedLandmark = { id: string; hotkey: string; label: string; subtitle: string; kind: StarLandmark["kind"]; accent: string; x: number; y: number; inFront: boolean; visible: boolean; dist: number; lockable: boolean }`
  - `export type PilotHudSnapshot = { subMode: PilotSubMode; speedNorm: number; speedUnits: number; speedDisplay: string; boostEnergy: number; boosting: boolean; warping: boolean; headingDeg: number; pitchDeg: number; rollDeg: number; hudShiftX: number; hudShiftY: number; perimeterWarning: boolean; nearestLandmarkId: string | null; nearestPlanetIndex: number; nearestPlanetProx: number; nearestPlanetPan: number; lockCandidateId: string | null; lockedLandmarkId: string | null; blackHolePull: number; blackHoleCaptured: boolean; landmarks: ProjectedLandmark[] }`
  - `export type FlightPilot = { enter: (camera: THREE.PerspectiveCamera) => void; setInput: (partial: Partial<PilotControlInput>) => void; warpTo: (landmarkId: string) => boolean; lockOrbit: (landmarkId?: string) => boolean; breakOrbit: () => void; resumeCruise: () => void; update: (camera: THREE.PerspectiveCamera, dt: number, aspect: number) => PilotHudSnapshot; getSubMode: () => PilotSubMode }`
  - `export function createFlightPilot(landmarks: readonly StarLandmark[], cruiseWaypoints: readonly [number, number, number][], opts: { mobile: boolean }): FlightPilot`

- [ ] **Step 1: Write the failing tests in `tests/flightPilot.test.ts`**

Write tests covering all core mechanics and all Review Focus invariants:
1. `"starts in Autopilot Cruise on enter(), ignores passive corner cursor, and switches to manual on flight input"` — call `enter(cam)`, feed corner `lookX: 0.9, lookY: 0.9, activeSteering: false` for 30 frames → assert `subMode === "cruise"`, finite smooth forward travel; then feed `throttle: 1` → assert immediate transition to `subMode === "manual"`.
2. `"manual Hyperspace Boost accelerates speed, widens FOV within safe cap, drains capacitor, and recharges after release"` — enter manual, hold `boost: true, throttle: 1` for 180 frames → assert `boosting` true initially, `cam.fov` peaks `<= baseFov + 16.5`, `boostEnergy` drains near 0; release `boost: false` for 240 frames → assert `boostEnergy` recharges `> 0.5`.
3. `"manual pitch clamps to +-72 deg, roll auto-levels at rest, and sector perimeter steers ship back inward"` — pitch hard upward → assert `Math.abs(snap.pitchDeg) <= 72.1`; roll then release → assert `Math.abs(snap.rollDeg)` decays cleanly toward `0`; place camera past `86u` facing outward and step → assert `perimeterWarning === true` and radial distance stops growing / turns inward.
4. `"Quantum Warp to a planet transitions smoothly into Orbital Lock; warping to Black Hole settles in safe viewing orbit without capture"` — call `warpTo("planet-0")`, step 180 frames → assert `subMode === "orbit"` and `lockedLandmarkId === "planet-0"`, distance matches `planet-0.orbitRadius ± 1.5`; call `warpTo("blackhole")`, step 180 frames → assert `subMode === "orbit"`, `lockedLandmarkId === "blackhole"`, `blackHoleCaptured === false`, `blackHolePull === 0`.
5. `"flying manually inside Black Hole tidal zone ramps pull and triggers capture inside 6.8u"` — position camera at `bh.pos + (11, 0, 0)` facing `bh.pos`, thrust forward → assert `blackHolePull > 0` inside `16u` and `blackHoleCaptured === true` once distance `< 6.8u`.
6. `"survives huge tab-switch dt spikes and NaN steering inputs without NaN camera state"` — feed `dt = 5.0` and `steerX: Number.NaN, lookY: Number.NaN` → assert all camera position/quaternion/HUD fields remain finite.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/flightPilot.test.ts`  
Expected: FAIL with module not found for `../src/three/flightPilot.ts`.

- [ ] **Step 3: Implement `src/three/flightPilot.ts`**

Implement `createFlightPilot` using pre-allocated scratch `THREE.Vector3` / `THREE.Quaternion` / `THREE.Euler` / `THREE.Matrix4` objects (zero per-frame allocations) and exact spec values:
- `dt` clamped to `[0, 0.05]`; all numeric inputs sanitized with `Number.isFinite(v) ? v : 0`.
- `"cruise"` follows a closed `CatmullRomCurve3(cruiseWaypoints, true, "centripetal")` smoothly blended from the captured entry pose over the first `0.75s`, with subtle `±4°` passive head-look peek (`lookX`, `lookY`) that never cancels cruise; transitions to `"manual"` immediately when `activeSteering || Math.abs(throttle) > 0.05 || Math.abs(strafe) > 0.05 || Math.abs(roll) > 0.05 || boost`.
- `"manual"` runs assisted 6-DOF velocity (`baseCruise = 1.6`, max normal `12`, max boost `28`, reverse `-4`, boost capacitor drain `1 / 3.2` per sec, cooldown `0.6s`, recharge `1 / 4.5` per sec, FOV push `+16°` desktop / `+10°` mobile, pitch clamp `±72°`, assisted bank up to `±26°`, gentle roll auto-level `exp(-dt * 1.6)` when unrolled, soft perimeter turn-back beyond `78u`).
- `"warp"` arcs smoothly along a curved cubic interpolation over `1.35s..2.1s` (proportional to distance) toward the target landmark's standoff position (`pos + offset` at `orbitRadius` and `orbitElevation`), peaks FOV/streaks mid-warp, and enters `"orbit"` upon arrival.
- `"orbit"` circles the locked landmark smoothly (`0.22 rad/s`), keeping it framed slightly left-of-center (`~14%` horizontal screen offset on desktop so the right-side `FlightInspectCard` leaves the planet crystal-clear), and releases cleanly on `breakOrbit()` or thrust/boost input.
- Computes 3D→2D NDC projections for all 10 landmarks, finds the closest lockable landmark near screen center (`lockCandidateId`), computes nearest project planet proximity (`< 24u`) & stereo pan (`[-0.65, +0.65]`) for audio, and tracks Black Hole tidal pull (`16u → 6.8u`) & capture (`< 6.8u`, suppressed while in `"warp"` or `"orbit"`).

- [ ] **Step 4: Run all tests to verify they pass**

Run: `node --test tests/*.test.ts`  
Expected: PASS (all existing 14 tests + new layout & pilot tests green).

- [ ] **Step 5: Commit**

```powershell
git add src/three/flightPilot.ts tests/flightPilot.test.ts
git commit -m "feat(flight): add pure 6-DOF flight pilot engine and unit tests"
```

---

### Task 3: Lazy 3D Star System & Custom GLSL Black Hole Anomaly

**Files:**
- Create: `src/three/starSystem.ts`

**Interfaces:**
- Consumes: `STAR_LANDMARKS`, `type StarLandmark` from `./starSystemLayout`; `createPlanetBaker`, `createPlanetLook`, `type PlanetLook` from `./planets`; `createAstronaut`, `type Astronaut` from `./astronaut`; `projects` from `../data/content`
- Produces:
  - `export type StarSystem = { root: THREE.Group; update: (camera: THREE.PerspectiveCamera, time: number, dt: number, visibility: number) => void; getBakeProgress: () => number; dispose: () => void }`
  - `export function createStarSystem(renderer: THREE.WebGLRenderer, opts: { mobile: boolean; reduce: boolean }): StarSystem`

- [ ] **Step 1: Implement `src/three/starSystem.ts`**

Build the lazily instantiated playable star system inside one `THREE.Group`:
- **Staggered 1-per-frame Planet Baking:** Instantiate one shared `createPlanetBaker(renderer, { mobile })` and build all 6 project planets (`planet-0..5`) at their exact `STAR_LANDMARKS` positions using `createPlanetLook(proj.planet.palette, idx, lightV, lightW, center, radius, ringInfo)` (sphere + atmosphere shell + optional cloud shell + tilted ring + orbiting procedural moon, matching `voyage.ts` geometry richness). Keep a `nextBakeIndex = 0` cursor: each `update()` frame while `visibility > 0.01 && nextBakeIndex < 6 && !disposed`, bake exactly ONE planet (`baker.bake(...)`) and increment `nextBakeIndex` — so entering Flight Mode stays locked at 60fps with zero freeze. Each planet dynamically computes `lightW = normalize(-planetPos)` (lit by the glowing Galactic Core!) and updates `lightV = lightW.transformDirection(camera.matrixWorldInverse)` every frame so night-side city lights/auroras and sunlit atmospheric rims respond physically as you fly 360° around every planet!
- **World-Space EVA Crew Station (`eva` landmark):** Mount `createAstronaut({ tether: true, shadows: false })` (reusing the cached NASA GLB with zero network cost) inside two subtle counter-rotating holographic cyan telemetry rings + a tiny local fill `PointLight` (`intensity: 4, distance: 12`) so the gold visor gleams when you fly right up to the astronaut.
- **Custom GLSL Black Hole Anomaly (`Sagittarius Anomaly` at `blackhole` landmark):**
  - Event horizon pitch-black core sphere (`r = 1.65`, `MeshBasicMaterial({ color: 0x000000 })`).
  - Relativistic photon-ring Fresnel halo (`SphereGeometry(2.45, 48, 32)`, `BackSide` additive GLSL shader shifting warm amber-gold inner edge to violet-cyan outer halo).
  - Tilted swirling accretion disk (`RingGeometry(1.9, 6.2, 96, 4)`, custom GLSL multi-octave FBM plasma spiral shader with Keplerian inner differential spin, radial heat gradient from white-gold to violet-indigo, and Doppler beaming brightening the approaching limb).
  - Subtle billboarded gravitational-lensing Einstein halo plane (`PlaneGeometry(11, 11)`) always facing the camera for the signature *Interstellar* bent-light upper/lower arc!
- **Clean visibility & disposal:** `root.visible = visibility > 0.005`; smoothly fades planet/ring/halo opacities with `visibility`; `dispose()` sets `disposed = true`, aborts any remaining staggered bakes safely (Review Focus #5), disposes `baker`, all `PlanetLook` materials, geometries, Black Hole shaders, and astronaut resources.

- [ ] **Step 2: Type-check the build**

Run: `npx tsc -b`  
Expected: Exit code `0`, zero TypeScript errors.

- [ ] **Step 3: Commit**

```powershell
git add src/three/starSystem.ts
git commit -m "feat(flight): add lazy 3D star system with staggered planets and GLSL black hole"
```

---

### Task 4: Unified Bus, Galaxy Engine Integration & Spatial Pilot Audio

**Files:**
- Modify: `src/three/bus.ts`
- Modify: `src/three/corridor.ts`
- Modify: `src/three/props.ts`
- Modify: `src/three/galaxy.ts`
- Modify: `src/audio/engine.ts`

**Interfaces:**
- Consumes: `STAR_LANDMARKS`, `CRUISE_WAYPOINTS`, `PILOT_RELAY_POS` from `./starSystemLayout`; `createFlightPilot`, `type PilotControlInput`, `type PilotHudSnapshot` from `./flightPilot`; `createStarSystem`, `type StarSystem` from `./starSystem`
- Produces:
  - In `src/three/bus.ts`:
    - `export type ExperienceMode = "steady" | "pilot"`
    - `galaxyBus.getExperienceMode(): ExperienceMode`
    - `galaxyBus.setExperienceMode(next: ExperienceMode): void`
    - `galaxyBus.subscribeExperienceMode(fn: () => void): () => void`
    - `galaxyBus.isWebGLAvailable(): boolean`
    - `galaxyBus.setWebGLAvailable(ok: boolean): void`
    - `galaxyBus.subscribeWebGLAvailable(fn: () => void): () => void`
    - `galaxyBus.pilot: { setInput(partial: Partial<PilotControlInput>): void; warpTo(id: string): void; lockOrbit(id?: string): void; breakOrbit(): void; resumeCruise(): void; triggerPlunge(): void; subscribeHud(fn: (snap: PilotHudSnapshot) => void): () => void; subscribeBlackHole(fn: () => void): () => void }`
  - In `src/audio/engine.ts`:
    - `export type PilotAudioState = { speed: number; boosting: boolean; warping: boolean; nearestPlanetIndex: number; planetProx: number; planetPan: number; inspecting: boolean; blackHolePull: number }`
    - `soundEngine.setPilotAudio(state: PilotAudioState): void`
    - `soundEngine.stopPilotAudio(): void`
    - `soundEngine.playPilotTargetLock(): void`
    - `soundEngine.playPilotBoostIgnite(): void`

- [ ] **Step 1: Update `src/three/bus.ts`**

Replace `FlightMode` on the bus with `ExperienceMode = "steady" | "pilot"` (keep `cameraComposer.ts`'s `FlightMode` untouched so `tests/cameraComposer.test.ts` stays green!), add the reactive `webglAvailable` store (default `true`), and expose `galaxyBus.pilot` dispatching cleanly to the attached `Galaxy` instance + notifying HUD & Black Hole listeners.

- [ ] **Step 2: Update `src/three/corridor.ts` & `src/three/props.ts`**

- In `src/three/corridor.ts`: extend `Corridor.update(time, dt, dim, arrive, u, pilotRelayPos?: readonly [number, number, number])`. When `pilotRelayPos` is provided, position `landmarkMount` at `pilotRelayPos`, orient toward `(0, 0, 0)`, and keep `beaconVis = fade` (100% visible, full scale); when omitted (Steady mode), restore `layout.beaconPos` & `layout.beaconLookAt` and keep the existing `u ∈ [0.24..0.60]` fade window.
- In `src/three/props.ts`: add optional `pilotFade?: number` (`0..1`, default `1`) to `FlightFeedback`; smoothly scale/hide `astro.root` and `streaks` when `pilotFade < 0.02` so Pass 2 never overlaps the world-space EVA astronaut in Pilot Mode.

- [ ] **Step 3: Add spatial pilot audio methods to `src/audio/engine.ts`**

Implement `setPilotAudio`, `stopPilotAudio`, `playPilotTargetLock`, and `playPilotBoostIgnite` on `SpaceSoundEngine`:
- Ensure planet buffers preload when entering Pilot Mode (`this.preloadPlanets()`).
- Drive `space-glide` + `warp-cruise` smoothly from `speed`, `boosting`, and `warping`.
- Drive `PLANET_SOUND_IDS[nearestPlanetIndex]` with real-time `panner.pan` (`[-0.65, +0.65]`) and filter lift when `inspecting`, fading other planet channels smoothly to `0`.
- Trigger cooldown-gated `planet-lock` (`800ms`), `warp-jump` (`900ms`) on boost/warp ignite, and `blackhole-pinch` (`1800ms`) when `blackHolePull > 0.42`.
- `stopPilotAudio()` fades pilot glide/warp/planet channels cleanly back to `0` so Steady scroll audio takes over seamlessly.

- [ ] **Step 4: Wire `flightPilot` + lazy `starSystem` into `src/three/galaxy.ts`**

Update `Galaxy` interface (`setExperienceMode`, `pilot` command hooks, `onHudFrame`, `onBlackHole`) and `createGalaxy`:
- Keep Steady scroll rail always passing `mode: "steady"` into `composer.update(...)`.
- On `setExperienceMode("pilot")`:
  - Lazily instantiate `starSystem = createStarSystem(renderer, { mobile, reduce })` and add `starSystem.root` to `worldScene` on first entry.
  - Capture exact current `camera.position` & `camera.quaternion` via `pilot.enter(camera)` — zero jump!
  - Set `pilotBlend` target to `1`, pause scroll composer, ignore external `setPaused(true)` calls while `experienceMode === "pilot"` (so `Projects.tsx` can never stall flight if entered mid-Voyage), pass `PILOT_RELAY_POS` to `corridor.update`, and fade `pilotFade` on Pass 2 `props` to `0`.
  - Drive `dustMat` travel & streaks dramatically from `snap.speedUnits`, `snap.boosting`, and `snap.warping` (radial hyperspace starlight lines!).
  - Emit `snap` to HUD listeners every frame and drive `soundEngine.setPilotAudio(...)`; trigger `planet-lock` chime on `lockCandidateId` changes; fire `onBlackHole` once if `snap.blackHoleCaptured` flips `true` (resetting cleanly on exit).
- On `setExperienceMode("steady")`:
  - Blend camera smoothly from its current pilot pose back to the scroll-rail pose over `0.55s` (`exitBlend`), fade `starSystem` visibility back to `0`, restore `corridor` relay & Pass 2 `props`, and call `soundEngine.stopPilotAudio()`.
- Ensure `dispose()` disposes `starSystem` safely even mid-bake.

- [ ] **Step 5: Run tests & strict TypeScript check**

Run: `node --test tests/*.test.ts; if ($LASTEXITCODE -eq 0) { npx tsc -b }`  
Expected: All unit tests PASS, `tsc -b` exits `0`.

- [ ] **Step 6: Commit**

```powershell
git add src/three/bus.ts src/three/corridor.ts src/three/props.ts src/three/galaxy.ts src/audio/engine.ts
git commit -m "feat(flight): integrate pilot engine, star system, and spatial audio into galaxy"
```

---

### Task 5: Diegetic Aerospace Cockpit HUD & Orbital Inspect Drawer

**Files:**
- Create: `src/components/FlightInspectCard.tsx`
- Create: `src/components/FlightHud.tsx`

**Interfaces:**
- Consumes: `galaxyBus`, `type ExperienceMode` from `../three/bus`; `STAR_LANDMARKS`, `getLandmarkById`, `type StarLandmark` from `../three/starSystemLayout`; `type PilotHudSnapshot` from `../three/flightPilot`; `projects`, `profile`, `skillGroups` from `../data/content`; `soundEngine` from `../audio/engine`; `useAudio` from `../audio/useAudio`
- Produces:
  - `export function FlightInspectCard({ landmark, onBreakOrbit, onWarpNext, onJumpSection, onEnterSingularity }: { landmark: StarLandmark; onBreakOrbit: () => void; onWarpNext: (id: string) => void; onJumpSection: (sectionId: string) => void; onEnterSingularity: () => void }): JSX.Element`
  - `export function FlightHud({ onExit, onJumpSection }: { onExit: () => void; onJumpSection: (sectionId: string) => void }): JSX.Element`

- [ ] **Step 1: Implement `src/components/FlightInspectCard.tsx`**

Build the frosted aerospace glass Orbital Lock telemetry drawer (`.panel` glassmorphism, crisp right-aligned panel on `md+`, compact slide-up drawer on mobile, `pointer-events-auto`, accessible close/action buttons):
- **Project Planet (`kind === "planet"`):** Displays `MSN-00X`, status pill (`Live` / `Offline` / `WIP`), planet name, project title & summary, 3 highlights, tech stack chips, `Live Demo` & `GitHub` links, **`Next Planet →`** button (warps to next project planet), and **`Break Orbit [ESC]`**.
- **EVA Crew Station (`kind === "eva"`):** Displays Karl's title (`Full Stack Developer · BSCpE`), concise bio summary, top skill group tags, **`Open Full Bio & Skills`** button (`onJumpSection("about")`), and **`Break Orbit [ESC]`**.
- **Orbital Relay Beacon (`kind === "relay"`):** Displays comms uplink header, one-click **Copy Email** button (fires `soundEngine.playOutpostTx()`), GitHub & Facebook links, **`Open Contact Section`** (`onJumpSection("contact")`), and **`Break Orbit [ESC]`**.
- **Galactic Core (`kind === "core"`):** Displays mission overview telemetry, quick **`Tour First Planet (Sugbo)`** button, and **`Break Orbit [ESC]`**.
- **Sagittarius Anomaly (`kind === "blackhole"`):** Displays dramatic violet/amber tidal warning readout (`SCHWARZSCHILD PROXIMITY · 18.5 AU STANDOFF`), prominent glowing **`Enter Singularity`** button (`onEnterSingularity`), and **`Break Orbit [ESC]`**.

- [ ] **Step 2: Implement `src/components/FlightHud.tsx`**

Build the full-screen diegetic cockpit HUD (`fixed inset-0 z-50 select-none overflow-hidden`) following high-craft aerospace UI discipline:
- **Zero-rerender 60fps RAF bridge:** Subscribe once to `galaxyBus.pilot.subscribeHud(onFrame)`. Mutate DOM `style.transform`, text content, stroke dashoffset, and 3D marker positions via React refs inside `onFrame`; ONLY call `setState` when discrete values change (`subMode`, `lockedLandmarkId`, `lockCandidateId`, `perimeterWarning`, `hasPiloted`).
- **Diegetic Canopy & Warp Speed-Lines:** Subtle hairline curved canopy rails + radial boost edge lines (`pointer-events-none`) translating smoothly with `(hudShiftX, hudShiftY)` G-force inertia.
- **Top Telemetry Bar:**
  - Left: Live velocity readout (`0.18c` → `1.45c WARP`) + clickable flight mode chip (`AUTO CRUISE [C]` / `MANUAL PILOT` / `QUANTUM WARP` / `ORBIT LOCK`).
  - Center (hidden on tiny `< 420px` screens): Crisp SVG **Heading Compass Tape** (`N · 045 · E · 135 · S · 225 · W`) sliding smoothly with `headingDeg`.
  - Right: Compact Audio mute toggle (`M`) + high-contrast **`Exit Flight [ESC]`** pill button.
- **Center Boresight & 3D Landmark Reticles:**
  - Minimalist spacecraft boresight + subtle roll-rotating artificial horizon arc ticks.
  - 10 lightweight ref-driven 3D landmark markers (`translate3d(x, y, 0)`): subtle diamond pip for distant landmarks, animated aerospace corner brackets + name + distance (`14.2 AU`) + clickable **`[F] ORBIT`** pill for the active `lockCandidateId`, and viewport-edge directional chevrons when the target/nearest landmark is off-screen.
- **Controls & Input Handling:**
  - Keyboard: `W/S` throttle, `A/D` strafe, `Q/E` roll, `ArrowUp/Down/Left/Right` steer pitch/yaw, `Shift`/`Space` Hyperspace Boost (fires `playPilotBoostIgnite()`), `F` or `Enter` lock orbit on candidate, `C` resume Autopilot Cruise, `1–9` & `0` Quantum Warp to landmark, `M` toggle audio, `Esc` breaks Orbit Lock first (if orbiting) or exits Flight Mode cleanly.
  - Desktop Pointer: Passive `pointermove` updates gentle cockpit head-look (`lookX`, `lookY`); left-click **drag** on the open flight surface (ignored when starting on any button/link/card!) drives smooth pitch/yaw steering (`steerX`, `steerY`, `activeSteering: true`).
  - Mobile Touch (`< 768px` / coarse pointer): Translucent bottom-left virtual flight thumbstick (pointer capture drag steers pitch/yaw + gentle auto-forward thrust) + bottom-right hold-to-**BOOST** & tap-to-**ORBIT** circular touch pads + compact bottom waypoint switcher pill.
- **Bottom Navigation Bar (Desktop):**
  - Left: Boost Capacitor energy bar + holdable **`BOOST [SHIFT]`** pill.
  - Center: Compact clickable **Waypoint Strip** (`1 Core · 2 EVA · 3 Relay · 4 Sugbo · 5 Volta · 6 Calendra · 7 Echo · 8 Ignis · 9 Medica · 0 Anomaly`) with active/locked highlight.
  - Right: Subtle control hint bar that gently fades to low opacity after the user starts piloting.
- **Perimeter Warning Toast:** Subtle pulsing amber top-center pill (`SECTOR PERIMETER — AUTO-RETURN ENGAGED`) when `perimeterWarning` is true.

- [ ] **Step 3: Type-check the build**

Run: `npx tsc -b`  
Expected: Exit code `0`, zero TypeScript errors.

- [ ] **Step 4: Commit**

```powershell
git add src/components/FlightInspectCard.tsx src/components/FlightHud.tsx
git commit -m "feat(flight): add diegetic inertial cockpit HUD and orbital inspect drawer"
```

---

### Task 6: Entry Points, App Lifecycle & End-to-End Verification

**Files:**
- Modify: `src/components/GalaxyBackground.tsx`
- Modify: `src/components/Nav.tsx`
- Modify: `src/components/Hero.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `galaxyBus` (`getExperienceMode`, `setExperienceMode`, `subscribeExperienceMode`, `isWebGLAvailable`, `setWebGLAvailable`, `subscribeWebGLAvailable`, `pilot.subscribeBlackHole`) from `./three/bus`; `FlightHud` from `./components/FlightHud`; `holdScroll`, `snapSmoothScroll` from `./smoothScroll`; `notifyTeleport` from `./scrollKinematics`
- Produces: Complete wired user experience across Steady recruiter scroll and Cinematic Space Flight.

- [ ] **Step 1: Wire WebGL availability in `src/components/GalaxyBackground.tsx`**

Call `galaxyBus.setWebGLAvailable(true)` when `createGalaxy` succeeds and `galaxyBus.setWebGLAvailable(false)` inside `useFallback` so `Nav` and `Hero` hide Space Flight triggers automatically if WebGL is unavailable.

- [ ] **Step 2: Upgrade entry triggers in `src/components/Nav.tsx` & `src/components/Hero.tsx`**

- In `src/components/Nav.tsx`: replace `FlightToggle` with a crisp **`Space Flight`** button (`aria-label="Enter Cinematic Space Flight mode"`, spacecraft/horizon SVG icon + `"Space Flight"` label on `sm+`, compact icon on mobile) that calls `soundEngine.playUiConfirm()` and `galaxyBus.setExperienceMode("pilot")`. Hide cleanly when `useReducedMotion()` is true or `!webglAvailable`.
- In `src/components/Hero.tsx`: add a refined secondary aerospace glass pill button (`✦ Space Flight`) in the Hero action row right alongside `Contact` (hidden when `reduce || !webglAvailable`), calling `soundEngine.playUiConfirm()` and `galaxyBus.setExperienceMode("pilot")`.

- [ ] **Step 3: Wire Space Flight lifecycle & Black Hole bridge in `src/App.tsx`**

Subscribe to `galaxyBus.subscribeExperienceMode` in `App.tsx`:
- When `pilot` (`mode === "pilot"`):
  - Save `savedScrollY = window.scrollY`, call `holdScroll(true)`, lock `document.documentElement.style.overflow = "hidden"`, and force `galaxyBus.dim.set(1)` + `galaxyBus.pause(false)` (Review Focus #1 — works cleanly even if entered mid-Voyage!).
  - Fade `<Nav>`, `<main>`, `<footer>`, `<ScrollProgress>`, `<Reticle>`, `<Shockwave>` smoothly to `opacity: 0` with `inert` and `pointer-events-none`.
  - Render `<FlightHud onExit={exitFlight} onJumpSection={jumpToSection} />` inside `<AnimatePresence>`.
- When exiting (`exitFlight()`):
  - Set `galaxyBus.setExperienceMode("steady")`, unlock `document.documentElement.style.overflow = ""`, call `holdScroll(false)`, restore `savedScrollY` via `notifyTeleport()` + `window.scrollTo({ top: savedScrollY, behavior: "instant" })` + `snapSmoothScroll(savedScrollY)`.
- When `jumpToSection(sectionId)` is invoked from an Orbital Inspect Card:
  - Exit flight mode, unlock scroll, locate `#sectionId`, call `notifyTeleport()`, scroll cleanly to that section, and snap Lenis.
- Subscribe to `galaxyBus.pilot.subscribeBlackHole`: when triggered inside Space Flight (either flying into `< 6.8u` or clicking `Enter Singularity`), exit flight mode cleanly (`setExperienceMode("steady")`, restore overflow) and trigger `setFalling(true)` to launch the existing `<BlackHole />` relativistic plunge → Big Bang replay!

- [ ] **Step 4: Run full unit test suite & strict production build**

Run: `node --test tests/*.test.ts; if ($LASTEXITCODE -eq 0) { npm run build }`  
Expected: All unit tests PASS (`tests/starSystemLayout.test.ts`, `tests/flightPilot.test.ts`, plus all 14 existing tests) and `tsc -b && vite build` exits `0`.

- [ ] **Step 5: Live desktop (`1440×900`) & mobile (`390×844`) browser verification**

Start the Vite dev server and verify live in the browser:
1. Steady recruiter default still loads cleanly with `0` console/WebGL errors and shows the new `Space Flight` pill in Navbar + Hero.
2. Click `Space Flight` → HTML cards fade out smoothly, cockpit HUD mounts with live velocity/heading/3D target markers, staggered planet baking completes cleanly with `0` WebGL errors, and Autopilot Cruise holds steady without corner-cursor whip.
3. Fire keyboard flight (`W`, `Shift` boost) + click `4 Sugbo` and `6 Calendra` waypoints → confirm Quantum Warp + Orbital Lock + aerospace glass inspect drawer + glowing ringed/atmospheric planets.
4. Click `0 Anomaly` → confirm safe standoff viewing orbit over the custom GLSL Black Hole accretion disk with the `Enter Singularity` card (no premature plunge).
5. Enter Space Flight while scrolled inside `#projects` (Voyage) → confirm galaxy un-pauses/un-dims and `Exit Flight` returns cleanly to `#projects`.
6. Check mobile `390×844` Space Flight HUD layout (thumbstick, boost/inspect buttons, top bar, zero horizontal overflow).

- [ ] **Step 6: Final commit**

```powershell
git add src/components/GalaxyBackground.tsx src/components/Nav.tsx src/components/Hero.tsx src/App.tsx
git commit -m "feat(flight): wire Space Flight entry points, lifecycle, and Black Hole plunge"
```
