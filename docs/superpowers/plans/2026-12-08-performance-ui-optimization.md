# Performance & UI Optimization (Option A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (with ponytail full mode & TDD) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate lag across the entire portfolio—starting with `#skills`—and fix all audited UI/a11y flaws while retaining full Option A visual fidelity and maintaining 100% file isolation from the concurrent Realistic Planets overhaul.

**Architecture:** Deletion-first optimization across 5 focused areas: clean filter-free SVG brand icons + culled single-tooltip Skills orbit + lighter `corePlanet` shader; removal of nested `backdrop-filter` and text `filter: drop-shadow` layers; one-time texture baking for `galaxy.ts`'s live 16-octave 3D-noise sky dome & distant galaxies plus stopping offscreen/paused loops and `rAF` reflows; GPU-only reveals for About/Projects; and a11y touch targets + Space Flight HUD edge clamping.

**Tech Stack:** React 19, TypeScript (strict), Tailwind CSS v4, Motion (`motion/react`), Anime.js v4, Three.js `0.186.1`, Vite 8, Node built-in `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-08-performance-ui-optimization-design.md`

## Global Constraints

- Existing test suite (`node --experimental-strip-types --test tests/*.test.ts`) and build (`npm run build`) must pass after every task.
- Zero new runtime or dev dependencies.
- **Strict zero-conflict boundary:** Do NOT modify `src/three/planets.ts`, `src/three/starSystem.ts`, `src/three/voyage.ts`, `docs/superpowers/specs/2026-12-08-realistic-planets-design.md`, or `graphify-out/`.
- Preserve `prefers-reduced-motion`, `prefers-reduced-transparency`, keyboard shortcuts (`1-5`, `M`, `ESC`, Space Flight controls), and `Projects.tsx` `onFocusCapture` keyboard Tab traversal.
- Primary interactive touch targets `>= 44px` (`min-h-11` / `size-11`).

## Review Focus

- `Skills` offscreen culling must resume smoothly the instant `#skills` re-enters the viewport (and still paint initial orbit positions on first mount so icons never bunch at `(0, 0)`).
- `galaxy.ts` baked equirectangular sky dome must seamlessly wrap `u = 0 / 1` with no pole pinch and properly react to `uDim`, `uBloom`, and `dispose()` cleanup; pausing/unpausing `GalaxyBackground` when entering/leaving Projects or entering Space Flight (`pilot`) must never leave the galaxy frozen black.
- `ParticlePortrait.tsx` cached `canvasRect` must stay accurate on window resize and scroll while Hero is on screen without breaking hover swish audio/physics.
- `Projects.tsx` `Destination` cards must preserve `onFocusCapture` keyboard Tab traversal across all 6 stops while keeping `filter: blur(...)` completely absent and crossfade continuity gap-free.
- `FlightHud.tsx` clamped markers must never overflow viewport edges on narrow desktop or mobile viewports while staying centered over targets in the middle of the screen.

---

### Task 1: Skills SVG Assets, Icon Filters, OrbitSystem Culling & CorePlanet Shader

**Files:**
- Modify: `public/icons/gemini.svg`, `public/icons/vitejs.svg`, `public/icons/express.svg`
- Modify: `src/components/SkillIcon.tsx`
- Modify: `src/components/Skills.tsx`
- Modify: `src/three/corePlanet.ts`
- Test: `tests/performanceUiFixes.test.ts`

**Interfaces:**
- Produces: `isOrbitNodeOccluded(depth: number, x: number, halfWidth: number): boolean` in `src/components/Skills.tsx` (or `src/three/flightGuards.ts`? Keep pure helper in `src/components/orbitMath.ts` — wait, ponytail rule: avoid extra files if a tiny exported helper or `src/three/flightGuards.ts` already exists; wait `Skills.tsx` imports TSX/React, so `node --test` cannot import `.tsx` without JSX loader! Put pure testable helpers `isOrbitNodeOccluded`, `destinationOpacity`, `clampMarkerPosition` in a single tiny pure `.ts` module `src/uiGuards.ts` or alongside `src/three/flightGuards.ts`!). Let's put `clampMarkerPosition` in `src/three/flightGuards.ts` (where all HUD guards already live!) and `isOrbitNodeOccluded` + `destinationOpacity` in `src/uiGuards.ts` (1 tiny pure TS file, zero React/DOM imports, directly tested by `node --test`).

