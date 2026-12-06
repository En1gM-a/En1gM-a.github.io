import { motionValue } from "motion/react"
import type { Galaxy } from "./galaxy"
import type { PilotControlInput, PilotHudSnapshot } from "./flightPilot"

export type ExperienceMode = "steady" | "pilot"

// Lets any component coordinate with the shared WebGL galaxy & Space Flight engine without prop drilling
let galaxy: Galaxy | null = null
let mode: ExperienceMode = "steady"
let webglAvailable = true
let lastPaused = false

const modeListeners = new Set<() => void>()
const webglListeners = new Set<() => void>()
const hudListeners = new Set<(snap: PilotHudSnapshot) => void>()
const blackHoleListeners = new Set<() => void>()

export const galaxyBus = {
  attach: (g: Galaxy | null) => {
    galaxy = g
    g?.setExperienceMode(mode)
  },
  warp: (amount: number) => galaxy?.setWarp(amount),
  pause: (paused: boolean) => {
    lastPaused = paused
    galaxy?.setPaused(paused)
  },
  isPaused: (): boolean => lastPaused,
  getExperienceMode: (): ExperienceMode => mode,
  setExperienceMode: (next: ExperienceMode) => {
    if (next === mode) return
    mode = next
    galaxy?.setExperienceMode(next)
    for (const fn of modeListeners) fn()
  },
  subscribeExperienceMode: (fn: () => void) => {
    modeListeners.add(fn)
    return () => {
      modeListeners.delete(fn)
    }
  },
  isWebGLAvailable: (): boolean => webglAvailable,
  setWebGLAvailable: (ok: boolean) => {
    if (ok === webglAvailable) return
    webglAvailable = ok
    if (!ok && mode === "pilot") {
      mode = "steady"
      for (const fn of modeListeners) fn()
    }
    for (const fn of webglListeners) fn()
  },
  subscribeWebGLAvailable: (fn: () => void) => {
    webglListeners.add(fn)
    return () => {
      webglListeners.delete(fn)
    }
  },
  pilot: {
    setInput: (partial: Partial<PilotControlInput>) => galaxy?.pilot.setInput(partial),
    warpTo: (id: string) => galaxy?.pilot.warpTo(id) ?? false,
    lockOrbit: (id?: string) => galaxy?.pilot.lockOrbit(id) ?? false,
    breakOrbit: () => galaxy?.pilot.breakOrbit(),
    resumeCruise: () => galaxy?.pilot.resumeCruise(),
    triggerPlunge: () => {
      for (const fn of blackHoleListeners) fn()
    },
    emitHud: (snap: PilotHudSnapshot) => {
      for (const fn of hudListeners) fn(snap)
    },
    subscribeHud: (fn: (snap: PilotHudSnapshot) => void) => {
      hudListeners.add(fn)
      return () => {
        hudListeners.delete(fn)
      }
    },
    subscribeBlackHole: (fn: () => void) => {
      blackHoleListeners.add(fn)
      return () => {
        blackHoleListeners.delete(fn)
      }
    },
  },
  /** Extra dimming on top of the per-section fade, e.g. while the Projects voyage owns the screen */
  dim: motionValue(1),
}
