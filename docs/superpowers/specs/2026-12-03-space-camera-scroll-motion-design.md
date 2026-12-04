# Space Camera & Scroll Motion Overhaul — Design Specification

**Date:** 2026-12-03  
**Project:** Karl Adrian Bensi Portfolio (`c:\Users\Admin\portifolio_bensi`)  
**Stack:** React 19, Vite 8, TypeScript (strict), Tailwind CSS v4, Three.js `0.186.1`, Lenis `1.3.26`, Motion (`motion/react` `14.3`), anime.js `4.5`

---

## 1. Intent & The Why

Today the portfolio already has rich visual and audio ingredients — a 76,000-star spiral galaxy, GPU-baked Hubble/JWST nebulae, a Draco-compressed NASA EVA astronaut (`emu.glb`), a pinned 6-planet `Projects` Voyage, a Big Bang intro, a Black Hole outro, and a unified 27-cue Web Audio space soundscape.

Yet scrolling through `Hero`, `About`, `Skills`, and `Contact` still feels like **a static page floating over moving wallpaper** rather than **physically traveling through space**. Root-cause audit of the codebase revealed four concrete reasons:

1. **Camera-glued 2D backdrop props (`src/three/props.ts`):** Clouds (`z = -70`), asteroids (`z = -7..-26`), diffraction-spike stars (`z = -60`), near-field dust, and the satellite all live inside `camera.add(rig)` and slide vertically in 2D (`y += scroll * rate`) like a flat elevator instead of existing in 3D world space for the camera to fly past.
2. **Over half the 3D flight spline is wasted behind a hidden canvas (`src/three/galaxy.ts` + `src/components/Projects.tsx`):** `galaxy.ts` drives its camera path from raw `window.scrollY / maxScroll`. Because the pinned 6-planet `Projects` Voyage is `6.5 × 100svh` (~55% of total document height) and pauses/hides the background galaxy canvas (`galaxyBus.dim = 0`, `galaxyBus.pause(true)`), `Hero` → `About` → `Skills` only advance through ~35% of the curve, and `Contact` is compressed into the final ~10%.
3. **Zero physical camera kinematics (`src/three/galaxy.ts`):** `PATH` orbits politely 7.5–12.5 units outside a small `radius = 6.4` disc without hugging a coherent trajectory. There is no curvature-driven banking/roll (`up`-vector tilt), no scroll-velocity FOV surge, no high-speed flight micro-tremor, and flat XY mouse offset instead of pivot-around-target 3D orbit parallax.
4. **Uncoupled Lenis velocity & flat DOM entrances (`src/smoothScroll.ts`, `About.tsx`, `Skills.tsx`, `Contact.tsx`):** Lenis smooth scrolling runs globally, yet neither the 3D camera nor the foreground sections react to its live scroll velocity or continuous scroll depth.

**Reference inspiration (reverse-engineered):**
- **`emotion-agency.com`:** Layered camera composer (centripetal flight spline, look-ahead target, smooth `up`-vector banking/roll, gentle organic drift, scroll-velocity micro-response, pivot-around-target mouse parallax) paired with a **hybrid scroll rhythm** — switching to normal vertical HTML scrolling wherever dense reading/interactive content begins.
- **Astra 3D coral-reef dive (`facebook.com/watch/?v=1619990226114689`):** Strong forward-motion illusion created by **large peripheral foreground occluders** rushing rapidly past the left and right viewport edges faster than midground landmarks and distant volumetric glow.

