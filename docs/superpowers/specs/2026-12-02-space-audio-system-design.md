# Space Audio System & Post-Load Interactive Launch Gate — Design Specification

**Date:** 2026-12-02  
**Project:** Karl Adrian Bensi Portfolio (`c:\Users\Admin\portifolio_bensi`)  
**Status:** Ready for user approval (builder-reviewed)

---

## 1. Intent & The Why

The portfolio already delivers an extraordinary visual journey through space—from a pixel-art Pad 39A launchpad and 1080p60 Big Bang intro through a live 3D galaxy, a 6-planet scroll voyage, an orbital skills system, an interactive miniature outpost, and a Gargantua black hole loop. Today, that entire experience is silent.

The goal of this work is to make visitors feel **immediately welcomed** and **genuinely immersed in space** through a cohesive, warm, film-grade soundscape—starting with an interactive **With Audio / No Audio** choice right after loading that hands off cleanly into rocket liftoff and Frame 0 of the Big Bang without a single seam.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Welcoming, seamless post-load audio choice:** Pause on Pad 39A once loading reaches 100%, presenting a tactile, 1-click **Launch with Audio / Launch Silent** mission console that unlocks browser audio cleanly and fires `liftoff()` → violet singularity → `BigBang` with zero visual or sonic discontinuity.
- **Warm, living deep-space atmosphere:** A soft, expansive cosmic ambient bed that welcomes the visitor, adapts subtly across sections, ducks automatically during dramatic cues, and pauses smoothly when the browser tab loses focus.
- **Complete, curated site-wide audio coverage:** Score every visual spectacle and intentional interaction—Pad 39A liftoff, Big Bang intro stages, Nav `WarpJump`, Projects continuous scroll-warp, **6 distinct spatially panned planetary atmospheres** (plus close-up *Inspect planet* focus), Skills orbit harmonics, About Crew ID card flip, Contact Orbital Outpost transmissions & finish toggles, spatially panned open-space `Shockwave` ripples, and the Gargantua `BlackHole` plunge looping back into the Big Bang.
- **Effortless user control:** A subtle, always-accessible audio toggle with live waveform indicator in `Nav.tsx` (plus keyboard shortcut `M`) so visitors can switch audio on or off anytime.
- **Fast startup & progressive loading:** Only tiny critical audio assets preload during `#boot` (with a strict timeout cap); planets, Black Hole audio, and secondary cues lazy-load progressively without delaying first paint or competing with WebGL shader compilation.

### Non-Goals
- No background music soundtrack with melodies/vocals, and no music track switcher.
- No multi-slider volume mixer or multi-step audio configuration modal on the launch gate.
- No audio on passive pointer hovers over regular links, plain page scrolling outside the planetary voyage, or ambient repeating title glitches.

### Anti-Goals (Failure Conditions)
- **Fatiguing or harsh sci-fi audio:** Piercing high-frequency beeps, loud claustrophobic drones, or noisy hover clicks that push visitors to mute within seconds.
- **Broken liftoff → Big Bang continuity:** Any pause, audio pop, or visual jump between clicking Launch, the rocket clearing Pad 39A, `.boot-dot` appearing, and `big-bang.mp4` Frame 0.
- **Stalled or heavy boot:** Audio downloads blocking `#boot` beyond a tight budget or hurting frame rate during Three.js shader compilation.
- **Unwanted audio playback:** Playing sound when the user chose `Launch Silent`, failing to pause on hidden browser tabs, or leaking overlapping loops on component remount/replay.
- **Unaudited assets:** Any audio asset with clicks, clipped peaks, harsh seams, or inconsistent loudness.

---

## 3. Technical Constraints

