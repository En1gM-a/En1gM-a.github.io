# Material-True Textured Planets & Oriented Close-Flyby Autopilot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Elevate all 6 planets to crisp, material-true close-up texture realism (2K normals, 2K satellite clouds, true 3D tangent-gradient micro-relief masked by material physics, visible cratered basalt on *Ignis*) AND upgrade Explore Space Autopilot (`"cruise"`) into an oriented, gaze-tracking 10-landmark close-flyby Grand Tour covering every planet, the EVA Station, Orbital Relay, Galactic Core, and a safe grazing swoop past the Black Hole accretion disk.

**Architecture:** Two cleanly decoupled tracks sharing zero merge risk:
1. **Track A — Material-True Planet Texture Upgrade (`scripts/bake-planets.py`, `public/textures/planets/**`, `src/three/planets.ts`):** Re-bake desktop `normal.webp` and `clouds.webp` at full `2048×1024` with calibrated angular normal relief (`25°–40°` land ridges, `10°–18°` gas storm terraces, lifted weathered charcoal basalt on *Ignis*) while keeping `0.50..1.0` Safari-safe alpha packing; add true 3-tap 3D tangent-gradient micro-bump in `surfaceFragment` (strictly zero on mirror oceans, strong on rock/land, subtle wind-sheared filaments on gas giants), crisper directional lighting contrast, magma rim-raking onto *Ignis* crater walls, and 3D puffy cloud-top self-lighting.
2. **Track B — Oriented Close-Flyby Autopilot (`src/three/starSystemLayout.ts`, `src/three/flightPilot.ts`, `tests/starSystemLayout.test.ts`, `tests/flightPilot.test.ts`):** Replace the distant blind circle (`CRUISE_WAYPOINTS`) with a curated closed 10-landmark Grand Tour (`CRUISE_WAYPOINTS` + `CRUISE_TOUR_STOPS`) that sweeps smoothly at sunlit/three-quarter close flyby range past every single landmark, dynamically tracks each subject with damped gaze blending, slows down smoothly for intimate 4–6s flybys and accelerates briskly across open space, banks authentically into horizontal spline curvature, and strictly clears every planet surface/ring and the Black Hole's `16.0u` tidal capture zone.

**Tech Stack:** Blender 5.3.0 (Cycles OptiX/CUDA + numpy), TypeScript (strict), Three.js `0.186.1`, `animejs` `4.5.0`, Node `v24.18.0` (`node --test`).

**Spec:** Extends `docs/superpowers/specs/2026-12-08-realistic-planets-design.md` and `docs/superpowers/specs/2026-12-06-cinematic-space-flight-design.md`.

## Global Constraints

