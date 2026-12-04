import Lenis from "lenis"
import "lenis/dist/lenis.css"
import { scrollKinematics } from "./scrollKinematics"

// While set, wheel input doesn't scroll (the black hole and warp jump hold the page still)
let held = false
let activeLenis: Lenis | null = null
export const holdScroll = (on: boolean) => {
  held = on
}

/** Synchronously snaps Lenis's internal scroll state during programmatic cuts (WarpJump / BlackHole) */
export const snapSmoothScroll = (y: number) => {
  activeLenis?.scrollTo(y, { immediate: true, force: true })
}

/**
 * Inertial wheel scrolling (Lenis), the glide award-winning sites have. Touch keeps the phone's own
 * momentum, and it pauses by itself whenever the page's overflow is hidden (the intro's lock).
 */
export function startSmoothScroll() {
  const lenis = new Lenis({ autoRaf: true, autoToggle: true, virtualScroll: () => !held })
  activeLenis = lenis
  const detachKinematics = scrollKinematics.attachLenis(lenis)
  // A click (a nav jump, a voyage stop, Back to orbit) ends any glide, so it never fights the jump
  const settle = () => lenis.scrollTo(window.scrollY, { immediate: true })
  window.addEventListener("click", settle, true)
  return () => {
    detachKinematics()
    if (activeLenis === lenis) activeLenis = null
    window.removeEventListener("click", settle, true)
    lenis.destroy()
  }
}