**Target visitor & recruiter experience:**
- Visitors immediately feel **inside the moving camera**, skimming along the outer spiral rim of the main galaxy while sculpted asteroids, ice shards, bright stars, and layered nebula veils physically pass around them in 3D, with smooth banking, velocity-driven FOV surge, and star-stream flow locked to the existing `space-glide` audio.
- Recruiters retain **fast, frictionless, scannable navigation**: `About`, `Skills`, and `Contact` keep natural vertical scrolling, crisp text legibility, instant anchor/Ctrl+F access, zero scroll-hijacking traps, and ~0 KB of extra network weight.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Coherent outer-spiral-rim flight corridor** mapped to *visible* section anchors (`Hero` → `About` → `Skills` → `Projects` handoff → `Contact`), reclaiming the full spline arc across the sections where the galaxy is actually visible.
- **Layered `CameraComposer`** in Three.js delivering curvature banking/roll, blended look-ahead framing, pivot-around-target 3D mouse look, Lenis velocity FOV surge, high-speed flight tremor, and bidirectional star-dust flow.
- **True world-space 3D environment** flanking the flight spline: instanced procedural cratered asteroids & ice debris (`InstancedMesh`), volumetric world-space nebula curtains with smooth near-camera fade, world-space diffraction-spike stars, and an upgraded procedural deep-space orbital relay landmark.
- **Flight-coupled EVA astronaut:** Preserve all existing grab, drag, throw, poke, and head-tracking interactions on `emu.glb`, while adding subtle lateral/pitch inertial lean responding to camera banking and scroll acceleration.
- **Unified scroll-kinematics bridge** feeding real-time smoothed velocity, direction, and teleport detection cleanly to the 3D camera, astronaut tether, and `space-glide` audio.
- **Subtle HUD depth coupling** on foreground DOM sections (`Hero`, `SectionHeading`, `About`, `Skills`, `Contact`) using GPU-composited `transform`/`opacity` only so foreground panels feel suspended inside the same 3D space without hurting reading speed.
- **Zero regressions** to `Projects` Voyage, Big Bang intro (`filmStage.ts`), `WarpJump`, `BlackHole` outro, `ParticlePortrait`, `Skills` CorePlanet, `Contact` Outpost diorama, or any of the 27 audio cues.

### Non-Goals
- Rewriting or altering the 6-planet `Projects` Voyage (`src/three/voyage.ts`), Big Bang / Black Hole cinema stages (`src/three/filmStage.ts`), Contact diorama (`src/three/diorama.ts`), Skills CorePlanet (`src/three/corePlanet.ts`), or Web Audio mixing (`src/audio/engine.ts`).
- Pinning or scroll-hijacking `About`, `Skills`, or `Contact`.
- Adding new npm dependencies or heavy external 3D asset downloads.

### Anti-Goals (Failure Conditions)
- **Motion sickness or loss of readability:** Excessive camera roll, persistent shake while resting/reading, or bright nebula clouds / asteroids obstructing central body text.
- **Teleport whiplash:** Nav `WarpJump`, hash jumps, `BlackHole` reset, or viewport resizes causing wild camera swing, stuck FOV spikes, or dust smears across text.
- **Performance regressions:** Frame drops on laptops/phones, excessive draw calls, CPU-heavy per-frame matrix rebuilds for hundreds of rocks, or leaked WebGL resources on unmount/HMR.
- **Broken accessibility:** Any flight animation, banking, shake, dust streak, or DOM parallax firing when `prefers-reduced-motion: reduce` is enabled.

---

## 3. Approaches Considered & Decisions

### Approaches Evaluated

1. **Approach 1: True World-Space Spiral-Rim Flight + Layered Camera Composer + Depth-Reactive HUD *(Selected)***
   - Moves nebulae, asteroids, spike stars, and orbital landmark out of camera-glued 2D space into true 3D world space flanking an outer-spiral-rim spline anchored to visible sections; adds Emotion-style layered camera kinematics + Lenis velocity coupling; keeps natural vertical scrolling for `About`/`Skills`/`Contact` with subtle GPU-composited HUD depth cues.
   - *Trade-off:* Touches camera, props, smooth-scroll bridge, and section wrappers; requires disciplined near-camera fading and mobile tuning to guarantee readability and 60fps.

2. **Approach 2: Approach 1 + Short Pinned "Rim Approach" Cutscene After Hero *(Rejected)***
   - Adds a ~1.5–2 viewport pinned 3D fly-in gate between `Hero` and `About`.
   - *Why rejected:* The portfolio already has two signature cinematic anchors (Big Bang intro + pinned 6-planet `Projects` Voyage). Adding a third scroll-locked gate delays recruiters reaching `About` and `Projects` and risks scroll fatigue.

3. **Approach 3: 3D Camera & World-Space Props Only, No DOM Coupling *(Rejected)***
   - Upgrades only the WebGL backdrop while leaving `About`, `Skills`, and `Contact` on plain one-shot `y: 28 → 0` fades.
   - *Why rejected:* Foreground panels continue moving linearly like a flat webpage while the world behind banks and surges in 3D, leaving a subtle visual disconnect between HUD and space.