- **Stack:** Vite 8 + React 19 + TypeScript (strict mode: `noUnusedLocals`, `noUnusedParameters`) + Tailwind CSS v4 + Three.js + Motion + anime.js v4, statically deployed to GitHub Pages (`en1gm-a.github.io`).
- **Autoplay compliance:** Modern browsers (especially Safari/iOS) require `AudioContext` creation/resume synchronously inside a trusted user gesture (`click`/`keydown`). The post-load launch gate provides this gesture naturally.
- **Boot DOM lifecycle:** `#boot` is server-less inline HTML/CSS in `index.html`, controlled by `src/boot.ts` and `src/bootLaunch.ts` *before* `bootReady` resolves and triggers `useIntro()` in React.
- **Muted visual films:** `src/media/big-bang.mp4` and `src/media/black-hole.mp4` stay muted video textures inside `FilmStage` (`src/three/filmStage.ts`). Driving all audio through our Web Audio engine guarantees synchronized audio in both the 1080p video path and the live WebGL/2D shader fallback path (adapting cue timing cleanly where fallback durations differ, such as `BlackHole`).
- **Cross-browser codecs & looping (our call):** Generate **`.ogg` (Vorbis)** as primary (gapless looping, compact, native to `earshot`/`soundfile` with zero `ffmpeg` install required) plus **`.mp3`** fallback (also native to `earshot`/`soundfile`) for Safari/iOS WebKit where `.ogg` isn't supported in `decodeAudioData`. The Web Audio loop player detects `.ogg` support via `canPlayType('audio/ogg; codecs="vorbis"')` and trims small head/tail encoder padding or crossfades loop edges on `.mp3` fallback so loops remain seamless across every browser.
- **Payload budget:** Target ~1.5–3.0 MB total compressed audio across all tiers; Tier 1 (pre-launch critical) must stay under ~600 KB and time out gracefully so slow connections are never held back.
- **Zero extra system installs (our call):** Rely on `earshot`'s built-in `soundfile` codec output (`.ogg` + `.mp3`) and model-free `earshot measure` + cleanliness audits (`clean` check, peak dBTP, LUFS, head/tail inspection) rather than requiring `ffmpeg` installation or downloading ~1.1 GB of optional CLAP/AST listening weights.
- **Accessibility:** Full keyboard navigation & ARIA states on the launch gate and Nav audio toggle; full respect for `prefers-reduced-motion: reduce`.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs |
|---|---|---|
| **1. Hybrid Studio Audio + Web Audio API Engine *(Selected)*** | Craft & verify compact compressed audio assets via `earshot` (real public-domain acoustic/foley models + layered recipes, loudness-checked) and drive them through a custom Web Audio API mixing/spatial engine (`src/audio/`). | Adds ~1.5–3.0 MB of progressively loaded assets and upfront asset-crafting work, **but** delivers genuinely warm, filmic, organic space sound alongside real-time scroll-warp modulation, left/right planet panning, smooth ducking, and seamless loops. |
| **2. Pure Procedural Web Audio Synthesis** | Synthesize every sound live in code via oscillators, noise buffers, and algorithmic reverb (0 KB audio downloads). | Zero asset footprint, **but** rocket launch roar, volcanic rumbles, coastal air, and tactile foley sound noticeably synthetic/robotic, undercutting the warm cinematic quality of the Veo 3.1 films and 3D planets. |
| **3. Static `<audio>` Elements Only** | Play pre-rendered clips with HTML `<audio>` elements and JS volume fades. | Simplest code, **but** cannot modulate warp continuously with scroll, pan planets spatially, crossfade cleanly across biomes, duck dynamically, or guarantee gapless loops on Safari. |

**Decision:** **Approach 1 (Hybrid Studio Audio + Web Audio API Engine)** — recommended by us and confirmed by the user ("choose what is the most optimal and the right thing to do").

---

## 5. Detailed Design

> Note: User-specified core requirements are the welcoming space mood, complete site audio (ambience, warps, planets, interactions), an interactive post-load Audio / No Audio choice, and the cleanest possible transition into the Big Bang. All specific UX, architectural, and sonic placements below are our design calls based on the codebase.

### 5.1 Post-Load Interactive Launch Gate (`index.html`, `src/boot.ts`, `src/bootLaunch.ts`)

