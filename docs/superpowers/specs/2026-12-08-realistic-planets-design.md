# Realistic Planets Overhaul — Design Specification

**Date:** 2026-12-08  
**Project:** Karl Adrian Bensi Portfolio (`c:\Users\Admin\portifolio_bensi`)  
**Status:** Approved for Stage 1 (Blender offline assets first; Stage 2 runtime code edits wait for concurrent performance session to finish)  
**Scope Size:** Project (offline Blender 5.3 bake/sculpt pipeline + shared Three.js physical planet shader + Explore Space & Projects Voyage integration)

---

## 1. Intent & The Why

The portfolio's six project planets (*Sugbo*, *Volta*, *Calendra*, *Echo*, *Ignis*, *Medica*) already have strong conceptual identities and color palettes, but up close—especially in **Explore Space** (Space Flight) and **Projects Voyage** inspection—they still read as smooth procedural spheres. Each planet currently bakes a single 4-octave value-noise RGBA map at runtime and approximates relief through screen-space `dFdx`/`dFdy` derivatives, causing surface softness up close and making same-class worlds (*Sugbo*/*Medica*, *Volta*/*Calendra*/*Echo*) share identical geology.

The goal is to elevate all 6 project worlds to **Cinematic NASA / *Interstellar* realism** across both **Explore Space** and **Projects Voyage**, preserving every planet's existing concept, name, and palette while delivering genuine geological texture, physical material separation, sculpted cratered moons, and backlit 3D icy ring belts—**without adding initial boot overhead or conflicting with the concurrent website performance audit**.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Distinct physical identity for all 6 planets:** Every planet gets its own bespoke Blender-authored geology/meteorology while keeping its exact `src/data/content.ts` color palette and conceptual role.
- **Close-up photorealistic texture & lighting:** True tangent-space normal maps (no blocky screen-space bump artifacts), PBR roughness/AO separation (specular ocean glint, glossy volcanic obsidian vs. matte ash, velvety gas-giant haze), planetary limb darkening, dual-tone Rayleigh/Mie atmosphere with warm sunset terminators, altitude-offset cloud parallax + shadows, and backlit Henyey-Greenstein ring scattering.
- **Full parity across Explore Space and Projects Voyage:** Both `src/three/starSystem.ts` and `src/three/voyage.ts` inherit the upgraded shared renderer, Blender-sculpted cratered moons, and 3D instanced jagged icy ring-boulder belts on *Calendra* and *Echo*.
- **Explore Space `anime.js` choreography:** Smooth atmospheric limb swell, ring scatter pulse, and rotational settle when approaching or locking orbit on a planet in Explore Space (matching and elevating Voyage's `pulseArrival`).
- **Performance-audit safe (`0 ms` / `0 KB` initial load impact):** Zero extra network requests, zero extra GPU work, and zero added delay on initial landing/Steady scroll (`bootDone("voyage")` stays instantaneous or faster than today). All planet textures and the sculpted moon/shard kit load lazily only when Projects scrolls near the viewport or when the visitor enters Explore Space.
- **Two-Stage Conflict-Free Sequencing (User Decision):**
  - **Stage 1 (Execute Now — Zero `src/` Edits):** Build `scripts/bake-planets.py`, run Blender 5.3 Cycles to generate all 6 planets' desktop (`2K`) + mobile (`1K`) RGBA WebP texture packs in `public/textures/planets/<slug>/`, sculpt & export `public/models/planet-kit.glb` (`< 150 KB`), and visually inspect a Cycles beauty contact sheet of every planet, moon, and ring shard until photorealistic quality is verified. **Zero files in `src/` are modified during Stage 1.**
  - **Stage 2 (Wait for Performance Session to Finish):** Only once the concurrent performance session finishes its edits to `src/three/voyage.ts` and the rest of `src/`, integrate the upgraded physical planet shader, lazy loader, sculpted moons/ring shards, and `anime.js` choreography across `src/three/planets.ts`, `src/three/starSystem.ts`, `src/three/voyage.ts`, and `tests/planets.test.ts`.

### Non-Goals
- Do **not** redesign planet palettes, names, landmarks, orbital coordinates, or flight physics.
- Do **not** upgrade the Skills miniature core globe (`src/three/corePlanet.ts`) or the Black Hole / EVA astronaut / Orbital Relay landmarks.
- Do **not** edit `src/three/galaxy.ts`, `src/App.tsx`, `src/boot.ts`, `src/bootLaunch.ts`, `src/components/Projects.tsx`, `src/components/FlightHud.tsx`, `vite.config.ts`, `index.html`, or `package.json`.
- Do **not** add any npm dependencies or new WebGL contexts.

### Anti-Goals (Failure Conditions Even If Technically Working)
- **Slowing initial page boot / Lighthouse LCP:** Fetching megabytes of planet textures before the user scrolls to Projects or enters Explore Space.
- **Visible texture pop-in or frame hitch:** Synchronous decoding or uploading all 6 planets' textures on the same animation frame.
- **Cross-renderer WebGL errors:** Sharing a single `THREE.Texture` instance between `galaxy.ts`'s `WebGLRenderer` (Explore Space) and `voyage.ts`'s separate `WebGLRenderer` (Projects Voyage).
- **Over-neon / cartoon look:** Blown-out emissives or saturated glows that break the NASA / *Interstellar* physical light feel.
- **UV seam tearing or pole pinching:** Visible vertical longitude seam or pinched poles on the equirectangular normal/albedo maps.

---

## 3. Constraints

- **Stack:** React 19, TypeScript (`strict`, `noUnusedLocals`, `noUnusedParameters`), Vite 8, Three.js `0.186.1`, `animejs` `4.5.0`, Node `v24.18.0` (`node --test`).
- **Local Toolchain:** Blender `5.3.0` (`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`) with Cycles and native `WEBP` + `glTF/GLB` export.
- **Two Separate WebGL Contexts:** `starSystem.ts` renders on `galaxy.ts`'s `WebGLRenderer`; `voyage.ts` renders on its own `<canvas>` `WebGLRenderer`. Raw fetched image data (`ImageBitmap` / `HTMLImageElement` cache) may be shared across modules, but every `THREE.Texture` must be instantiated and disposed by the `createPlanetBaker` instance bound to its own renderer.
- **Backwards-Compatible Public API:** `createPlanetLook` and `createPlanetBaker` keep their existing call contracts compatible, and `starSystem.update(camera, time, dt, visibility, allowBake)` keeps its exact signature so `src/three/galaxy.ts` needs **zero edits**.
- **Mobile Discipline (`mobile: true`):** Separate `1024×512` WebP texture tier (generated automatically alongside `2048×1024` desktop maps) to cut mobile VRAM and transfer size by ~4×, plus reduced shard counts (`60` mobile vs `140` desktop in Explore Space).
- **Asset Size Budget:** Total desktop texture set across all 6 planets (14 RGBA WebP maps total) targeted at `~1.6–2.4 MB` (`~500–750 KB` on mobile); shared `public/models/planet-kit.glb` strictly `< 150 KB` (uncompressed clean low-poly GLB so it needs no Draco worker overhead!).

---

## 4. Approaches Considered

| Approach | Description | Trade-offs | Decision |
|---|---|---|---|
| **A. Hybrid Blender 5.3 Cycles-Baked PBR Maps + Physical Three.js Shaders + Sculpted Moon/Shard GLB + `anime.js`** | Author 6 bespoke procedural/geological worlds in Blender 5.3, bake compact desktop (`2K`) + mobile (`1K`) RGBA WebP maps (`albedo` + surface mask in alpha, tangent-space `normal` + cavity AO in alpha, plus `clouds` on living worlds), sculpt 1 tiny shared `planet-kit.glb` (cratered moons + jagged ring boulders), and render with an upgraded physical Three.js shader + `anime.js` lock/approach pulses across Explore Space and Voyage. | Adds ~1.6–2.4 MB lazy-loaded static assets in `public/` (`0 KB` / `0 ms` on initial Steady load). **Wins decisively:** true eroded geology & sculpted moons, lower runtime GPU bake cost than live procedural baking, zero YUV 4:2:0 bleed on sharp coastlines/magma masks, and full preservation of live animation (clouds, atmospheric wisps, analytical eclipse shadows, city lights, auroras, backlit rings). | **Selected (User Choice)** |
| **B. Pure Procedural WebGL2 / GLSL Upgrade** | Upgrade runtime shaders in `planets.ts` to bake 3 live render targets per planet (Albedo, analytical Normal, ORM) with zero Blender assets. | Zero extra static bytes in `public/`, but triples live GPU bake passes and shader compile weight (risking D3D11/mobile stutters during the performance audit), leaves moons/ring shards as primitive geometry, and has a lower natural erosion ceiling. | Rejected |
| **C. Full Per-Planet Sculpted `.glb` Meshes + Standard `MeshPhysicalMaterial`** | Export 6 high-poly displaced planet `.glb` files from Blender and load via `GLTFLoader`. | Real geometric horizon bumps, but adds 10–20+ MB download weight, spikes VRAM/triangles, and loses analytical ring/planet eclipse shadows, live flowing gas bands, cloud shadow projection, and custom Rayleigh/Mie atmospheric scattering. | Rejected |

---

## 5. Per-Planet Art Direction & Geological Profiles

Every planet preserves its exact palette from `src/data/content.ts` while gaining distinct real-world surface structure:

| Index | Slug / Name | Existing Palette (`a` / `b` / `c` / `atmo`) | Archetype | Bespoke Blender Geological / Atmospheric Signature |
|---|---|---|---|---|
| 0 | `sugbo` (Sugbo) | `#04202e` / `#0e7490` / `#5eead4` / `#67e8f9` | Living Ocean Archipelago | Fractured tropical-archipelago continents & tectonic island arcs, shallow turquoise continental shelves (`orm.b` water mask), eroded coastal mountain spines with crisp ridgeline AO, subtle warm coastal desert basins, swirling tropical cyclone cloud systems (`clouds.webp`), clustered coastal city lights on the night hemisphere, delicate teal-violet polar auroras. |
| 1 | `volta` (Volta) | `#1e1b4b` / `#4338ca` / `#facc15` / `#fde047` | Electric Storm Super-Jupiter | High-shear turbulent zonal jet streams with Kelvin-Helmholtz eddies along belt boundaries, deep indigo cyclonic troughs (`orm.r` depth AO), golden-amber high-altitude ammonia/sulfur cloud decks, one prominent terraced anticyclonic megastorm oval with subtle 3D cloud-wall normal relief, and localized deep-cloud storm lightning flashes on the night side. |
| 2 | `calendra` (Calendra) | `#0f1a4a` / `#4a61e8` / `#c7d2fe` / `#93c5fd` + ring `#c7d2fe` | Ringed Sapphire Ice Giant | Silky Neptune/Saturn-like banded methane atmosphere with finer laminar streaks, crisp white high-altitude cirrus bands, smaller dark storm ovals, and wide icy planetary rings with Cassini + Encke divisions, Henyey-Greenstein backlit scatter, and sculpted 3D icy boulders. |
| 3 | `echo` (Echo) | `#1a1442` / `#5865f2` / `#f0abfc` / `#a5b4fc` + ring `#e9d5ff` | Ringed Resonant Gas Giant | Sculpted chevron wave bands and swirling violet-plum atmospheric billows, subtle polar vortex structure, iridescent dusty-lavender/rose high cloud filaments, and translucent crystal-dust rings with delicate backlit shimmer and sculpted 3D crystal-ice shards. |
| 4 | `ignis` (Ignis) | `#2a0d04` / `#c2410c` / `#fdba74` / `#fb923c` | Volcanic Tectonic World | Cracked Voronoi tectonic basalt/obsidian plates separated by incised glowing magma rifts and volcanic calderas (`orm.b` heat mask), impact craters with raised rims across older dark plains, stark roughness contrast (glossy cooled obsidian plates vs. matte volcanic ash plains), convective slow-pulsing blackbody lava glow brightest on the dark hemisphere, hazy warm dust-amber atmosphere. |
| 5 | `medica` (Medica) | `#03241d` / `#059669` / `#d1fae5` / `#6ee7b7` | Lush Emerald Biosphere | Broad terraced super-continents with deep fjord/river drainage basins, emerald-jade deep oceans and misty highland plateaus, snow-dusted polar caps and high peaks, layered cumulus + delicate high-altitude cirrus cloud veil (`clouds.webp`), understated coastal/valley night settlements, soft emerald polar auroras. |

### Shared Sculpted Orbital Kit (`public/models/planet-kit.glb`)
- **`Moon_Rocky`:** Displaced slightly oblate sphere (~1,500 tris) with multi-scale impact basins, sharp crater rims, and subtle central peaks (used on *Ignis*, *Volta*, *Sugbo*).
- **`Moon_Icy`:** Displaced Europa/Enceladus-style icy moon (~1,500 tris) with ridged tectonic fracture grooves and scattered sharp craters (used on *Calendra*, *Echo*, *Medica*).
- **`RingShard_A`, `RingShard_B`, `RingShard_C`:** Three distinct faceted jagged ice/rock asteroid silhouettes (~48–80 tris each, centered at origin, unit-normalized radius `~1.0`) for `InstancedMesh` ring belts on *Calendra* and *Echo*.

---

## 6. Offline Blender 5.3 Baking & Sculpting Pipeline

A single reproducible headless script at `scripts/bake-planets.py` (never imported by Vite or the client bundle) generates all offline assets:

1. **Equirectangular Bake Rig (Zero-Seam Spherical Projection):**
   - Uses a high-resolution UV sphere (or direct equirectangular ray/object-coordinate shader baked to a 2:1 `2048×1024` plane/UV sphere) evaluating **true 3D spherical coordinates** `p = (-cos(phi)*sin(theta), cos(theta), sin(phi)*sin(theta))` matching Three.js `SphereGeometry` UV mapping identically—guaranteeing **zero longitude seam at `u = 0/1`** and **zero polar stretching**.
   - **Normal Map Convention (Builder Call):** Computes true analytical 3D height gradients on the unit sphere projected onto the sphere's exact tangent (`T = normalize(dP/dphi)`) and bitangent (`B = normalize(dP/dtheta)`) frame, encoded directly as OpenGL tangent-space normals (`R = nx*0.5+0.5`, `G = ny*0.5+0.5`, `B = nz*0.5+0.5` with `+Y` up toward north pole `v = 1`). This guarantees pixel-accurate alignment with the Three.js runtime analytical spherical TBN basis and eliminates cage/interpolation noise!
2. **Outputs (`public/textures/planets/<slug>/`) — Builder Call (YUV 4:2:0-Safe 2-Map RGBA Packing):**
   - Lossy VP8 WebP subsamples RGB chroma to YUV 4:2:0 while encoding the **Alpha channel independently at full resolution (lossless alpha plane)**. To eliminate cross-channel chroma bleed on crisp ocean coastlines and magma fissures *and* cut texture count/VRAM/bandwidth by 30% (14 maps total instead of 20), each planet packs only 2 base RGBA WebP textures (plus `clouds.webp` for living worlds):
   - Desktop (`2048×1024`):
     - `albedo.webp` (sRGB RGBA, Q85): `RGB` = rich albedo color; `A` = **full-res crisp Surface Mask** (`living`: `1` = ocean water, `0` = land; `molten`: `0..1` = magma incandescence heat; `gas`: `0..1` = elevated storm vortex / shear ridge mask).
     - `normal.webp` (Linear RGBA, `1024×512` lossless Q100 or `2048×1024` Q94 verified artifact-free & within byte budget): `RGB` = OpenGL `+Y` tangent-space normal (`nx, ny, nz`); `A` = **full-res Cavity / Ambient Occlusion** (`0` = deep canyon/crater/storm trough, `1` = exposed highland/cloud crest).
     - `clouds.webp` (Linear RGBA, Q85, `sugbo` & `medica` only): `R` = primary cumulus/cyclone deck, `G` = high-altitude wispy cirrus, `A` = crisp cloud thickness & edge alpha.
   - Mobile (`1024×512` albedo/clouds, `512×256` normal): `albedo-m.webp`, `normal-m.webp`, plus `clouds-m.webp` (downscaled cleanly in Blender from the 2K master before WebP export).
   - **PBR Roughness Derivation:** Physically derived in the fragment shader from the full-resolution `albedo.a` surface mask + `normal.a` cavity AO + 3D micro-grain (e.g., living ocean `0.11`, coastal shelf `0.18`, terrain rock/forest `0.58–0.86`, snow `0.82`; molten basalt/obsidian `0.26–0.78`, lava `0.95`; gas cloud decks `0.55–0.85`). Zero extra `orm.webp` download or sampler needed.
3. **Hero Kit Export (`public/models/planet-kit.glb`):**
   - Procedurally displaced and smooth-shaded `Moon_Rocky`, `Moon_Icy`, `RingShard_A`, `RingShard_B`, `RingShard_C` with baked vertex color `COLOR_0` carrying subtle cavity AO (`0.45..1.0`) so moons and shards read crisply with zero extra texture fetches.
   - Exported via Blender's `bpy.ops.export_scene.gltf(export_format='GLB', ...)` with no animations, no tangents needed, clean normals, total file size verified `< 150 KB`.
4. **Offline Visual Contact Sheet (QA only, written to artifact scratch dir, not committed):**
   - `scripts/bake-planets.py` supports an optional `--preview-dir <path>` flag that renders a quick Cycles beauty contact sheet of all 6 spheres + moons so we visually verify every texture before wiring Three.js.

---

## 7. Runtime Three.js & `anime.js` Architecture

Only **3 existing runtime files** are modified, plus **1 new pure unit test file**:

### 7.1 Shared Planet Renderer — `src/three/planets.ts`
- **Pure Testable Helpers (exported for `tests/planets.test.ts`):**
  - `PLANET_SLUGS = ["sugbo", "volta", "calendra", "echo", "ignis", "medica"] as const`
  - `getPlanetTextureUrls(index: number, mobile: boolean)` — returns exact `/textures/planets/<slug>/...` paths (with `clouds` only for living worlds `0` and `5`).
  - `stepOrbitProximity(currentActive: boolean, dist: number, triggerDist: number, releaseDist: number)` — hysteresis state helper for Explore Space `anime.js` approach pulses.
- **Lazy Async Texture Loader (`createPlanetBaker`):**
  - Keeps existing signature `createPlanetBaker(renderer, { mobile })` and `bake(look, pal, index)`.
  - **Instant zero-hitch start & automatic boot deferral (Builder Call):** Removes heavy synchronous 2K GPU shader baking at boot. Before WebP textures arrive, the surface shader renders a clean lightweight procedural banded preview (`uTexBlend = 0`). Furthermore, `baker.bake(look, pal, index)` queues the planet lazily and only fires the network `fetch()` once that planet's `look.setTime(t)` has actually ticked past initial warm-up (`t > 0.05` — i.e., when Projects Voyage scrolls onto screen or Explore Space begins animating!). This guarantees **0 KB fetched and 0 ms added during initial landing page boot** even without touching `voyage.ts`.
  - **Shared Raw Decode Cache (Renderer-Safe):** Module-level `Map<string, Promise<ImageBitmap | HTMLImageElement | null>>` deduplicates HTTP fetches across `voyage.ts` and `starSystem.ts`. Each `createPlanetBaker` instance creates its own `THREE.Texture` objects bound to its own `WebGLRenderer`, sets `anisotropy = min(8, maxAnisotropy)`, proper `SRGBColorSpace` for `albedo` and `NoColorSpace` for `normal`/`clouds`, uploads at most 1 planet pack per frame when ready, and disposes all owned textures on `baker.dispose()`.
  - If a fetch fails (e.g. offline/dev edge case), gracefully stays on the procedural fallback without throwing or leaving a black sphere.
  - Smoothly ramps `uTexBlend` from `0 → 1` inside `look.setTime(t)` once maps bind so transitions are imperceptible.
- **Physical Surface Shader (`surfaceFragment`):**
  - **Analytical Spherical Tangent Basis:** Computes `T = normalize(vec3(-sp.z, 0.0, sp.x))` (guarded smoothly near `|sp.y| > 0.995`) and `B = cross(N_geom, T)` in object space, transforms baked tangent-space `normal.webp` RGB to view space, and blends a subtle high-frequency 3D micro-detail perturbation (`noise3(sp * 56.0)` + `noise3(sp * 128.0)`) so extreme close-up flybys stay tactile and razor-sharp.
  - **Physical Illumination:**
    - **Oren-Nayar / Lommel-Seeliger diffuse** driven by surface roughness for realistic planetary limb darkening and terminator softness.
    - **GGX microfacet specular** driven by archetype-derived PBR roughness (crisp sun glint across `albedo.a` ocean waters, cooled obsidian plates on *Ignis*, matte ash & velvety storm tops).
    - **Cavity Ambient Occlusion** (`normal.a`) darkening mountain valleys, crater floors, and deep gas-giant storm troughs.
    - **Terminator & Atmospheric In-Scattering:** Physically-inspired Rayleigh-to-sunset-amber terminator transition modulated by ring eclipse shadow and cloud shadow.
  - **World-Specific Realism Details:**
    - **Living (`sugbo`, `medica`):** Projected drifting cloud shadow offset along the sun tangent direction; coastal-weighted night-side city lights masked strictly to habitable lowland land (`(1 - oceanMask) * lowSlope`); refined physical emerald/violet polar auroras.
    - **Molten (`ignis`):** Convective slow-pulsing magma incandescence driven by `albedo.a` with physical blackbody ramp (deep cherry → molten orange → white-yellow core), incandescent lighting bounce onto adjacent dark basalt rims, zero neon bloom bleed.
    - **Gas (`volta`, `calendra`, `echo`) — Builder Call (Non-Destructive Atmospheric Flow):** Replaces unbounded `uv.x += uTime * uFlow * sin(...)` (which would progressively shred baked storm ovals and chevrons over long sessions) with rigid planetary spin + tiny bounded sinusoidal latitude breathing (`sin(uTime * 0.14) * 0.0035`) + a live procedural 3D shearing high-altitude cloud-wisp veil flowing smoothly over the baked bands! Keeps Volta's megastorm oval, Calendra's dark ovals, and Echo's chevron billows razor-sharp indefinitely alongside Volta's localized night-side storm lightning cells.
- **Volumetric Atmosphere (`atmoFragment`) & Dual-Layer Clouds (`cloudFragment`):**
  - Upgrades `atmoFragment` with dual-tone Rayleigh limb + forward Mie crescent halo + subtle warm sunset shift near `ndl ≈ 0`.
  - Upgrades `cloudFragment` with altitude-parallax UV offset (driven by view tangent ray so clouds float visibly above oceans/continents during close Explore Space orbits!), cumulus + cirrus dual drift, and soft cloud-top thickness shading from `clouds.b`.
- **Backlit Physical Rings (`ringFragment`) & 3D Instanced Ring Boulders (`createRingBeltMaterial`):**
  - Adds **Henyey-Greenstein phase scattering** to `ringFragment` so rings flare realistically when backlit by the Galactic Core during Explore Space flybys, alongside finer multi-harmonic ringlets, Cassini/Encke gaps, radial color variation, and the existing analytical ray-sphere planet eclipse shadow.
  - Exports `createRingBeltMaterial(pal, center, radius, lightW)` — a lightweight instanced `ShaderMaterial` for the 3D sculpted Blender shards that computes the exact same analytical planet eclipse shadow + backlit ice rim sparkle with zero scene-light dependency!
- **Upgraded Cratered Moon Shader (`moonFragment`) & Shared Kit Loader (`loadPlanetKit`):**
  - `moonFragment` combines vertex AO (`vColor`, baked into `planet-kit.glb`, defaulting to `1.0` on fallback spheres) + crisp Oren-Nayar lunar regolith diffuse + high-frequency micro-crater grit + soft planet-shine bounce light from the parent planet's atmosphere color.
  - `loadPlanetKit()` lazily fetches `/models/planet-kit.glb` once via Three.js's existing `GLTFLoader` (no Draco decoder needed since the kit is `< 150 KB`), extracts normalized `BufferGeometry` references for `Moon_Rocky`, `Moon_Icy`, and `RingShard_A/B/C`, and caches the promise.

### 7.2 Explore Space Integration — `src/three/starSystem.ts`
- **No changes to `src/three/galaxy.ts`:** Keeps the exact `createStarSystem` and `update(camera, time, dt, visibility, allowBake)` interface.
- **Lazy Sculpted Moons & 3D Ring Boulder Belts:**
  - On first `update` with `allowBake = true`, kicks off `loadPlanetKit()` lazily (alongside the staggered 1-planet-per-frame `baker.bake(...)` calls).
  - Once `planet-kit.glb` resolves (typically `< 40 ms` local / cached), swaps each planet's moon geometry to `Moon_Rocky` (*Sugbo*, *Volta*, *Ignis*) or `Moon_Icy` (*Calendra*, *Echo*, *Medica*), and mounts **3D instanced sculpted icy ring-boulder belts** on *Calendra* and *Echo* (split across `RingShard_A/B/C` or merged/3 tiny instanced groups of ~45 shards each = 3 tiny draw calls total, `60` shards total on mobile, cleanly respecting the Cassini gap and rotating smoothly).
- **`anime.js` v4 Orbital Approach / Lock-On Choreography:**
  - Tracks per-planet proximity using `stepOrbitProximity(p.nearOrbit, dist, lm.orbitRadius * 1.42, lm.orbitRadius * 1.85)`.
  - Whenever the spacecraft enters a planet's close orbital envelope (via Quantum Warp, Orbital Lock, or manual flyby), triggers a sleek `anime.js` `createTimeline()` on `p.boostState` (`boost: 0 → 0.72 → 0.18` steady orbital glow, subtle `spinKick` settle), feeding `p.look.setBoost(...)` and the ring boulder shimmer! Leaving the orbital envelope smoothly eases `boost` back to `0`. All active timelines are tracked and cancelled cleanly on `starSystem.dispose()`.
- **Enhanced Close-Up Sphere Resolution:** Increases desktop Explore Space planet sphere segments slightly from `[64, 48]` to `[80, 60]` (keeps mobile at `[40, 28]`) so the planet horizon silhouette stays silky smooth during close orbital inspection.

### 7.3 Projects Voyage Integration — `src/three/voyage.ts` *(Stage 2 — After Performance Session Finishes)*
- **Performance-First Deferred Texture Trigger:**
  - `planets.ts`'s `createPlanetBaker` defers WebP fetches until `setTime(t)` advances past initial warm-up (`t > 0.05`), keeping initial landing boot (`bootDone("voyage")`) at `0 KB` / `0 ms`.
- **Sculpted Moon & Ring Boulder Parity (Sequenced After Performance Pass):**
  - Once the performance session finishes its edits to `voyage.ts` (streaks vertex shader, galaxy/nebula culling, astronaut anchor), swap `voyage.ts`'s primitive `sharedMoonGeo` and `sharedShardGeo` for the lazy-loaded Blender `planet-kit.glb` meshes + `createRingBeltMaterial` cleanly without touching any of the performance session's hunks (properly guarding disposal so cached shared kit geometries are never double-disposed).

---

## 8. Performance & Verification Plan

### Performance Guardrails (Zero Conflict with Website Performance Session)
- **Initial Steady-mode page load delta:** `0 KB` network, `0 ms` boot delay, `0` extra WebGL contexts, `0` new npm packages.
- **Lazy Explore Space / Projects Voyage payload:** `~1.8–2.6 MB` desktop WebP (`~550–800 KB` mobile) + `< 150 KB` `planet-kit.glb`, decoded off-main-thread via `createImageBitmap` and uploaded 1 planet per frame.
- **Frame budget:** Stays locked at 60fps; single-pass surface shader uses only 3 texture samples (`albedo`, `normal`, `orm`, plus optional `clouds` on living worlds) and lightweight 3D micro-grain noise.
- **File isolation:** Only touches `src/three/planets.ts`, `src/three/starSystem.ts`, `src/three/voyage.ts`, plus new files (`scripts/bake-planets.py`, `public/textures/planets/**`, `public/models/planet-kit.glb`, `tests/planets.test.ts`).

### Verification Criteria
1. **Offline Blender QA:** Verify all 6 planets + moons via headless Cycles beauty renders (checking seamless longitude wrap, crisp geological detail, correct palette fidelity, and non-inverted normal maps) and assert exact file sizes (`planet-kit.glb < 150 KB`, total WebP within budget).
2. **Automated Checks:** `npm run build` (`tsc -b && vite build`) passes cleanly with zero TypeScript errors, and `node --test tests/*.test.ts` passes all existing tests plus new `tests/planets.test.ts`.
3. **Live Browser Visual Verification:** Inspect both **Projects Voyage** (including interactive drag-inspect) and **Explore Space** (orbiting *Sugbo*, *Volta*, *Calendra*, *Echo*, *Ignis*, *Medica* up close, checking day/night terminators, backlit rings, 3D ring boulders, sculpted moons, and console for zero WebGL warnings or 404s).

---

## 9. Decisions Made & What's Left to the Builder

### Settled Calls (Reviewable by User)
- **YUV 4:2:0-safe 2-map RGBA WebP packing:** Packs crisp ocean/magma/storm masks into `albedo.webp`'s independent lossless alpha plane and cavity AO into `normal.webp`'s alpha plane (cutting 20 maps down to 14, eliminating chroma bleed, and staying cleanly under ~2.4 MB desktop / ~750 KB mobile while deriving physical roughness analytically in-shader).
- **Normal baking method:** Analytical 3D spherical-coordinate gradients encoded directly to OpenGL `+Y` tangent-space WebP (seam-free vs. high-to-low raycast cage baking on a sphere; `1024×512` lossless Q100 or verified artifact-free 2K within byte budget).
- **Non-destructive gas-giant flow:** Rigid spin + bounded micro-undulation + live procedural 3D shearing cloud-wisp veil so Volta's megastorm oval, Calendra's storm ovals, and Echo's chevron billows stay crisp indefinitely instead of shearing apart over time.
- **Automatic zero-boot-cost deferral inside `planets.ts`:** `createPlanetBaker` defers WebP network fetches until a planet's `setTime(t)` advances past initial warm-up (`t > 0.05`), keeping initial Steady landing at `0 KB` / `0 ms` even without editing `voyage.ts`.
- **Zero `galaxy.ts` edits:** Explore Space `anime.js` approach/orbit choreography triggers from camera-to-planet proximity inside `starSystem.ts`, completely avoiding edits to `galaxy.ts`.
- **Uncompressed tiny GLB (`planet-kit.glb < 150 KB`):** Avoids spawning a Draco WASM worker just for 5 small low-poly meshes.

### Left to the Builder
- Exact Blender procedural node noise scales, color ramp stops, and crater densities tuned iteratively against Cycles preview renders.
- Exact GLSL specular roughness bounds, Rayleigh/Mie scattering coefficients, Henyey-Greenstein `g` anisotropy factor, and `anime.js` pulse easing timings.
- Whether `RingShard_A/B/C` render as 3 small `InstancedMesh`es per ringed planet or 1 combined instanced setup (subject to keeping draw calls ≤ 3 per ringed planet).