### Tooling Decision: Procedural Three.js vs. Comfy Cloud 3D Generation *(Designer's Call)*
- Verified directly via `comfy-cloud_comfy-cloud::get_server_info`: Comfy Cloud (`https://cloud.comfy.org`, v0.93.0) **is live and authenticated via API key**.
- **Decision: Use procedural Three.js + custom GLSL shaders + `InstancedMesh` for all flight geometry, asteroid/ice corridors, volumetric nebulae, and the orbital relay beacon — zero Comfy Cloud `.glb` generation in this build.**
- *Rationale:*
  1. Camera motion, splines, volumetric gas clouds, star corridors, and velocity kinematics are 100% real-time WebGL/Three.js — Comfy Cloud only outputs static opaque meshes.
  2. The site already ships `public/models/emu.glb` (3.4 MB) plus intro/outro/demo videos; adding multi-megabyte AI-generated asteroid `.glb` files would hurt recruiter load speed on corporate Wi-Fi/mobile and introduce baked-lighting seams against dynamic galactic lighting.
  3. Procedural multi-octave cratered rocks + `InstancedMesh` render 120–160 unique tumbling boulders in 1 draw call at ~0 KB network cost, and showcase real-time WebGL craftsmanship directly in the codebase.
  4. The world-space landmark slot (`corridor.ts`) will remain cleanly structured so an optional lazy-loaded Draco-compressed `.glb` hero landmark (e.g., generated later via Comfy Cloud) can drop in without altering the flight architecture.

---

## 4. Detailed Architecture & Design

### 4.1 Unified Scroll Kinematics & Section-Anchored Flight Mapper

**Files:** `src/scrollKinematics.ts` (new lightweight singleton), `src/smoothScroll.ts` (wire Lenis), `src/audio/scrollFlight.ts` (consume or mirror cleanly)