#### Phase Flow
1. **Loading (`0% → 100%`, our call on ignition deferral):**
   - Runs the Pad 39A fueling diorama (`bootLaunch.ts`) tracking `fonts`, `portrait`, `galaxy`, `suit`, `voyage`, `film`, plus a new non-blocking `audio` boot task (`preloadTier1()`, fetching raw Tier 1 `ArrayBuffer`s without creating an `AudioContext`; capped at a **2000 ms timeout** so slow networks never stall boot).
   - **Defer main-engine ignition out of `66%–100%` loading (our call):** Previously `bootLaunch.ts` fired the hero ignition flash (`flash = 0.85`), `shake = 1.6`, and ramped the flame plume to `thrust = 0.88` during loading because liftoff happened automatically at 100%. With the launch gate in place, `0%–100%` loading keeps fueling, RCS thruster puffs, cryo LOX vapor venting, and gantry retraction (`32%–70%`), changing the `> 78%` status text from `"Main engine ignition"` to `"Pressurizing flight deck"`. Main-engine ignition flash and full flame surge now fire exclusively when the user clicks Launch—so visual ignition and audio ignition hit on the exact same millisecond.
2. **Armed Standby (`boot-armed` class on `#boot`):**
   - When loading finishes (after `MIN_SHOW`), instead of firing `liftoff()` immediately, Pad 39A enters **Armed Standby**:
     - Gantry arms are fully retracted (`armRetract = 1`).
     - Pixel rocket stands poised and alive on the pad: soft cryogenic LOX vapor vents continuously (never shut off at 92% as before), status LED switches to emerald (`#4ade80`), readout updates to `T-00:00` / `READY` and `WELCOME ABOARD · CHOOSE LAUNCH MODE`.
     - Inside `.boot-meta`, the loading progress bar crossfades smoothly into a compact, tactile 2-button mission console (preserving total shell height so layout never jumps on desktop or mobile):
       - **Primary CTA — `Launch with Audio`** (`#boot-launch-audio`): Cyan-violet luminous border, 4 tiny animated acoustic wave bars, subtitle `Full cosmic soundscape` (keyboard: `Enter`, `Space`, or `A`).
       - **Secondary CTA — `Launch Silent`** (`#boot-launch-silent`): Subtle slate/line border, calm flatline wave icon, subtitle `Visuals only` (keyboard: `M` or `S`).
   - **Silent Pre-Launch Tactile Interactivity (`bootLaunch.ts`):**
     - Add `setPreviewMode(mode: "idle" | "audio" | "silent")` to `BootLaunch`:
       - Hovering or keyboard-focusing **Launch with Audio** warms a subtle pre-ignition amber/cyan glow in the flame trench, emits occasional warm spark wisps with gentle micro-shimmer (without full flame!), and wakes the wave bars on the button.
       - Hovering or keyboard-focusing **Launch Silent** calms the trench glow down to serene blue cryo-vapor wisps.
       - Zero sound plays before click (strict autoplay & welcoming etiquette).
3. **Zero-Seam Launch → Big Bang Handoff:**
   - **If `Launch with Audio` is clicked:**
     1. Synchronously inside the click/keydown handler, call `audio.enableFromGesture()` to create/resume `AudioContext` and decode pre-fetched Tier 1 `ArrayBuffer`s immediately.
     2. Add `.boot-liftoff`, collapse the launch console cleanly, set status to `LIFTOFF` / `Clearing launch tower`, and fire **both** `launch.liftoff()` (~810 ms climb) and `audio.playLiftoffToSingularity()` in lockstep.
     3. **Sonic bridge (zero cut!):**
        - `0.00 s – 0.81 s`: Warm, weighty rocket ignition thump + engine roar swells as the rocket clears the gantry tower.
        - `0.62 s – 1.05 s`: As the rocket clears the top of the frame and `#boot` enters `.boot-ready` (fading the shell into the centered glowing violet `.boot-dot` over `HANDOFF = 240 ms`), the rocket roar low-passes and crossfades smoothly into a **resonant sub-bass singularity swell**.
        - `bootReady` resolves → `useIntro()` begins `STAGE.spark` (`0 ms – 900 ms`) while the **same continuous singularity swell** builds seamlessly across `#boot.boot-out` directly into Frame 0 of `big-bang.mp4`.
        - `STAGE.bang` (`900 ms` into `useIntro`): Singularity tension culminates in the **cosmic inflation bloom**—synced to the optical shockwave ring and `big-bang.mp4`'s expansion!
   - **If `Launch Silent` is clicked:**
     1. Call `audio.setMuted(true)` (no `AudioContext` started, no Tier 2/3 assets downloaded until/unless the user unmutes later).
     2. Run the identical `launch.liftoff()` → `.boot-ready` → `.boot-out` → `BigBang` visual sequence silently.
