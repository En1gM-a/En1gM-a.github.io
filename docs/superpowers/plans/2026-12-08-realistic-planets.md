# Realistic Planets Stage 2 (Runtime Three.js + anime.js) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **PREREQUISITE GATE:** Do NOT begin Stage 2 edits until the concurrent website performance session (`docs/superpowers/specs/2026-12-08-performance-ui-optimization-design.md`) has finished its edits (especially to `src/three/voyage.ts`). Stage 1 offline Blender assets (`public/textures/planets/**` and `public/models/planet-kit.glb`) are already generated and QA-verified.

**Goal:** Wire the Blender 5.3 Cycles-baked RGBA WebP planet maps and sculpted `planet-kit.glb` orbital meshes into the shared Three.js physical planet shader, Explore Space (`starSystem.ts`), and Projects Voyage (`voyage.ts`) with `anime.js` orbital approach choreography and zero initial boot overhead.

**Architecture:** All 6 worlds render through an upgraded shared physical shader in `src/three/planets.ts` (analytical spherical tangent-space normal mapping, Oren-Nayar diffuse, GGX roughness specular, cavity AO, dual-tone Rayleigh/Mie atmosphere, altitude-parallax drifting clouds, Henyey-Greenstein backlit rings, and shadowed instanced ring boulders). `createPlanetBaker` defers WebP fetching until a planet's `setTime(t)` ticks past initial warm-up (`t > 0.05`), shares decoded `ImageBitmap`/`HTMLImageElement` promises across renderers, and owns/disposes per-renderer `THREE.Texture` instances cleanly. `starSystem.ts` and `voyage.ts` both lazily swap primitive moons and ring shards for `planet-kit.glb` meshes.

