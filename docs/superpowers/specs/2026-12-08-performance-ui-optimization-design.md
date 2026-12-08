# Full-Site Performance & UI Optimization Design (Option A)

**Date:** 2026-12-08  
**Mode:** Option A (Full Visual Fidelity, Zero-Lag Rendering) · Ponytail (smallest complete change; deletion beats addition)

## 1. Intent & Why

Eliminate lag across the entire portfolio—starting with severe frame drops in `#skills`—and fix the audited UI/accessibility flaws without downgrading the site's space aesthetic. Every change either deletes redundant per-frame GPU/compositor work or fixes a concrete visual/a11y defect (no new packages, no speculative abstractions).

## 2. Goals, Non-Goals & Anti-Goals

- **Goals:**
  - Smooth 60fps in `#skills` (idle and hovered) and across Hero, About, Projects, Contact, and Space Flight.
  - Zero animation/layout work for offscreen sections (`#skills`, `#home` glitch & portrait pointer tracking, paused `GalaxyBackground`).
  - Zero nested `backdrop-filter` passes, zero per-frame SVG `<feGaussianBlur>` re-rasterization, zero forced synchronous reflows inside `rAF`/`pointermove`.
  - Fix audited UI/a11y flaws: Express & glyph contrast in Skills, Projects destination rail misalignment & transition dead zones, 44px minimum touch targets, Space Flight edge label clipping, About scroll blur jank & CrewCard fold fit, and aborted demo video fetches.
- **Non-Goals:**
  - Redesigning the visual direction or replacing `CorePlanetOrb` with CSS (Option A keeps the 3D WebGL core globe and `.panel` frosted glass).
  - Adding new dependencies or refactoring unrelated modules.
- **Anti-Goals:**
  - Introducing new manager classes or abstraction layers where deletion or an inline guard suffices.
  - Breaking any existing unit test (`tests/*.test.ts`), keyboard shortcut, or `prefers-reduced-motion` behavior.

## 3. Approaches Considered

| Approach | Summary | Trade-off | Decision |
|---|---|---|---|
| **Option A — Full Visual Fidelity** | Keep 3D Skills core planet, borderless orbiting logos, frosted `.panel` glass, 3D galaxy, Voyage, Diorama, and Space Flight; eliminate lag strictly via rendering/compositor fixes and texture baking. | Preserves the exact visual aesthetic while removing ~90%+ of redundant frame cost. | **Selected** by user |
| **Option B — Aggressive Low-Power Mode** | Everything in Option A plus replacing `CorePlanetOrb` with CSS and removing `.panel` `backdrop-filter` blur. | Slightly lower GPU draw on very weak hardware, but visibly downgrades frosted glass and the Skills centerpiece. | Rejected |

## 4. Constraints

- Existing test suite (`node --experimental-strip-types --test tests/*.test.ts`, 28 tests) and production build (`npm run build`) must pass.
- No new runtime or dev dependencies.
- Keep `prefers-reduced-motion` and `prefers-reduced-transparency` behavior intact.
- Minimum interactive touch target height/width: `44px` (`min-h-11` / `size-11`) on primary controls across Nav, Skills orbit buttons, Projects, and Contact.
- All changes must fit within the existing file/module boundaries (`src/components/*`, `src/three/*`, `src/index.css`, `public/icons/*`).
- **Zero conflict with Realistic Planets session (`2026-12-08-realistic-planets-design.md`):** Do **not** edit `src/three/planets.ts`, `src/three/starSystem.ts`, or `src/three/voyage.ts`. Those three files are exclusively owned by the concurrent Realistic Planets overhaul.

## 5. Design Details

### 5.1 Skills Optimization & Icon Legibility (Priority #1)
- **Clean SVG assets (`public/icons/`):**
  - Replace all 11 `<feGaussianBlur>` filters in `public/icons/gemini.svg` with clean multi-stop `<radialGradient>` / `<linearGradient>` fills inside a single `<clipPath>` preserving the 4-color Google Gemini sparkle.
  - Replace all 15 `<feGaussianBlur>` filters in `public/icons/vitejs.svg` with crisp SVG gradients on the lightning bolt and light-contrast brackets (`#eef2fa` / soft violet-tinted) so it stays readable over dark space.
  - Thicken `public/icons/express.svg` strokes and set fill/stroke to `#eef2fa` directly so the wordmark is sharp at 14px–30px without CSS `brightness(0) invert(1)` hairline washout.
- **Remove 72–96 CSS `drop-shadow` filters (`src/components/SkillIcon.tsx`):**
  - Remove the triple-chained `drop-shadow(...)` `orbitHalo` from all 24 orbiting icons.
  - Keep minimal luminance adjustment (`brightness()`/`saturate()`) only for genuinely dark brand marks (`MySQL`, `Electron`, `PostgreSQL`, `ink` for `Expo`, avoiding over-blown highlights: `ultra` → `brightness(1.75) saturate(1.25)`, `high` → `brightness(1.35) saturate(1.15)`).
  - For active/hovered highlight (`glowColor`), render a single lightweight CSS radial glow span (GPU opacity/transform) or single `drop-shadow` **only** when `glowColor` is set—never on all 24 idle icons.
  - Give inline SVG glyphs (`REST APIs`, `Web scraping`, `Cron jobs`) crisp `stroke="#e0f2fe"` / `text-cyan` contrast with a subtle dark SVG stroke underlay (`paint-order: stroke`) so they remain legible across the bright center planet without CSS blur filters.