- **Zero Steady-mode initial load impact:** `0 KB` planet textures/GLB fetched on initial Hero landing and `0 ms` added boot delay (all planet assets stay deferred inside `createPlanetBaker`).
- **Lazy texture budget:** Upgraded desktop `2K` normal + `2K` clouds total across all 6 worlds strictly `<= 4.2 MB` (`<= 1.1 MB` mobile `-m.webp`); `public/models/planet-kit.glb` unchanged at `113.9 KB`.
- **Safari/iOS WebKit alpha safety:** Preserve `0.50..1.0` alpha packing in `bake-planets.py` and `decodeMask` / `decodePackedAlpha`.
- **Zero breaking API changes:** Keep `createFlightPilot(landmarks, cruiseWaypoints, { mobile })`, `CRUISE_WAYPOINTS`, `createPlanetLook`, and `createPlanetBaker` signatures compatible so `src/three/galaxy.ts` and `src/components/FlightHud.tsx` require **zero edits**.
- **Zero new dependencies & zero new WebGL contexts.**
- **Autopilot safety invariants:** Across 100% of the closed tour (`u ∈ [0, 1)`), the ship MUST stay `>= lm.radius * 2.0` from every landmark center (clearing *Calendra*/*Echo* outer rings `2.22 * r` cleanly via elevated pass) AND strictly outside the Black Hole tidal pull zone (`dist >= 16.5u > tidalRadius 16.0u`, `blackHolePull === 0`, `blackHoleCaptured === false`).
- **Verification:** `npm run build`, `node --test tests/*.test.ts`, Blender normal-tilt verification, and live browser inspection of both textured planets and Autopilot flybys (planets + EVA + Relay + Black Hole) with zero console/WebGL errors.

## Review Focus

1. **Autopilot Black Hole accidental capture:** A tight spline curve chord between waypoints near the Black Hole could dip inside `tidalRadius = 16.0u` or `captureRadius = 6.8u` — a full-loop dense curve clearance test (400 samples across `u ∈ [0, 1)`) must guarantee `dist >= 16.5u` and `blackHoleCaptured === false` across an entire cruise loop (pinned in Task 3 & Task 4).
2. **Autopilot camera whip-pan or gimbal flip at close flyby:** When sweeping closely past a landmark (`~6–9u`) and releasing gaze toward the next stop, raw `lookAt` switching would snap abruptly or roll-flip if passing straight overhead — requires smooth Gaussian gaze weight + damped quaternion slerp (`1 - exp(-dt * 3.8)`) + no vertical zenith passes (pinned in Task 4).
3. **Autopilot handoff to manual flight & re-entry (`enter` / `resumeCruise`):** Taking manual control mid-flyby (dragging or pressing WASD) must hand off smoothly at current heading/speed without camera pop, and pressing `C` / `resumeCruise()` from anywhere in the sector must blend cleanly onto the nearest tour point without cutting straight through a planet or the Black Hole (pinned in Task 4).
4. **Over-bumping oceans or gas giants into sandpaper:** 3D micro-relief must be strictly masked to `0.0` on liquid oceans (`1.0 - surfaceMask` on *Sugbo*/*Medica*) and elongated/subtle (`<= 0.16`) on gas giants so oceans stay mirror-smooth and gas giants look fluid, never rocky (pinned in Task 2).
5. **Ignis dark-hemisphere crater readability vs. neon washout:** Lifting *Ignis*'s charcoal basalt albedo & magma rim-raking must make its craters unmistakable up close without turning its night side grey/washed out or clipping magma into flat white (pinned in Task 1, Task 2 & Task 5).

---

### Task 1: Upgrade Blender 5.3 Pipeline for Crisp 2K Normals, 2K Clouds & Material-True Micro-Detail (`scripts/bake-planets.py`)

**Files:**
- Modify: `scripts/bake-planets.py`
- Regenerate: `public/textures/planets/<slug>/{albedo,normal[,clouds]}[-m].webp`

**Interfaces:**
- Consumes: Existing `PLANETS` palette definitions and `0.50..1.0` Safari-safe `quantize_alpha_mask` contract.
- Produces:
  - `albedo.webp` (`2048×1024`), `normal.webp` (`2048×1024`, OpenGL `+Y` tangent normal RGB + quantized cavity AO in `0.50..1.0` alpha), `clouds.webp` (`2048×1024` RGB for `sugbo` & `medica`).
  - Mobile tier `-m.webp` (`1024×512` albedo, `1024×512` normal for crisp mobile close-ups or `512×256` if needed to stay `<= 1.1 MB`, `1024×512` clouds).

- [ ] **Step 1: Upgrade normal map resolution (`2048×1024` desktop) and calibrate per-planet relief & albedo crispness in `scripts/bake-planets.py`**
  - Export desktop `normal.webp` directly at `2048×1024` (`quality=90`, quantized AO `levels=19`) instead of downsampling to `1024×512`, and export mobile `normal-m.webp` at `512×256` (`quality=88`).
  - Export `clouds.webp` at `2048×1024` (`quality=84`) desktop / `1024×512` (`quality=80`) mobile with `Detail=12`, crisper billowing cumulus ridges (`RIDGED_MULTIFRACTAL` mixed into cumulus tops) and delicate wispy cirrus filaments.
  - Tune per-planet `normal_strength` and high-frequency geology:
    - `sugbo`: `normal_strength = 3.1`, deepen open-ocean vs. reef contrast, sharpen coastal mountain ridges & dendritic drainage valleys so land `p90` normal tilt lands in `24°–38°` (oceans stay `0.0°`).
    - `medica`: `normal_strength = 3.2`, sharpen fjord scarps & terraced alpine peaks (`p90` land tilt `25°–40°`, oceans `0.0°`).
    - `volta`: `normal_strength = 1.55`, add higher-frequency Juno-style turbulent curling micro-eddies (`scale=12.0, detail=12`) along jet boundaries (`p90` tilt `10°–18°`).
    - `calendra`: `normal_strength = 1.25`, add finer high-frequency laminar methane wind filaments & crisp cirrus ridges (`p90` tilt `8°–15°`).
    - `echo`: `normal_strength = 1.40`, sharpen fine chevron billow ribs & swirling orchid cloud threads (`p90` tilt `9°–16°`).
    - `ignis`: `normal_strength = 2.30`, lift weathered charcoal-basalt/ash/iron-oxide highland colors (`obsidian` `0.11, 0.068, 0.056`, `ash_grey` `0.26, 0.17, 0.135`, `iron_rust` `0.44, 0.18, 0.085`) and add crisp crater-rim bevel detail so basalt craters are clearly legible on both sunlit and twilight zones!