- [ ] **Step 1: Write failing tests in `tests/performanceUiFixes.test.ts`**
  Assert:
  1. Every `.svg` in `public/icons/` contains zero `<filter` and zero `feGaussianBlur` tags.
  2. `public/icons/express.svg` uses crisp light fill/stroke (`#eef2fa` or `#ffffff`) with visible stroke thickness (`stroke-width`).
  3. `isOrbitNodeOccluded(depth, x, halfWidth)` returns `true` when icon is behind the planet (`depth < 0.25 && Math.abs(x) < halfWidth * 0.22`) and `false` otherwise.
- [ ] **Step 2: Run test to verify RED**
  Run: `node --experimental-strip-types --test tests/performanceUiFixes.test.ts`
  Expected: FAIL (`gemini.svg` and `vitejs.svg` contain `<filter`/`feGaussianBlur`, `express.svg` has `#222222`, `src/uiGuards.ts` missing).
- [ ] **Step 3: Clean `gemini.svg`, `vitejs.svg`, `express.svg`, create `src/uiGuards.ts`, and optimize `SkillIcon.tsx`, `Skills.tsx`, `corePlanet.ts`**
  - Replace blur filters in `gemini.svg` and `vitejs.svg` with crisp filter-free SVG gradients; thicken `express.svg` in `#eef2fa` with `stroke-width="4.5"`.
  - In `SkillIcon.tsx`: drop `orbitHalo` triple `drop-shadow` stack; remove `ink: true` from Express (now natively white); tone down `ultra`/`high` brightness (`1.75`/`1.35`); use subtle `paint-order="stroke"` dark outline on inline glyphs; apply single `drop-shadow` ONLY when `glowColor` is set.
  - In `Skills.tsx`: add `IntersectionObserver` (`rootMargin: "120px 0px"`) gating both `OrbitSystem` and `CorePlanetOrb` `useAnimationFrame` loops (after laying out initial frame); cache `half` via `ResizeObserver`; guard `ring.setAttribute` behind change threshold; guard `n.style.zIndex` and `n.style.pointerEvents` (using `isOrbitNodeOccluded`); add `will-change-transform` and `min-size-11` (`44px`) on orbit buttons; render tooltip **only** for `hoveredIdx === i` with `bg-void/95` (zero `backdrop-blur-md`).
  - In `corePlanet.ts`: reduce `fbm` to 3 octaves + 2-octave fine detail, hoist `const WHITE = new THREE.Color("#ffffff")`, cap `dpr` at `1.5`, `antialias: dpr < 1.5`.
- [ ] **Step 4: Run tests and build to verify GREEN**
  Run: `node --experimental-strip-types --test tests/*.test.ts` and `npm run build`
  Expected: All tests PASS, exit 0.
- [ ] **Step 5: Commit Task 1**

---

### Task 2: Global Compositor, Nested Backdrop-Filter & Lightweight FX

**Files:**
- Modify: `src/index.css`
- Modify: `src/components/Nav.tsx`
- Modify: `src/components/SectionHeading.tsx`
- Modify: `src/components/fx/DepthLayer.tsx`
- Modify: `src/components/fx/Shockwave.tsx`
- Modify: `src/components/fx/Reticle.tsx`

- [ ] **Step 1: Optimize global CSS & text shadows**
  - In `src/index.css`: remove `backdrop-filter` / `-webkit-backdrop-filter` from `.chip` and set background to `rgb(10 16 34 / 0.62)`.
  - In `SectionHeading.tsx`: replace `drop-shadow-[...]` with `[text-shadow:...]`, and lower `reveal.viewport.amount` from `0.25` to `0.1`.
  - In `Nav.tsx`: remove `backdrop-blur-md` from `SpaceFlightTrigger`, `AudioToggle`, and mobile menu button (nested inside `backdrop-blur-xl` header); swap `drop-shadow-[...]` on nav links for `[text-shadow:...]`; bump `SpaceFlightTrigger` and `AudioToggle` from `min-h-10` → `min-h-11`.