- **Single shared tooltip & offscreen culling (`src/components/Skills.tsx`):**
  - Remove the 24 permanently mounted `backdrop-blur-md` `<span role="tooltip">` elements inside every orbiting button. Render **one** tooltip (or conditional tooltip only for `hoveredIdx === i`) using crisp `bg-void/95` without `backdrop-blur-md`.
  - Track `#skills` visibility with an `IntersectionObserver` (`rootMargin: "120px 0px"`) stored in a ref; early-return inside both `OrbitSystem` and `CorePlanetOrb` `useAnimationFrame` callbacks when offscreen.
  - Cache `stage` half-width via `ResizeObserver` instead of reading `el.clientWidth` inside `useAnimationFrame`.
  - Track last written `half` and `tilt`; only mutate `ring.setAttribute("rx"/"ry", ...)` when either changes by `> 0.001`.
  - Track each button's last `zIndex` string and only write `n.style.zIndex` on change; add `will-change-transform` and `min-size-11` (`44×44px`) hit target to orbiting buttons without enlarging icon visuals; set `pointerEvents = "none"` when an icon is directly behind the core planet (`depth < 0.25` and `Math.abs(x) < half * 0.22`) so occluded icons don't hijack hover.
- **Lighten 3D core globe (`src/three/corePlanet.ts`):**
  - Reduce `fbm` loop from 5 octaves to 3 octaves and compute the second detail pass with 2 octaves (cuts fragment noise hashes by >50% while preserving swirling plasma bands).
  - Hoist `const WHITE = new THREE.Color("#ffffff")` out of `syncColors()` (zero per-frame allocations).
  - Cap DPR at `Math.min(window.devicePixelRatio || 1, 1.5)` and set `antialias: dpr < 1.5`.

### 5.2 Global Compositor, CSS & Lightweight FX
- **Remove nested `backdrop-filter` (`src/index.css`, `src/components/Nav.tsx`, `src/components/FlightHud.tsx`):**
  - Remove `backdrop-filter` / `-webkit-backdrop-filter` from `.chip` in `src/index.css` and bump its background slightly (`rgb(10 16 34 / 0.62)`) so chips stay crisp inside blurred `.panel` surfaces without double GPU readback.
  - Remove `backdrop-blur-md` from buttons nested inside `Nav`'s `backdrop-blur-xl` `<header>` (`SpaceFlightTrigger`, `AudioToggle`, mobile menu button).
  - Remove `backdrop-blur-md` / `backdrop-blur-xs` from the 10 moving 3D-projected landmark markers in `FlightHud.tsx` (use `bg-void/84`); keep frosted blur on the static top/bottom HUD chrome and inspect card.
- **Replace text `filter: drop-shadow(...)` with `text-shadow`:**
  - Swap `drop-shadow-[...]` for `[text-shadow:...]` on text elements in `SectionHeading.tsx`, `Nav.tsx`, `About.tsx` (`Statement`), and `Skills.tsx` (`KAB` label).
- **Share media query in `src/components/fx/DepthLayer.tsx`:**
  - Replace per-instance `useState` + `useEffect` `matchMedia` listeners with one shared module-level `useSyncExternalStore` subscription.
- **Idle-zero `src/components/fx/Shockwave.tsx` & lighter `src/components/fx/Reticle.tsx`:**
  - Keep `Shockwave` canvas sized `0×0` while `waves.length === 0`; size to viewport on first click and reset to `0×0` once all waves finish. Replace `ctx.shadowBlur = 12` with a cheap double-stroke glow (wider low-alpha outer stroke + crisp inner stroke).
  - In `Reticle.tsx`, drop `mix-blend-screen` (use clean cyan stroke opacity) and skip `.closest()` DOM traversal when `e.target === lastTargetRef.current`.

### 5.3 Fullscreen `GalaxyBackground` & Three.js Engines
- **Bake static procedural space shaders once (`src/three/galaxy.ts`):**
  - Bake `skyDomeFragment` (currently 16 live 3D noise octaves/pixel every frame) once during init into an equirectangular `WebGLRenderTarget` (`1024×512` desktop, `512×256` mobile) using a bake quad, then sample that texture on the sky dome sphere (`1` texture lookup/pixel instead of `128` 3D hashes/pixel) while preserving `skyDome.rotation.y`, `uDim`, and `uBloom`.
  - Bake the 2–3 `distantGalaxies` once during init into `256×256` `WebGLRenderTarget`s and display them with a minimal textured quad material (keeping gentle mesh Z-rotation + `uOpacity`).
  - Dispose all baked `WebGLRenderTarget`s cleanly in `dispose()`.
