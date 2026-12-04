# Space Audio System & Pad 39A Interactive Launch Gate — Implementation Plan

**Goal:** Deliver a complete, warm, spatially alive site-wide space audio system (earshot-crafted `.ogg` + `.mp3` assets driven by a custom Web Audio API engine) gated right after `#boot` by an interactive Pad 39A **Launch with Audio / Launch Silent** mission console that transitions seamlessly into rocket liftoff and Frame 0 of the Big Bang.

**Architecture:** Hybrid studio audio (`src/media/audio/*.{ogg,mp3}`) crafted and verified via `earshot`, orchestrated by a singleton Web Audio API graph (`src/audio/engine.ts`) with four buses (`ambience`, `planets`, `warp`, `sfx`), gentle master compression, automatic ducking, progressive 3-tier lazy loading, stereo panning for planets & open-space shockwaves, and `visibilitychange` suspend/resume.

**Tech Stack:** Vite 8, React 19, TypeScript (strict), Tailwind CSS v4, Web Audio API, Three.js, Motion, anime.js v4, `earshot` MCP (`make`, `make_set`, `sfx_render`, `measure`).

**Spec:** [docs/superpowers/specs/2026-12-02-space-audio-system-design.md](../../specs/2026-12-02-space-audio-system-design.md)

## Global Constraints
- Strict TypeScript (`noUnusedLocals`, `noUnusedParameters`, `tsc -b && vite build` must pass with 0 errors).
- Zero audio playback and zero `AudioContext` creation before a trusted user click/keydown gesture.
- Native `earshot` `.ogg` (Vorbis) primary + `.mp3` fallback (zero `ffmpeg` install, zero 1.1 GB model download).
- Every generated audio file passes `earshot` `clean` check + `earshot measure` (true peak ≤ -1.0 dBTP, balanced relative LUFS).
- Tier 1 preload (`liftoff`, `singularity`, `bigbang`, `space-bed`) stays under ~600 KB and caps wait at 2000 ms during `#boot`.
- `Launch Silent` creates zero `AudioContext` and performs zero Tier 2/3 fetches until the user explicitly unmutes in `Nav.tsx`.
- Full `prefers-reduced-motion` and keyboard accessibility (`Enter`/`Space`/`A`, `M`/`S` on Pad 39A; `M` toggle in Nav).

## Review Focus
1. **iOS/Safari strict gesture unlock & MP3 loop seam:** `enableFromGesture()` must synchronously construct/resume `AudioContext` in the click stack, and `.mp3` loops must inset `loopStart`/`loopEnd` (~35 ms) to avoid encoder-padding clicks.
2. **Double-click / rapid trigger protection:** Clicking Launch twice or skipping intro mid-liftoff/Big Bang must never stack duplicate `space-bed` loops or orphaned `singularity` tails.
3. **BlackHole film vs fallback timing:** Film path (`3480 ms`) plays `blackhole-plunge` (`1.0x`) + `blackhole-pinch` at `3000 ms`; fallback path (`2300 ms`) plays `blackhole-plunge` (`1.30x`) and cleanly fades before `onBlackout()`, with zero overlap into `BigBang` replay.
4. **Silent launch → later unmute in Nav:** Unmuting mid-page (e.g. inside `#projects`) must cleanly bootstrap `AudioContext`, fetch Tier 1–3 as needed, fade in `space-bed`, and immediately reflect current planet proximity/pan.
5. **Tab backgrounding & mute state coherence:** Hiding the tab while unmuted fades & suspends; returning while muted stays silent; returning while unmuted resumes smoothly.

---

## File Map