**Tech Stack:** TypeScript (strict), Three.js `0.186.1` (`WebGLRenderer`, `GLTFLoader` from `'three/addons/loaders/GLTFLoader.js'`), `animejs` `4.5.0` (`createTimeline`, `animate`), Node `v24.18.0` (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-08-realistic-planets-design.md`

## Global Constraints

- **Zero Steady-mode initial load impact:** `0 KB` planet WebP/GLB network fetches and `0 ms` added delay during landing boot (`bootDone("voyage")` runs before any planet asset fetch begins).
- **Zero new dependencies & zero new WebGL contexts:** Use existing `three@0.186.1` and `animejs@4.5.0` on the existing renderers in `galaxy.ts` and `voyage.ts`.
- **Separate WebGLRenderer isolation:** Raw decoded images (`ImageBitmap` / `HTMLImageElement`) may be cached at module scope, but every `THREE.Texture` must be constructed and disposed by the `createPlanetBaker` bound to its own `WebGLRenderer`.
- **Untouched files:** Never edit `src/three/galaxy.ts`, `src/three/corePlanet.ts`, `src/App.tsx`, `src/boot.ts`, `src/bootLaunch.ts`, `src/components/Projects.tsx`, `src/components/FlightHud.tsx`, `vite.config.ts`, `index.html`, or `package.json`.
- **Backwards-compatible public contracts:** Keep `createPlanetLook(...)`, `createPlanetBaker(renderer, { mobile })`, and `starSystem.update(camera, time, dt, visibility, allowBake)` signatures compatible with existing callers.
- **Asset convention:**
  - `albedo.webp` / `albedo-m.webp`: `THREE.SRGBColorSpace` (`hasAlbedoMask = true` for `sugbo`/`ignis`/`medica` with mask packed in `A = 0.02 + 0.98 * mask`).
  - `normal.webp` / `normal-m.webp`: `THREE.NoColorSpace` (OpenGL `+Y` tangent normal in `RGB`, cavity AO in `A = 0.02 + 0.98 * ao`).
  - `clouds.webp` / `clouds-m.webp`: `THREE.NoColorSpace` RGB (`sugbo` & `medica` only: `R=cumulus, G=cirrus, B=thickness`).
  - `public/models/planet-kit.glb`: `Moon_Rocky`, `Moon_Icy`, `RingShard_A`, `RingShard_B`, `RingShard_C` with `COLOR_0` vertex AO (`0.36..1.0`).
- **Verification:** `npm run build` (`tsc -b && vite build`) and `node --test tests/*.test.ts` must pass with zero warnings/errors.

## Review Focus

1. **Offline / 404 texture fetch failure:** If any WebP or `planet-kit.glb` fails to load, the planet must stay rendered with its procedural fallback and zero uncaught promise rejections or black spheres (pinned in Task 1 & Task 2).
2. **Mid-load disposal race:** If `baker.dispose()` or `starSystem.dispose()` / `voyage.dispose()` fires while an async WebP or `planet-kit.glb` fetch is still in flight, resolved callbacks must abort cleanly and dispose any newly created `THREE.Texture` without leaking GPU memory or mutating disposed materials (pinned in Task 1 & Task 2).
3. **Alpha-channel premultiplication drift:** `createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" })` + `0.02..1.0` alpha remap decoding (`clamp((a - 0.02) / 0.98, 0.0, 1.0)`) must preserve `albedo.rgb` on dry land (`mask = 0`) and dark basalt (`magma = 0`) across Chrome, Firefox, and Safari (pinned in Task 1 & Task 2).
4. **Shared `planet-kit.glb` geometry double-disposal:** Because `loadPlanetKit()` caches geometry instances across both `starSystem.ts` and `voyage.ts`, neither scene's `dispose()` traversal may dispose cached kit geometries (`geo.userData.sharedPlanetKit = true`) (pinned in Task 2, Task 3, Task 4).
5. **Explore Space `anime.js` orbital pulse jitter:** Flying near the boundary of `orbitRadius * 1.42` must not repeatedly re-trigger `createTimeline()` every frame — requires hysteresis (`triggerDist = orbitRadius * 1.42`, `releaseDist = orbitRadius * 1.85`) and full timeline cleanup on `dispose()` (pinned in Task 1 & Task 3).

---

### Task 1: Pure Planet Asset & Proximity Helpers + Unit Tests

**Files:**
- Create: `src/three/planetAssets.ts` (pure TypeScript — zero DOM/WebGL/Three imports so `node --test` runs natively without mocks)
- Create: `tests/planets.test.ts`

**Interfaces:**
- Produces in `src/three/planetAssets.ts`:
  - `export const PLANET_SLUGS = ["sugbo", "volta", "calendra", "echo", "ignis", "medica"] as const`
  - `export type PlanetSlug = (typeof PLANET_SLUGS)[number]`
  - `export type PlanetTextureUrls = { slug: PlanetSlug; albedo: string; normal: string; clouds: string | null; hasAlbedoMask: boolean; moonStyle: "rocky" | "icy" }`
  - `export function getPlanetTextureUrls(index: number, mobile: boolean): PlanetTextureUrls`
  - `export function decodePackedAlpha(rawAlpha: number): number`
  - `export function shouldStartDeferredLoad(time: number, queued: boolean, started: boolean): boolean`
  - `export function stepOrbitProximity(wasNear: boolean, dist: number, triggerDist: number, releaseDist: number): { near: boolean; entered: boolean; exited: boolean }`

- [ ] **Step 1: Write failing unit tests in `tests/planets.test.ts`**

```ts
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
  assert.equal(sugboDesk.albedo, "/textures/planets/sugbo/albedo.webp")
  assert.equal(sugboDesk.normal, "/textures/planets/sugbo/normal.webp")
  assert.equal(sugboDesk.clouds, "/textures/planets/sugbo/clouds.webp")
  assert.equal(sugboDesk.hasAlbedoMask, true)
  assert.equal(sugboDesk.moonStyle, "rocky")

  const calendraMob = getPlanetTextureUrls(2, true)
  assert.equal(calendraMob.albedo, "/textures/planets/calendra/albedo-m.webp")
  assert.equal(calendraMob.normal, "/textures/planets/calendra/normal-m.webp")
  assert.equal(calendraMob.clouds, null)
  assert.equal(calendraMob.hasAlbedoMask, false)
  assert.equal(calendraMob.moonStyle, "icy")

  const ignisDesk = getPlanetTextureUrls(4, false)
  assert.equal(ignisDesk.hasAlbedoMask, true)
  assert.equal(ignisDesk.clouds, null)
  assert.equal(ignisDesk.moonStyle, "rocky")

  const medicaMob = getPlanetTextureUrls(5, true)
  assert.equal(medicaMob.clouds, "/textures/planets/medica/clouds-m.webp")
  assert.equal(medicaMob.moonStyle, "icy")
})

test("decodePackedAlpha inverts the 0.02..1.0 safe remap and clamps extremes", () => {
  assert.equal(decodePackedAlpha(0.02), 0)
  assert.equal(decodePackedAlpha(0.0), 0)
  assert.equal(decodePackedAlpha(1.0), 1)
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
})
```

- [ ] **Step 2: Run test to verify failure**
  Run: `node --test tests/planets.test.ts`
  Expected: FAIL (`Cannot find module '../src/three/planetAssets.ts'`).

- [ ] **Step 3: Implement `src/three/planetAssets.ts`**
  Minimal pure module exporting `PLANET_SLUGS`, `getPlanetTextureUrls`, `decodePackedAlpha`, `shouldStartDeferredLoad`, and `stepOrbitProximity` matching the exact contract above. Index modulo/clamp guards out-of-range indices safely.

- [ ] **Step 4: Run test to verify pass**
  Run: `node --test tests/planets.test.ts`
  Expected: PASS (4/4).

- [ ] **Step 5: Commit**
  `git add src/three/planetAssets.ts tests/planets.test.ts && git commit -m "feat(planets): add pure texture tier and orbital proximity helpers"`

---

### Task 2: Upgrade Shared Physical Planet Shader, Lazy Baker & Sculpted Kit Loader (`src/three/planets.ts`)

**Files:**
- Modify: `src/three/planets.ts`

**Interfaces:**
- Consumes: `getPlanetTextureUrls`, `shouldStartDeferredLoad` from `./planetAssets`; `GLTFLoader` from `'three/addons/loaders/GLTFLoader.js'`.
- Produces (backwards-compatible + new additive exports):
  - `export type PlanetKit = { moonRocky: THREE.BufferGeometry; moonIcy: THREE.BufferGeometry; ringShards: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry] }`
  - `export function loadPlanetKit(): Promise<PlanetKit | null>` (module-cached single fetch of `/models/planet-kit.glb`, stamps `geo.userData.sharedPlanetKit = true` on all 5 geometries, returns `null` on error without throwing).
  - `export function createRingBeltMaterial(pal: Palette, center: THREE.Vector3, planetRadius: number, lightW: THREE.Vector3): THREE.ShaderMaterial` (lightweight instanced shard shader with analytical ray-sphere planet eclipse shadow, backlit ice rim glint, `COLOR_0` vertex AO, `uOpacity`, `uBoost`).
  - Existing `PlanetLook` + `createPlanetLook(...)` + `createPlanetBaker(renderer, { mobile })` kept call-compatible (plus `look.setBeltOpacity?` unnecessary since `createRingBeltMaterial` exposes `uniforms.uOpacity` / `uniforms.uBoost`).

- [ ] **Step 1: Replace synchronous runtime 2K GPU baking in `createPlanetBaker` with deferred async WebP streaming**
  - Module-level `rawImageCache = new Map<string, Promise<ImageBitmap | HTMLImageElement | null>>()` using `fetch(url)` → `createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" })` with automatic `HTMLImageElement` fallback.
  - `baker.bake(look, pal, index)` queues the planet without issuing any network fetch yet. Inside `look.setTime(t)`, when `shouldStartDeferredLoad(t, queued, started)` returns `true`, triggers the planet's WebP fetch.
  - Once decoded (and only if `!disposed`), creates renderer-local `THREE.Texture` instances (`albedo`: `SRGBColorSpace`, `normal`/`clouds`: `NoColorSpace`, `wrapS = RepeatWrapping`, `wrapT = ClampToEdgeWrapping`, `anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())`, `flipY = true`, `generateMipmaps = true`, `minFilter = LinearMipmapLinearFilter`), binds uniforms (`uMap`, `uNormalMap`, `uCloudMap`, `uReady = 1`, `uHasMask`), and lets `uTexBlend` smoothly ease `0 → 1` over `0.35s` in `setTime(t)`.
  - `baker.dispose()` marks `disposed = true`, disposes every `THREE.Texture` created by this baker instance, and ignores any late-resolving fetches (immediately disposing if needed).

- [ ] **Step 2: Upgrade `surfaceFragment`, `cloudFragment`, `atmoFragment`, `ringFragment`, and `moonFragment` in `src/three/planets.ts`**
  - **Surface (`surfaceFragment`):**
    - Analytical spherical tangent basis in object space (`T = normalize(vec3(sp.z, 0.0, -sp.x))` guarded cleanly near `|sp.y| > 0.992`, `B = cross(sp, T)`) transformed to view space to apply `uNormalMap` RGB (OpenGL `+Y`) blended with subtle high-frequency 3D micro-grain (`noise3(sp * 56.0)` + `noise3(sp * 128.0)`) for razor-sharp close flybys.
    - Decode packed alpha cleanly (`clamp((a - 0.02) / 0.98, 0.0, 1.0)`): cavity AO from `normal.a`, surface mask from `albedo.a` (when `uHasMask > 0.5`).
    - Oren-Nayar / Lommel-Seeliger diffuse + GGX microfacet specular driven by archetype-derived roughness (`living`: ocean `0.11`, coastal shelf `0.18`, land `0.58–0.85`; `molten`: basalt `0.38–0.80`, lava `0.95`; `gas`: clouds `0.56–0.84`), modulated by cavity AO (`mix(0.42, 1.0, ao)`).
    - **Gas giants (`uKind == 0`):** Non-destructive bounded micro-undulation (`sin(uTime * 0.14 + uv.y * 8.0) * 0.0025`) + live procedural 3D shearing high-altitude wisp veil instead of unbounded `uv.x += uTime * uFlow`, keeping Volta's Golden Megastorm, Calendra's dark ovals, and Echo's chevron billows crisp forever.
    - **Living worlds (`uKind == 1`):** Sun-tangent projected drifting cloud shadows, coastal lowland city lights masked by `(1.0 - oceanMask)` + moderate slope, refined polar auroras.
    - **Molten world (`uKind == 2`):** Slow convective pulsing blackbody magma incandescence driven by `albedo.a` + warm lava bounce onto adjacent dark basalt rims.
  - **Clouds (`cloudFragment`):** Altitude-parallax UV shift along view tangent + cumulus (`r`) + drifting cirrus (`g`) + thickness shading (`b`) + golden sunset terminator scatter.
  - **Atmosphere (`atmoFragment`):** Dual-tone Rayleigh limb + forward Mie crescent scatter + warm amber-crimson sunset terminator tint.
  - **Rings (`ringFragment`):** Henyey-Greenstein forward/backlit scattering (`g ≈ 0.52`), multi-harmonic icy ringlets, Cassini & Encke divisions, analytical ray-sphere planet eclipse shadow.
  - **Moon (`moonFragment`):** Reads optional `COLOR_0` vertex AO (default `1.0` when attribute absent on fallback spheres via vertex shader `#ifdef USE_COLOR`), Oren-Nayar lunar regolith shading + crisp micro-grit + parent planet-shine bounce.
  - **Ring Boulders (`createRingBeltMaterial`):** Instanced `ShaderMaterial` reading `instanceMatrix` + `COLOR_0` vertex AO, analytical ray-sphere planet eclipse shadow, backlit ice rim sparkle, `uOpacity` & `uBoost`.

- [ ] **Step 3: Implement `loadPlanetKit()` in `src/three/planets.ts`**
  - Lazy singleton loader using `GLTFLoader` (`import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"`). Extracts `Moon_Rocky`, `Moon_Icy`, `RingShard_A`, `RingShard_B`, `RingShard_C`, marks each `geo.userData.sharedPlanetKit = true`, returns `null` on failure.

- [ ] **Step 4: Build & test check**
  Run: `npm run build && node --test tests/*.test.ts`
  Expected: TypeScript compiles cleanly with zero errors, Vite builds cleanly, all unit tests pass.

- [ ] **Step 5: Commit**
  `git add src/three/planets.ts && git commit -m "feat(planets): upgrade shared planet renderer to Blender PBR maps and physical shading"`

---

### Task 3: Wire Sculpted Moons, 3D Ring Boulder Belts & `anime.js` Choreography in Explore Space (`src/three/starSystem.ts`)

**Files:**
- Modify: `src/three/starSystem.ts`

**Interfaces:**
- Consumes: `loadPlanetKit`, `createRingBeltMaterial`, `createPlanetLook`, `createPlanetBaker` from `./planets`; `getPlanetTextureUrls`, `stepOrbitProximity` from `./planetAssets`; `createTimeline`, `animate` from `animejs`.
- Produces: Unchanged `StarSystem` contract (`createStarSystem(renderer, { mobile, reduce }): StarSystem`) — zero changes required in `src/three/galaxy.ts`.

- [ ] **Step 1: Upgrade sphere resolution & prepare per-planet belt + `anime.js` boost state**
  - Increase desktop sphere segments from `[64, 48]` to `[80, 60]` (keep mobile `[40, 28]`).
  - Add `nearOrbit: boolean`, `boostState: { boost: number; spinKick: number }`, `orbitRadius: number`, `belts: THREE.InstancedMesh[]`, `beltMat: THREE.ShaderMaterial | null` on `PlanetEntry`.
  - Track active `anime.js` timelines/tweens in a `Set` and cancel/pause all of them in `dispose()`.

- [ ] **Step 2: Lazy-load `planet-kit.glb` on first Pilot entry and mount sculpted moons + 3D icy ring boulder belts**
  - Trigger `loadPlanetKit()` lazily once when `allowBake && root.visible`. Guard callback with `if (disposed || !kit) return`.
  - Swap each planet's `moonMesh.geometry` to `kit.moonRocky` or `kit.moonIcy` (from `getPlanetTextureUrls(idx, mobile).moonStyle`).
  - For ringed planets (*Calendra* & *Echo*), mount 3 tiny `InstancedMesh` groups (`kit.ringShards[0..2]`, `~46` shards each desktop = `138` total; `20` each mobile = `60` total) sharing 1 `createRingBeltMaterial(...)` per planet, placed cleanly across `[inner, outer]` skipping the Cassini gap (`|u - 0.58| < 0.055`), tumbling/orbiting gently in `update()` with synchronized `uOpacity` and `uBoost`.
  - Guard `dispose()` so any geometry with `geo.userData.sharedPlanetKit` is never disposed.

- [ ] **Step 3: Wire `anime.js` orbital proximity pulse in `starSystem.update()`**
  - Compute `dist = camera.position.distanceTo(p.center)` and call `stepOrbitProximity(p.nearOrbit, dist, p.orbitRadius * 1.42, p.orbitRadius * 1.85)`.
  - On `entered` (and `!reduce`): fire `createTimeline()` ramping `p.boostState.boost` (`0 → 0.72` over `340ms` `outQuad`, settling to `0.18` over `900ms` `outExpo`) + subtle `spinKick` (`0.22 → 0`).
  - On `exited`: smoothly animate `p.boostState.boost` back to `0` (`520ms`, `outExpo`).
  - Feed `p.look.setBoost(p.boostState.boost)` and `beltMat.uniforms.uBoost.value = p.boostState.boost` every frame.

- [ ] **Step 4: Build & test check**
  Run: `npm run build && node --test tests/*.test.ts`
  Expected: Zero TS errors, clean build, all tests pass.

- [ ] **Step 5: Commit**
  `git add src/three/starSystem.ts && git commit -m "feat(flight): add sculpted moons, shadowed 3D ring boulders, and anime.js orbital response in Explore Space"`

---

### Task 4: Wire Sculpted Moons & Shadowed Ring Boulders in Projects Voyage (`src/three/voyage.ts`)

**Files:**
- Modify: `src/three/voyage.ts` *(ONLY after concurrent performance session's edits to `voyage.ts` have landed!)*

**Interfaces:**
- Consumes: `loadPlanetKit`, `createRingBeltMaterial` from `./planets`; `getPlanetTextureUrls` from `./planetAssets`.
- Produces: Unchanged `Voyage` contract.

- [ ] **Step 1: Re-read `src/three/voyage.ts` post-performance pass to preserve all performance optimizations**
  - Confirm streak GPU shader, galaxy/nebula culling, and astronaut anchor from the performance session remain untouched.

- [ ] **Step 2: Upgrade Voyage's moons and ring shards lazily when Voyage becomes visible**
  - Inside `io` (`onScreen` first becoming `true`), trigger `loadPlanetKit()` once (never during initial landing boot!).
  - Swap `pl.moonMesh.geometry` to `kit.moonRocky` / `kit.moonIcy`.
  - Replace non-WIP `DodecahedronGeometry` ring belt material with `createRingBeltMaterial` and swap shard geometry to `kit.ringShards` (guarding `dispose()` with `if (m.geometry.userData.sharedPlanetKit) return`).

- [ ] **Step 3: Build & test check**
  Run: `npm run build && node --test tests/*.test.ts`
  Expected: Clean build and 100% test pass.

- [ ] **Step 4: Commit**
  `git add src/three/voyage.ts && git commit -m "feat(voyage): upgrade Projects Voyage moons and icy ring boulders to Blender planet kit"`

---

### Task 5: End-to-End Browser Visual & Performance Verification

- [ ] **Step 1: Start local preview server (`npm run preview`) and inspect via browser subagent**
  - Verify initial Steady landing page triggers **0** requests to `/textures/planets/*` and `/models/planet-kit.glb` (confirming `0 KB` initial boot delta for the performance audit!).
  - Scroll to **Projects Voyage** and inspect *Sugbo*, *Volta*, *Calendra*, *Echo*, *Ignis*, *Medica* (including **Inspect planet** drag-orbit view).
  - Enter **Explore Space** (`Space Flight`), Quantum Warp to at least 4 distinct worlds (*Sugbo*, *Volta*, *Calendra* backlit rings + 3D boulders, *Ignis* dark-side lava + basalt craters), verify sculpted moons, orbital lock `anime.js` pulse, and zero WebGL console warnings or 404s.
- [ ] **Step 2: Confirm final `npm run build`, `node --test tests/*.test.ts`, and `git status`**
  - Verify clean tree (and ensure `graphify-out/` is ignored or removed per user preference).