- [ ] **Step 2: Run Blender 5.3 bake + Cycles preview sheet + automated normal-tilt & byte-budget audit**
  Run:
  ```powershell
  & "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --factory-startup --python-exit-code 1 -P "scripts\bake-planets.py" -- --out-root "public" --preview-dir "<scratch_dir>\planet-previews-v2"
  ```
  Expected:
  - Exit `0`, `"ok": true`.
  - `desktop_texture_kb <= 4200`, `mobile_texture_kb <= 1150`.
  - Automated tilt check confirms: `sugbo`/`medica` land `p90 ∈ [22°, 42°]`, `volta`/`calendra`/`echo` `p90 ∈ [8°, 20°]`, `ignis` `p90 ∈ [35°, 65°]`.
  - Inspect rendered `planets-beauty-sheet.png` visually via `read_file` to confirm crisp 2K texture detail across all 6 planets.

- [ ] **Step 3: Commit regenerated 2K texture assets & baker**
  `git add scripts/bake-planets.py public/textures/planets && git commit -m "feat(planets): bake 2K tangent normals, 2K clouds, and sharper material-true geology"`

---

### Task 2: Add Material-True 3D Tangent-Gradient Micro-Relief & Lighting Contrast (`src/three/planets.ts`)

**Files:**
- Modify: `src/three/planets.ts`

**Interfaces:**
- Consumes: `2048×1024` `albedo.webp`, `normal.webp`, `clouds.webp` and `decodeMask` (`0.50..1.0`).
- Produces: Unchanged `PlanetLook` / `createPlanetLook` / `createPlanetBaker` exports.

- [ ] **Step 1: Add true 3-tap analytical 3D tangent-gradient micro-bump in `surfaceFragment`**
  - Replace the flat scalar `tN.x += (micro1 - 0.5) * grainK` with a genuine analytical 3D micro-height function `microHeight(vec3 sp, int kind)` (2-octave ridged rocky/terrain micro-detail for living/molten worlds, longitude-stretched smooth wind filaments for gas giants) evaluated at `sp`, `sp + tObj * eps`, and `sp + bObj * eps` (`eps = 0.0045`, passing `vTangentO` / `vBitangentO` or computing `tObj`/`bObj` directly from `sp` in fragment!).
  - Mask micro-bump strength strictly by material physics:
    - Living (`uKind == 1`): `mix(0.42, 0.0, surfaceMask)` — **strictly `0.0` on liquid oceans**, crisp rocky mountain/coastline grit on land!
    - Molten (`uKind == 2`): `mix(0.50, 0.04, surfaceMask)` — jagged craggy basalt & craters on crust, smooth molten lava inside veins!
    - Gas (`uKind == 0`): `0.15` along stretched longitudinal wind filaments (silky cloud-deck depth, never rocky!).
  - Combine baked 2K tangent normal (`tN.xy * normalGain`, where `normalGain = uKind == 0 ? 1.15 : 1.25`) with the 3D tangent micro-gradient before normalizing into view-space `N`.

