# Cinematic Space Flight Mode — Design Specification

**Date:** 2026-12-06  
**Project:** Karl Adrian Bensi Portfolio (`c:\Users\Admin\portifolio_bensi`)  
**Status:** Ready for user approval (builder review complete)

---

## 1. Intent & The Why

The default portfolio (**Steady** mode) is optimized for recruiters: calm, level-horizon scrolling over the 3D spiral galaxy, crisp glassmorphic cards, and fast scannability with zero motion fatigue.

This feature fulfills the second half of the vision: an **opt-in Cinematic Space Flight experience** that lets curious visitors step out of the webpage entirely and **fly a spacecraft through Karl's 3D universe**. Rather than passive scroll-jacking or a jarring tilted scroll background, entering Space Flight dissolves the HTML portfolio cards into a sleek, diegetic aerospace cockpit visor HUD, launches the camera seamlessly out of the live galaxy, and hands the viewer real flight controls across a living 3D star system built directly from Karl's portfolio (the galactic core, NASA EVA astronaut, Orbital Relay Beacon, all 6 procedural project planets, and an outer-rim Black Hole anomaly).

The emotional north star: effortless for anyone to enjoy immediately on autopilot, exhilarating the instant you touch the controls, and genuinely making viewers feel like they are piloting through deep space.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Instant "WOOOOAH" ignition:** Zero page reload, zero black flash, zero extra WebGL contexts—launch straight out of the live galaxy frame with a brief warp-ignition impulse and boot-up of the inertial cockpit HUD.
- **Zero dead-air, instant control:** Begins immediately in a cinematic **Autopilot Space Cruise** sweeping past the spiral arm and planets so passive viewers are captivated within 1 second; any steering, thrust, boost, or thumbstick input seamlessly hands over full assisted 6-DOF manual flight control.
- **Effortless, disorientation-proof flight:** Arcade-assisted space flight (smooth roll-into-turns, gentle auto-horizon righting when hands-off, soft perimeter return nudge if flying far past the outer rim, clickable Quantum Autopilot Warp to any of the 10 landmarks).
- **Playable portfolio universe:** Every portfolio chapter exists physically in 3D space—fly up to any of the 6 project planets, the EVA astronaut, or the Orbital Relay to acquire a 3D target lock, smoothly swing into **Orbital Lock**, and inspect a frosted aerospace glass telemetry card with stack/highlights/live/repo links.
- **Relativistic Black Hole easter egg:** A custom GLSL gravitational-lensing Black Hole with glowing accretion disk sits on the outer rim; flying into its event horizon triggers the existing full-screen `BlackHole` relativistic plunge and Big Bang replay back to orbit.
- **Full spatial space audio:** Reuse the existing 27-cue D-major/D-Lydian Web Audio engine for continuous thruster/warp rush, boost ignition punch, radar target-lock chirps, orbital inspect transitions, and real-time stereo-panned proximity themes for all 6 planets.
- **Zero recruiter penalty:** `0 ms` extra boot time and `0` extra GPU memory during normal Steady browsing; the 6 planets and Black Hole anomaly are lazily instantiated and baked (staggered 1 planet per frame) only on first entry into Space Flight.

### Non-Goals
- Not a combat/shooting game (no lasers, enemies, health bars, or collision death states).
- Not a hard-sim Newtonian flight simulator (no unrecoverable spin-outs, inverted control traps, or raw pointer-lock trap that confuses casual web visitors).
- Not replacing the default Steady recruiter scroll experience or the existing Projects sticky Voyage section.
- No new npm dependencies and no multi-megabyte external `.glb` downloads.

### Anti-Goals (Failure Conditions Even If Technically Working)
- **Spawning a second full-screen WebGL context** that starves GPU contexts and brings back black screens.
- **Freezing the main thread on entry** by baking all 6 high-res planet render targets synchronously in a single frame.
- **Trapping visitors** with unclear controls, missing exit button, hidden cursor pointer-lock confusion, or accidentally scrolling the underlying webpage while flying.
- **Drifting into empty black void** with no landmarks in sight and no way back.
- **Overwhelming the space vista** with opaque/cluttered game UI that hides the galaxy and planets.

