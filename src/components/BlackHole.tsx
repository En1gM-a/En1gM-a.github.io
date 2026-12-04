import { useEffect, useRef, useState } from "react"
import { motion } from "motion/react"
import { createScope, createTimeline } from "animejs"
import { BigBang } from "./BigBang"
import { Plasma } from "./Plasma"
import { PULL, PULL_FROM, holeFilm, holeVideo } from "./hole"
import { mountFilmStage } from "../three/filmStage"
import { galaxyBus } from "../three/bus"
import { holdScroll } from "../smoothScroll"
import { notifyTeleport } from "../scrollKinematics"
import { soundEngine } from "../audio/engine"

const FALLBACK_BLACKOUT_AT = 2300 // ms: live-drawn shader fallback timing
const REVEAL_AFTER = 250
const LIFT = 650

type SavedStyle = { el: HTMLElement; transform: string; opacity: string; willChange: string }
type SavedSky = { el: HTMLElement; transform: string; opacity: string; maskImage: string; maskPosition: string; maskRepeat: string; maskSize: string }

/**
 * Collect visible outermost page parts and attach their tidal spaghettification directly to
 * the master anime.js timeline, so every strand spirals into the event horizon in exact sync
 * with the Three.js black hole and galaxy warp. Returns a cleanup that restores every style.
 */
function attachSpaghettify(tl: ReturnType<typeof createTimeline>) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const reach = Math.hypot(vw, vh) / 2
  const found = new Set<HTMLElement>()
  for (const el of document.querySelectorAll<HTMLElement>("main *, header, header *, footer, footer *")) {
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue
    const css = getComputedStyle(el)
    const own =
      el.matches("img, svg, canvas, video, input, textarea, button") ||
      [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) ||
      css.backgroundColor !== "rgba(0, 0, 0, 0)" ||
      css.backgroundImage !== "none" ||
      parseFloat(css.borderTopWidth) > 0
    if (!own) continue
    let part = el
    while (getComputedStyle(part).display === "inline" && part.parentElement) part = part.parentElement
    found.add(part)
  }
  const parts = [...found].filter((el) => {
    for (let up = el.parentElement; up; up = up.parentElement) if (found.has(up)) return false
    return true
  })

  const saved: SavedStyle[] = []
  for (const el of parts) {
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2 - vw / 2
    const y = r.top + r.height / 2 - vh / 2
    const far = Math.min(1, Math.hypot(x, y) / reach)
    saved.push({ el, transform: el.style.transform, opacity: el.style.opacity, willChange: el.style.willChange })
    el.style.willChange = "transform, opacity"

    const proxy = { p: 0 }
    const delay = (PULL_FROM + far * 0.28) * 1000
    const duration = (PULL - far * 0.26) * 1000
    tl.add(
      proxy,
      {
        p: 1,
        duration,
        ease: "linear",
        onUpdate: () => {
          const p = proxy.p
          // Spiralling in as it falls; stretched along the radial tidal vector, squeezed across it
          const turn = 1.65 * p * p
          const left = 1 - p * p
          const nx = (x * Math.cos(turn) - y * Math.sin(turn)) * left
          const ny = (x * Math.sin(turn) + y * Math.cos(turn)) * left
          const toHole = Math.atan2(ny, nx)
          el.style.transform = `translate(${nx - x}px, ${ny - y}px) rotate(${toHole}rad) scale(${1 + 7.5 * p ** 1.6}, ${1 / (1 + 5.2 * p)}) rotate(${turn - toHole}rad)`
          el.style.opacity = String(p <= 0.65 ? 1 : Math.max(0, 1 - ((p - 0.65) / 0.35) ** 2))
        },
      },
      delay,
    )
  }

  // Swirl the 3D galaxy backdrop into a closing disc so no straight viewport corner shows as it turns
  const savedSky: SavedSky[] = []
  for (const el of document.querySelectorAll<HTMLElement>("[data-backdrop]")) {
    const baseOpacity = parseFloat(getComputedStyle(el).opacity) || 1
    savedSky.push({
      el,
      transform: el.style.transform,
      opacity: el.style.opacity,
      maskImage: el.style.maskImage,
      maskPosition: el.style.maskPosition,
      maskRepeat: el.style.maskRepeat,
      maskSize: el.style.maskSize,
    })
    Object.assign(el.style, {
      maskImage: "radial-gradient(closest-side, #000 55%, transparent)",
      maskPosition: "center",
      maskRepeat: "no-repeat",
      maskSize: "300% 300%",
    })
    const sky = { p: 0, mask: 300 }
    tl.add(
      sky,
      {
        p: 1,
        duration: PULL * 1000,
        ease: "inCubic",
        onUpdate: () => {
          el.style.transform = `rotate(${sky.p * 115}deg) scale(${1 - sky.p * 0.88})`
          el.style.opacity = String(baseOpacity * (1 - sky.p))
        },
      },
      PULL_FROM * 1000,
    ).add(
      sky,
      {
        mask: 100,
        duration: PULL * 420,
        ease: "outQuad",
        onUpdate: () => {
          el.style.maskSize = `${sky.mask}% ${sky.mask}%`
        },
      },
      PULL_FROM * 1000,
    )
  }

  let released = false
  return () => {
    if (released) return
    released = true
    for (const s of saved) {
      s.el.style.transform = s.transform
      s.el.style.opacity = s.opacity
      s.el.style.willChange = s.willChange
    }
    for (const s of savedSky) {
      Object.assign(s.el.style, {
        transform: s.transform,
        opacity: s.opacity,
        maskImage: s.maskImage,
        maskPosition: s.maskPosition,
        maskRepeat: s.maskRepeat,
        maskSize: s.maskSize,
      })
    }
  }
}