- **Reduce galaxy overdraw & halt paused loop (`src/three/galaxy.ts`):**
  - Reduce galaxy point count from `76,000` → `48,000` desktop (`30,000` → `22,000` mobile) and clamp `uMaxSize` from `34 * dpr` → `18 * dpr`.
  - In `setPaused(p)`, actually `cancelAnimationFrame(raf)` when pausing in steady mode and restart `raf` when unpausing or entering `pilot` mode (zero idle `rAF` callbacks during Projects Voyage).
- **Eliminate periodic forced reflows inside `rAF` (`src/three/galaxy.ts`, `src/three/props.ts`):**
  - Remove the `1.5s` `anchors.measure()` timer from `galaxy.ts` (already driven by `resize` + `ResizeObserver` on `document.body`).
  - Remove the `2.0s` `measure()` timer from `props.ts` and observe `document.body` with `ResizeObserver` instead.
- *(Note: `src/three/voyage.ts` is intentionally untouched so it never conflicts with the concurrent Realistic Planets session.)*

### 5.4 Section Polish & UI/A11y Fixes
- **Hero (`src/components/ParticlePortrait.tsx`, `src/components/Hero.tsx`):**
  - Early-return in `ParticlePortrait`'s `onPointer` when `!onScreen || !running`, and read cached `canvasRect` (updated on `resize` / `build` / passive `scroll` only while `onScreen`) instead of calling `canvas.getBoundingClientRect()` on every mouse move site-wide.
  - Gate `Hero`'s `6500ms` glitch `setInterval` on an `IntersectionObserver` so Hero stops re-rendering when scrolled offscreen.
- **About (`src/components/About.tsx`, `src/components/SectionHeading.tsx`):**
  - Replace per-word `filter: blur(6px) -> blur(0px)` in `Statement` (`Word`) with GPU-only `opacity` (`0.38 -> 1`) + `y` (`6 -> 0`) so scrolling through About triggers zero per-word blur rasterization.
  - Tighten `CrewCard` desktop width (`max-w-[340px]`) and spacing (`mt-3`) so the `"Flip card"` button fits within a `1440×900` viewport; use opaque-tinted card faces (`bg-panel/92` without `backdrop-filter`) on the two 3D-flipping sides to avoid `preserve-3d` compositor flicker.
  - Lower `reveal`'s `viewport.amount` in `SectionHeading.tsx` from `0.25` to `0.1` so tall cards on mobile never remain invisible after a fast scroll or bottom jump.
- **Projects (`src/components/Projects.tsx`, `src/components/previews/index.tsx`):**
  - Remove CSS `filter: blur(14px)` from `Destination` cards; transition purely with GPU `opacity`, `scale`, and `y` (keep `<motion.article>` without `visibility: hidden` so existing `onFocusCapture` keyboard Tab traversal and screen-reader access across all 6 projects stay intact; apply `visibility: hidden` only to the non-interactive `<Preview>` media wrapper when `!near`).
  - Extract a pure `destinationOpacity(d, entry, isFirst)` helper (unit-tested) with overlapping crossfade windows (`[-0.58, -0.08]` arrive, `[0.06, 0.52]` depart; `entry` ramp `[0.22, 0.72]`) to eliminate the transition dead zone and ghostly card at `#projects` top.
  - Fix the desktop destination rail (`Projects.tsx` bottom `<nav>`): give each button a fixed `44px` (`h-11`) dot row aligned directly to the `top-[22px]` progress bar, with the `lg:block` planet name positioned cleanly below (`top-full` / below the `44px` track) so the track line passes dead-center through every dot without overlapping labels.
  - Debounce `Demo` video `play()` by `180ms` (`previews/index.tsx`) so rapid scroll transitions don't start and abort MP4 requests (`net::ERR_ABORTED`).
- **Touch targets & Space Flight marker clamping (`Nav.tsx`, `Projects.tsx`, `Contact.tsx`, `FlightHud.tsx`, `flightGuards.ts`):**
  - Raise touch targets to `min-h-11` (`44px`): `Nav` (`SpaceFlightTrigger`, `AudioToggle`), `Projects` (`Inspect planet`), and `Contact` (`Miniature` / `Blueprint` / `Pixel` finish toggles with compact horizontal padding `px-2.5` so all 3 fit comfortably on `390px` mobile).
  - Add pure `clampMarkerPosition(x, y, width, height)` in `src/three/flightGuards.ts` (unit-tested) and apply it in `FlightHud.tsx` so projected landmark pills (`[6] CALENDRA`, etc.) stay inside safe viewport margins (`padX = 88px`, `padTop = 74px`, `padBottom = 96px`).

## 6. Left to the Builder

- Exact gradient stop coordinates inside `gemini.svg` and `vitejs.svg` (must visually match the official marks with 0 `<filter>` elements).
- Exact equirectangular UV direction formula for baking `skyDomeFragment` (must match `skyDomeVertex`'s `normalize(position)` seamlessly across the seam).
- Exact unit-test assertions pinning `clampMarkerPosition`, `destinationOpacity`, and SVG zero-filter checks.
