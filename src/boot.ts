/**
 * First load. The themed loader in index.html paints before any script runs;
 * this module tracks the heavy one-time work (fonts, the portrait, the galaxy
 * and its shaders, NASA's suit, the voyage planets, the Big Bang film, and
 * Tier 1 critical audio buffers), then holds Pad 39A in Armed Standby so the
 * visitor can choose Launch with Audio or Launch Silent before firing liftoff
 * straight into Frame 0 of the Big Bang singularity.
 */
// Imported, not served from public/, so its URL carries a content hash: a new film can never be shadowed by a
// browser's cached copy of the old one under the same name
import bigBangFilm from "./media/big-bang.mp4"
import { mountBootLaunch, type BootLaunch } from "./bootLaunch"
import { soundEngine } from "./audio/engine"

export type BootTask = "fonts" | "portrait" | "galaxy" | "suit" | "voyage" | "film" | "audio"

const TASKS: Record<BootTask, { label: string; weight: number }> = {
  fonts: { label: "Syncing typefaces", weight: 1 },
  portrait: { label: "Calibrating the portrait", weight: 1 },
  galaxy: { label: "Charting the galaxy", weight: 3 },
  suit: { label: "Suiting up the astronaut", weight: 3 },
  // The project planets' shaders: on a first visit their compile can hold the page still for seconds
  voyage: { label: "Plotting the voyage", weight: 2 },
  // The intro's Big Bang film, held in memory so it plays without waiting on the network
  film: { label: "Pressurizing flight deck", weight: 2 },
  // Tiny Tier 1 audio buffers (~221 KB OGG), capped at 2 s so slow networks never stall boot
  audio: { label: "Tuning cosmic audio", weight: 1 },
}
const ORDER = Object.keys(TASKS) as BootTask[]
const TOTAL = ORDER.reduce((s, t) => s + TASKS[t].weight, 0)
const MAX_WAIT = 9000 // ms: a slow connection still reaches the launch gate
const MIN_SHOW = 950 // ms: gives the launchpad sequence enough beat on a warm cache
const HANDOFF = 240 // ms from launchpad fade to the intro starting
// The suit only appears after the intro and joins the scene without a hitch whenever it lands,
// so a slow download shouldn't hold the intro back for long
const SUIT_WAIT = 3500

/** The intro film as a local blob URL once loaded; empty if it could not load (the intro then draws it live) */
export let filmUrl = ""
/** Pre-decoded video element primed during the loader so Frame 0 paints on the very first intro frame */
export let filmVideo: HTMLVideoElement | null = null

/** Wait until a video element has decoded its first frame (or time out gracefully) */
export function primeVideo(url: string, timeoutMs = 4500): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video")
    v.src = url
    v.muted = true
    v.playsInline = true
    v.preload = "auto"
    v.crossOrigin = "anonymous"
    v.disableRemotePlayback = true
    let settled = false
    const done = (ok: boolean) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      v.removeEventListener("loadeddata", onData)
      v.removeEventListener("canplay", onData)
      v.removeEventListener("error", onErr)
      resolve(ok ? v : null)
    }
    const onData = () => {
      if (v.readyState >= 2 && v.videoWidth > 0) done(true)
    }
    const onErr = () => done(false)
    const timer = window.setTimeout(() => done(v.readyState >= 2 && v.videoWidth > 0), timeoutMs)
    v.addEventListener("loadeddata", onData)
    v.addEventListener("canplay", onData)
    v.addEventListener("error", onErr)
    v.load()
  })
}

const done = new Set<BootTask>()
let resolveReady: () => void = () => {}
/** Resolves when the intro may start */
export const bootReady = new Promise<void>((r) => (resolveReady = r))
let started = 0
let finished = false
let launched = false
let dismissed = false
let launch: BootLaunch | null = null
let reducedMotion = false

export function bootDone(task: BootTask) {
  if (done.has(task)) return
  done.add(task)
  // Visible in DevTools' performance timeline, to see what the loader waited on
  performance.mark(`boot:${task}`)
  if (done.size === ORDER.length) finish()
}

/** Call a function after the given number of rendered frames (shader compiles happen on the first ones) */
export function afterFrames(n: number, fn: () => void) {
  if (n <= 0) return fn()
  requestAnimationFrame(() => afterFrames(n - 1, fn))
}

