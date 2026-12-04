import { soundEngine } from "./engine"
import { isTeleportJump, scrollKinematics, shapeScrollSpeed } from "../scrollKinematics"

/**
 * Translates vertical page scroll velocity (Lenis inertia, trackpad, touch, or keyboard) into
 * silky cosmic flight audio via soundEngine.setScrollFlight().
 * Runs 0 RAF frames when resting; automatically ignores instant section teleports (WarpJump / BlackHole).
 */
export function startScrollFlight(): () => void {
  let lastY = window.scrollY
  let lastAt = performance.now()
  let lastTeleport = scrollKinematics.sample(0).teleportCount
  let speed = 0
  let dir = 0
  let lastSent = 0
  let raf = 0

  const step = (now: number) => {
    const idleMs = now - lastAt
    // Inertial coast-down once scrolling stops
    const decay = idleMs > 50 ? 0.84 : 0.92
    speed *= decay
    if (speed < 0.008) {
      speed = 0
      if (lastSent !== 0) {
        lastSent = 0
        soundEngine.setScrollFlight(0, 0)
      }
      raf = 0
      return
    }
    if (Math.abs(speed - lastSent) > 0.012) {
      lastSent = speed
      soundEngine.setScrollFlight(speed, dir)
    }
    raf = requestAnimationFrame(step)
  }

  const onScroll = () => {
    const now = performance.now()
    const y = window.scrollY
    const dy = y - lastY
    const dt = Math.max(0.008, (now - lastAt) / 1000)
    lastY = y
    lastAt = now

    const tele = scrollKinematics.sample(0).teleportCount
    if (tele !== lastTeleport || isTeleportJump(dy, window.innerHeight)) {
      lastTeleport = tele
      speed = 0
      dir = 0
      if (lastSent !== 0) {
        lastSent = 0
        soundEngine.setScrollFlight(0, 0)
      }
      return
    }

    const shaped = shapeScrollSpeed(Math.abs(dy) / dt)
    speed = Math.max(speed * 0.65, shaped)
    if (Math.abs(dy) > 0.5) dir = dy > 0 ? 1 : -1

    if (speed > 0.012) {
      lastSent = speed
      soundEngine.setScrollFlight(speed, dir)
      if (!raf) raf = requestAnimationFrame(step)
    }
  }

  window.addEventListener("scroll", onScroll, { passive: true })
  return () => {
    window.removeEventListener("scroll", onScroll)
    cancelAnimationFrame(raf)
    soundEngine.setScrollFlight(0, 0)
  }
}