/**
 * "Back to orbit": a Three.js relativistic black hole opens at the centre of the viewport while an
 * anime.js v4 master timeline spaghettifies the page, warps the 3D galaxy, plunges through the 48fps
 * Doppler accretion disk and 3D infall streaks into pure #030409 void, ignites a matching violet
 * singularity at exact centre, and cross-dissolves straight into the Big Bang intro's opening frame.
 */
export function BlackHole({ onBlackout, onDone }: { onBlackout: () => void; onDone: () => void }) {
  const handlers = useRef({ onBlackout, onDone })
  handlers.current = { onBlackout, onDone }
  const hostRef = useRef<HTMLDivElement>(null)
  const [film] = useState(() => holeFilm)
  const [useFallback, setUseFallback] = useState(() => !holeFilm)
  const [reveal, setReveal] = useState(false)

  // Three.js + anime.js v4 cinema outro (primary path when film is loaded & WebGL available)
  useEffect(() => {
    if (useFallback || !film || !hostRef.current) return
    const stage = mountFilmStage(hostRef.current, film, "outro", {
      reduce: false,
      video: holeVideo,
      initial: { opacity: 1, zoom: 1, open: 0, horizon: 0.04, veil: 0, singularity: 0, particles: 0, chroma: 0, roll: 0 },
    })
    if (!stage) {
      setUseFallback(true)
      return
    }

    holdScroll(true)
    soundEngine.playBlackHole(false)
    const hold = (e: Event) => e.preventDefault()
    window.addEventListener("wheel", hold, { passive: false })
    window.addEventListener("touchmove", hold, { passive: false })

    let release = () => {}
    const warpProxy = { amount: 0 }
    const scope = createScope({ root: hostRef }).add(() => {
      const tl = createTimeline()
      release = attachSpaghettify(tl)

      // 0..2.98 s: Omni 1.2 Gargantua opens tiny at center -> Interstellar double lensing plunge -> horizon engulfment
      // horizon tracks the measured shadow radius of black-hole.mp4 at 48 fps (0.5 = top/bottom screen edge)
      tl.add(stage.params, { open: 0.55, horizon: 0.055, particles: 0.45, chroma: 0.18, duration: 500, ease: "outCubic" }, 0)
        .add(stage.params, { open: 0.92, horizon: 0.135, particles: 0.78, chroma: 0.42, roll: 0.06, duration: 1000, ease: "inQuad" }, 500)
        .add(stage.params, { open: 1, horizon: 0.26, zoom: 1.05, roll: 0.14, particles: 1, chroma: 0.72, duration: 1000, ease: "inQuad" }, 1500)
        .add(stage.params, { horizon: 1.45, veil: 1, particles: 0, chroma: 0, duration: 500, ease: "inExpo" }, 2500)
        // Drive the 3D galaxy background into warp alongside the fall
        .add(
          warpProxy,
          {
            amount: 1.35,
            duration: 2100,
            ease: "inQuad",
            onUpdate: () => galaxyBus.warp(warpProxy.amount),
          },
          100,
        )
        // 3.00..3.52 s: Inside pure #030409 void, a collapsing pinch ring ignites the violet singularity
        .call(() => soundEngine.playBlackHolePinch(), 3000)
        .add(stage.params, { singularity: 1, duration: 520, ease: "outExpo" }, 3000)
        // 3.48 s: Silently restore DOM, scroll to top, and mount Big Bang at frame 0 (same violet star)
        .call(() => {
          release()
          galaxyBus.warp(0)
          notifyTeleport()
          handlers.current.onBlackout()
        }, 3480)
        // 3.60..3.98 s: Cross-dissolve our centered violet singularity cleanly into big-bang.mp4's
        .add(stage.params, { opacity: 0, duration: 380, ease: "outQuad" }, 3600)
        .call(() => handlers.current.onDone(), 4000)
    })

    return () => {
      scope.revert()
      soundEngine.stopBlackHolePlunge()
      release()
      galaxyBus.warp(0)
      stage.dispose()
      window.removeEventListener("wheel", hold)
      window.removeEventListener("touchmove", hold)
      holdScroll(false)
    }
  }, [film, useFallback])

  // Live-drawn shader fallback if the video hasn't finished fetching yet or WebGL fails
  useEffect(() => {
    if (!useFallback) return
    holdScroll(true)
    soundEngine.playBlackHole(true)
    const hold = (e: Event) => e.preventDefault()
    window.addEventListener("wheel", hold, { passive: false })
    window.addEventListener("touchmove", hold, { passive: false })

    const tl = createTimeline()
    const release = attachSpaghettify(tl)
    const b = window.setTimeout(() => {
      soundEngine.stopBlackHolePlunge(0.12)
      release()
      notifyTeleport()
      handlers.current.onBlackout()
    }, FALLBACK_BLACKOUT_AT)
    const r = window.setTimeout(() => setReveal(true), FALLBACK_BLACKOUT_AT + REVEAL_AFTER)
    const c = window.setTimeout(() => handlers.current.onDone(), FALLBACK_BLACKOUT_AT + REVEAL_AFTER + LIFT)

    return () => {
      tl.revert()
      soundEngine.stopBlackHolePlunge()
      window.clearTimeout(b)
      window.clearTimeout(r)
      window.clearTimeout(c)
      window.removeEventListener("wheel", hold)
      window.removeEventListener("touchmove", hold)
      holdScroll(false)
      release()
    }
  }, [useFallback])

  if (!useFallback) {
    return <div ref={hostRef} aria-hidden className="pointer-events-none fixed inset-0 z-[95]" />
  }

  return (
    <motion.div
      aria-hidden
      className="fixed inset-0 z-[95] overflow-hidden"
      initial={{ opacity: 1 }}
      animate={{ opacity: reveal ? 0 : 1 }}
      transition={{ duration: (LIFT - 50) / 1000, ease: "easeOut" }}
    >
      <Plasma bang kind="blackhole" />
      <BigBang bang mode="infall" />
    </motion.div>
  )
}