function dismissBoot(el: HTMLElement) {
  dismissed = true
  el.classList.add("boot-out")
  resolveReady()
  window.setTimeout(() => {
    launch?.dispose()
    launch = null
    el.remove()
  }, 600)
}

function armLaunchGate(el: HTMLElement) {
  const gate = el.querySelector<HTMLElement>("#boot-gate")
  const btnAudio = el.querySelector<HTMLButtonElement>("#boot-launch-audio")
  const btnSilent = el.querySelector<HTMLButtonElement>("#boot-launch-silent")
  const sr = el.querySelector("#boot-sr")
  const tminus = el.querySelector<HTMLElement>("#boot-tminus")
  const label = el.querySelector<HTMLElement>("#boot-task")

  if (!gate || !btnAudio || !btnSilent) {
    // Fallback if markup is absent
    soundEngine.setEnabled(false)
    dismissBoot(el)
    return
  }

  el.classList.add("boot-armed")
  gate.removeAttribute("inert")
  gate.setAttribute("aria-hidden", "false")
  if (tminus) tminus.textContent = "T-00:00"
  if (sr) sr.textContent = "Portfolio ready. Choose Launch with Audio or Launch Silent."

  const onAudioEnter = () => launch?.setPreviewMode("audio")
  const onSilentEnter = () => launch?.setPreviewMode("silent")
  const onLeave = () => launch?.setPreviewMode("idle")

  const cleanup = () => {
    btnAudio.removeEventListener("click", onClickAudio)
    btnSilent.removeEventListener("click", onClickSilent)
    btnAudio.removeEventListener("pointerenter", onAudioEnter)
    btnAudio.removeEventListener("pointerleave", onLeave)
    btnAudio.removeEventListener("focus", onAudioEnter)
    btnAudio.removeEventListener("blur", onLeave)
    btnSilent.removeEventListener("pointerenter", onSilentEnter)
    btnSilent.removeEventListener("pointerleave", onLeave)
    btnSilent.removeEventListener("focus", onSilentEnter)
    btnSilent.removeEventListener("blur", onLeave)
    window.removeEventListener("keydown", onKey)
  }

  const choose = (withAudio: boolean) => {
    if (launched) return
    launched = true
    cleanup()
    gate.setAttribute("inert", "")
    gate.setAttribute("aria-hidden", "true")
    launch?.setPreviewMode("idle")

    // Must run synchronously inside the click/keydown call stack for Safari/iOS AudioContext & video autoplay unlock
    if (withAudio) soundEngine.enableFromGesture()
    else soundEngine.setEnabled(false)
    if (!reducedMotion && filmVideo) {
      const v = filmVideo
      v.muted = true
      try {
        v.currentTime = 0
      } catch {}
      v.play()
        .then(() => {
          if (!dismissed) {
            v.pause()
            try {
              v.currentTime = 0
            } catch {}
          }
        })
        .catch(() => {})
    }

    if (reducedMotion) {
      if (withAudio) soundEngine.enterOnlineDirect()
      if (sr) sr.textContent = withAudio ? "Launching with audio" : "Launching silent"
      dismissBoot(el)
      return
    }

    el.classList.remove("boot-armed")
    el.classList.add("boot-liftoff")
    if (sr) sr.textContent = withAudio ? "Liftoff with audio" : "Silent liftoff"
    if (tminus) tminus.textContent = "LIFTOFF"
    if (label) label.textContent = "Clearing launch tower"

    // Fire visual ignition & rocket roar on the exact same frame; liftoff bridges smoothly into singularity
    if (withAudio) soundEngine.playLiftoffToSingularity()

    const handoff = () => {
      // Launchpad fades out while the central singularity dot bridges cleanly into the Big Bang intro
      el.classList.add("boot-ready")
      window.setTimeout(() => dismissBoot(el), HANDOFF)
    }

    if (launch) launch.liftoff().then(handoff)
    else handoff()
  }

  const onClickAudio = () => choose(true)
  const onClickSilent = () => choose(false)
  const onKey = (e: KeyboardEvent) => {
    if (launched || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.target instanceof Element && e.target.closest(".boot-privacy")) return
    const key = e.key.toLowerCase()
    if (key === "m" || key === "s") {
      e.preventDefault()
      choose(false)
    } else if (key === "a") {
      e.preventDefault()
      choose(true)
    } else if ((e.key === "Enter" || e.key === " ") && document.activeElement !== btnSilent) {
      e.preventDefault()
      choose(true)
    }
  }

  btnAudio.addEventListener("click", onClickAudio)
  btnSilent.addEventListener("click", onClickSilent)
  btnAudio.addEventListener("pointerenter", onAudioEnter)
  btnAudio.addEventListener("pointerleave", onLeave)
  btnAudio.addEventListener("focus", onAudioEnter)
  btnAudio.addEventListener("blur", onLeave)
  btnSilent.addEventListener("pointerenter", onSilentEnter)
  btnSilent.addEventListener("pointerleave", onLeave)
  btnSilent.addEventListener("focus", onSilentEnter)
  btnSilent.addEventListener("blur", onLeave)
  window.addEventListener("keydown", onKey)
}