4. **Reduced Motion (`prefers-reduced-motion: reduce`):**
   - Skip animated waiting/liftoff; show the static Pad 39A launch console immediately upon load completion so the user still gets the clear `Enter with Audio` / `Enter Silent` choice (1 click). Clicking immediately dismisses `#boot` and lands on Hero (`STAGE.done`); if audio was chosen, gently fades in the deep-space ambient bed over 1.2s with no Big Bang explosion.

---

### 5.2 Audio Engine Architecture (`src/audio/`)

Create a dedicated, framework-agnostic audio subsystem under `src/audio/`:

- **`src/audio/manifest.ts`**:
  - Typed registry (`SoundId`) mapping each sound cue to Vite-imported `.ogg` (Vorbis) and `.mp3` (Safari fallback) URLs, `tier: 1 | 2 | 3`, `loop: boolean`, `baseGain` (calibrated from `earshot measure`), and optional `peakOffsetS` (from `earshot` peak measurement for frame-exact alignment).
- **`src/audio/engine.ts`**:
  - Singleton Web Audio engine exported as `soundEngine`:
    - **Signal Graph:**
      ```text
      ambienceBus (Gain + subtle BiquadFilter + duckGain) ─┐
      planetBus   (6x Gain + StereoPanner → busGain)     ─┼─► masterCompressor ─► masterGain ─► destination
      warpBus     (continuous loop + Bandpass + Gain)     ─┤      └─► analyser (Nav waveform)
      sfxBus      (one-shots + optional StereoPanner)     ─┘
      ```
    - **Master Dynamics:** Gentle `DynamicsCompressorNode` (threshold `-10 dB`, ratio `3:1`, soft knee) ensures simultaneous cues (e.g., planet arrival + warp + ambience) never clip or distort.
    - **Automatic Ducking:** `duckAmbience(depthDb, holdS, releaseS)` smoothly lowers `ambienceBus` (`-6 to -10 dB`) during Big Bang, WarpJump, and Black Hole plunge, then breathes back naturally.
    - **Codec Selection & Gapless Loops (our call):** Detect `audio/ogg; codecs="vorbis"` support via an offscreen `HTMLAudioElement.canPlayType`; use `.ogg` where supported (Chromium, Firefox) and `.mp3` fallback otherwise (Safari/iOS WebKit). For loops decoded from `.mp3` (which can include encoder frame padding), set trimmed `loopStart`/`loopEnd` boundaries (~35 ms inset) so loops repeat smoothly without click artifacts.
    - **Progressive Tiered Fetching (our call):**
      - `preloadTier1()`: Runs during `#boot` (fetches raw `ArrayBuffer`s for `liftoff`, `singularity`, `bigbang`, `space-bed`, ~450–550 KB total; no `AudioContext` created). Resolves within 2000 ms max so clicking `Launch with Audio` achieves 0 ms liftoff latency.
      - `preloadTier2()`: Starts lazily after `STAGE.done` (only when audio is enabled, or immediately upon first unmute in Nav) — loads `warp-jump`, `warp-cruise`, and UI/cinematic SFX.
      - `preloadPlanets()`: Starts when `#projects` approaches viewport (IntersectionObserver with `1500px` margin) or idly after Tier 2 completes — loads the 6 planet loops.
      - `preloadBlackHole()`: Hooked alongside `preloadHoleFilm()` in `App.tsx` (footer `3000px` viewport margin) — loads `blackhole-plunge` and `blackhole-pinch`.
    - **Tab Visibility Handling:** On `document.visibilitychange`, ramps `masterGain` to `0` (`250 ms`) and calls `ctx.suspend()` when hidden; calls `ctx.resume()` and ramps back (`450 ms`) when visible again (only when unmuted).
    - **Rate Limiting & Voice Caps:** Cooldown guards on repeatable cues (`planetLock`, `orbitNote`, `shockwave`) prevent spam during rapid scrolling or frantic clicking.
    - **Live Level Meter:** `getLevel(): number` computes lightweight RMS from `AnalyserNode` (returns `0` when muted) for the Nav waveform indicator.