- [ ] **Step 2: Sharpen directional lighting contrast, *Ignis* crater magma-raking, and 3D cloud-top relief**
  - In `surfaceFragment`: blend Lambertian and Oren-Nayar diffuse (`float diff = mix(max(dot(N, L), 0.0), orenNayar(N, L, V, rough), 0.38);`) so every 2K normal-mapped mountain ridge, crater rim, and storm terrace pops with crisp sunlit vs. shaded relief.
  - On *Ignis* (`uKind == 2`): add normal-aware fiery magma bounce (`float slopeRim = clamp(length(tN.xy) * 1.4, 0.0, 1.0);` modulated by proximity to active fissures & `1.0 - cavityAo`) plus subtle warm crater-edge raking (`col += albedo * (0.045 * aoShade)` subtle starlight lift + `vec3(1.0, 0.32, 0.06) * rimRake`) so *Ignis*'s basalt craters read unmistakably even from grazing/dark orbit angles without washing out the night hemisphere.
  - In `cloudFragment`: sample a tiny sun-tangent offset `uv1 + vec2(dot(L, Tv), dot(L, Bv)) * 0.0022` to compute subtle self-shadowing (`cloudRelief = clamp((c1.r - cSun.r) * 2.2 + 0.5, 0.0, 1.0)`), giving cumulus cloud towers authentic 3D sunlit silver tops and cool shaded edges!

- [ ] **Step 3: Build & unit test check**
  Run: `npm run build && node --test tests/*.test.ts`
  Expected: Zero TS errors, clean Vite build, all 39 tests pass.

- [ ] **Step 4: Commit**
  `git add src/three/planets.ts && git commit -m "feat(planets): add material-masked 3D micro-relief, sharper raking contrast, and 3D cloud self-shading"`

---

### Task 3: Curated 10-Landmark Close-Flyby Grand Tour Layout + Clearance Tests (`src/three/starSystemLayout.ts`)

**Files:**
- Modify: `src/three/starSystemLayout.ts`
- Modify: `tests/starSystemLayout.test.ts`

**Interfaces:**
- Produces in `src/three/starSystemLayout.ts`:
  - Upgraded `CRUISE_WAYPOINTS: readonly [number, number, number][]` (curated closed 12–16 control-point spline sweeping close by ALL 10 landmarks: EVA Station, Sugbo, Volta, Calendra, Echo, Ignis, Orbital Relay, Medica, Galactic Core, and safe Black Hole grazing swoop).
  - `export type CruiseFocusStop = { landmarkId: string; uHint?: number; focusRange: number; slowRange: number; gazeStrength: number }`
  - `export const CRUISE_TOUR_STOPS: readonly CruiseFocusStop[]` (defines exact gaze-tracking envelope and flyby linger radius for each of the 10 elements).

- [ ] **Step 1: Write failing Grand Tour coverage & safety clearance tests in `tests/starSystemLayout.test.ts`**

```ts
test("CRUISE_WAYPOINTS forms an oriented close-flyby Grand Tour passing near all 10 landmarks with strict Black Hole & surface clearance", () => {
  const curve = new THREE.CatmullRomCurve3(
    CRUISE_WAYPOINTS.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    true,
    "centripetal",
  )
  const samples = 400
  const pts = Array.from({ length: samples }, (_, i) => curve.getPointAt(i / samples))

  for (const lm of STAR_LANDMARKS) {
    const center = new THREE.Vector3(...lm.pos)
    let minD = Infinity
    for (const pt of pts) minD = Math.min(minD, pt.distanceTo(center))

    // Must actually swoop close enough to admire every single element up close!
    const maxFlybyDist = lm.kind === "blackhole" ? 21.5 : lm.kind === "core" ? 18.5 : lm.orbitRadius * 1.25
    assert.ok(minD <= maxFlybyDist, `${lm.id} flyby too far (${minD.toFixed(2)}u > ${maxFlybyDist.toFixed(2)}u)`)

    // Must safely clear every surface, planetary ring, and the Black Hole tidal capture zone!
    const minSafeDist =
      lm.kind === "blackhole"
        ? (lm.tidalRadius ?? 16) + 0.8
        : lm.kind === "core"
          ? 12.0
          : lm.radius * 2.15
    assert.ok(minD >= minSafeDist, `${lm.id} flyby dangerously close (${minD.toFixed(2)}u < ${minSafeDist.toFixed(2)}u)`)
  }

  assert.equal(CRUISE_TOUR_STOPS.length, 10)
})
```

- [ ] **Step 2: Run test to verify failure (RED)**
  Run: `node --test tests/starSystemLayout.test.ts`
  Expected: FAIL (`CRUISE_TOUR_STOPS` missing / Black Hole & landmarks fail `maxFlybyDist`).