function finish() {
  if (finished) return
  finished = true
  const el = document.getElementById("boot")
  if (!el) return resolveReady()
  const wait = reducedMotion ? 0 : Math.max(0, MIN_SHOW - (performance.now() - started))
  window.setTimeout(() => armLaunchGate(el), wait)
}

export function startBoot() {
  started = performance.now()
  reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches
  const el = document.getElementById("boot")
  if (!el) {
    finished = true
    resolveReady()
    return
  }
  const pct = el.querySelector<HTMLElement>("#boot-pct")
  const barFill = el.querySelector<HTMLElement>("#boot-bar-fill")
  const tminus = el.querySelector<HTMLElement>("#boot-tminus")
  const label = el.querySelector<HTMLElement>("#boot-task")
  const canvas = el.querySelector<HTMLCanvasElement>("#boot-canvas")

  if (canvas) {
    launch = mountBootLaunch(canvas, { reduce: reducedMotion })
    if (launch) el.classList.add("boot-live")
  }

  // The readout and pixel rocket ease smoothly toward real progress, never jumping or stalling visibly
  let shown = 0
  let text = ""
  const tick = () => {
    if (!el.isConnected) return
    const target = finished ? 1 : ORDER.reduce((s, t) => s + (done.has(t) ? TASKS[t].weight : 0), 0) / TOTAL
    shown += (target - shown) * (finished ? 0.28 : 0.11)
    launch?.setProgress(shown)
    if (pct) pct.textContent = `${Math.round(shown * 100)}%`
    if (barFill) barFill.style.transform = `scaleX(${Math.max(0.04, shown).toFixed(3)})`
    if (tminus && !el.classList.contains("boot-liftoff") && !el.classList.contains("boot-armed")) {
      const sec = Math.max(0, Math.ceil((1 - shown) * 5))
      tminus.textContent = `T-00:0${sec}`
    }
    if (!el.classList.contains("boot-liftoff") && !el.classList.contains("boot-armed")) {
      const next = ORDER.find((t) => !done.has(t))
      const now = shown > 0.78 ? "Pressurizing flight deck" : finished || !next ? "Ready for launch" : TASKS[next].label
      if (label && now !== text) label.textContent = text = now
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)

  ;(document.fonts?.ready ?? Promise.resolve()).then(() => bootDone("fonts"))
  const portrait = new Image()
  portrait.src = `${import.meta.env.BASE_URL}karl-grad.webp`
  portrait
    .decode()
    .catch(() => {})
    .then(() => bootDone("portrait"))
  window.setTimeout(() => bootDone("suit"), SUIT_WAIT)
  soundEngine.preloadTier1(2000).then(() => bootDone("audio"))

  // With reduced motion there is no intro to play it in
  if (reducedMotion) bootDone("film")
  else
    fetch(bigBangFilm)
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => {
        filmUrl = URL.createObjectURL(b)
        return primeVideo(filmUrl)
      })
      .then((v) => {
        filmVideo = v
      })
      .catch(() => {})
      .then(() => bootDone("film"))
  window.setTimeout(finish, MAX_WAIT)
}