1. **Shared Scroll Velocity State (`scrollKinematics`):**
   - When `startSmoothScroll()` initializes Lenis, hook `lenis.on("scroll", ...)` to feed exact inertial `velocity` (px/frame or px/sec) and `scroll` position into `scrollKinematics`.
   - Also maintain a passive `window` scroll fallback (used on touch devices where native momentum scrolls instead of Lenis wheel, or if Lenis isn't active).
   - Expose read-only getters sampled inside Three.js `requestAnimationFrame` with zero React re-renders:
     - `scrollY`: current scroll position.
     - `velocityPxPerSec`: signed instantaneous velocity (positive = scrolling down / flying forward, negative = scrolling up / reversing).
     - `speed`: smoothed normalized speed `0..1` (calibrated so comfortable reading scroll ≈ `0.15–0.35`, brisk flick ≈ `0.7–1.0`, identical curve feel to `scrollFlight.ts` ~`1950 px/s` ceiling).
     - `direction`: `-1 | 0 | 1` smoothed signed flow direction.
     - `teleportCount`: monotonic counter incremented whenever a jump (`|dy| > max(480, innerHeight * 0.82)`) or explicit `notifyTeleport()` occurs (called by `WarpJump.tsx` at cut time and `BlackHole.tsx` at `onBlackout` scroll-to-0).
   - **Teleport handling:** Whenever `teleportCount` changes, `galaxy.ts` immediately snaps its internal smoothed flight parameter `u` to the new target, zeros velocity-derived FOV/roll/shake impulses, and suppresses dust streaks for that cut so nav warps and Black Hole resets land cleanly with zero whiplash.
   - **Audio lockstep:** Update `src/audio/scrollFlight.ts` to respect `notifyTeleport()` (or read the same velocity stream) while preserving its 0-RAF-at-rest efficiency and exact `soundEngine.setScrollFlight(speed, dir)` API.

2. **Section-Anchored Flight Parameter `u ∈ [0, 1]` (`src/three/flightPath.ts`):**
   - Measure live document Y coordinates of `#home`, `#about`, `#skills`, `#projects` (specifically the Voyage sticky track inside `#projects`, or `#projects` top/bottom), `#contact`, and `maxScroll = documentElement.scrollHeight - innerHeight`.
   - Remeasure on `resize`, `ResizeObserver` on `document.body`, and periodic cheap check (every ~1.5s while visible) so lazy-loaded content or font shifts never drift the flight path.
   - Map `window.scrollY` piecewise-monotonically onto flight parameter `u ∈ [0, 1]` so **~94% of the 3D flight trajectory happens while the galaxy is actually visible**:

   | Scroll Span | Flight Parameter `u` | Cinematic Beat |
   | --- | --- | --- |
   | `0` → `#about` top (`-0.25vh`) | `0.00 → 0.18` | **Hero Overlook Departure:** Perched slightly above the outer spiral edge, pitching smoothly forward into the rim as Hero lifts away. |
   | `#about` top → `#skills` top (`-0.25vh`) | `0.18 → 0.50` | **Outer Spiral-Rim Skim:** Sweeping forward right along the curved luminous outer spiral arm; large peripheral asteroids & wispy nebula layers rush past left/right edges while center reading corridor stays open. |
   | `#skills` top → `#projects` voyage start | `0.50 → 0.78` | **Spiral Ridge Bank & Crest:** Camera banks smoothly upward over the glowing arm ridge (revealing sweeping galaxy perspective + distant galaxies), passes the Orbital Relay Beacon on the left flank, then angles down into a bright teal/violet nebula veil entering `Projects`. |
   | `#projects` voyage track (galaxy faded/paused) | `0.78 → 0.84` | **Voyage Bridge:** Minimal arc delta while `galaxyBus.dim` fades to `0` and `galaxyBus.pause(true)` stops rendering — zero wasted curve, smooth continuity on exit. |
   | `#projects` voyage end → `maxScroll` (`Contact` + `Footer`) | `0.84 → 1.00` | **Far-Rim Core Horizon:** Emerging cleanly from deep space onto the far outer rim facing back toward the warm champagne galactic bulge behind the Contact Outpost, ready for Black Hole outro. |

   - **Reduced-motion / fallback edge case:** If `#projects` renders the non-voyage `ProjectList` (reduced motion) or any element is missing, fall back gracefully to proportional monotonic anchors so `u` is always strictly non-decreasing in `[0, 1]` with no `NaN`.

---

### 4.2 Enlarged Galaxy Scale & Layered `CameraComposer`

**Files:** `src/three/cameraComposer.ts` (new), `src/three/galaxy.ts` (refactor camera & galaxy scale)

1. **Galaxy Scale & Outer-Rim Detail (`src/three/galaxy.ts`):**
   - Scale the spiral galaxy from `radius = 6.4` to **`radius ≈ 11.5`** (keeping `count = mobile ? 30000 : 76000`, adjusting `uSize` and core sprite scale proportionally so the Hero vista retains its rich, luminous presence).
   - Enrich the outer rim (`r ∈ [0.65R, 1.12R]`): add slightly softer outer spiral star wisps, subtle H-II pink/cyan star-forming knots along the outer edge, and faint dust-halo sprites tucked along the rim arc so flying close (`r ≈ 10.5..14`) feels genuinely monumental and atmospheric rather than sparse.
   - Keep `skyDome` (radius `180`, slightly enlarged so the wider camera path stays comfortably inside), `stars` shell (`r ∈ [55, 115]`), `distantGalaxies` (re-checked for framing along the outer rim), polar targeting `grid` (scaled proportionally beneath the disc), and `pulse` ring.
   - Update `camera.far` to `320` (from `260`) to accommodate the larger galactic scale and sky dome cleanly.

2. **Layered `CameraComposer` (`src/three/cameraComposer.ts`):**
   - Mirrors Emotion Agency's layered modifier pipeline in clean, zero-allocation TypeScript (all scratch `THREE.Vector3` / `THREE.Quaternion` pre-allocated outside `render()`):
     - **Layer 1 — Base Flight Spline (`CatmullRomCurve3`, `"centripetal"`):**
       - `flightCurve`: 9–10 curated world-space waypoints tracing a sweeping ~210° arc along the galaxy's outer spiral edge (`Hero` overlook → low outer-rim skim for `About` → banked ridge climb for `Skills` → ionized nebula dive entering `Projects` → calm far-rim return for `Contact`).
       - `lookCurve`: curated focal targets keeping the bright galactic bulge deliberately **off-center** at every reading section so text panels stay high-contrast.
       - **Forward Tangent Blend:** Blend `lookCurve.getPointAt(u)` with a forward look-ahead point `flightCurve.getPointAt(min(1, u + 0.05))` (`~25%` tangent weight, increasing slightly up to `~40%` while actively scrolling fast) so the camera naturally "leads into" where you're flying rather than sliding sideways.
     - **Layer 2 — Intro Arrival Blend (`arrive: 0 → 1`):**
       - Preserves the exact Big Bang → Hero fly-in from `away` / `awayLook` (scaled proportionally to the `11.5`-unit galaxy) driven by `anime.js` `outExpo` + `warp` + `bloom`.
     - **Layer 3 — Pivot-Around-Target 3D Mouse Parallax (Desktop Fine Pointer Only):**
       - Instead of flat `camPos.x += pointer.x`, rotate the camera's offset vector `(camPos - lookTarget)` around `lookTarget` by damped yaw (`±3.6°`) and pitch (`±2.0°`) using world-up and camera-right axes. Because the camera pivots around the distant focal point, near-field asteroids shift dramatically relative to mid-field nebulae and the far galaxy — producing immediate, visceral 3D depth on mouse movement. Disabled on coarse/touch pointers and `reduce`.
     - **Layer 4 — Curvature Banking + Organic Horizon Float (`camera.up`):**
       - Compute signed horizontal curvature `κ(u)` from `(tangent(u + δ) - tangent(u - δ))` projected onto the camera's right vector.
       - Target roll angle `roll = clamp(κ * bankGain * (0.28 + 0.72 * speed) * dirSign, -MAX_BANK, +MAX_BANK) + organicRoll`, where:
         - `MAX_BANK = 5.5°` (`~0.096 rad`) desktop, `2.5°` (`~0.044 rad`) mobile.
         - `organicRoll = sin(time * 0.42) * 0.006` (~`0.35°`, strictly `0` under `reduce`).
         - Smoothly critically-damped (`dt * 4.5`) so banking leans into corners gracefully and levels smoothly as you stop to read.
       - Apply roll by rotating `(0, 1, 0)` around the forward look axis into `camera.up` right before `camera.lookAt(finalLook)`.
     - **Layer 5 — Velocity FOV Surge & High-Speed Micro-Tremor:**
       - Target FOV = `baseFov + speed * (mobile ? 3.0 : 5.5) + warp * 18`, damped cleanly (`dt * 6`).
       - Micro-tremor: smooth dual-frequency trig offset (`max 0.024` world units lateral/vertical) multiplied by `smoothstep(0.42, 1.0, speed) + warp * 0.8`. Strictly `0` at rest and under `reduce`.
     - **Layer 6 — Bidirectional Near-Field Dust & Star-Stream Tunnel:**
       - Keep the lightweight camera-attached `LineSegments` dust tunnel in `galaxy.ts`, but drive `uTravel` with **signed** scroll displacement (`+` when scrolling down so motes fly *toward* the viewer; `-` when scrolling up so motes stream smoothly backward) plus `warp`, and tie `uStreak` length directly to smoothed `speed` + `warp`.

---

### 4.3 World-Space 3D Environment Corridor & Two-Pass Astronaut Compositing (`src/three/corridor.ts`, `props.ts`, `nebula.ts`)

Un-glue all environmental props from `camera.add(rig)` into a dedicated world-space corridor built around `flightCurve` using a **rotation-minimizing parallel-transport frame** (`tangent(u)`, `right(u)`, `up(u)`) so placement along curved sections never flips or twists unexpectedly.

#### Render-Pass Architecture *(Designer's Call)*
Use a **two-pass render on the single shared `WebGLRenderer`** (`renderer.autoClear = false`, single `<canvas>`):
1. **Pass 1 — World Space (`worldScene` + `camera`):** Renders sky dome, distant galaxies, spiral galaxy, starfield, polar grid/pulse, bidirectional dust tunnel, world-space volumetric nebula curtains, world-space diffraction-spike stars, instanced cratered asteroids & ice shards, and the world-space Orbital Relay Beacon — illuminated **exclusively by world-space lights** (a warm champagne directional light emanating from the galactic core `[0, 2, 0]` outward + cool cyan/violet hemisphere fill + shared `spaceEnvironment` PMREM reflections).
2. **Pass 2 — Foreground Cockpit Layer (`renderer.clearDepth()` → `astroScene` + `astroCamera`):** Renders the interactive NASA EVA astronaut (`emu.glb`) and occasional foreground shooting stars using an origin-fixed `astroCamera` whose `fov`, `aspect`, `near`, and `far` mirror the main camera every frame (including velocity FOV surge and warp), illuminated **exclusively by the astronaut's dedicated hero light rig** (shadow-casting key light, teal rim light, hemisphere fill, and the same shared `spaceEnvironment` PMREM texture).

*Why this call:*
- **Exact lighting isolation:** Prevents double-lighting blowout on the white EVA suit and prevents camera-locked headlamps from washing across world-space asteroids and the Orbital Relay.
- **Zero 3D clipping or grab interference:** Preserves the astronaut's exact `WIDE` / `TALL` anchors and grab/drag/throw UX (`z = -12..-16`) with zero risk of right-side asteroids intersecting his mesh or visually blocking grabs.
- **Visual trade-off accepted:** The EVA astronaut always composites in front of passing peripheral rocks and nebula curtains (consistent with his role as a foreground cockpit-tethered sidekick). To keep left/right screen balance clean, the world-space Orbital Relay Beacon is moored on the **left flank** opposite the right-flank astronaut.
- **Boot & cleanup parity:** `renderer.clear(true, true, false)` runs at frame start; `renderer.compileAsync` warms both `worldScene` and `astroScene`; `spaceEnvironment` PMREM is baked once and shared across both scenes.

1. **Guaranteed Clear Center Reading Corridor (Spatial Invariant):**
   - Every world-space asteroid, ice shard, and high-opacity nebula core is placed strictly outside a central **safe tunnel radius** around `flightCurve(u)`:
     - On desktop (`aspect >= 1`): `|lateral| >= 3.3` units for near rocks (inside the left/right periphery of the `55°` frustum, clear of central content columns).
     - On tall mobile (`aspect < 1`): rocks live slightly further out/vertically staggered so narrow screens never get occluded by dark shapes behind text.
   - **Near-Camera Soft Dissolve (Shader Invariant):** Every corridor rock, ice shard, world-space nebula, and spike star computes view-space depth `-vViewPosition.z` in its shader and smoothly dissolves as it approaches the near clip plane (`smoothstep(1.3, 3.8, viewDepth)` for rocks, `smoothstep(2.2, 8.5, viewDepth)` for nebulae). Zero sudden pop-out or lens-blocking geometry.

2. **Procedural Cratered Asteroid & Ice-Shard Corridor (`InstancedMesh`):**
   - **Geometry (zero external files, ~0 KB download):**
     - 3 distinct procedural basalt-asteroid variants built from `IcosahedronGeometry(1, 3)` displaced by deterministic multi-octave 3D noise + 4–6 smooth parabolic impact craters + slight non-uniform triaxial stretch + vertex-color ambient occlusion (darker inside craters, mineral highlights on ridges).
     - 1 faceted crystalline ice-shard geometry (`OctahedronGeometry` sculpted/elongated) catching cold cyan specular glints from the rim light.
   - **Instanced Rendering & GPU-Only Tumble (Zero Per-Frame CPU Matrix Loops):**
     - 3 `InstancedMesh` batches for basalt rocks + 1 `InstancedMesh` batch for ice shards = **4 draw calls total** for **~145 instances desktop / ~50 instances mobile**.
     - Store per-instance `aSpin` (`vec4`: tumble axis + angular speed) as an `InstancedBufferAttribute` and apply the Rodrigues spin rotation directly inside the vertex shader (`onBeforeCompile` on `MeshStandardMaterial`, transforming both `transformed` position and `objectNormal`) using `uTime` + near-camera distance fade. Result: **zero CPU matrix recomputation per frame**, full world-space PBR lighting.
   - **Two Depth Bands Along the Spline (`u ∈ [0.04, 0.96]`):**
     - *Peripheral Foreground Occluders (~30% of instances):* Placed at `|lateral| ∈ [3.3, 5.8]`, `vertical ∈ [-2.8, +2.6]`, scale `0.32..1.05`. As you scroll, these silhouettes pass briskly across the left/right edges of the screen (Astra dive sensation).
     - *Midground Spiral-Rim Belt (~70% of instances):* Placed at `|lateral| ∈ [6.2, 17.0]`, `vertical ∈ [-5.5, +5.5]`, scale `0.25..1.6`, forming rocky clusters along the galaxy's outer rim.
   - **World-Space Lighting:** Illuminated strictly by `worldScene`'s lights (warm champagne directional light from the galactic core `[0, 2, 0]` + cool cyan/violet hemisphere fill + subtle `spaceEnvironment` IBL), giving dramatic silhouette/rim lighting that shifts naturally as you orbit around the spiral rim.

3. **Volumetric World-Space Nebula Curtains (`src/three/nebula.ts`):**
   - Keep the existing high-craft `bakeNebulae()` GPU baking of the 4 Hubble/JWST palettes (`Carina`, `Orion`, `Eagle`, `Rosette`).
   - Place **14–16 world-space cloud planes desktop / 7–8 mobile** along the outer spiral rim corridor, oriented organically facing along/across the spline (with gentle parallax depth spacing), including a signature **ionized cyan/violet veil cluster around `u ≈ 0.74–0.80`** that the camera glides directly through as `Skills` hands off to `Projects`.
   - Upgrade `nebulaMaterial` (`cloudFragment` + `quadVertex`) to pass view-space depth `vViewDepth = -mvPosition.z` and apply:
     - Near-camera dissolve (`smoothstep(2.0, 9.0, vViewDepth)`) so flying straight through a cloud melts smoothly around the camera.
     - Grazing-angle fade (`pow(abs(dot(viewDir, normal)), 0.75)`) so angled world-space nebula sheets never appear paper-thin edge-on.
     - Dimming integration (`uDim`) matching the section readability dim curve.

4. **World-Space Diffraction-Spike Jewel Stars:**
   - Replace camera-glued 2D vertical-wrapping `spikeStars` with **75 desktop / 35 mobile** world-space jewel stars distributed along and outside the spiral-rim corridor (`r` spanning near/mid/far depth around the spline).
   - Size scales naturally with perspective (`uPx * aScale / max(6.0, -mvPosition.z)`) plus smooth near-camera fade, giving crisp 3D parallax past the viewport during turns and banking.

5. **Procedural Deep-Space Orbital Relay Landmark (World Space):**
   - Replace the camera-glued 2D-drifting box satellite with a richer multi-part procedural **Orbital Relay Beacon** moored in world space on the **left / upper-left flank** near the `About → Skills` overlook (`u ≈ 0.44–0.50`, balanced opposite the right-flank astronaut and clear of left headings).
   - Built with shared low-poly procedural geometry & world-lit PBR materials: octagonal gold MLI thermal-foil bus, structural truss mast, dual articulated solar arrays with crisp cell texture, high-gain parabolic dish + feed horn, subtle cyan telemetry pulse ring, and blinking red navigation beacon.
   - Because it sits at fixed world coordinates beside the flight path, the visitor physically approaches, banks past, and leaves it behind as they scroll from `About` into `Skills` — giving a concrete human-scale sense of speed.
   - *(Future extensibility: `corridor.ts` exposes a clean landmark group mount so a lazy-loaded Draco `.glb` could optionally swap in later.)*

6. **Interactive NASA EVA Astronaut (`emu.glb` in `src/three/props.ts`):**
   - Lives in Pass 2 (`astroScene` + mirrored `astroCamera`) with all existing grab, drag, throw, tap-poke, cursor head-tracking, section anchor positioning (`WIDE` / `TALL`), and `Projects` tuck-away preserved 100%.
   - **Flight-inertia enhancement:** Feed smoothed camera bank angle (`roll`) and forward scroll speed (`speed * direction`) into his spring-tether physics (`props.ts`), adding a subtle counter-lean in roll and gentle Z-depth drift (`±0.45` units) when you accelerate or carve a turn — so he feels physically weightless inside your flight wake.

---

### 4.4 Foreground DOM HUD Depth Coupling

**Files:** `src/components/fx/DepthLayer.tsx` (new), `Hero.tsx`, `SectionHeading.tsx`, `About.tsx`, `Skills.tsx`, `Contact.tsx`

Keep normal, natural vertical scrolling and preserve all existing interactive behaviors (`Statement` word reveal, `CrewCard` 3D tilt/flip, `OrbitSystem` pointer steering, `Skills` anime.js chip wave, `Contact` Outpost diorama & magnetic CTA).

1. **Reusable `<DepthLayer>` primitive (`src/components/fx/DepthLayer.tsx`):**
   - Wraps a block with `useScroll({ target, offset: ["start end", "end start"] })` + `useTransform` driving **only GPU-composited properties** (`y` parallax offset, optional gentle entry/exit `scale`).
   - Automatically returns an inert passthrough wrapper when `useReducedMotion()` is `true`, and scales parallax amplitude down by ~50% on mobile viewports (`< 768px`) to prevent cramped spacing.
   - Zero CSS `blur()`, zero `rotateX`/`rotateY` distortion on text paragraphs, zero layout shifts (`transform` only).

2. **Per-Section Depth Choreography:**
   - **`Hero.tsx`:** Enhance existing exit `y: [0, -140]` + `opacity: [1, 0]` with a subtle forward Z-lift `scale: [1, 1.04]` as the camera pitches off the galactic overlook into the spiral rim.
   - **`SectionHeading.tsx`:** Add subtle vertical depth separation between the 3D-flip display `<h2>` (`y: [16, -16]`) and the supporting note `<p>` (`y: [8, -8]`), preserving the exact letter-flip spring and signal glitch.
   - **`About.tsx`:** Keep `Statement` word-by-word scroll lighting untouched. Stratify the 2-column row via `<DepthLayer>`: bio glass panel glides subtly (`y: [14, -14]`, gentle settle `scale: [0.985, 1, 0.99]`) while `CrewCard` floats at a slightly nearer HUD plane (`y: [28, -28]`) so scrolling creates crisp foreground-over-midground parallax.
   - **`Skills.tsx`:** Give `OrbitSystem` a gentle arrival scale (`[0.95, 1, 0.98]`) and subtle parallax (`y: [18, -18]`). On desktop (`lg+`), give left-column vs. right-column skill cards a light staggered float (`±10px` relative differential) that settles cleanly as cards pass center-screen.
   - **`Contact.tsx`:** Mirror the clean HUD stratification between the terminal uplink card (`y: [12, -12]`) and the 3D Orbital Outpost diorama card (`y: [22, -22]`), preserving crisp WebGL canvas rendering and click/keyboard triggers.

---

### 4.5 Compatibility, Performance & Accessibility Contracts

| Area | Requirement |
| --- | --- |
| **Reduced motion** | `prefers-reduced-motion: reduce` disables banking, micro-shake, mouse orbit, FOV surge, dust streaks, instance tumbling, and `<DepthLayer>` parallax/scale. Camera snaps statically to `flightCurve(u)` on scroll and redraws once. |
| **Mobile GPU budget** | `mobile` flag caps `dpr <= 1.5`, asteroid/ice instances `<= 55`, world-space nebulae `<= 8`, spike stars `<= 35`, `MAX_BANK <= 2.5°`, no pointer-orbit parallax on coarse pointers, shadows off. |
| **Desktop GPU budget** | Total added draw calls from the entire world-space corridor `<= 6` (4 `InstancedMesh` rock/ice batches + 1 world-space spike-star `Points` + 1 beacon group + world-space nebula quads). Zero per-frame CPU `InstancedMesh.setMatrixAt` loops (tumbling runs in vertex shader). |
| **`Projects` Voyage handoff** | `galaxyBus.dim` and `galaxyBus.pause(true)` continue pausing the galaxy + corridor renderer completely while Voyage owns the viewport (0 background GPU waste). |
| **Audio synchronization** | All 27 cues in `src/audio/` remain untouched; `scrollFlight.ts` and `galaxy.ts` share the same teleport guard so `WarpJump` and `BlackHole` never trigger stray flight audio or FOV/dust spikes. |
| **BlackHole & WarpJump** | `WarpJump` calls `notifyTeleport()` at `CUT`; `BlackHole` calls `notifyTeleport()` at `onBlackout` scroll-to-0; `[data-backdrop]` swirl mask and `galaxyBus.warp()` remain 100% compatible. |
| **Resource cleanup** | Every new geometry, custom shader material, `InstancedBufferAttribute`, `ResizeObserver`, and Lenis listener is deterministically disposed on unmount. |
| **TypeScript & build** | Must pass `npm run build` (`tsc -b && vite build`) with zero warnings/errors (`noUnusedLocals`, `noUnusedParameters`). |

---

## 5. What's Left to the Builder

The implementing plan and builder own the following tuning and implementation details within the contracts above:

1. **Exact 3D waypoint coordinates** for `flightCurve` and `lookCurve` (9–10 points) and procedural RNG seeds for rock/nebula placement — to be tuned and visually verified live at `1440×900` desktop and `390×844` mobile across every section stop (`Hero`, `About`, `Skills`, `Projects` entry/exit, `Contact`) so the spiral rim hugs the frame cinematically without hurting text contrast.
2. **Exact shader constants** for rock displacement octaves, crater counts, near-camera fade radii, nebula grazing-angle falloff, and rim-light intensity.
3. **Exact Lenis velocity scaling curve** and damping constants (`dt * k`) for banking, FOV surge, and astronaut inertial lean so trackpad, mouse wheel, and touch momentum all feel equally fluid.
4. **Verification harness:** Build verification (`npm run build`), reduced-motion check, console-error check, and live multi-scroll / `WarpJump` / `Projects` / `BlackHole` visual verification on `http://localhost:5173/`.