- [ ] **Step 2: Share media query in `DepthLayer.tsx` & lighten `Shockwave.tsx` / `Reticle.tsx`**
  - In `DepthLayer.tsx`: share one module-level `(max-width: 767px)` `matchMedia` subscription via `useSyncExternalStore`.
  - In `Shockwave.tsx`: keep canvas `width = height = 0` when idle; size lazily when a click adds a wave and clear back to `0×0` when `waves.length === 0`; replace `ctx.shadowBlur = 12` with dual-pass glow stroke.
  - In `Reticle.tsx`: drop `mix-blend-screen` and memoize `lastTarget` ref to skip redundant `.closest()` calls on consecutive `pointermove` ticks over the same DOM node.
- [ ] **Step 3: Run tests and build**
  Run: `node --experimental-strip-types --test tests/*.test.ts` and `npm run build`
  Expected: PASS, exit 0.
- [ ] **Step 4: Commit Task 2**

---

### Task 3: Fullscreen `GalaxyBackground` Texture Baking & Reflow Removal

**Files:**
- Modify: `src/three/galaxy.ts`
- Modify: `src/three/props.ts`

- [ ] **Step 1: Bake `skyDome` & `distantGalaxies` once in `src/three/galaxy.ts`**
  - Render `skyDomeFragment` once into an equirectangular `WebGLRenderTarget` (`1024×512` desktop / `512×256` mobile, `RepeatWrapping` on S, `ClampToEdgeWrapping` on T) during init; sample it on `skyDome` with a 1-tap shader preserving `uDim`, `uBloom`, and `skyDome.rotation.y`.
  - Bake the `DISTANT_GALAXIES` specs once into `256×256` `WebGLRenderTarget`s and display them with a 1-tap textured quad shader preserving `uOpacity` and gentle rotation.
  - Dispose all baked targets in `dispose()`.
- [ ] **Step 2: Trim galaxy overdraw, halt paused rAF, and remove periodic rAF reflows**
  - In `src/three/galaxy.ts`: reduce galaxy count (`48000` desktop / `22000` mobile) and `uMaxSize` (`18 * dpr`); remove the `1.5s` `remeasureTimer` inside `render()`; cancel `raf` inside `setPaused(true)` (when steady) and restart `raf` in `setPaused(false)` or `setExperienceMode("pilot")` (guarded by `started && !contextLost && !document.hidden && !reduce`).
  - In `src/three/props.ts`: remove the `2.0s` `remeasure` timer inside `update()` and observe `document.body` via `ResizeObserver` (cleaned up in `dispose()`).
- [ ] **Step 3: Run tests and build**
  Run: `node --experimental-strip-types --test tests/*.test.ts` and `npm run build`
  Expected: PASS, exit 0.
- [ ] **Step 4: Commit Task 3**

---

### Task 4: Hero & About Performance + UI Polish

**Files:**
- Modify: `src/components/ParticlePortrait.tsx`
- Modify: `src/components/Hero.tsx`
- Modify: `src/components/About.tsx`

- [ ] **Step 1: Stop offscreen Hero work & global `getBoundingClientRect()`**
  - In `ParticlePortrait.tsx`: early-return in `onPointer` when `!onScreen || !running`; cache `canvasRect` (refreshed in `build()`, on `resize`, and on passive `scroll` only when `onScreen`).
  - In `Hero.tsx`: track Hero visibility with `IntersectionObserver` so the `6500ms` glitch `setInterval` skips `setBlip` when `#home` is offscreen.
- [ ] **Step 2: Remove per-word blur jank & improve `CrewCard` fit in `About.tsx`**
  - In `About.tsx` `Word`: replace `filter: blur(6px -> 0px)` with GPU-only `opacity` (`0.38 -> 1`) + `y` (`6 -> 0`), and swap `Statement`'s `drop-shadow-[...]` for `[text-shadow:...]`.
  - In `CrewCard`: tighten container to `max-w-[340px]` and button margin to `mt-3` so `"Flip card"` sits comfortably in a `1440×900` viewport; use opaque-tinted card faces (`bg-panel/94`, no `backdrop-filter`) on the two `preserve-3d` faces to prevent 3D flip flicker.