- **`src/audio/useAudio.ts`**:
  - Small React hook returning `{ enabled, toggle, setEnabled }` via a lightweight listener set on `soundEngine` (no Context boilerplate needed).

---

### 5.3 Complete Sound Map & Component Integration

All audio files live in `src/media/audio/` and are generated + loudness/cleanliness-verified using `earshot` (`make`, `make_set`, `sfx_render`, `measure`).

#### A. Continuous Atmospheres & Spatial Modulation
| Cue ID | Tier | Character / Design | Behavior & Integration |
|---|---|---|---|
| `space-bed` | 1 | Warm, welcoming deep-space soundscape: breathy low analog/airy pad blended gently over ultra-soft low-passed ship hull warmth (~20 s seamless loop, mixed gentle at ~-26 LUFS). | Starts dissolving in at `STAGE.settle` (Hero online). Slow Web Audio filter LFO keeps it organic. Gently warms/dims `-7 dB` while inside Projects Voyage (`galaxyBus.dim` proxy or `Projects` `inside` progress) so planets lead cleanly. |
| `warp-cruise` | 2 | Seamless airy-tonal hyperspace rush loop (~6 s). | Driven continuously by `Projects.tsx`'s `warp` MotionValue (`0..1`): gain ramps smoothly with `warp^1.4`, bandpass filter opens `260 Hz → 1800 Hz`, and `playbackRate` glides `0.85 → 1.35`. Silent when parked (`warp < 0.02`). |
| `planet-sugbo` | 3 | **Sugbo** (living coastal world): soft atmospheric ocean breeze + airy coastal shimmer. | Crossfaded smoothly in `Projects.tsx` via `route` (`0..5`, bell curve peaking at `dist = 0`, fading out by `dist >= 0.75`). Panned right (`+0.36`, matching `planetRight = true`); smoothly centers (`0.0`) when `inspecting` is active! |
| `planet-volta` | 3 | **Volta** (electric gas giant): warm low geomagnetic hum + distant subtle static sparks. | Same `route` proximity curve at index `1`; panned left (`-0.36`), centers on inspect. |
| `planet-calendra` | 3 | **Calendra** (ringed ice-blue gas giant): glassy crystalline orbital air + delicate ice-ring shimmer. | Index `2`; panned right (`+0.36`), centers on inspect. |
| `planet-echo` | 3 | **Echo** (ringed violet-magenta gas giant): resonant ethereal space pad + subtle harmonic echo wash. | Index `3`; panned left (`-0.36`), centers on inspect. |
| `planet-ignis` | 3 | **Ignis** (molten volcanic world): deep convective low rumble + distant muffled magma crackle. | Index `4`; panned right (`+0.36`), centers on inspect. |
| `planet-medica` | 3 | **Medica** (living emerald world): serene airy biosphere breeze + soft warm harmonic pulse. | Index `5`; panned left (`-0.36`), centers on inspect. |

*(On mobile/narrow screens where planets sit centered above the card, pan stays centered `0.0`.)*