- [ ] **Step 3: Author the 10-landmark close-flyby `CRUISE_WAYPOINTS` and `CRUISE_TOUR_STOPS` in `src/three/starSystemLayout.ts`**
  - Order the closed scenic loop cleanly with zero backtracking or tight loops:
    `EVA Station` → `Sugbo` → `Volta` → `Calendra` (elevated ring skim) → `Echo` (elevated ring skim) → `Ignis` (three-quarter sunlit/terminator skim) → `Orbital Relay` → `Medica` → `Galactic Core` (elevated bulge overlook) → `Black Hole Anomaly` (entry transit → safe grazing arc at `~18.4u` above the tilted accretion disk → smooth exit arc) → back to `EVA Station`.
  - Keep every waypoint inside `SECTOR_PERIMETER_RADIUS - 12` (`< 66u`) and smooth chord distances so `CatmullRomCurve3(..., true, "centripetal")` never loops or kinks.

- [ ] **Step 4: Run test to verify pass (GREEN)**
  Run: `node --test tests/starSystemLayout.test.ts`
  Expected: PASS (2/2).

- [ ] **Step 5: Commit**
  `git add src/three/starSystemLayout.ts tests/starSystemLayout.test.ts && git commit -m "feat(flight): add 10-landmark close-flyby Grand Tour waypoints and clearance tests"`

---

### Task 4: Upgrade Autopilot Cruise into an Oriented, Gaze-Tracking, Variable-Paced Flyby Controller (`src/three/flightPilot.ts`)

**Files:**
- Modify: `src/three/flightPilot.ts`
- Modify: `tests/flightPilot.test.ts`

**Interfaces:**
- Consumes: `STAR_LANDMARKS` (passed via `landmarks` param) and `CRUISE_WAYPOINTS` (passed via `cruiseWaypoints` param) — keeps `createFlightPilot(landmarks, cruiseWaypoints, { mobile })` signature 100% backwards-compatible (optional 4th/config param unnecessary since `landmarks` already carries `pos`, `radius`, `orbitRadius`, `lockRange`, `kind`!).
- Produces: Pure helper export `computeCruiseGuidance(...)` (or tested directly through `createFlightPilot`) providing:
  - **Dynamic Subject-Locked Gaze Blending:** Finds the strongest nearby landmark within `focusRange` (`kind === "blackhole" ? 28 : kind === "core" ? 24 : lm.orbitRadius * 2.15`) that isn't far behind the ship (`dot(toLandmark, tangent) > -0.45`), computes a smooth Gaussian/smoothstep gaze weight (`0..0.86`), and blends the look target smoothly from tangent look-ahead → landmark center (with slight golden-ratio framing offset so the landmark glides majestically across the viewport instead of dead-locking mechanically).
  - **Smooth Damped Orientation:** Slerps `quat` smoothly toward `targetQuat` (`1 - Math.exp(-dt * 3.8)` after initial `cruiseBlend` finishes) so transitions between gaze tracking and open-space transit have zero whip-pan!
  - **Variable Cinematic Pacing (Fast Transit → Slow Close-Up Linger):** Computes real arc-length speed (`arcLen = cruiseCurve.getLength()`), cruising briskly at `11.5 u/s` (`+3.5°` FOV) in open deep space between elements and decelerating smoothly to `3.6 u/s` (calm FOV) as the ship passes closely by any planet, astronaut, relay, or Black Hole—so every landmark gets ~4–6 seconds of close-up appreciation!
  - **Curvature-Driven Authentic Banking:** Measures horizontal turn curvature from `tangent(u)` vs `tangent(u + 0.025)` (`cross(t0, t1).y`), banking smoothly up to `±14°` (`0.24 rad`) into every turn around planets and the Black Hole!
  - **Safe `resumeCruise()` / `enter()` Blend:** Samples `findNearestCruiseU(pos)` at 120 samples (up from 48 for higher tour fidelity) and smoothly blends position & quaternion over ~1.4s.

- [ ] **Step 1: Write failing Autopilot orientation, variable pacing & full-loop safety tests in `tests/flightPilot.test.ts`**