---

## 3. Constraints

- **Stack:** React 19 + TypeScript 5.9 (`strict`, `noUnusedLocals`, `noUnusedParameters`) + Vite 8 + Tailwind CSS v4 + Three.js `0.186.1` + Motion `14.3` + anime.js `4.5` + Lenis `1.3.26`.
- **Single Shared Renderer:** The playable star system MUST mount inside the existing `galaxy.ts` `worldScene` on the existing `WebGLRenderer`.
- **Zero New Dependencies:** All physics, shaders, cockpit visor HUD, and 3D projection use existing packages.
- **Accessibility & Fallbacks:**
  - Under `prefers-reduced-motion: reduce`, Space Flight entry controls stay hidden (just as the previous `FlightToggle` did).
  - If WebGL falls back to 2D `<Starfield />`, Space Flight entry controls stay hidden/disabled.
  - Full keyboard accessibility (`Esc` exits Space Flight or breaks Orbital Lock; `1–9` triggers Quantum Warp; `F` or `Enter` inspects locked target; `M` toggles audio).
- **Mobile Support (`<= 767px` / coarse pointer):** Dedicated touch HUD with bottom-left virtual flight thumbstick (pitch/yaw + forward cruise) and bottom-right **Boost** / **Inspect** controls, reduced planet texture resolution (`1024×512` surface, `512×256` clouds via existing `createPlanetBaker`), and strict `1.5` DPR cap already enforced by `galaxy.ts`.

---

## 4. Approaches Considered

| Approach | Description | Trade-offs | Decision |
|---|---|---|---|
| **A. Unified Single-Canvas Flight Engine inside `galaxy.ts`** | Add a `"pilot"` execution branch in `galaxy.ts`, backed by modular `flightPilot.ts` (pure 6-DOF + autopilot + orbital lock engine), `starSystem.ts` (lazy-baked 6 planets via `planets.ts`, world-space NASA astronaut via `astronaut.ts`, custom GLSL Black Hole anomaly), and `FlightHud.tsx` (diegetic inertial cockpit visor). | Requires careful state handoff between scroll-rail mode (`cameraComposer`) and pilot mode (`flightPilot`), plus pausing Pass 2 viewport-pinned astronaut while flying. **Wins decisively:** 0 extra WebGL contexts, 0 ms Steady boot cost, instant zero-hitch launch out of the live galaxy frame, full reuse of nebulae/asteroids/Orbital Relay/planets/audio. | **Selected** |
| **B. Separate Fullscreen Flight WebGL Canvas** | Hide `GalaxyBackground` and mount a brand-new Three.js `<canvas>` for free flight. | Cleaner code isolation, but duplicates galaxy/skyDome/nebula GPU memory, causes a visible load hitch on enter/exit, and increases WebGL context eviction risk on integrated GPUs and mobile. | Rejected |
| **C. External 3D Spaceship `.glb` (ComfyUI) in 3rd-Person** | Generate a 3D spacecraft model via Comfy Cloud and fly with a chase camera behind the ship. | Adds 5–15 MB download weight, risks PBR/retopology artifacts, and blocks the central galactic vista compared to a first-person inertial cockpit canopy + holographic visor HUD. | Rejected |

---

## 5. Architecture & Module Responsibilities

### 5.1 Pure Flight Physics & Camera State — `src/three/flightPilot.ts`
Zero-allocation per-frame controller (pure TypeScript + Three.js math only, no DOM/WebGL side effects so it is 100% unit-testable with `node --test`):