#### B. Cinematic Transitions & Hero Intro
| Cue ID | Tier | Character / Design | Trigger & Sync |
|---|---|---|---|
| `liftoff` | 1 | Real rocket ignition thump + warm rising roar (`rocket/launch` shaped to ~1.4 s with smooth low-pass sweep tail). | Fires simultaneously with `launch.liftoff()` on `Launch with Audio` click in `src/boot.ts`. |
| `singularity` | 1 | Deep sub-bass gravity tension + glassy violet shimmer riser (~1.5 s, peaking right at `BANG_AT`). | Crossfades in from `liftoff` tail across `.boot-dot` → `STAGE.spark`, and also plays fresh on `BlackHole` → `BigBang` replay (`Hero.tsx`). |
| `bigbang` | 1 | Wide, warm cosmic inflation bloom (`boom/wide` + airy expansion shimmer, ~3.4 s) — awe-inspiring, never harsh or clipped. | Fires at `STAGE.bang` (`Hero.tsx`), synchronized with optical shockwave ring & `big-bang.mp4`. |
| `decrypt` | 2 | Crisp, soft crystalline-digital telemetry shimmer (~0.6 s). | Fires softly on `STAGE.letters` (`KARL'S`) and `STAGE.decrypt` (`PORTFOLIO`) in `Hero.tsx`. Idle 6.5 s title blips remain **silent**. |
| `settle` | 2 | Airy starlight portal wash settling gently into space (~1.4 s). | Fires at `STAGE.settle` (`Hero.tsx`) as `IntroFilm` dissolves into `GalaxyBackground` + `ParticlePortrait`; fades seamlessly into `space-bed`. |
| `warp-jump` | 2 | Cinematic hyperspace jump whoosh + bright cyan arrival shimmer (`1.05 s`, peak aligned to `CUT = 0.46`, ~480 ms). | Fires in `WarpJump.tsx` on nav/in-page warp jumps; ducks `space-bed` cleanly. |
| `blackhole-plunge` | 3 | Relativistic Gargantua plunge (~3.0 s): deep gravitational swell + swirling Doppler roar escalating steadily into engulfment, ending cleanly at horizon blackout. | Fires when `BlackHole.tsx` mounts (`Back to orbit`), ducking `space-bed` to silence. Plays at `1.0x` on the 1080p film path (`0..2.98 s`), or scaled smoothly (`playbackRate ≈ 1.30`, fading cleanly at `2300 ms`) on the live-shader fallback so it never collides with `BigBang` replay *(our call — preserves existing `hole.ts` shader math)*. |
| `blackhole-pinch` | 3 | Crystalline collapsing violet pinch-ring ignition (~0.55 s). | Fires at `3000 ms` on the 1080p film path (`BlackHole.tsx`) inside the `#030409` void, bridging straight into `BigBang` replay's `singularity` cue at `3480 ms`. |

#### C. Intentional Interactive Foley (Restrained & Tactile)
| Cue ID | Tier | Character / Design | Trigger |
|---|---|---|---|
| `planet-lock` | 2 | Soft, warm low orbital lock-in thump/chime (~0.35 s). | `Projects.tsx` when active destination changes (`pulseArrival`), min 350 ms cooldown. |
| `inspect-in` / `inspect-out` | 2 | Subtle smooth air-lock / orbital zoom whoosh (~0.45 s). | `Projects.tsx` toggling *Inspect planet* on/off. Also gently opens low-pass filter on the active planet's loop so you feel closer to its atmosphere, with subtle pitch/filter response when dragging to spin! |
| `orbit-tone` | 2 | Warm glassy resonant harmonic (single base sample pitched in Web Audio to a consonant D major 9 chord across the 4 orbits: `D4`, `F#4`, `A4`, `E5`). | `Skills.tsx` when focusing/highlighting a skill group (`SYS-A..D`), min 180 ms cooldown. |
| `card-flip` | 2 | Crisp, tactile holographic card turn swish (~0.32 s). | `About.tsx` clicking `Flip card` / `Show ID`. |
| `outpost-tx` | 2 | Clean orbital telemetry uplink pulse + soft relay chime (~0.55 s). | `Contact.tsx` clicking the 3D Orbital Outpost diorama (`triggerUplink`), clicking email CTA, or copying email. |
| `ui-tick` | 2 | Ultra-soft mechanical/tactile detent tick (~0.08 s). | `Contact.tsx` diorama finish switcher (`Miniature` / `Blueprint` / `Pixel`), `Nav.tsx` mobile menu toggle, audio unmute confirmation, destination rail click. |
| `ui-confirm` | 2 | Soft warm two-note confirmation shimmer (~0.35 s). | `Contact.tsx` successful clipboard copy (`Copied`). |
| `shockwave` | 2 | Airy resonant space-ripple thump + shimmering cyan/violet tail (~0.65 s). | `Shockwave.tsx` clicking open space — **stereo-panned** to match click horizontal position (`(clientX / innerWidth) * 1.4 - 0.7`), min 140 ms cooldown! |