- **Create:** `src/media/audio/*.{ogg,mp3}` — 21 crafted cues (Tier 1: `liftoff`, `singularity`, `bigbang`, `space-bed`; Tier 2: `decrypt`, `settle`, `warp-jump`, `warp-cruise`, `planet-lock`, `inspect-in`, `inspect-out`, `orbit-tone`, `card-flip`, `outpost-tx`, `ui-tick`, `ui-confirm`, `shockwave`; Tier 3: `planet-sugbo`, `planet-volta`, `planet-calendra`, `planet-echo`, `planet-ignis`, `planet-medica`, `blackhole-plunge`, `blackhole-pinch`). *(Total 25 distinct cues.)*
- **Create:** `src/audio/manifest.ts` — Typed `SoundId`, Vite URL imports (`.ogg` + `.mp3`), tier, loop flags, gain trims, peak offsets.
- **Create:** `src/audio/engine.ts` — Core Web Audio graph, codec probing, tiered preload & decode cache, bus ducking, space ambience + LFO filter, planet spatial mixer, continuous warp loop controller, one-shot playback with pan/rate/cooldown, BlackHole/Intro/Liftoff choreography helpers, `visibilitychange`, RMS level meter.
- **Create:** `src/audio/useAudio.ts` — React hook subscribing to `{ enabled, toggle, setEnabled }`.
- **Modify:** `index.html` — Add Pad 39A Armed Standby launch console markup & crisp inline CSS inside `#boot` (zero FOUC, mobile-safe height, acoustic wave bars).
- **Modify:** `src/bootLaunch.ts` — Defer main-engine ignition flash & full flame out of 66%–100% loading; keep cryo vapor venting continuously in Armed Standby; add `setPreviewMode("idle" | "audio" | "silent")` for live hover/focus anticipation glow; trigger full ignition flash + plume surge inside `liftoff()`.
- **Modify:** `src/boot.ts` — Add non-blocking Tier 1 `"audio"` boot task (2000 ms cap); transition `#boot` into `boot-armed` when ready instead of auto-launching; bind `Launch with Audio` / `Launch Silent` click + keyboard handlers + hover `setPreviewMode`; fire synchronized `liftoff()` + `soundEngine.playLiftoffToSingularity()` into `bootReady`.
- **Modify:** `src/components/Nav.tsx` — Add live reactive waveform Audio toggle pill (desktop + mobile) and global `M` shortcut.
- **Modify:** `src/components/Hero.tsx` — Hook `STAGE.spark`, `STAGE.bang`, `STAGE.letters`, `STAGE.decrypt`, `STAGE.settle`, `STAGE.done`, and `onSkip` cleanly to `soundEngine` (seamless from liftoff or fresh on BlackHole replay).
- **Modify:** `src/components/WarpJump.tsx` — Play `warp-jump` peak-aligned to `CUT = 0.46` and duck `space-bed`.
- **Modify:** `src/components/Projects.tsx` & `src/three/voyage.ts` — Lazy-preload planet loops when `#projects` approaches; feed `route`, `warp`, `inside`, `inspecting`, `wide`, and drag velocity into `soundEngine` for continuous scroll-warp, spatially panned 6-planet crossfading, arrival lock-in, and Inspect zoom/orbit response.
- **Modify:** `src/components/Skills.tsx` — Play consonant Dmaj9 `orbit-tone` harmonics when highlighting skill orbits 1–4.
- **Modify:** `src/components/About.tsx` — Play `card-flip` on Crew ID flip.
- **Modify:** `src/components/Contact.tsx` — Play `outpost-tx` on Orbital Outpost transmit/email click, `ui-tick` on finish toggle, `ui-confirm` on email copy.
- **Modify:** `src/components/fx/Shockwave.tsx` — Play stereo-panned `shockwave` ripple on open-space clicks.
- **Modify:** `src/components/BlackHole.tsx` & `src/App.tsx` — Preload Black Hole audio alongside `preloadHoleFilm()`; trigger `blackhole-plunge` + `blackhole-pinch` (1080p film path) or rate-scaled `blackhole-plunge` (fallback path).

---

## Tasks

- [ ] **Task 1: Craft & verify all 25 audio assets via `earshot`** (`src/media/audio/*.{ogg,mp3}`) — generate seamless loops and layered cinematic/foley cues with `earshot make_set` / `make`, audit every file with `earshot measure`, verify total payload budget and Tier 1 ≤ 600 KB.
- [ ] **Task 2: Build Web Audio engine (`src/audio/manifest.ts`, `src/audio/engine.ts`, `src/audio/useAudio.ts`)** — implement full signal graph, codec probe, tiered preloading, MP3 loop trimming, ducking, planet spatialization, warp controller, visibility pause/resume, and RMS level analyser. Verify with `npx tsc --noEmit`.
- [ ] **Task 3: Implement Pad 39A Armed Standby & Interactive Launch Gate (`index.html`, `src/bootLaunch.ts`, `src/boot.ts`)** — defer ignition to click, add `setPreviewMode`, build 1-click Launch with Audio / Launch Silent console with keyboard shortcuts & reduced-motion support, wire zero-seam liftoff → singularity → Big Bang handoff. Verify with `npx tsc --noEmit`.
- [ ] **Task 4: Wire audio across Nav, Hero, WarpJump, Projects/Voyage, Skills, About, Contact, Shockwave, BlackHole & App** — connect every spatial, ambient, cinematic, and tactile cue with clean unmount cleanup. Verify with `npm run build`.
- [ ] **Task 5: Full verification & live localhost launch** — run production build (`npm run build`), start `npm run dev` on localhost, verify live rendering, Armed Standby interactivity, both Audio & Silent paths, console cleanliness, and hand off localhost URL to the user.