- **Sub-modes:**
  1. `"cruise"` (initial on entry, and re-engageable anytime via the **`AUTO CRUISE`** HUD toggle or `C` key): Smooth grand-tour orbital spline cruising past the galactic core, EVA Sector, Orbital Relay, and project planets at scenic speed (`~0.28` normalized speed), looking ahead with gentle cinematic banking (`±8°`). Passive mouse movement during `"cruise"` only adds a gentle `±4°` cockpit head-look peek and **never** breaks autopilot (so clicking the top-right navbar button or moving toward the waypoint strip never whips the ship off-course). Pressing any flight key (`W/A/S/D/Q/E/Arrows/Shift/Space`), dragging on the viewport, or touching the mobile thumbstick immediately transitions to `"manual"`.
  2. `"manual"`: Assisted 6-DOF spacecraft physics:
     - **Base cruise drift:** Maintains a gentle forward coast (`baseCruise = 1.6 u/s`) unless actively braking (`S` / reverse), so space always feels alive and moving.
     - **Thrust (`W`/`S` or mobile thumbstick):** Smooth acceleration forward up to `12 u/s` (`28 u/s` during **Hyperspace Boost** with `Shift` / `Space`) and reverse/brake down to `-4 u/s`.
     - **Lateral strafe (`A`/`D`):** Smoothly translates along camera local right with inertial damping (`exp(-dt * 3.8)`) and subtle bank lean.
     - **Steering (Click-Drag + Arrow Keys + Mobile Thumbstick — Builder Call):**
       - On desktop, **left-click & drag** anywhere on the open viewport acts like a silky virtual flight stick (steering pitch & yaw with smooth inertial damping), while **Arrow keys** also steer pitch/yaw for effortless keyboard-only flying; moving the unpressed cursor only gives a gentle `±3°` cockpit head-look peek so reaching for HUD waypoints or `Exit Flight` never whips the ship off-course.
       - **Assisted Bank-Into-Turns:** Yaw steering induces smooth aircraft roll (up to `±26°`), while `Q`/`E` adds direct manual roll; when roll input is released, gentle horizon-leveling (`roll *= exp(-dt * 1.6)`) keeps casual viewers from ever getting stuck upside down.
       - Pitch clamps cleanly to `±72°` to prevent gimbal flip.
     - **Hyperspace Boost (`Shift` / `Space`):** Drains a regenerating boost capacitor (`0..1`, full drain ~3.2s, recharge ~4.5s after 0.6s cooldown). Drives FOV surge (`+16°` desktop / `+10°` mobile), strong radial star-dust streaks, micro-vibration tremor, and cockpit G-force pullback.
     - **Soft Sector Perimeter:** Beyond radius `78u` from galactic origin `(0, 0, 0)`, smoothly steers heading back inward and sets `perimeterWarning = true` so no player can ever get lost in empty black space.
  3. `"warp"` (Quantum Autopilot Warp): Triggered when clicking a waypoint or pressing `1–9` / `0`. Aims smoothly toward the destination landmark's safe orbital standoff point, fires a 1.35s–2.1s high-speed curved warp arc (ramping FOV + star streaks + warp audio), then decelerates smoothly directly into `"orbit"` around that landmark (including a **safe standoff viewing orbit** at `18.5u` around the Black Hole Anomaly so visitors can marvel at its accretion disk before choosing to enter the singularity).
  4. `"orbit"` (Orbital Lock): Triggered by pressing `F` / clicking the 3D target-lock bracket when within lock range, or automatically upon completing a Quantum Warp to a landmark. Smoothly circles the locked landmark at its curated `orbitRadius` and `orbitElevation` while keeping it framed slightly off-center (left/right balanced so the frosted glass telemetry card never obscures the planet). Pressing `W`/`S`/`A`/`D`/`Shift`, clicking "Break Orbit", or pressing `Esc` cleanly releases back to `"manual"` (and `C` / clicking the HUD status pill re-engages `"cruise"` anytime).