```ts
test("oriented Autopilot Cruise sweeps close to all 10 landmarks, faces each during flyby, slows down up close, and never gets captured by the Black Hole", () => {
  const pilot = createFlightPilot(STAR_LANDMARKS, CRUISE_WAYPOINTS, { mobile: false })
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 360)
  cam.position.set(14.5, 4.8, 19.8)
  cam.lookAt(19, 3.5, 16)
  pilot.enter(cam)

  const minDists = new Map<string, number>()
  const bestAlignment = new Map<string, number>()
  let minCruiseSpeed = Infinity
  let maxCruiseSpeed = 0

  // Simulate ~130 seconds of full Grand Tour cruise (dt = 0.05s -> 2600 ticks)
  const fwd = new THREE.Vector3()
  const toLm = new THREE.Vector3()
  for (let step = 0; step < 2600; step++) {
    const snap = pilot.update(cam, 0.05, 16 / 9)
    assert.equal(snap.subMode, "cruise")
    assert.equal(snap.blackHoleCaptured, false, "Autopilot must never fall into the Black Hole")
    assert.equal(snap.blackHolePull, 0, "Autopilot must stay safely outside Black Hole tidal zone")
    if (step > 40) {
      minCruiseSpeed = Math.min(minCruiseSpeed, snap.speedUnits)
      maxCruiseSpeed = Math.max(maxCruiseSpeed, snap.speedUnits)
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
    assert.ok(align > 0.72, `Autopilot failed to orient camera toward ${lm.id} during close flyby (dot=${align.toFixed(2)})`)
  }
  assert.ok(minCruiseSpeed < 5.5 && maxCruiseSpeed > 8.5, `Expected variable flyby pacing (min=${minCruiseSpeed.toFixed(1)}, max=${maxCruiseSpeed.toFixed(1)})`)
})
```

- [ ] **Step 2: Run test to verify failure (RED)**
  Run: `node --test tests/flightPilot.test.ts`
  Expected: FAIL (old cruise misses landmarks, doesn't orient camera toward them, and has fixed `4.6 u/s` speed).

- [ ] **Step 3: Implement oriented gaze-tracking, variable arc-length speed pacing, and curvature banking inside `subMode === "cruise"` in `src/three/flightPilot.ts`**
  - Precompute `cruiseLength = Math.max(1, cruiseCurve.getLength())` once in `createFlightPilot`.
  - Keep zero per-frame allocations (reuse existing scratch vectors + add 2 scratch `Vector3`s for `cruiseLookTarget` & `cruiseTangent`).
  - Smoothly damp `cruiseSpeed` (`3.8 u/s` close-up linger → `11.5 u/s` open-space transit), advance `cruiseU = (cruiseU + (cruiseSpeed * dt) / cruiseLength) % 1`, smoothly track the strongest nearby landmark within its focus envelope, slerp `quat` with exponential damping `1 - Math.exp(-dt * 3.8)` (avoiding any whip-pan on landmark handoff), and compute authentic curvature roll clamped to `±0.24 rad`.
  - Verify existing tests (`enter()`, passive corner cursor ignored, manual takeover on flight input, boost, perimeter, warp, Black Hole manual capture, NaN/dt resilience) all stay green!

- [ ] **Step 4: Run full test suite & build (GREEN)**
  Run: `npm run build && node --test tests/*.test.ts`
  Expected: Build passes with zero errors; ALL tests (`>= 41`) pass!

- [ ] **Step 5: Commit**
  `git add src/three/flightPilot.ts tests/flightPilot.test.ts && git commit -m "feat(flight): upgrade Autopilot Cruise to oriented gaze-tracking 10-landmark close-flyby tour"`

---

### Task 5: End-to-End Live Browser Visual Verification (Textured Planets + Oriented Autopilot Tour)

- [ ] **Step 1: Start production preview (`npx vite preview --port 4173 --strictPort`) and inspect via browser subagent**
  - Confirm `0` lazy planet requests at Hero landing (`0 KB` initial boot delta).
  - Enter **Explore Space** and stay hands-off in **AUTO CRUISE**: watch & screenshot the oriented Autopilot sweeping up close past **EVA Station**, **Sugbo**, **Calendra** (rings + 3D boulders), **Ignis** (cratered basalt + glowing lava!), and the **Black Hole Anomaly** accretion disk — verifying smooth gaze orientation, zero accidental Black Hole plunge, and crisp 2K texture detail!
  - Also inspect **Projects Voyage** (*Sugbo* & *Ignis* close-up Inspect) and verify `0` console errors / `0` WebGL warnings / `0` 404s.
- [ ] **Step 2: Stop preview server, run fresh final build + `node --test tests/*.test.ts`, and report exact numbers & screenshots.**