---

### 5.4 Persistent Audio Control (`src/components/Nav.tsx`)

- Add a compact, space-HUD audio toggle button in `Nav.tsx` visible on both desktop (to the right of the primary nav links) and mobile (beside the menu button):
  - **Audio ON:** 4 crisp mini vertical cyan/ink waveform bars animating smoothly with `soundEngine.getLevel()` (falling back to subtle idle breath), label `Audio` (sr-only or compact desktop tooltip), `aria-label="Mute site audio"`, `aria-pressed="true"`.
  - **Audio OFF:** Flatline/muted bars in `text-dim`, `aria-label="Enable site audio"`, `aria-pressed="false"`.
- Global keyboard shortcut: pressing **`M`** (when not focused inside an input/textarea/select/contenteditable and once `visible` is true) toggles audio cleanly.
- If the visitor originally clicked `Launch Silent` and later enables audio via `Nav`:
  - Synchronously creates/resumes `AudioContext`, triggers background load of Tiers 1–3 as needed, plays a gentle `ui-tick` confirmation, and fades in `space-bed` (plus current planet if inside Projects) smoothly over 800 ms.

---

## 6. Verification & Quality Standards

- Every generated asset in `src/media/audio/` must pass `earshot`'s model-free cleanliness audit (`clean`, no clicks or cut tails) and `earshot measure` (true peak ≤ -1.0 dBTP, well-balanced relative LUFS across ambient beds, cinematic cues, and UI foley). *(Per our zero-install call, the optional ~1.1 GB CLAP/AST listening models are not downloaded; final subjective listening check is flagged for the user.)*
- TypeScript build (`npm run build` — `tsc -b && vite build`) passes cleanly with zero warnings or errors.
- Live browser verification covering:
  1. Initial load → Pad 39A Armed Standby → hover interactivity on both choices → `Launch with Audio` → synchronized visual + audio ignition & liftoff → `.boot-dot` → Big Bang → Hero settle → deep-space bed.
  2. `Launch Silent` path → zero `AudioContext` created and zero Tier 2/3 audio network requests until explicitly unmuted in Nav (only Tier 1's tiny pre-launch critical buffers pre-fetched during `#boot` so opting in has 0 ms ignition latency).
  3. Nav `WarpJump`, Projects scroll-warp & planet crossfade/panning + *Inspect planet*, Skills orbit harmonics, About Crew ID flip, Contact Outpost uplink + finish toggle + copy, open-space `Shockwave` click, and `BlackHole` "Back to orbit" → Big Bang replay loop (both film and fallback timing).
  4. Tab hide/show pause & resume, `M` shortcut, and `prefers-reduced-motion` path.

---

## 7. Left to the Builder

- Specific `earshot` synthesis recipes, seed selections, and per-asset dB trims determined interactively during sound crafting.
- Exact CSS layout/animation polish for the Pad 39A launch console morph and Nav waveform bars (matching existing `#030409` / `#67e8f9` cyan / `#a78bfa` violet / `#4ade80` signal palette and `JetBrains Mono` HUD labels).
- Fine-tuning cooldown durations, crossfade curves, and LFO sweep ranges during implementation and live testing.