- **HUD Telemetry Output (`PilotHudSnapshot`):** Produced every frame for `FlightHud.tsx` (written to a ref/callback so React never re-renders 60 times/sec — HUD DOM transforms & SVG gauges update directly via `requestAnimationFrame` refs, while React state only updates on discrete events like `lockedId`, `inspectingId`, `subMode`, `perimeterWarning`, and `bakingProgress`!).
  - Includes: `speedNorm (0..1)`, `speedDisplay ("0.42c")`, `boostEnergy (0..1)`, `boosting`, `headingDeg (0..360)`, `pitchDeg (-72..72)`, `rollDeg`, `hudShiftX`, `hudShiftY` (inertial G-force offset in px, clamped `±18px`), `subMode`, `perimeterWarning`, `nearestLandmarkId`, `lockCandidateId` (landmark closest to center reticle within lock range), `blackHolePull (0..1)`, and projected 2D screen coordinates (`x, y, visible, inFront, distUnits`) for all 10 landmarks.

### 5.2 Playable 3D Star System — `src/three/starSystem.ts` & `src/three/starSystemLayout.ts`
- **`starSystemLayout.ts`** (pure, deterministic, testable layout module):
  - Defines all **10 curated landmarks** in galactic world space — the Galactic Core at `(0, 0, 0)` plus 9 outer-rim destinations at radial distances `24u..54u` (minimum `>= 12u` pairwise center separation, safely clear of the `11.5u` spiral disc so every orbit is unobstructed, with varied vertical elevations `y ∈ [-5.5, +7.5]` for rich 3D depth):
    1. `core` — **Galactic Core** (`1` · Home, `(0, 0, 0)`, orbit radius `15`, accent `#f6ad55`)
    2. `eva` — **EVA Crew Station** (`2` · About & Skills, `(19, 3.5, 16)`, orbit radius `6.2`, accent `#67e8f9`) — hosts the live cached NASA EVA Astronaut (`createAstronaut({ tether: true })`) inside a glowing orbital holographic scan ring.
    3. `relay` — **Orbital Relay Beacon** (`3` · Contact, `(-24, 5.2, 19)`, orbit radius `6.0`, accent `#38bdf8`) — **Builder Call:** when Pilot Mode is active, `corridor.landmarkMount` is smoothly parked at `(-24, 5.2, 19)` facing the galactic core (and forced full-scale/visible) so it reuses the exact same 3D tower with zero mesh duplication while staying well clear of the Galactic Core; exiting back to Steady immediately restores `corridor.landmarkMount` to its scroll-rail `layout.beaconPos` & `layout.beaconLookAt`.
    4. `planet-0` — **Sugbo** (`4` · `MSN-001 · Sugbo Now`, `(32, 2.0, -4)`, radius `2.6`, orbit `8.2`)
    5. `planet-1` — **Volta** (`5` · `MSN-002 · Kuryentipid`, `(24, 6.2, -26)`, radius `2.8`, orbit `8.8`)
    6. `planet-2` — **Calendra** (`6` · `MSN-003 · Planado`, `(-4, 7.5, -36)`, radius `3.0`, ringed, orbit `9.8`)
    7. `planet-3` — **Echo** (`7` · `MSN-004 · MinuteMeeting`, `(-30, 3.8, -22)`, radius `2.9`, ringed, orbit `9.4`)
    8. `planet-4` — **Ignis** (`8` · `MSN-005 · Pantawid Pasada`, `(-34, -2.5, 8)`, radius `2.5`, orbit `8.0`)
    9. `planet-5` — **Medica** (`9` · `MSN-006 · Clinic Management`, `(-16, -4.0, 28)`, radius `2.6`, orbit `8.2`)
    10. `blackhole` — **Sagittarius Anomaly** (`0` · Event Horizon, `(46, -5.5, 28)`, radius `3.4`, safe viewing `orbitRadius = 18.5`, tidal pull radius `16.0`, capture radius `6.8`, accent `#a78bfa`).