- [ ] **Step 3: Run tests and build**
  Run: `node --experimental-strip-types --test tests/*.test.ts` and `npm run build`
  Expected: PASS, exit 0.
- [ ] **Step 4: Commit Task 4**

---

### Task 5: Projects Crossfade, Rail Alignment, Video Debounce, Contact & Space Flight Clamping

**Files:**
- Modify: `src/uiGuards.ts`
- Modify: `src/three/flightGuards.ts`
- Modify: `src/components/Projects.tsx`
- Modify: `src/components/previews/index.tsx`
- Modify: `src/components/Contact.tsx`
- Modify: `src/components/FlightHud.tsx`
- Test: `tests/performanceUiFixes.test.ts`

- [ ] **Step 1: Write failing tests for `destinationOpacity` and `clampMarkerPosition` in `tests/performanceUiFixes.test.ts`**
  Assert:
  1. `destinationOpacity(d, entry, isFirst)` never leaves a dead zone between Stop `k` and Stop `k+1` (at `d = 0.45` and `d = -0.55`, `max(cur, next) > 0`), ramps Stop 0 smoothly on `entry` (`entry = 0.5 -> > 0.5`), and equals `1` at `d = 0, entry = 1`.
  2. `clampMarkerPosition(x, y, 1440, 900)` clamps `x = 0.01` to `>= 88` (`px`), `x = 0.99` to `<= 1352`, `y = 0.01` to `>= 74`, `y = 0.99` to `<= 804`, and preserves center `(0.5, 0.5)` at `(720, 450)`.
- [ ] **Step 2: Run test to verify RED**
  Run: `node --experimental-strip-types --test tests/performanceUiFixes.test.ts`
  Expected: FAIL (`destinationOpacity` and `clampMarkerPosition` not exported yet).
- [ ] **Step 3: Implement helpers and wire into `Projects.tsx`, `previews/index.tsx`, `Contact.tsx`, `FlightHud.tsx`**
  - Export `destinationOpacity` in `src/uiGuards.ts` and `clampMarkerPosition` in `src/three/flightGuards.ts`.
  - In `Projects.tsx`: delete `filter` blur `useTransform` on `Destination`; use `destinationOpacity`; scope `visibility: live ? "visible" : "hidden"` ONLY to the non-interactive `<Preview>` wrapper (preserving `onFocusCapture` Tab traversal on `<motion.article>`); fix bottom destination rail alignment (keep the 44px dot button centered on `top-[22px]` and position the `lg:block` label cleanly below the track); raise `"Inspect planet"` to `min-h-11`.
  - In `previews/index.tsx`: debounce `video.play()` by `180ms` when `play` flips true (cancel timer on unmount or when `play` flips false) to stop `net::ERR_ABORTED` on fast scroll.
  - In `Contact.tsx`: raise finish toggle buttons from `min-h-8` → `min-h-11` (`px-2.5`) while preserving clean fit on `390px` mobile.
  - In `FlightHud.tsx`: remove `backdrop-blur-*` from the 10 moving landmark marker pills (`bg-void/84`), and clamp marker `px`/`py` via `clampMarkerPosition`.
- [ ] **Step 4: Run tests and build to verify GREEN**
  Run: `node --experimental-strip-types --test tests/*.test.ts` and `npm run build`
  Expected: All tests PASS, exit 0.
- [ ] **Step 5: Commit Task 5**

---

### Task 6: Final Verification, Whole-Branch Code Review & Live Browser QA

- [ ] **Step 1:** Run full test suite (`node --experimental-strip-types --test tests/*.test.ts`) and `npm run build` (`tsc -b && vite build`).
- [ ] **Step 2:** Verify `git diff --name-only` touches zero Realistic Planets files (`planets.ts`, `starSystem.ts`, `voyage.ts`).
- [ ] **Step 3:** Dispatch fresh reviewer subagent on whole-branch diff + Review Focus items; fix any Critical/Important finding via TDD.
- [ ] **Step 4:** Run live desktop + mobile visual & DOM verification on `http://localhost:5173/` via `browser` subagent to confirm zero console errors, clean Skills logos/orbit, aligned Projects rail, clamped Space Flight labels, 44px touch targets, and preserved vibe.
