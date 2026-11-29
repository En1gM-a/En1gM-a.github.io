/**
 * First load. The themed loader in index.html paints before any script runs;
 * this module tracks the heavy one-time work (fonts, the portrait, the galaxy
 * and its shaders, NASA's suit) and only then
 * hands over to the intro, so none of it lands mid-animation. Past MAX_WAIT the
 * intro starts anyway, and late pieces fade in afterwards.
 */
// Imported, not served from public/, so its URL carries a content hash: a new film can never be shadowed by a
// browser's cached copy of the old one under the same name
import bigBangFilm from "./media/big-bang.mp4"
import { mountBootLaunch, type BootLaunch } from "./bootLaunch"

export type BootTask = "fonts" | "portrait" | "galaxy" | "suit" | "voyage" | "film"

const TASKS: Record<BootTask, { label: string; weight: number }> = {
  fonts: { label: "Syncing typefaces", weight: 1 },
  portrait: { label: "Calibrating the portrait", weight: 1 },
  galaxy: { label: "Charting the galaxy", weight: 3 },
  suit: { label: "Suiting up the astronaut", weight: 3 },
  // The project planets' shaders: on a first visit their compile can hold the page still for seconds
  voyage: { label: "Plotting the voyage", weight: 2 },
  // The intro's Big Bang film, held in memory so it plays without waiting on the network
  film: { label: "Pressurizing main engine", weight: 2 },
}
const ORDER = Object.keys(TASKS) as BootTask[]
const TOTAL = ORDER.reduce((s, t) => s + TASKS[t].weight, 0)
const MAX_WAIT = 9000 // ms: a slow connection still gets its intro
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
export function primeVideo(url: string, timeoutMs = 2500): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video")
    v.src = url
    v.muted = true
    v.playsInline = true
    v.preload = "auto"
    v.crossOrigin = "anonymous"
    let settled = false
    const done = (ok: boolean) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      v.removeEventListener("loadeddata", onData)
      v.removeEventListener("error", onErr)
      resolve(ok ? v : null)
    }
    const onData = () => done(true)
    const onErr = () => done(false)
    const timer = window.setTimeout(() => done(v.readyState >= 2), timeoutMs)
    v.addEventListener("loadeddata", onData)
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

function finish() {
  if (finished) return
  finished = true
  const el = document.getElementById("boot")
  if (!el) return resolveReady()
  const wait = reducedMotion ? 0 : Math.max(0, MIN_SHOW - (performance.now() - started))
  window.setTimeout(() => {
    el.classList.add("boot-liftoff")
    const sr = el.querySelector("#boot-sr")
    if (sr) sr.textContent = "Portfolio loaded"
    const tminus = el.querySelector<HTMLElement>("#boot-tminus")
    if (tminus) tminus.textContent = "LIFTOFF"
    const label = el.querySelector<HTMLElement>("#boot-task")
    if (label) label.textContent = "Clearing launch tower"

    const handoff = () => {
      // Launchpad fades out while the central singularity dot bridges cleanly into the Big Bang intro
      el.classList.add("boot-ready")
      window.setTimeout(
        () => {
          el.classList.add("boot-out")
          resolveReady()
          window.setTimeout(() => {
            launch?.dispose()
            launch = null
            el.remove()
          }, 600)
        },
        reducedMotion ? 0 : HANDOFF,
      )
    }

    if (launch && !reducedMotion) launch.liftoff().then(handoff)
    else handoff()
  }, wait)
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
    if (tminus && !el.classList.contains("boot-liftoff")) {
      const sec = Math.max(0, Math.ceil((1 - shown) * 5))
      tminus.textContent = `T-00:0${sec}`
    }
    if (!el.classList.contains("boot-liftoff")) {
      const next = ORDER.find((t) => !done.has(t))
      const now = shown > 0.78 ? "Main engine ignition" : finished || !next ? "Ready for launch" : TASKS[next].label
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