- **`starSystem.ts`** (Three.js scene builder, lazily initialized on first `enterPilot()`):
  - **Staggered Zero-Hitch Planet Baking:** Creates a shared `createPlanetBaker(renderer, { mobile })` and constructs all 6 `createPlanetLook(project.planet.palette, idx, ...)` worlds. Bakes **1 planet per animation frame** over the first 6 frames of flight (each planet smoothly fades/scales in once ready) so entering Space Flight stays locked at 60fps with zero freeze!
  - **Custom GLSL Black Hole Anomaly (`Sagittarius Anomaly`):**
    - Pure black event horizon core sphere (`r = 1.6`) + Fresnel photon-ring halo (`BackSide` additive shell with warm gold/cyan/violet shift) + tilted swirling procedural **accretion disk** (`RingGeometry` with multi-octave FBM plasma spiral shader, Doppler brightening on the approaching side, and subtle relativistic top/bottom lensed Einstein ring billboard!).
    - Warping to `0 Anomaly` or locking with `[F]` parks the ship in a dramatic **safe viewing orbit (`18.5u`)** outside the `16u` tidal zone so visitors can watch the glowing accretion disk and read the Event Horizon telemetry card (which includes an explicit **`Enter Singularity`** button). Alternatively, flying manually inside `16u` ramps `blackHolePull` (`0..1`), curves velocity inward, increases gravitational tremor and `blackhole-pinch` audio, and crossing `< 6.8u` fires `onBlackHoleEnter()` → triggers the existing `<BlackHole />` relativistic plunge and Big Bang replay back to portfolio top!
  - **World-Space Lighting:** Adds a warm galactic-core `PointLight` (already in `galaxy.ts`!) plus a subtle directional rim fill active only while `pilot` is visible so all 6 planets have crisp day/night terminators, sunlit ring shadows, and glowing city lights/auroras on their night sides!
  - **Visibility Isolation:** `starSystem.root.visible` is strictly `false` in Steady mode and smoothly fades in (`0 → 1` over 0.45s) on Pilot entry, and cleanly fades out on exit. Disposed completely when `galaxy.ts` disposes.

