import type Lenis from "lenis"

export type ScrollSample = {
  scrollY: number
  velocityPxPerSec: number
  speed: number
  direction: number
  teleportCount: number
}

export type ScrollKinematicsCore = {
  feed: (nextY: number, dt: number, viewportHeight: number, externalVelPxPerSec?: number) => void
  sample: (dt: number) => ScrollSample
  notifyTeleport: () => void
  reset: (scrollY?: number) => void
}

const SPEED_CEILING = 1950
const SPEED_DEADZONE = 0.015
const MAX_VEL = 6000

/** Maps unsigned scroll speed (px/s) onto a perceptual 0..1 flight intensity matching space-glide audio */
export function shapeScrollSpeed(pxPerSec: number): number {
  const raw = Math.min(1, Math.abs(pxPerSec) / SPEED_CEILING)
  return raw > SPEED_DEADZONE ? Math.pow(raw, 0.78) : 0
}

/** True when a single scroll delta is an instant programmatic jump (WarpJump, BlackHole, hash cut) */
export function isTeleportJump(dy: number, viewportHeight: number): boolean {
  return Math.abs(dy) > Math.max(480, viewportHeight * 0.82)
}

/** Pure, testable scroll-velocity and teleport-suppression state engine */
export function createScrollKinematics(): ScrollKinematicsCore {
  let scrollY = 0
  let velocityPxPerSec = 0
  let speed = 0
  let direction = 0
  let teleportCount = 0
  let idleTime = 0
  let hasFed = false
  let expectJump = false

  return {
    reset: (y = 0) => {
      scrollY = y
      velocityPxPerSec = 0
      speed = 0
      direction = 0
      idleTime = 0
      hasFed = true
      expectJump = false
    },
    notifyTeleport: () => {
      teleportCount++
      velocityPxPerSec = 0
      speed = 0
      direction = 0
      idleTime = 0
      expectJump = true
    },
    feed: (nextY, dt, viewportHeight, externalVelPxPerSec) => {
      const dy = hasFed ? nextY - scrollY : 0
      hasFed = true
      scrollY = nextY

      if (expectJump) {
        // Ignore intermediate 0-delta scroll ticks before the programmatic scrollTo actually lands
        if (Math.abs(dy) <= 0.5) return
        expectJump = false
        if (isTeleportJump(dy, viewportHeight) || Math.abs(dy) > 2) {
          velocityPxPerSec = 0
          speed = 0
          direction = 0
          idleTime = 0
          return
        }
      }

      if (isTeleportJump(dy, viewportHeight)) {
        teleportCount++
        velocityPxPerSec = 0
        speed = 0
        direction = 0
        idleTime = 0
        return
      }

      const rawVel = externalVelPxPerSec !== undefined ? externalVelPxPerSec : dy / Math.max(0.008, dt)
      const clampedVel = Math.max(-MAX_VEL, Math.min(MAX_VEL, rawVel))
      const shaped = shapeScrollSpeed(clampedVel)
      speed = Math.max(speed * 0.62, shaped)
      velocityPxPerSec = velocityPxPerSec * 0.35 + clampedVel * 0.65
      if (Math.abs(clampedVel) > 12 || Math.abs(dy) > 0.5) {
        direction = (clampedVel !== 0 ? clampedVel : dy) > 0 ? 1 : -1
      }
      idleTime = 0
    },
    sample: (dt) => {
      if (dt > 0) {
        idleTime += dt
        if (expectJump && idleTime > 0.16) expectJump = false
        if (idleTime > 0.045 && speed > 0) {
          const decay = Math.exp(-dt * (idleTime > 0.06 ? 10 : 4.5))
          speed *= decay
          velocityPxPerSec *= decay
          if (speed < 0.006) {
            speed = 0
            velocityPxPerSec = 0
            direction = 0
          }
        }
      }
      return { scrollY, velocityPxPerSec, speed, direction, teleportCount }
    },
  }
}

const core = createScrollKinematics()
let lastFeedAt = 0
let lastLenisAt = -1000
let fallbackRefs = 0
let detachWindow: (() => void) | null = null

function feedFromHost(y: number, now: number) {
  const dt = lastFeedAt > 0 ? Math.max(0.008, (now - lastFeedAt) / 1000) : 0.016
  lastFeedAt = now
  core.feed(y, dt, window.innerHeight)
}

export const scrollKinematics = {
  feed: core.feed,
  sample: core.sample,
  notifyTeleport: core.notifyTeleport,
  reset: core.reset,
  attachLenis: (lenis: Lenis): (() => void) => {
    core.reset(window.scrollY)
    lastFeedAt = performance.now()
    const onLenisScroll = (e: Lenis) => {
      const now = performance.now()
      lastLenisAt = now
      feedFromHost(e.scroll, now)
    }
    const off = lenis.on("scroll", onLenisScroll)
    return () => {
      off()
      lastLenisAt = -1000
    }
  },
  startWindowFallback: (): (() => void) => {
    fallbackRefs++
    if (fallbackRefs === 1 && typeof window !== "undefined") {
      core.reset(window.scrollY)
      lastFeedAt = performance.now()
      const onScroll = () => {
        const now = performance.now()
        // Avoid double-feeding on frames already driven by Lenis smooth scroll
        if (now - lastLenisAt < 24) return
        feedFromHost(window.scrollY, now)
      }
      const onJump = () => core.notifyTeleport()
      window.addEventListener("scroll", onScroll, { passive: true })
      window.addEventListener("hashchange", onJump, { passive: true })
      window.addEventListener("popstate", onJump, { passive: true })
      detachWindow = () => {
        window.removeEventListener("scroll", onScroll)
        window.removeEventListener("hashchange", onJump)
        window.removeEventListener("popstate", onJump)
      }
    }
    let released = false
    return () => {
      if (released) return
      released = true
      fallbackRefs = Math.max(0, fallbackRefs - 1)
      if (fallbackRefs === 0 && detachWindow) {
        detachWindow()
        detachWindow = null
      }
    }
  },
}

/** Notify both 3D camera kinematics and scroll audio that an instant programmatic scroll cut is occurring */
export function notifyTeleport(): void {
  core.notifyTeleport()
}