### 5.3 Shared Galaxy Engine & Bus Integration — `src/three/galaxy.ts`, `src/three/bus.ts`, `src/three/corridor.ts`, `src/three/props.ts`
- **`bus.ts` & `cameraComposer.ts` (Builder Call):**
  - `bus.ts` exports `export type ExperienceMode = "steady" | "pilot"` (replacing the UI's banked-scroll toggle so recruiters always get calm Steady scroll while clicking **`Space Flight`** launches true Cinematic Space Flight — zero confusing 3-way toggles).
  - `cameraComposer.ts` keeps its internal `FlightMode = "steady" | "cinematic"` option intact (with `galaxy.ts` always feeding `"steady"` on the scroll rail) so all existing `tests/cameraComposer.test.ts` unit tests remain untouched and green.
  - `bus.ts` exposes reactive mode subscription (`getExperienceMode`, `setExperienceMode`, `subscribeExperienceMode`), `setWebGLAvailable(boolean)` (so `Nav` & `Hero` hide Space Flight entry buttons automatically if WebGL falls back to `<Starfield />`), and the `pilotBridge` command/telemetry interface (`warpTo(id)`, `inspect(id | null)`, `resumeCruise()`, `triggerPlunge()`, `setInput(...)`, `subscribeHudFrame(cb)`, `subscribeBlackHoleTrigger(cb)`).
- **`galaxy.ts`:**
  - Seamless transition on `setFlightMode("pilot")`:
    - Captures the **exact current `camera.position` and `camera.quaternion`** from `cameraComposer` as the starting pose for `flightPilot.enter(camera)` — ZERO visual jump!
    - Lazily instantiates `starSystem` on first `"pilot"` entry.
    - Passes `forceBeacon: true` to `corridor.update(...)` so the Orbital Relay Beacon stays 100% visible regardless of `u`.
    - Smoothly fades out Pass 2 (`props.ts` viewport-pinned EVA astronaut) over `0.3s` while in `"pilot"` mode (so there aren't two astronauts — only the real 3D world-space astronaut at the EVA Crew Station!) and fades Pass 2 smoothly back in on exit to `"steady"`.
    - Drives `dustMat` streaks dynamically from `pilotState.speedNorm + pilotState.boosting * 0.85 + pilotState.warping * 1.1` for jaw-dropping warp starlight lines during boost & Quantum Warp!
    - Adds a subtle radial **velocity-driven chromatic / vignette boost uniform** or cockpit starlight response in `FlightHud` CSS without expensive full-screen postprocessing passes (preserving crisp 60fps on laptops & mobile).
  - Seamless exit on `setFlightMode("steady")`:
    - Smoothly blends camera back to the current scroll-rail pose over `0.55s` (or snaps cleanly if user exited via Black Hole plunge), hides `starSystem.root`, restores Pass 2 astronaut, and unlocks page scrolling right at the user's preserved `scrollY`.

### 5.4 Spatial Space Audio Integration — `src/audio/engine.ts`
Add `setPilotAudio(state: PilotAudioState)` and `stopPilotAudio()` on `SpaceSoundEngine` (100% reusing existing decoded OGG/MP3 buffers):
- `space-glide` + `warp-cruise`: Driven smoothly by `speedNorm`, `boosting`, and `warping` (pitch and lowpass filter open dramatically when firing Hyperspace Boost or Quantum Warp).
- `warp-jump`: Plays a crisp ignition punch (cooldown-gated) on Boost ignite or Quantum Warp engagement.
- `PLANET_SOUND_IDS[0..5]`: Proximity-crossfaded for whichever of the 6 planets is closest (`< 24u`), **dynamically stereo-panned** (`pan ∈ [-0.65, +0.65]`) based on the planet's horizontal screen offset relative to the cockpit centerline! Opens filter brightness when in Orbital Lock.
- `planet-lock`: Subtle radar lock ping when a new landmark locks into the center reticle (cooldown-gated `800ms` so sweeping the camera never spams pings).
- `inspect-in` / `inspect-out`: Plays on entering/exiting Orbital Lock inspection.
- `blackhole-pinch`: Subtle gravity rumble cue when entering the Event Horizon tidal zone (`blackHolePull > 0.35`).
- Exiting Pilot Mode cleanly resets pilot audio gains so Steady scroll audio resumes seamlessly.

### 5.5 Diegetic Aerospace Cockpit HUD — `src/components/FlightHud.tsx` & `src/components/FlightInspectCard.tsx`
Designed with aerospace glassmorphism (matching the portfolio's obsidian `#030409`, cyan `#67e8f9`, violet `#a78bfa`, `JetBrains Mono` telemetry, and `Archivo` display headings):

- **Canopy Frame & Inertial G-Force Layer:**
  - Ultra-subtle edge canopy frame lines + faint curved visor vignette (`pointer-events: none`) that translates smoothly by `(hudShiftX, hudShiftY)` in response to turn roll, pitch, and boost G-force — giving immediate visceral physical presence inside a cockpit without obstructing the center 85% of the viewport!
  - Subtle radial warp speed-lines pulse at screen edges during **Hyperspace Boost** or **Quantum Warp**.
- **Top Telemetry Strip (compact, single row):**
  - Left: Velocity readout (`0.18c` → `1.45c WARP`) + Flight status pill (`AUTOPILOT CRUISE` / `MANUAL PILOT` / `QUANTUM WARP` / `ORBIT LOCK`).
  - Center: Sliding minimalist **Heading Compass Tape** (`N · 045 · E · 135 · S`) with tick marks synced live to `headingDeg`.
  - Right: Compact **Audio Toggle** (`M`) + high-clarity **`Exit Flight [ESC]`** pill button.
- **Center Flight Reticle & 3D World-Projected Target Brackets:**
  - Delicate minimalist spacecraft boresight reticle + subtle curved pitch/roll arc ticks that rotate with live `rollDeg`.
  - **3D-Projected Landmark Markers:** Each landmark within range renders a lightweight `transform: translate3d(x, y, 0)` marker (updated directly via DOM refs in RAF — zero React rerenders!).
    - The closest landmark near the boresight becomes the **Locked Target** with animated corner brackets, name, distance (`14.2 AU`), and clickable **`[F] ORBIT & SCAN`** prompt.
    - When the active waypoint or nearest landmark is off-screen, a subtle glowing directional chevron hugs the viewport rim pointing toward it so you always have spatial orientation.
- **Bottom Controls & Waypoint Navigation Strip:**
  - Left: Slim **Boost Capacitor** gauge bar + **`BOOST [SHIFT]`** pill (clickable/holdable too).
  - Center: Scrollable/compact **Waypoint Strip** (`1 Core · 2 EVA · 3 Relay · 4 Sugbo · 5 Volta · 6 Calendra · 7 Echo · 8 Ignis · 9 Medica · 0 Anomaly`) — clicking any waypoint fires **Quantum Autopilot Warp** straight to it!
  - Right (desktop): Subtle fading control legend (`DRAG / ARROWS STEER · WASD THRUST · Q/E ROLL · SHIFT BOOST · C AUTO · F INSPECT`), auto-dims once the user starts piloting so the screen stays cinematic and pure.
  - **Mobile Layout (`< 768px`):** Bottom-left translucent virtual flight thumbstick (drag to steer + pitch, automatic cruise throttle) + bottom-right **Boost** & **Orbit/Scan** circular touch pads + collapsible compact waypoint picker pill so the view stays completely open.
- **Orbital Lock Telemetry Drawer (`FlightInspectCard.tsx`):**
  - Slides smoothly into the right edge (bottom sheet on mobile) when in `"orbit"` on any landmark — styled with our upgraded aerospace `.panel` smoked glassmorphism:
    - **Project Planet (`Sugbo`..`Medica`):** Mission code, live status badge, planet name, project summary, highlights, tech stack chips, Live Demo & GitHub links, plus **"Break Orbit [ESC]"** and **"Next Planet →"** Quantum Warp button!
    - **EVA Crew Station (`About & Skills`):** Karl's role/bio snapshot, top 4 skill clusters, and button to jump straight to `#about` / `#skills` in normal view.
    - **Orbital Relay Beacon (`Contact`):** Email copy button, GitHub/Facebook links, and uplink confirmation chime (`outpost-tx`).
    - **Galactic Core (`Home`):** Brief welcome telemetry + quick launch to any planet.
    - **Sagittarius Anomaly (`Event Horizon`):** Tidal warning readout + glowing **`Enter Singularity`** button (or fly forward into the accretion disk manually) to launch the relativistic Black Hole plunge back to `#home`.

### 5.6 Entry Points & Page Lifecycle — `src/App.tsx`, `src/components/Nav.tsx`, `src/components/Hero.tsx`
- **`Nav.tsx`:** Upgrade `FlightToggle` into an unmistakable, inviting **`Space Flight`** pill (spacecraft/horizon icon + `"Space Flight"` label on `sm+`, compact icon on `< 640px`), styled with subtle cyan/violet aerospace sheen. Hidden when `prefers-reduced-motion` or when `<GalaxyBackground />` is in 2D `<Starfield />` fallback.
- **`Hero.tsx`:** Add a refined secondary ghost/glass CTA beside or below the existing Hero actions: **`✦ Explore in 3D Space`** (only rendered when WebGL galaxy is live and reduced motion is off), giving recruiters and visitors an effortless one-click entry right at the top without cluttering Pad 39A.
- **`App.tsx`:**
  - Subscribes to `galaxyBus.subscribeFlightMode`.
  - When `flightMode === "pilot"`:
    - Saves current `window.scrollY`, calls `holdScroll(true)`, sets `document.documentElement.style.overflow = "hidden"`, sets `galaxyBus.dim.set(1)` and `galaxyBus.pause(false)` (overriding Projects Voyage dimming if entered from `#projects`!).
    - Smoothly fades out `<Nav>`, `<main>`, `<footer>`, `<ScrollProgress>`, `<Reticle>`, `<Shockwave>` (`opacity: 0`, `inert`) over `350ms` while mounting `<FlightHud />`.
  - When exiting back to `"steady"` (via `Exit Flight`, `Esc`, or jumping to a section from an inspect card):
    - Unmounts `<FlightHud />`, restores `document.documentElement.style.overflow = ""`, calls `holdScroll(false)`, restores `window.scrollY` (or jumps to the chosen section anchor cleanly with `notifyTeleport()` + `snapSmoothScroll(y)`), and fades the portfolio UI smoothly back in.
  - When `onBlackHoleTrigger` fires inside Space Flight:
    - Exits Flight HUD cleanly and triggers `setFalling(true)` (existing `<BlackHole />` relativistic plunge → Big Bang replay back to `#home` in `"steady"` mode!).

---

## 6. Verification & Testing Plan

1. **Automated Unit Tests (`node --test tests/*.test.ts`):**
   - `tests/flightPilot.test.ts`:
     - Autopilot `"cruise"` advances cleanly with bounded speed/roll and transitions immediately to `"manual"` on thrust/steer/boost input.
     - Manual boost increases speed and FOV within safe limits, drains capacitor, and recharges after cooldown.
     - Pitch clamps within `±72°`, roll auto-levels gently when hands-off, and outer perimeter (`> 78u`) smoothly turns the ship back inward with `perimeterWarning = true`.
     - Quantum `"warp"` converges smoothly onto a target landmark's orbital standoff and transitions cleanly into `"orbit"`.
     - Black Hole tidal pull ramps inside `16u` and signals capture inside `6.8u`.
   - `tests/starSystemLayout.test.ts`:
     - All 10 landmarks have finite, non-overlapping coordinates with clear minimum separation (`>= 12u` between planet centers), safe orbital radii strictly larger than planet radii, and every project in `projects` maps 1:1 to a planet landmark.
2. **Strict Type Check & Build:** `tsc -b && vite build` must exit `0` with zero warnings/errors.
3. **Live Browser Verification (Desktop `1440×900` + Mobile `390×844`):**
   - Verify Steady recruiter mode remains 100% smooth, level, and unaffected on boot (`0` extra canvases, `0` console/WebGL errors).
   - Click `Space Flight` → verify seamless transition out of live galaxy, cockpit HUD renders cleanly with live velocity/heading/3D target markers, staggered planet baking completes cleanly without WebGL errors.
   - Test keyboard flight (`W`, `Shift` boost, `A`/`D`), Quantum Warp to a project planet (`Sugbo` / `Calendra`), verify Orbital Lock glass card renders cleanly over the 3D ringed/atmospheric planet, test `Esc` break orbit & `Exit Flight` returning cleanly to exact scroll position.
   - Test entering Space Flight while scrolled inside `#projects` (Voyage) and verify galaxy un-pauses/un-dims cleanly.
   - Test mobile `390×844` HUD layout (no overflow, thumbstick & boost buttons unobstructed).

---

## 7. What's Left to the Builder

- Exact visual polish of the cockpit canopy hairline SVG geometry, reticle tick spacing, and CSS transition timing curves.
- Exact GLSL shader math for the Black Hole accretion disk swirl/Doppler colors and Einstein ring glow.
- Internal helper decomposition inside `FlightHud.tsx` (e.g., splitting compass tape, 3D reticle overlay, and mobile thumbstick into clean subcomponents).
- Exact tuning of mouse steering sensitivity constants and boost capacitor recharge timings within the bounds defined above.
